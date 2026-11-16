/**
 * Declared keys and indexed fields, as the SQL stores materialise them.
 *
 * A schema says which fields identify a record and which a type is looked up
 * or filtered by:
 *
 * ```ts
 * DB({
 *   Product: { $key: ['vendor', 'slug'], $index: ['kind', 'vendor'], ... },
 * })
 * ```
 *
 * The stores keep the generic layout (one table of things, one of
 * relationships) and turn these declarations into real indexes:
 *
 * - `$key`: a `key` column holding the normalised key, with a unique index on
 *   (type, key). Find-by-key and upsert are one index probe whatever the
 *   record's id is, and a second record with the same key cannot be written.
 * - `$index`: one expression index per field over (type, field), used by
 *   `list(type, { where })` for equality filters.
 * - relationships: indexed from both ends with the relation name, so
 *   "what points at X by r" is as cheap as "what does X point at by r".
 *
 * @packageDocumentation
 */

import { keyFields, keySlug } from './natural-key.js'

/** What one type declares for the store. */
export interface TypeIndexSpec {
  type: string
  /** The `$key` fields, in order. */
  key?: readonly string[]
  /** The `$index` fields: equality filters on these use an index. */
  index?: readonly string[]
}

/** A store that materialises declared keys and indexed fields. */
export interface IndexedStore {
  /**
   * Tell the store what each type declares; it creates any missing index
   * (idempotent) and keys every later write. Call once per schema.
   */
  declareIndexes(specs: readonly TypeIndexSpec[]): Promise<void>
  /**
   * Find a record by its declared key: the key's field values (in any order)
   * or the normalised key itself. One index probe; never a scan.
   */
  findByKey(
    type: string,
    key: Record<string, unknown> | string
  ): Promise<Record<string, unknown> | null>
}

/** Whether a provider materialises declared keys (see {@link IndexedStore}). */
export function hasIndexedStore(provider: unknown): provider is IndexedStore {
  return (
    !!provider &&
    typeof (provider as IndexedStore).declareIndexes === 'function' &&
    typeof (provider as IndexedStore).findByKey === 'function'
  )
}

/** A field name that may be interpolated into SQL (letters, digits, `_`; not leading digit). */
export const SAFE_FIELD = /^[A-Za-z_][A-Za-z0-9_]*$/

/** Read a `$index` declaration: one field or a list. Unsafe names are dropped. */
export function indexFields(declared: unknown): string[] {
  const list = typeof declared === 'string' ? [declared] : Array.isArray(declared) ? declared : []
  return list.filter((f): f is string => typeof f === 'string' && SAFE_FIELD.test(f))
}

/** The index specs a parsed schema declares (`$key`, `$index`); types that declare neither are left out. */
export function indexSpecsFromSchema(
  entities: Iterable<[string, { schema?: Record<string, unknown> | undefined }]>
): TypeIndexSpec[] {
  const specs: TypeIndexSpec[] = []
  for (const [type, entity] of entities) {
    const key = keyFields(entity.schema?.['$key'])
    const index = indexFields(entity.schema?.['$index'])
    if (!key && index.length === 0) continue
    specs.push({ type, ...(key ? { key } : {}), ...(index.length ? { index } : {}) })
  }
  return specs
}

/**
 * The normalised key a record carries, or null when the type declares no key
 * or a key value is missing. Each part is a {@link keySlug}, joined by `_`, so
 * it is the keyed id without the type prefix (`stripe-com`, `stripe-com_payments`).
 */
export function keyValue(
  fields: readonly string[] | undefined,
  key: Record<string, unknown> | string
): string | null {
  if (typeof key === 'string') {
    const parts = key.split('_').map(keySlug)
    return parts.every(Boolean) ? parts.join('_') : null
  }
  if (!fields || fields.length === 0) return null
  const parts: string[] = []
  for (const field of fields) {
    const value = key[field]
    if (value === undefined || value === null || typeof value === 'object') return null
    const slug = keySlug(value)
    if (!slug) return null
    parts.push(slug)
  }
  return parts.join('_')
}

/** Per-type specs by name, merged when a type is declared twice. */
export function specMap(specs: readonly TypeIndexSpec[]): Map<string, TypeIndexSpec> {
  const map = new Map<string, TypeIndexSpec>()
  for (const s of specs) {
    const prior = map.get(s.type)
    const index = [...new Set([...(prior?.index ?? []), ...(s.index ?? [])])].filter((f) =>
      SAFE_FIELD.test(f)
    )
    const key = s.key ?? prior?.key
    map.set(s.type, { type: s.type, ...(key ? { key } : {}), ...(index.length ? { index } : {}) })
  }
  return map
}

/**
 * Split a `where` filter into equality terms a store can push into SQL and the
 * rest (operators, objects, arrays, unsafe names), which it filters in code.
 */
export function splitWhere(where: Record<string, unknown> | undefined): {
  pushed: Array<[string, string | number | boolean]>
  rest: Record<string, unknown>
} {
  const pushed: Array<[string, string | number | boolean]> = []
  const rest: Record<string, unknown> = {}
  for (const [field, value] of Object.entries(where ?? {})) {
    // null stays in code: a store cannot tell a stored null from a missing field.
    const scalar =
      typeof value === 'string' ||
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value))
    if (scalar && (field === '$id' || SAFE_FIELD.test(field))) {
      pushed.push([field, value as string | number | boolean])
    } else {
      rest[field] = value
    }
  }
  return { pushed, rest }
}

/** What a store migration did for one keyed type (Postgres, SQLite). */
export interface KeyMigrationReport {
  /** Rows given their key on this run. */
  keyed: number
  /** Rows with no value for a key field (`ns:id`); they keep a NULL key. */
  missingKey: string[]
  /**
   * Keys minted more than once (two batches gave one thing different ids):
   * the holder keeps the key, the others keep a NULL key and are listed here
   * to merge (see the re-point primitive).
   */
  duplicates: Array<{ key: string; keptId: string; duplicateIds: string[] }>
}
