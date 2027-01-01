/** An empty container of the same kind, or undefined for a value that is not copied */
function emptyCopy(value: object): object | undefined {
  if (Array.isArray(value)) return []
  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype === Date.prototype) return new Date((value as Date).getTime())
  if (prototype === Map.prototype) return new Map()
  if (prototype === Set.prototype) return new Set()
  if (prototype === Object.prototype || prototype === null) return { ...value }
  return undefined
}

/**
 * Copy plain objects, arrays, dates, maps and sets at every level. Everything else, such as a
 * function or an instance of a class, is not copied: the copy holds the same one.
 *
 * `structuredClone()` would throw for a function, and turn an instance into a plain object.
 */
export function deepCopy<T>(value: T): T {
  // An object can occur twice, or contain itself. A Map also visits what is added meanwhile, so
  // this needs no recursion, which a very deep value would stop.
  const copies = new Map<object, object>()
  const copyOf = (item: unknown): unknown => {
    if (typeof item !== 'object' || item === null) return item
    const known = copies.get(item) ?? emptyCopy(item)
    if (known) copies.set(item, known)
    return known ?? item
  }

  const result = copyOf(value) as T
  for (const [original, copy] of copies) {
    if (Array.isArray(copy)) {
      for (const item of original as unknown[]) copy.push(copyOf(item))
    } else if (copy instanceof Map) {
      for (const [key, item] of original as Map<unknown, unknown>) {
        copy.set(copyOf(key), copyOf(item))
      }
    } else if (copy instanceof Set) {
      for (const item of original as Set<unknown>) copy.add(copyOf(item))
    } else if (!(copy instanceof Date)) {
      const fields = copy as Record<PropertyKey, unknown>
      for (const key of Reflect.ownKeys(fields)) fields[key] = copyOf(fields[key])
    }
  }
  return result
}
