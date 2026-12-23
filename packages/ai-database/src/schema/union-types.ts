import { matchedType, typesOfGivenIds } from '../dataloader.js'
import type { ParsedEntity } from '../types.js'
import type { DBProvider } from './provider.js'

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
 * A type from the caller counts, unless it is the stored one and the ids are others. That is
 * probably a changed copy of the record. Then it is only the first type to look in, and stays if no
 * type has the id.
 *
 * `read` gives the record as it is stored now. It is only called if the data has a field of a union.
 */
export async function withUnionTypes(
  provider: DBProvider,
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
    if (given !== undefined && (!isEqual(given, row[key]) || isEqual(value, row[name]))) continue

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
      { first: (index) => first[positions[index]!] }
    )
    // A read looks for the type of a record that does not exist yet
    const types: Array<string | null> = ids.map(() => null)
    for (const [index, position] of positions.entries()) types[position] = found[index] ?? null
    const stored = field.isArray ? types : types[0] ?? null
    if (stored !== null || row[key] != null) typed[key] = stored
  }
  return typed
}
