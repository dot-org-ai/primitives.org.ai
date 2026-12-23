import { it } from 'vitest'
import { createDigitalObjectsProvider, createMemoryProvider } from '../src/index.js'
import { createRDBAdapter } from '../src/rdb-provider-adapter.js'
import { sortsRecords } from './sort-order.js'
import { InMemoryRDB } from './utils/in-memory-rdb.js'

it('MemoryProvider sorts as every provider does', () => sortsRecords(createMemoryProvider()))

it('the RDB adapter sorts as every provider does', () =>
  sortsRecords(createRDBAdapter(new InMemoryRDB())))

// The adapter of digital-objects has no fixed order for a field that mixes types
it('the digital-objects provider sorts numbers and missing values as every provider does', () =>
  sortsRecords(createDigitalObjectsProvider(), { mixesTypes: false }))
