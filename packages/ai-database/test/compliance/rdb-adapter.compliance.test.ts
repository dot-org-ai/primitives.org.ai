/**
 * RDBProviderAdapter Compliance Tests
 *
 * Runs over the in-memory RDB, and over the real class when its repository is available. See
 * rdb-backends.ts.
 *
 * @packageDocumentation
 */

import { createProviderComplianceSuite } from '../provider-compliance-suite.js'
import { RDBProviderAdapter } from '../../src/rdb-provider-adapter.js'
import { rdbBackends } from '../utils/rdb-backends.js'

for (const { name, create } of rdbBackends) {
  createProviderComplianceSuite(`RDBProviderAdapter (${name})`, {
    factory: () => new RDBProviderAdapter(create()),
    // RDB has none of the optional features
    capabilities: {},
    // delete() is the only way to remove a record, and takes its relations with it
    undo: { removesChosenIds: false },
  })
}
