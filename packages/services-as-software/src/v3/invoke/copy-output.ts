/**
 * Copies of an output that a person approves, so that nobody can change it after the question.
 *
 * @packageDocumentation
 */

/** How many levels of objects a copy can have, so that it does not depend on the size of the stack */
const MAX_DEPTH = 1_000

const typedArray = Object.getPrototypeOf(Uint8Array.prototype) as Uint8Array

/** Whether this is an object literal, also one from another realm, such as a sandbox */
function isPlain(prototype: object | null): boolean {
  return prototype === null || Object.hasOwn(prototype, 'hasOwnProperty')
}

/**
 * A copy that shares nothing with the value. It can have plain objects, arrays, primitive values,
 * `Date`, `Map`, `Set`, `ArrayBuffer` and typed arrays, also in a circle.
 *
 * @throws For data with more than 1,000 levels, and for anything else, such as a function or an instance of a class. A copy would be another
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
    if (Array.isArray(value) && prototype !== null) {
      const result = keep(new Array<unknown>(value.length))
      for (let i = 0; i < value.length; i++) {
        if (i in value) result[i] = copy(value[i], `${path}[${i}]`, inner)
      }
      return result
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
    if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
      return keep(typedArray.slice.call(value))
    }
    if (!isPlain(prototype)) {
      const name = (value as { constructor?: { name?: unknown } }).constructor?.name
      throw new TypeError(`${path} is an instance of ${String(name ?? 'a class')}`)
    }
    const result = keep(Object.create(prototype) as object)
    for (const key of Object.keys(value)) {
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

/** Whether `copyOutput()` takes this value */
export function canCopy(value: unknown): boolean {
  try {
    copyOutput(value)
    return true
  } catch {
    return false
  }
}
