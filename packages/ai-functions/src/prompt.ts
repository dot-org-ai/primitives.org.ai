/** The values in a prompt: how they become text, and how a prompt waits for those that are promises */
import { stringify } from 'yaml'

/** What a prompt has for a value that is not there yet. Random, so that no other text can equal one. */
let secret: string | undefined
let count = 0

/** A new placeholder, unlike any text of a user or of a model */
export function createPlaceholder(name: string): string {
  // Not at the start of the module, where Workers have no random values
  secret ??= crypto.randomUUID()
  return `\${${name}:${secret}:${count++}}`
}

/** The placeholders of createPlaceholder() in a text, in order */
export function placeholdersIn(text: string): string[] {
  return (secret && text.match(new RegExp(`\\$\\{\\w+:${secret}:\\d+\\}`, 'g'))) || []
}

/**
 * Throw if a text still has a placeholder of ours: the model would answer about that, not about the
 * value. Text that only looks like one, such as `${dep_0}`, is fine.
 */
export function assertFilled(...texts: unknown[]): void {
  if (texts.some((text) => typeof text === 'string' && placeholdersIn(text).length > 0)) {
    throw new Error(
      'A prompt still has a placeholder for the value of a promise, so it was not sent. ' +
        'Do not use the `prompt` of an AIPromise in another prompt: use the promise itself.'
    )
  }
}

/** Replace each key with its text, in one pass, so that no replaced text is searched again */
export function fill(prompt: string, texts: ReadonlyMap<string, string>): string {
  if (texts.size === 0) return prompt
  const keys = [...texts.keys()].map((key) => key.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'))
  return prompt.replace(new RegExp(keys.join('|'), 'g'), (key) => texts.get(key)!)
}

/** A field of an error, which may have a getter that throws itself */
function errorField(error: object, field: 'name' | 'message'): string {
  try {
    const value = (error as Record<string, unknown>)[field]
    return typeof value === 'string' ? value : ''
  } catch {
    return ''
  }
}

/** Whether an object of a class can hold a login, such as a request, its headers or cookies */
const canHoldLogin = (value: object): boolean =>
  !isPlain(value) &&
  ('headers' in value ||
    'rawHeaders' in value ||
    'cookies' in value ||
    /headers|cookie/i.test(String(value.constructor?.name)))

/**
 * The text that an object has of its own, such as a URL. Undefined if its text is that of its
 * fields: for an array, a plain object, a Map, a Set and an instance of a class without toString().
 */
function ownText(value: object): string | undefined {
  if (Array.isArray(value)) return undefined
  // Not String(error), nor its fields: those can hold secrets, such as the headers of a request
  if (value instanceof Error || Object.prototype.toString.call(value) === '[object Error]') {
    const parts = [errorField(value, 'name'), errorField(value, 'message')]
    return parts.filter(Boolean).join(': ') || 'Error'
  }
  try {
    if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString()
    const text = String(value)
    // Others, such as `[object Headers]`, are of the platform. Their fields can hold a login.
    const hasFields = ['[object Object]', '[object Map]', '[object Set]'].includes(text)
    return hasFields && !canHoldLogin(value) ? undefined : text
  } catch {
    // No prototype, or a toString() that throws
    return canHoldLogin(value) ? '[object Object]' : undefined
  }
}

/**
 * A value as part of a prompt. An object with a text of its own is that text, also inside others.
 * Arrays and other objects are YAML on lines of their own.
 *
 * Throws if a promise is in it. settle() fills in those of arrays and plain objects before.
 */
export function promptText(value: unknown): string {
  if (typeof value !== 'object' || value === null) return String(value)
  // The same result for the same object, so that YAML sees when one contains itself
  const known = new Map<object, unknown>()
  const inner = (_key: unknown, child: unknown): unknown => {
    if (isThenable(child)) throw notSettled()
    if (typeof child !== 'object' || child === null) return child
    if (known.has(child)) return known.get(child)
    let result: unknown = ownText(child)
    if (result === undefined) {
      const { toJSON } = child as { toJSON?: unknown }
      if (typeof toJSON === 'function') result = inner('', toJSON.call(child))
      // YAML asks for the text of the values of a Map, but not of its keys
      else if (child instanceof Map) result = new Map([...child].map(([k, v]) => [inner('', k), v]))
      else result = child
    }
    known.set(child, result)
    // YAML asks again for the text of the root
    if (typeof result === 'object' && result !== null) known.set(result, result)
    return result
  }
  return ownText(value) ?? '\n' + stringify(value, inner).trim()
}

/** A value as JSON. Throws if a promise is in it. */
export const jsonText = (value: unknown): string | undefined =>
  JSON.stringify(value, (_key, child: unknown) => {
    if (isThenable(child)) throw notSettled()
    return child
  })

/** What a function gives, or a value that fails later, so that the promise of a prompt rejects */
export function orLater<T>(make: () => T): T | Later {
  try {
    return make()
  } catch (error) {
    return new Later(async () => {
      throw error
    }, [])
  }
}

/** An AIPromise, without an import of it, which would be circular */
interface Resolvable extends PromiseLike<unknown> {
  resolve(): Promise<unknown>
  path: string[]
}

const isResolvable = (value: PromiseLike<unknown>): value is Resolvable =>
  (value as unknown as Record<symbol, unknown>)[Symbol.for('ai-promise')] === true

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  ((typeof value === 'object' && value !== null) || typeof value === 'function') &&
  typeof (value as { then?: unknown }).then === 'function'

function isPlain(value: object): boolean {
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/** The values of an array or a plain object */
function childrenOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  return typeof value === 'object' && value !== null && isPlain(value) ? Object.values(value) : []
}

/** A value that is made later, from other promises */
export class Later implements PromiseLike<unknown> {
  constructor(private make: () => Promise<unknown>, readonly from: PromiseLike<unknown>[]) {}
  then<A = unknown, B = never>(
    onfulfilled?: ((value: unknown) => A | PromiseLike<A>) | null,
    onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null
  ): Promise<A | B> {
    return this.make().then(onfulfilled, onrejected)
  }
}

/** The promises in a value: itself, or those in its arrays and plain objects, at any depth */
export function promisesIn(value: unknown, seen = new Set<unknown>()): PromiseLike<unknown>[] {
  if (value instanceof Later) return [value, ...value.from]
  if (isThenable(value)) return [value]
  if (seen.has(value)) return []
  seen.add(value)
  return childrenOf(value).flatMap((child) => promisesIn(child, seen))
}

/**
 * The value with all its promises resolved. Throws if an AIPromise has no value, or if an object
 * with a promise in it contains itself. `parents` are the objects that the value is in.
 */
export async function settle(value: unknown, parents: unknown[] = []): Promise<unknown> {
  if (isThenable(value)) {
    if (!isResolvable(value)) return value
    // Not then(), which keeps a failure. This tries again.
    const result = await value.resolve()
    if (result === undefined) {
      const path = value.path.join('.')
      throw new Error(
        `The answer has no ${path ? `"${path}"` : 'value'}, so it cannot go into another prompt`
      )
    }
    return result
  }
  if (promisesIn(value).length === 0) return value
  if (parents.includes(value)) {
    throw new TypeError(
      'An object with a promise in it contains itself, so it cannot go into a prompt'
    )
  }
  const inside = [...parents, value]
  if (Array.isArray(value)) return Promise.all(value.map((child) => settle(child, inside)))
  const entries = Object.entries(value as object)
  return Object.fromEntries(
    await Promise.all(entries.map(async ([key, child]) => [key, await settle(child, inside)]))
  )
}

/** Throw if a value is not there yet, in a function that cannot wait for it */
export function assertSettled(value: unknown): void {
  if (promisesIn(value).length > 0) throw notSettled()
}

export const notSettled = (): TypeError =>
  new TypeError(
    'This value is a promise, and has no text yet: await it first, or use it directly in the ' +
      'template of an AI function, such as ai`about ${value}`. An array or a plain object can ' +
      'have promises in it there, but an instance of a class, a Map or a Set cannot.'
  )
