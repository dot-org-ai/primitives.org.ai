import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config'
import { prepareModelEnvironment } from '../ai-functions/test/support/model-environment.js'

prepareModelEnvironment([])

export default defineWorkersConfig({
  test: {
    // Enough on a very busy machine. A test that reaches it goes on, see test/own-scope.ts.
    testTimeout: 180_000,
    poolOptions: {
      workers: {
        // Isolate by fresh physical IDs. Popping a SQLite storage stack with
        // pending alarms leaves live WAL/SHM handles in this Miniflare build.
        isolatedStorage: false,
        main: './test/owner.fixture.ts',
        miniflare: {
          compatibilityDate: '2025-09-01',
          compatibilityFlags: ['nodejs_compat'],
          r2Buckets: ['BACKUPS'],
          durableObjects: {
            WRITERS: { className: 'TestOwner', useSQLite: true },
            DIRECTORY: { className: 'Directory', useSQLite: true },
            EFFECTS: { className: 'EffectWriter', useSQLite: true },
            PROVIDERS: { className: 'Provider', useSQLite: true },
            NOTES: { className: 'NoteObject', useSQLite: true },
            NS: { className: 'NS', useSQLite: true },
          },
        },
      },
    },
    setupFiles: ['./test/support/offline.ts'],
    include: [
      'test/owner.integration.ts',
      'test/binding.integration.ts',
      'test/effects.integration.ts',
      'test/namespace.integration.ts',
      'test/batch.integration.ts',
      'test/replacing.integration.ts',
      'test/exporting.integration.ts',
      'test/wal.integration.ts',
      'test/unrelating.integration.ts',
      'test/verbs.integration.ts',
      'test/sorting.integration.ts',
      'test/selecting.integration.ts',
      'test/removing.integration.ts',
      'test/searching.integration.ts',
      'test/limits.integration.ts',
      'test/deep.integration.ts',
      'test/naming-errors.test.ts',
    ],
  },
})
