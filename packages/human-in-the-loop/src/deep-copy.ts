/**
 * Copy plain objects, arrays, dates, maps and sets at every level. Everything else, such as a
 * function or an instance of a class, is not copied: the copy holds the same one.
 *
 * `structuredClone()` would throw for a function, and turn an instance into a plain object.
 */
export function deepCopy<T>(value: T, copies = new Map<unknown, unknown>()): T {
  if (typeof value !== 'object' || value === null) return value
  // An object that occurs twice, or contains itself
  if (copies.has(value)) return copies.get(value) as T

  const prototype: unknown = Object.getPrototypeOf(value)
  const keep = <C>(copy: C): C => {
    copies.set(value, copy)
    return copy
  }
  let result: unknown = value
  if (Array.isArray(value)) {
    const copy = keep([] as unknown[])
    for (const item of value) copy.push(deepCopy(item, copies))
    result = copy
  } else if (prototype === Date.prototype) {
    result = keep(new Date((value as unknown as Date).getTime()))
  } else if (prototype === Map.prototype) {
    const copy = keep(new Map())
    for (const [key, item] of value as unknown as Map<unknown, unknown>) {
      copy.set(deepCopy(key, copies), deepCopy(item, copies))
    }
    result = copy
  } else if (prototype === Set.prototype) {
    const copy = keep(new Set())
    for (const item of value as unknown as Set<unknown>) copy.add(deepCopy(item, copies))
    result = copy
  } else if (prototype === Object.prototype || prototype === null) {
    const copy = keep({ ...value } as Record<PropertyKey, unknown>)
    for (const key of Reflect.ownKeys(copy)) copy[key] = deepCopy(copy[key], copies)
    result = copy
  }
  return result as T
}
