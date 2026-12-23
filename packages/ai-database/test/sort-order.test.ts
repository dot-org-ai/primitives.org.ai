import { expect, it } from 'vitest'
import { createDigitalObjectsProvider, createMemoryProvider } from '../src/index.js'
import { createRDBAdapter } from '../src/rdb-provider-adapter.js'
import { sortsRecords } from './sort-order.js'
import { InMemoryRDB } from './utils/in-memory-rdb.js'

it('MemoryProvider sorts as every provider does', () => sortsRecords(createMemoryProvider()))

it('MemoryProvider sorts a list that holds a BigInt, which JSON has not', async () => {
  const provider = createMemoryProvider()
  const values = [[3n], { n: 2n }, [1n], 4n, [2]]
  for (const [i, value] of values.entries()) await provider.create('Row', `r${i}`, { value })
  const rows = await provider.list('Row', { orderBy: 'value' })
  expect(rows.map((row) => row['value'])).toEqual([4n, [1n], [2], [3n], { n: 2n }])
})

it('the RDB adapter sorts as every provider does', () =>
  sortsRecords(createRDBAdapter(new InMemoryRDB())))

it('the digital-objects provider sorts as every provider does', () =>
  sortsRecords(createDigitalObjectsProvider()))
