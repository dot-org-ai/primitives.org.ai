import { expect } from 'vitest'
import type { DBProvider } from '../src/schema/provider.js'

/** Values in the order that every provider sorts them */
const plain = [-1.5, 0, 2, 10, null, undefined]
const mixed = [
  ...[-1.5, false, true, 2, 10],
  ...['', '10', '9', 'B', [1, 2], 'a', 'b', '\u00c9', '\uff5e', '\u{1F600}'],
  ...[null, undefined],
]

/** What list() of every provider must do with `orderBy` */
export async function sortsRecords(
  provider: Pick<DBProvider, 'create' | 'list'>,
  { mixesTypes = true } = {}
) {
  for (const [type, values] of Object.entries({
    Plain: plain,
    ...(mixesTypes && { Mixed: mixed }),
  })) {
    const ids = values.map((_, i) => `${type}-${String(i).padStart(2, '0')}`)
    // Backwards, except for null and missing, which are equal and so stay in order of age
    const last = ids.length - 1
    for (const i of [last - 1, last, ...[...ids.keys()].slice(0, -2).reverse()]) {
      await provider.create(type, ids[i], values[i] === undefined ? {} : { value: values[i] })
      // So that no two are created in the same millisecond
      await new Promise((resolve) => setTimeout(resolve, 3))
    }
    const list = async (options: object) =>
      (await provider.list(type, { orderBy: 'value', ...options })).map((row) => row['$id'])
    const [none, missing] = ids.slice(-2)
    const descending = [none, missing, ...ids.slice(0, -2).reverse()]
    expect(await list({})).toEqual(ids)
    expect(await list({ order: 'asc' })).toEqual(ids)
    expect(await list({ order: 'desc' })).toEqual(descending)
    expect(await list({ order: 'desc', offset: 1, limit: 3 })).toEqual(descending.slice(1, 4))
  }
}
