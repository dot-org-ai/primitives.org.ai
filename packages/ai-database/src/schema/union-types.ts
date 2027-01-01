import { matchedType, typesOfGivenIds } from '../dataloader.js'
import { ValidationError } from '../errors.js'
import type { ParsedEntity, ParsedField } from '../types.js'
import type { PendingRelation } from './entity-operations.js'
import { rememberReads } from './follow-ids.js'
import type { DBProvider } from './provider.js'
import { typesOfRecords } from './reference-ids.js'

type Row = Record<string, unknown>

/** Whether both have the same items, where null and undefined are the same */
function isEqual(a: unknown, b: unknown): boolean {
  const [one, other] = [[a].flat(), [b].flat()]
  return (
    one.length === other.length && one.every((item, i) => (item ?? null) === (other[i] ?? null))
  )
}

/**
 * The data of an update, with the type of each id that it gives to a field of a union. Without that,
 * the types of the ids before would stay in the record. An id that was there before keeps its type
 * if a record has both.
 *
 * The type of a record that was given in place of its id counts. So does a type that the caller names,
 * unless it is the stored one and the ids are others. That is probably a changed copy of the record.
 * Then it is only the first type to look in, and stays if no type has the id.
 *
 * `read` gives the record as it is stored now. It is only called if the data has a field of a union.
 */
export async function withUnionTypes(
  provider: Pick<DBProvider, 'get'>,
  entity: ParsedEntity | undefined,
  data: Row,
  read: () => Promise<Row | null>
): Promise<Row> {
  const typed = { ...data }
  let current: Row | undefined
  for (const [name, field] of entity?.fields ?? []) {
    const members = field.unionTypes
    const value = data[name]
    if (!members?.length || value === undefined) continue
    const key = field.isArray ? `${name}$matchedTypes` : `${name}$matchedType`
    const given = data[key] ?? undefined
    current ??= (await read()) ?? {}
    const row = current
    const ofRecords = field.isArray ? typesOfRecords(value) : undefined
    if (
      !ofRecords &&
      given !== undefined &&
      (!isEqual(given, row[key]) || isEqual(value, row[name]))
    )
      continue

    // An id can be in a list twice, once for each type
    const before = new Map<unknown, Array<string | undefined>>()
    for (const [index, id] of [row[name] ?? []].flat().entries()) {
      const type = matchedType(row, name, members, field.isArray ? index : undefined)
      before.set(id, [...(before.get(id) ?? []), type])
    }
    const ids = [value ?? []].flat()
    const passed = [given].flat()
    const first = ids.map((id, index) => {
      const type = before.get(id)?.shift() ?? passed[index]
      return members.find((member) => member === type)
    })
    // Anything but an id is for the provider to refuse
    const isId = (id: unknown): id is string => typeof id === 'string' && id !== ''
    const positions = [...ids.keys()].filter((index) => isId(ids[index]))
    const found = await typesOfGivenIds(
      field,
      positions.map((index) => ids[index] as string),
      provider.get.bind(provider),
      {
        known: (index) => ofRecords?.[positions[index]!],
        first: (index) => first[positions[index]!],
      }
    )
    // A read looks for the type of a record that does not exist yet
    const types: Array<string | null> = ids.map(() => null)
    for (const [index, position] of positions.entries()) types[position] = found[index] ?? null
    const stored = field.isArray ? types : types[0] ?? null
    if (stored !== null || row[key] != null) typed[key] = stored
  }
  return typed
}

function wrongId(id: unknown, fieldName: string, field: ParsedField, value: unknown) {
  const advice = field.isArray ? 'Leave it out of the list' : 'Leave the field out'
  return new ValidationError(
    `An id must be a string and not empty, but this is ${JSON.stringify(
      id
    )}. ${advice} if there is no record`,
    ...(['Input', fieldName, value] as const)
  )
}

/**
 * An update takes no empty id, as create() does not. One that is stored already can stay, so that a
 * copy of the record can be saved.
 *
 * @throws ValidationError
 */
export function refuseEmptyIds(entity: ParsedEntity | undefined, data: Row, before: Row): void {
  for (const [name, field] of entity?.fields ?? []) {
    if (field.operator !== '->' && field.operator !== '~>') continue
    const hasEmpty = (row: Row) => [row[name]].flat().includes('')
    if (hasEmpty(data) && !hasEmpty(before)) throw wrongId('', name, field, data[name])
  }
}

/**
 * The relations of the ids that a new record was given for a `->` or `~>` field. For a union this also
 * sets the type of each id in `row`, which can name them already.
 *
 * An id can belong to no record. writeRelations() looks, unless the search for the type has found it.
 *
 * The one id of a record that does not exist yet gets no type, because a read finds it in any type of
 * the union once it exists. A `->` field then has no relation either.
 *
 * @throws ValidationError for an empty id, or an item of a list that is no text
 */
export async function relationsOfGivenIds(
  row: Row,
  fieldName: string,
  field: ParsedField,
  get: DBProvider['get']
): Promise<PendingRelation[]> {
  const isFuzzy = field.operator === '~>'
  const value = row[fieldName]
  if (field.isArray ? !Array.isArray(value) : typeof value !== 'string') return []
  const ids = [value].flat() as string[]
  const wrong = ids.findIndex((id) => typeof id !== 'string' || id === '')
  if (wrong >= 0) throw wrongId(ids[wrong], fieldName, field, value)
  const ofRecords = typesOfRecords(value)
  const reader = rememberReads({ get })
  const types = await typesOfGivenIds(field, ids, reader.get, {
    known: (index) =>
      ofRecords?.[index] ??
      matchedType(row, fieldName, field.unionTypes!, field.isArray ? index : undefined),
  })
  const typeOf = (index: number) => types[index] ?? field.relatedType!

  if (field.unionTypes && field.isArray) {
    if (isFuzzy) row[`${fieldName}$matchedTypes`] = ids.map((_, index) => types[index] ?? null)
    else if (ids.length) row[`${fieldName}$matchedTypes`] = ids.map((_, index) => typeOf(index))
  } else if (field.unionTypes) {
    if (types[0]) row[`${fieldName}$matchedType`] = types[0]
    else delete row[`${fieldName}$matchedType`]
  }

  const relationTo = (targetId: string, index: number): PendingRelation => {
    const targetType = typeOf(index)
    const isUnchecked = !reader.hasFound({ type: targetType, id: targetId })
    return { fieldName, targetType, targetId, ...(isUnchecked && { isUnchecked }) }
  }
  if (!isFuzzy) {
    if (!field.isArray && !types[0]) return []
    return ids.map(relationTo)
  }
  const score = field.isArray ? undefined : (row[`${fieldName}$score`] as number | undefined)
  return ids.map((targetId, index) => ({
    ...relationTo(targetId, index),
    ...(score !== undefined && { similarity: score }),
    matchedType: typeOf(index),
  }))
}
