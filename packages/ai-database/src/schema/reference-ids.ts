import { ValidationError } from '../errors.js'
import type { ParsedEntity } from '../types.js'

type Row = Record<string, unknown>

/**
 * What is stored for each reference in a record that was read: an id, or the ids of a `<~` list. To
 * other code a reference looks like an empty object.
 */
const references = new WeakMap<object, unknown>()
/** The type of a reference to one of several types, if the record that has it says so */
const referenceTypes = new WeakMap<object, string>()
/** The records from which withReferenceIds() made a list of ids: the ids then, and their types */
const recordTypes = new WeakMap<object, { ids: unknown[]; types: Array<string | undefined> }>()
/** Relations of a record that was read which only load what other records store */
const loaders = new WeakSet<object>()

export function markReference<T extends object>(reference: T, stored: unknown, type?: string): T {
  references.set(reference, stored)
  if (type) referenceTypes.set(reference, type)
  return reference
}

/**
 * The type of each id of a list that was given as a record. The ids alone can be of several types.
 * The list can have changed since then, as that of a draft, so the id counts before its position.
 */
export function typesOfRecords(ids: unknown): Array<string | undefined> | undefined {
  const given = Array.isArray(ids) ? recordTypes.get(ids) : undefined
  return (
    given &&
    Array.from(ids as unknown[], (id, index) =>
      given.ids[index] === id ? given.types[index] : given.types[given.ids.indexOf(id)]
    )
  )
}

export function markLoader<T extends object>(loader: T): T {
  loaders.add(loader)
  return loader
}

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null

function toId(value: unknown, entity: ParsedEntity, field: string): unknown {
  if (!isObject(value)) return value
  if (references.has(value)) return references.get(value)
  const id = (value as Row)['$id']
  if (typeof id === 'string') return id
  if (Object.getPrototypeOf(value) !== Object.prototype || Object.keys(value).length > 0) {
    return value
  }
  throw new ValidationError(
    `an empty object has no id. A copy of a reference, as in { ...record.${field} }, loses it. ` +
      `Pass record.${field} itself, or an id`,
    entity.name,
    field
  )
}

/**
 * The type of a given record. A copy of a record names the types of its references by itself, and
 * can name others on purpose.
 */
function typeOf(value: unknown, members: readonly string[], isNamed: boolean): string | undefined {
  if (!isObject(value)) return undefined
  const type = references.has(value)
    ? isNamed
      ? undefined
      : referenceTypes.get(value)
    : (value as Row)['$type']
  return members.find((member) => member === type)
}

/**
 * The data to store, if a caller gives a copy of a record that it has read. References and whole
 * records become ids, and what the copy can only load is left out. As objects they would replace
 * the stored ids. For a union, the type of a whole record is kept.
 */
export function withReferenceIds(entity: ParsedEntity | undefined, data: Row): Row {
  const result = { ...data }
  for (const [name, field] of entity?.fields ?? []) {
    const value = result[name]
    if (!field.isRelation || !isObject(value)) continue
    if (loaders.has(value) && !references.has(value)) delete result[name]
    else if (Array.isArray(value)) {
      const ids = Array.from(value, (item: unknown) => toId(item, entity!, name))
      result[name] = ids
      if (!field.unionTypes) continue
      const isNamed = result[`${name}$matchedTypes`] != null
      const before = typesOfRecords(value)
      const types = Array.from(
        value,
        (item: unknown, index) => typeOf(item, field.unionTypes!, isNamed) ?? before?.[index]
      )
      if (types.some(Boolean)) recordTypes.set(ids, { ids: [...ids], types })
    } else {
      result[name] = toId(value, entity!, name)
      const key = `${name}$matchedType`
      const type = typeOf(value, field.unionTypes ?? [], result[key] != null)
      if (type) result[key] = type
    }
  }
  return result
}
