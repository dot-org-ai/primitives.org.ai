/**
 * RDBProviderAdapter Compliance Tests
 *
 * Verifies that RDBProviderAdapter correctly adapts an RDB instance
 * to the DBProvider interface.
 *
 * Runs over InMemoryRDB, not the real RDB class.
 *
 * @packageDocumentation
 */

import { createProviderComplianceSuite } from '../provider-compliance-suite.js'
import { RDBProviderAdapter } from '../../src/rdb-provider-adapter.js'
import { InMemoryRDB } from '../utils/in-memory-rdb.js'

// Store the mock RDB instance for cleanup
let mockRdb: InMemoryRDB | null = null

createProviderComplianceSuite('RDBProviderAdapter', {
  factory: () => {
    mockRdb = new InMemoryRDB()
    return new RDBProviderAdapter(mockRdb)
  },
  cleanup: () => {
    if (mockRdb) {
      mockRdb.clear()
      mockRdb = null
    }
  },
  capabilities: {
    // RDB adapter only implements core DBProvider, not extended features
    extended: false,
    transactions: false,
    semanticSearch: false,
    events: false,
    actions: false,
    artifacts: false,
  },
})
