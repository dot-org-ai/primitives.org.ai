/**
 * A text for a value, for the keys of caches: the same for equal values, and another one for nearly all others.
 *
 * @packageDocumentation
 */

/** What has no content to compare, such as a function, is only equal to itself, also in other processes */
const identities = new WeakMap<object, string>()
let start = ''
let count = 0

function identityOf(value: object): string {
  let id = identities.get(value)
  if (id === undefined) {
    // `crypto.randomUUID()` does not exist in a page without HTTPS, and Workers have nothing random at the start
    start ||= crypto.getRandomValues(new Uint32Array(4)).join('-')
    identities.set(value, (id = `#ref(${start}-${++count})`))
  }
  return id
}

/** Its type is in getters and functions, which its fields do not show */
const isZodSchema = (value: object): boolean => '_def' in value && 'parse' in value

/**
 * The text of a value, with the keys of objects in order. It has the whole content: what a short hash would
 * mix up stays apart. It is JSON where JSON can tell the value, so a `Date` has its time. `Map`, `Set`,
 * `bigint`, `undefined`, `NaN` and the class of an object are told apart too. A function, a Zod schema and an
 * object that shows no fields are only equal to themselves.
 *
 * Not told apart: what is the same in JSON, such as a `Date` and its text, an invalid `Date` and `null`, or
 * 0 and -0, and objects of a class that differ only in private fields.
 */
export function stableText(value: unknown): string {
  return textOf(value, [])
}

function textOf(value: unknown, parents: object[]): string {
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return JSON.stringify(value)
    case 'number':
      return Number.isFinite(value) ? JSON.stringify(value) : `#${value}`
    case 'bigint':
      return `#${value}n`
    case 'undefined':
      return '#undefined'
    case 'symbol':
      return `#symbol(${JSON.stringify(String(value))})`
    case 'function':
      return identityOf(value)
  }
  const object = value as Record<string, unknown> | null
  if (object === null) return 'null'
  const depth = parents.indexOf(object)
  if (depth >= 0) return `#parent(${depth})`
  if (isZodSchema(object)) return identityOf(object)

  const inner = [...parents, object]
  const text = (each: unknown): string => textOf(each, inner)
  if (typeof object['toJSON'] === 'function') return text(object['toJSON']())
  if (object instanceof Error) return identityOf(object)
  if (ArrayBuffer.isView(object)) {
    const bytes = new Uint8Array(object.buffer, object.byteOffset, object.byteLength)
    return `#${object.constructor.name}[${bytes.join()}]`
  }
  if (Array.isArray(object)) return `[${Array.from(object, text).join()}]`
  if (object instanceof Map) {
    return `#Map[${Array.from(object, ([key, each]) => `${text(key)}:${text(each)}`).join()}]`
  }
  if (object instanceof Set) return `#Set[${Array.from(object, text).join()}]`

  const keys = Object.keys(object).sort()
  const prototype: unknown = Object.getPrototypeOf(object)
  // Of another realm too, such as an object from `node:vm`
  const isPlain = prototype === null || Object.getPrototypeOf(prototype) === null
  if (!isPlain && keys.length === 0) return identityOf(object)
  const name = isPlain ? '' : `#${(object.constructor as { name?: string } | undefined)?.name}`
  return `${name}{${keys.map((key) => `${JSON.stringify(key)}:${text(object[key])}`).join()}}`
}
