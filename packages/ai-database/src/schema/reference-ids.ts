import { ValidationError } from '../errors.js'
import type { ParsedEntity } from '../types.js'

type Row = Record<string, unknown>

/**
 * What is stored for each reference in a record that was read: an id, or the ids of a `<~` list. To
 * other code a reference looks like an empty object.
 */
const references = new WeakMap<object, unknown>()
/** Relations of a record that was read which only load what other records store */
const loaders = new WeakSet<object>()

export function markReference<T extends object>(reference: T, stored: unknown): T {
  references.set(reference, stored)
  return reference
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
 * The data to store, if a caller gives a copy of a record that it has read. References and whole
 * records become ids, and what the copy can only load is left out. As objects they would replace
 * the stored ids.
 */
export function withReferenceIds(entity: ParsedEntity | undefined, data: Row): Row {
  const result = { ...data }
  for (const [name, field] of entity?.fields ?? []) {
    const value = result[name]
    if (!field.isRelation || !isObject(value)) continue
    if (loaders.has(value) && !references.has(value)) delete result[name]
    else {
      result[name] = Array.isArray(value)
        ? Array.from(value, (item: unknown) => toId(item, entity!, name))
        : toId(value, entity!, name)
    }
  }
  return result
}
