/**
 * RDBProviderAdapter Compliance Tests
 *
 * Runs over the in-memory RDB. See rdb-backends.ts.
 *
 * @packageDocumentation
 */

import { createProviderComplianceSuite } from '../provider-compliance-suite.js'
import { RDBProviderAdapter } from '../../src/rdb-provider-adapter.js'
import { rdbBackends } from '../utils/rdb-backends.js'

for (const { name, create } of rdbBackends.slice(0, 1)) {
  createProviderComplianceSuite(`RDBProviderAdapter (${name})`, {
    factory: () => new RDBProviderAdapter(create()),
    // RDB has none of the optional features
    capabilities: {},
  })
}
