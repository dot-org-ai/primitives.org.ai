import { describe, it } from 'vitest'
import { createMemoryProvider } from '../src/index.js'
import { createRDBAdapter } from '../src/rdb-provider-adapter.js'
import { storesCopiesOfRecords } from './record-copies.js'
import { rdbBackends } from './utils/rdb-backends.js'

it('MemoryProvider stores copies of records', () => storesCopiesOfRecords(createMemoryProvider()))

describe.each(rdbBackends)('RDB ($name)', ({ create }) => {
  it('stores copies of records', () => storesCopiesOfRecords(createRDBAdapter(create())))
})
