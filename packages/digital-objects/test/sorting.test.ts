import { describe, expect, it } from 'vitest'
import { MemoryProvider } from '../src/memory-provider.js'
import { sortsRecords } from './sorting.suite.js'

describe('the memory provider', () => {
  sortsRecords((work) => work(new MemoryProvider()))

  // The others store JSON, which has no BigInt
  it('sorts a BigInt by its value among the numbers', async () => {
    const provider = new MemoryProvider()
    const large = 2n ** 64n
    const sorted = [-1n, 0, 1.5, 2n, 3, large, large + 1n, '9', [1n], 'a', Infinity]
    for (const value of [...sorted].reverse()) await provider.create('Mixed', { value })
    const read = async (order: 'asc' | 'desc') => {
      const things = await provider.list<{ value: unknown }>('Mixed', { orderBy: 'value', order })
      return things.map(({ data }) => data.value)
    }
    expect(await read('asc')).toEqual(sorted)
    expect(await read('desc')).toEqual([...sorted].reverse())
  })
})
