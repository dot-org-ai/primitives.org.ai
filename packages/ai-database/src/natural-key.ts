/**
 * Natural keys: deterministic record ids from a type's declared key.
 *
 * A type declares its natural key with the `$key` directive, one field or
 * several in order:
 *
 * ```ts
 * DB({
 *   Vendor: { $key: 'domain', name: 'string', domain: 'string' },
 *   Product: { $key: ['vendor', 'slug'], slug: 'string', vendor: '<-Vendor' },
 *   Noun: { $key: 'id', id: 'string' },
 * })
 * ```
 *
 * The record id is then `<type>_<key part>[_<key part>...]`, each part
 * normalised to a lowercase ASCII slug (`vendor_stripe-com`,
 * `product_vendor-stripe-com_payment-links`), which fits the entity id
 * allowlist (letters, digits, `_`, `-`). The same key always gives the same
 * id, so a rerun finds the record instead of minting another. A type that
 * declares no key, or a record missing a key value (or one with no ASCII
 * letters or digits), keeps its existing id scheme.
 *
 * @packageDocumentation
 */

import type { DBProvider } from './schema/provider.js'

/** A declared natural key: one field name, or several in order. */
export type NaturalKey = string | readonly string[]

/** Read a `$key` declaration into its field list, or null when absent or malformed. */
export function keyFields(declared: unknown): string[] | null {
  if (typeof declared === 'string' && declared.trim()) return [declared]
  if (
    Array.isArray(declared) &&
    declared.length > 0 &&
    declared.every((f) => typeof f === 'string' && f.trim())
  ) {
    return [...declared] as string[]
  }
  return null
}

/**
 * Normalise one key value to a slug: accents stripped, lowercase ASCII letters
 * and digits, every other run (spaces, dots, `_`) collapsed to one `-`. So
 * `' Stripe.COM '` and `'stripe com'` are the same key.
 */
export function keySlug(value: unknown): string {
  return String(value)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** The record id for a type and its key values (`_` separates; slugs never contain it). */
export function keyedId(type: string, parts: readonly unknown[]): string {
  return [keySlug(type), ...parts.map(keySlug)].join('_')
}

/**
 * Derive the record id from a type's declared key and a record's data.
 * Returns null when the type declares no key or any key value is missing.
 */
export function deriveKeyedId(
  type: string,
  declared: unknown,
  data: Record<string, unknown>
): string | null {
  const fields = keyFields(declared)
  if (!fields) return null
  const parts: unknown[] = []
  for (const field of fields) {
    const value = data[field]
    if (value === undefined || value === null || typeof value === 'object') return null
    if (!keySlug(value)) return null
    parts.push(value)
  }
  return keyedId(type, parts)
}

/** Look up a type's `$key` declaration in a parsed schema. */
export type KeyLookup = (type: string) => unknown

/**
 * Wrap a provider so `create(type, undefined, data)` honours declared keys:
 * when the type declares a key and the data carries it, the record gets its
 * keyed id, and an existing record with that id is returned instead of a new
 * one (find, never a duplicate); a store that indexes declared keys
 * (store-indexes.ts) also finds one written under another id. Creates with an
 * explicit id, and types with no key, pass straight through to the store.
 */
export function withNaturalKeys<P extends DBProvider>(provider: P, keyOf: KeyLookup): P {
  return new Proxy(provider, {
    get(target, prop) {
      if (prop === 'create') {
        return async (
          type: string,
          id: string | undefined,
          data: Record<string, unknown>
        ): Promise<Record<string, unknown>> => {
          if (id === undefined) {
            const keyed = deriveKeyedId(type, keyOf(type), data)
            if (keyed) {
              // A store that indexes declared keys also finds a record written
              // under another id (an explicit id, or one from before the key).
              const findByKey = (target as { findByKey?: unknown }).findByKey
              const existing =
                (await target.get(type, keyed)) ??
                (typeof findByKey === 'function'
                  ? ((await findByKey.call(target, type, data)) as Record<string, unknown> | null)
                  : null)
              if (existing) return existing
              return target.create(type, keyed, data)
            }
          }
          return target.create(type, id, data)
        }
      }
      const value = Reflect.get(target, prop, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}
