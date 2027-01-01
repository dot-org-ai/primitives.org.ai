/** The order that `orderBy` gives, on every provider. ai-database has the same. */
import { expect, it } from 'vitest'
import type { DigitalObjectsProvider, ListOptions } from '../src/types.js'

/** In order. The last three are equal, so they stay in the order of creation. */
const VALUES = [
  ...[-1.5, false, true, 2, 10],
  ...['', '10', '9', 'B', [1, 2], 'a', 'b', { a: 1 }, '\u00c9', '\uff5e', '\u{1F600}'],
  ...[null, undefined, Infinity],
]

export function sortsRecords(
  run: (work: (provider: DigitalObjectsProvider) => Promise<void>) => Promise<void>
) {
  it('sorts numbers, then text by code point, then what is missing', () =>
    run(async (provider) => {
      const noun = `Mixed${crypto.randomUUID().slice(0, 8)}`
      const ids = VALUES.map((_, i) => `${noun}-${i}`)
      const [sorted, equal] = [ids.slice(0, -3), ids.slice(-3)]
      const create = (id: string) => {
        const value = VALUES[ids.indexOf(id)]
        return provider.create(noun, value === undefined ? {} : { value }, id)
      }
      for (const id of [...equal, ...[...sorted].reverse()]) await create(id)
      const descending = [...equal, ...[...sorted].reverse()]
      for (const read of [
        (options: ListOptions) => provider.list(noun, options),
        (options: ListOptions) => provider.search('', { noun, ...options }),
      ]) {
        const order = async (options: ListOptions) =>
          (await read({ orderBy: 'value', ...options })).map(({ id }) => id)
        expect(await order({})).toEqual(ids)
        expect(await order({ order: 'asc' })).toEqual(ids)
        expect(await order({ order: 'desc' })).toEqual(descending)
        expect(await order({ order: 'desc', offset: 2, limit: 3 })).toEqual(descending.slice(2, 5))
      }
    }))
}
