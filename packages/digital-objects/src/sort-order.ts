/** The order of `orderBy` for a provider that sorts in JavaScript. It is that of NS and ai-database. */

/** The value as SQLite reads it from JSON: true and false are 1 and 0, and a list is its JSON text */
function sortKey(value: unknown): number | bigint | string | null {
  if (typeof value === 'boolean') return Number(value)
  // JSON has no NaN and no Infinity
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' || typeof value === 'bigint') return value
  if (value instanceof Date) return value.toJSON()
  if (value === null) return null
  try {
    return JSON.stringify(value) ?? null
  } catch (error) {
    if (!(error instanceof TypeError)) throw error
    // JSON has no BigInt either, but a provider in memory can hold a list with one. Only then use a
    // function, which leaves room for fewer nested levels.
    return JSON.stringify(value, (_, v: unknown) => (typeof v === 'bigint' ? Number(v) : v)) ?? null
  }
}

/** Compares by code point. `<` compares UTF-16 units, which puts U+1F600 before U+FF5E. */
function compareText(left: string, right: string): number {
  const length = Math.min(left.length, right.length)
  for (let i = 0; i < length; i++) {
    const [x, y] = [left.charCodeAt(i), right.charCodeAt(i)]
    if (x === y) continue
    // A surrogate is half of a code point above all others
    const above = (unit: number) => (unit >= 0xd800 && unit <= 0xdfff ? unit + 0x10000 : unit)
    return above(x) - above(y)
  }
  return left.length - right.length
}

const rank = (key: number | bigint | string | null) =>
  key === null ? 2 : typeof key === 'string' ? 1 : 0

/**
 * Returns them sorted by a field of their data: numbers by value, then text by code point, then
 * those whose field is missing or null. Descending is the reverse. Equal ones keep their order.
 */
export function sortByField<T extends { data?: unknown }>(
  records: T[],
  field: string,
  order: 'asc' | 'desc' | undefined
): T[] {
  const direction = order === 'desc' ? -1 : 1
  return records
    .map((record) => ({
      record,
      key: sortKey((record.data as Record<string, unknown> | null | undefined)?.[field]),
    }))
    .sort(({ key: a }, { key: b }) => {
      if (rank(a) !== rank(b)) return direction * (rank(a) - rank(b))
      if (typeof a === 'string' && typeof b === 'string') return direction * compareText(a, b)
      if (a === null || b === null) return 0
      return a < b ? -direction : a > b ? direction : 0
    })
    .map(({ record }) => record)
}
