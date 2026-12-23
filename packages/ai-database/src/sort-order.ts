/** The order of `orderBy` for the providers that sort in JavaScript. It is that of DatabaseDO. */

type Entity = Record<string, unknown>

/** The value as SQLite reads it from JSON: true and false are 1 and 0, and a list is its JSON text */
function sortKey(value: unknown): number | bigint | string | null {
  if (typeof value === 'boolean') return Number(value)
  // JSON has no NaN and no Infinity
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' || typeof value === 'bigint') return value
  if (value instanceof Date) return value.toJSON()
  if (value === null) return null
  // JSON has no BigInt either, but a provider in memory can hold a list with one
  return JSON.stringify(value, (_, v: unknown) => (typeof v === 'bigint' ? Number(v) : v)) ?? null
}

/** Compares by code point. `<` compares UTF-16 units, which puts U+1F600 before U+FF5E. */
function compareText(left: string, right: string): number {
  const length = Math.min(left.length, right.length)
  for (let i = 0; i < length; i++) {
    const [x, y] = [left.charCodeAt(i), right.charCodeAt(i)]
    if (x === y) continue
    // A surrogate is half of a code point above all others
    const [high, low] = [x, y].map((unit) =>
      unit >= 0xd800 && unit <= 0xdfff ? unit + 0x10000 : unit
    )
    return high! - low!
  }
  return left.length - right.length
}

/**
 * Returns them sorted: numbers by value, then text by code point, then records whose field is
 * missing or null. Descending is the reverse. Records that are equal keep their order.
 */
export function sortByField<T extends Entity>(
  entities: T[],
  field: string,
  order: 'asc' | 'desc' | undefined
): T[] {
  const direction = order === 'desc' ? -1 : 1
  const rank = (key: unknown) => (key === null ? 2 : typeof key === 'string' ? 1 : 0)
  return entities
    .map((entity) => ({ entity, key: sortKey(entity[field]) }))
    .sort(({ key: a }, { key: b }) => {
      if (rank(a) !== rank(b)) return direction * (rank(a) - rank(b))
      if (typeof a === 'string' && typeof b === 'string') return direction * compareText(a, b)
      if (a === null || b === null) return 0
      return a < b ? -direction : a > b ? direction : 0
    })
    .map(({ entity }) => entity)
}
