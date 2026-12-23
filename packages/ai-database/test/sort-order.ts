import { expect } from 'vitest'
import type { DBProvider } from '../src/schema/provider.js'

/**
 * Values in the order that every provider sorts them, and then those that count as missing. JSON has
 * no Infinity and no NaN, so a database stores them as null.
 */
const plain = { sorted: [-1.5, 0, 2, 10], missing: [null, undefined] }
const mixed = {
  sorted: [
    ...[-1.5, false, true, 2, 10],
    ...['', '10', '9', 'B', [1, 2], 'a', 'b', { a: 1 }, '\u00c9', '\uff5e', '\u{1F600}'],
  ],
  missing: [null, Infinity, undefined, -Infinity, NaN],
}

/** What list() of every provider must do with `orderBy` */
export async function sortsRecords(
  provider: Pick<DBProvider, 'create' | 'list'>,
  { mixesTypes = true, acceptsInfinity = true } = {}
) {
  for (const [type, { sorted, missing: all }] of Object.entries({
    Plain: plain,
    ...(mixesTypes && { Mixed: mixed }),
  })) {
    const missing = all.filter((value) => acceptsInfinity || typeof value !== 'number')
    const values = [...sorted, ...missing]
    const ids = values.map((_, i) => `${type}-${String(i).padStart(2, '0')}`)
    // Backwards, except for the missing ones, which are equal and so stay in order of age
    const indexes = [...ids.keys()]
    for (const i of [
      ...indexes.slice(sorted.length),
      ...indexes.slice(0, sorted.length).reverse(),
    ]) {
      await provider.create(type, ids[i], values[i] === undefined ? {} : { value: values[i] })
      // So that no two are created in the same millisecond
      await new Promise((resolve) => setTimeout(resolve, 3))
    }
    const list = async (options: object) =>
      (await provider.list(type, { orderBy: 'value', ...options })).map((row) => row['$id'])
    const descending = [...ids.slice(sorted.length), ...ids.slice(0, sorted.length).reverse()]
    expect(await list({})).toEqual(ids)
    expect(await list({ order: 'asc' })).toEqual(ids)
    expect(await list({ order: 'desc' })).toEqual(descending)
    expect(await list({ order: 'desc', offset: 1, limit: 3 })).toEqual(descending.slice(1, 4))
  }
}
