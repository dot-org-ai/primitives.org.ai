/**
 * Copies of an output that a person approves, so that nobody can change it after the question.
 *
 * @packageDocumentation
 */

/** How many levels of objects a copy can have, so that it does not depend on the size of the stack */
const MAX_DEPTH = 1_000

/** How many items a list can have for all of its names to be listed, which is slow */
const MAX_LISTED = 100_000

const typedArray = Object.getPrototypeOf(Uint8Array.prototype) as Uint8Array

/** Whether this is an object literal, also one from another realm, such as a sandbox */
function isPlain(prototype: object | null): boolean {
  return prototype === null || Object.hasOwn(prototype, 'hasOwnProperty')
}

/** Whether this is the prototype of a typed array or a `Buffer`, and not of a subclass */
function isTypedArray(prototype: object | null): boolean {
  const { Buffer } = globalThis as { Buffer?: { prototype: object } }
  return (
    prototype !== null &&
    (Object.hasOwn(prototype, 'BYTES_PER_ELEMENT') || prototype === Buffer?.prototype)
  )
}

/**
 * Whether an array or typed array has fields beside its items, which come last in the list of names.
 * Of a longer array, only the enumerable ones are seen, and of a longer typed array, none.
 */
function hasOtherFields(list: ArrayLike<unknown>): boolean {
  const isArray = Array.isArray(list)
  const names =
    list.length <= MAX_LISTED ? Object.getOwnPropertyNames(list) : isArray ? Object.keys(list) : []
  const last = names.at(-1)
  if (last === undefined || (isArray && last === 'length')) return false
  return String(Number(last) >>> 0) !== last
}

/**
 * A copy that shares nothing with the value. It can have plain objects, arrays, primitive values,
 * `Date`, `Map`, `Set`, `ArrayBuffer` and typed arrays, also in a circle.
 *
 * @throws For data with more than 1,000 levels, and for anything else, such as a function, an
 *   instance of a class, or a field that the copy would not have. A copy would be another
 *   thing than what the person approves, and without a copy it could still change.
 */
export function copyOutput<T>(output: T): T {
  const copies = new Map<object, unknown>()

  function copy(value: unknown, path: string, depth: number): unknown {
    if (typeof value === 'function' || typeof value === 'symbol') {
      throw new TypeError(`${path} is a ${typeof value}`)
    }
    if (typeof value !== 'object' || value === null) return value
    if (copies.has(value)) return copies.get(value)
    if (depth > MAX_DEPTH) throw new TypeError('the output is nested too deeply')
    const inner = depth + 1
    const keep = <C extends object>(result: C): C => {
      copies.set(value, result)
      return result
    }

    const prototype = Object.getPrototypeOf(value) as object | null
    if (Object.getOwnPropertySymbols(value).length > 0) {
      throw new TypeError(`${path} has a symbol as a key`)
    }
    // Not that of a subclass, which is no array itself. It can be from another realm.
    if (Array.isArray(value) && Array.isArray(prototype) && Object.hasOwn(prototype, 'concat')) {
      if (hasOtherFields(value)) {
        throw new TypeError(`${path} has other fields than its items`)
      }
      const result = keep(new Array<unknown>(value.length))
      for (let i = 0; i < value.length; i++) {
        if (i in value) result[i] = copy(value[i], `${path}[${i}]`, inner)
      }
      return result
    }
    const builtIn = [Date.prototype, Map.prototype, Set.prototype, ArrayBuffer.prototype]
    if (builtIn.some((each) => each === prototype) && Object.getOwnPropertyNames(value).length) {
      throw new TypeError(`${path} has fields of its own`)
    }
    if (prototype === Date.prototype) return keep(new Date((value as Date).getTime()))
    if (prototype === Map.prototype) {
      const result = keep(new Map<unknown, unknown>())
      for (const [key, item] of value as Map<unknown, unknown>) {
        result.set(copy(key, `a key of ${path}`, inner), copy(item, `a value of ${path}`, inner))
      }
      return result
    }
    if (prototype === Set.prototype) {
      const result = keep(new Set<unknown>())
      for (const item of value as Set<unknown>) result.add(copy(item, `a value of ${path}`, inner))
      return result
    }
    if (prototype === ArrayBuffer.prototype) return keep((value as ArrayBuffer).slice(0))
    // Not value.slice(), which shares the memory for a Buffer of Node
    if (ArrayBuffer.isView(value) && isTypedArray(prototype)) {
      if (hasOtherFields(value as Uint8Array)) {
        throw new TypeError(`${path} has other fields than its items`)
      }
      return keep(typedArray.slice.call(value))
    }
    if (!isPlain(prototype) || Array.isArray(value)) {
      const name = (value as { constructor?: { name?: unknown } }).constructor?.name
      throw new TypeError(`${path} is an instance of ${String(name ?? 'a class')}`)
    }
    const result = keep(Object.create(prototype) as object)
    const keys = Object.keys(value)
    if (keys.length < Object.getOwnPropertyNames(value).length) {
      throw new TypeError(`${path} has a field that is not enumerable`)
    }
    for (const key of keys) {
      const item = copy((value as Record<string, unknown>)[key], `${path}.${key}`, inner)
      // Not an assignment, which would set the prototype for the key __proto__
      Object.defineProperty(result, key, {
        value: item,
        enumerable: true,
        configurable: true,
        writable: true,
      })
    }
    return result
  }

  return copy(output, 'output', 1) as T
}

/** A copy, or undefined for a value that cannot be copied whole */
export function tryCopy<T>(value: T): { copy: T } | undefined {
  try {
    return { copy: copyOutput(value) }
  } catch {
    return undefined
  }
}
