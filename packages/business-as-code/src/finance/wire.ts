import type { BookScope } from './books.js'
import type { Currency, Money } from './types.js'

/** Rejected terms, authority or evidence. The journal that raised it stays unchanged. */
export class TermsError extends Error {}

export function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new TermsError(reason)
}

/** Money as canonical decimal minor units, so it survives JSON exactly. */
export interface Price {
  readonly currency: Currency
  readonly amount: string
}

export function priceOf(money: Money): Price {
  const price = { currency: money.currency, amount: money.amount.toString() }
  price$(price, 'price')
  return Object.freeze(price)
}

export function moneyOf(price: Price): Money {
  price$(price, 'price')
  return { currency: price.currency, amount: BigInt(price.amount) }
}

/** Never convert. Adding or comparing two currencies is always an error. */
export function minorUnits(price: Price, currency: Currency): bigint {
  check(price.currency === currency, 'Currency mismatch')
  return BigInt(price.amount)
}

/** Validates one value. A failure names the path and never the rejected value. */
export type Check = (value: unknown, path: string) => void

/** Assigning this key would change an object's prototype instead of storing a field. */
const RESERVED = '__proto__'

/**
 * Deeply copy plain JSON with sorted keys and freeze the copy. An accessor, hole or
 * undefined field could make a changed retry look identical, so refuse them all.
 */
export function snapshot<T>(value: T, path = 'value', seen: readonly object[] = []): T {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    check(Number.isFinite(value), `Invalid number at ${path}`)
    return value
  }
  check(typeof value === 'object', `Expected JSON at ${path}`)
  const source: object = value
  check(!seen.includes(source), `Cycle at ${path}`)
  const array = Array.isArray(source)
  const proto = Object.getPrototypeOf(source)
  check(
    array ? proto === Array.prototype : [null, Object.prototype].includes(proto),
    'Invalid ' + path
  )
  const inside = [...seen, source]
  const read = (key: string) => {
    const field = Object.getOwnPropertyDescriptor(source, key)
    check(field?.enumerable && 'value' in field, `Invalid field ${path}.${key}`)
    return snapshot(field.value, `${path}.${key}`, inside)
  }
  const keys = Reflect.ownKeys(source)
  if (array) {
    check(keys.length === source.length + 1, `Invalid list at ${path}`)
    // Unlike map, this visits a hole, which then fails.
    return Object.freeze(Array.from(source, (_, index) => read(String(index)))) as T
  }
  // A null prototype copy keeps a field named __proto__ as ordinary data.
  const copy = Object.create(null)
  for (const key of keys.map(String).sort()) copy[key] = read(key)
  check(!keys.some((key) => typeof key === 'symbol'), `Invalid field at ${path}`)
  check(!Object.hasOwn(copy, RESERVED), `Reserved name ${RESERVED} at ${path}`)
  return Object.freeze({ ...copy })
}

/** Exact equality after normalizing field order. List order stays significant. */
export function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(snapshot(a)) === JSON.stringify(snapshot(b))
}

export const ref: Check = (value, path) =>
  check(typeof value === 'string' && /^\S+$/.test(value), `Invalid reference at ${path}`)

/** A reference that also names a field in a result. */
export const name: Check = (value, path) => {
  ref(value, path)
  check(value !== RESERVED, `Reserved name ${RESERVED} at ${path}`)
}

export const tick: Check = (value, path) =>
  check(Number.isSafeInteger(value) && (value as number) >= 0, `Invalid time at ${path}`)

export const bool: Check = (value, path) =>
  check(typeof value === 'boolean', `Expected a boolean at ${path}`)

export const count: Check = (value, path) =>
  check(Number.isSafeInteger(value) && (value as number) > 0, `Invalid count at ${path}`)

export const units: Check = (value, path) =>
  check(typeof value === 'string' && /^(0|[1-9]\d*)$/.test(value), `Invalid minor units at ${path}`)

export const positive: Check = (value, path) => {
  units(value, path)
  check(value !== '0', `Invalid minor units at ${path}`)
}

export const currency: Check = (value, path) =>
  check(
    typeof value === 'string' && /^[A-Z]{3}[A-Za-z0-9]*$/.test(value),
    `Invalid currency at ${path}`
  )

export const oneOf =
  (...values: readonly unknown[]): Check =>
  (value, path) =>
    check(values.includes(value), `Invalid value at ${path}`)

export const nullable =
  (inner: Check): Check =>
  (value, path) => {
    if (value !== null) inner(value, path)
  }

export const list =
  (inner: Check): Check =>
  (value, path) => {
    check(Array.isArray(value), `Expected a list at ${path}`)
    value.forEach((item, index) => inner(item, `${path}.${index}`))
  }

export const dictionary =
  (inner: Check): Check =>
  (value, path) => {
    check(value && typeof value === 'object' && !Array.isArray(value), `Expected fields at ${path}`)
    for (const [key, item] of Object.entries(value)) inner(item, `${path}.${key}`)
  }

/** A closed record. An unknown or missing field is an error, never ignored. */
export const fields =
  (shape: Readonly<Record<string, Check>>): Check =>
  (value, path) => {
    check(value && typeof value === 'object' && !Array.isArray(value), `Expected fields at ${path}`)
    for (const key of Object.keys(value))
      check(Object.hasOwn(shape, key), `Unknown field ${path}.${key}`)
    for (const [key, inner] of Object.entries(shape)) {
      check(Object.hasOwn(value, key), `Missing field ${path}.${key}`)
      inner((value as Record<string, unknown>)[key], `${path}.${key}`)
    }
  }

export const price$: Check = fields({ currency, amount: units })
export const charge$: Check = fields({ currency, amount: positive })
export const scope$: Check = fields({
  tenant: ref,
  startup: ref,
  company: ref,
  environment: oneOf('test', 'live'),
})

/** Snapshot first, so validation and use see the same immutable data. */
export function parse<T>(value: T, inner: Check, path: string): T {
  const copy = snapshot(value, path)
  inner(copy, path)
  return copy
}

interface JournalEvent {
  readonly cause: string
  readonly at: number
  readonly by: string
  readonly scope: BookScope
  readonly kind: string
}

/**
 * Accept each cause once, in time order. An exact retry returns null, even when a
 * lost reply makes it arrive later. Changed content under a known cause is an error.
 */
export function journalOf<E extends JournalEvent>(
  scope: BookScope,
  shapes: Readonly<Record<E['kind'], Readonly<Record<string, Check>>>>
) {
  const accepted = new Map<string, E>()
  let last = 0
  return {
    events: () => Object.freeze([...accepted.values()]),
    admit(raw: E): E | null {
      const event = snapshot(raw, 'event')
      const kind = (event as { kind?: unknown } | null)?.kind
      check(typeof kind === 'string' && Object.hasOwn(shapes, kind), 'Unknown event')
      const shape = shapes[kind as E['kind']]
      fields({ kind: ref, cause: ref, at: tick, by: ref, scope: scope$, ...shape })(event, kind)
      check(same(event.scope, scope), 'Scope mismatch')
      const prior = accepted.get(event.cause)
      if (prior) {
        check(same({ ...event, at: prior.at }, prior), 'Changed retry for cause')
        return null
      }
      check(event.at >= last, 'Event out of order')
      return event
    },
    commit(event: E) {
      accepted.set(event.cause, event)
      last = event.at
    },
  }
}
