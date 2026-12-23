import { it } from 'vitest'
import { createDigitalObjectsProvider, createMemoryProvider } from '../src/index.js'
import { createRDBAdapter } from '../src/rdb-provider-adapter.js'
import { linksEqualText } from './exact-references.js'
import { InMemoryRDB } from './utils/in-memory-rdb.js'

it('MemoryProvider links equal text only', () => linksEqualText(createMemoryProvider()))

it('the RDB adapter links equal text only', () =>
  linksEqualText(createRDBAdapter(new InMemoryRDB())))

it('the digital-objects provider links equal text only', () =>
  linksEqualText(createDigitalObjectsProvider()))
