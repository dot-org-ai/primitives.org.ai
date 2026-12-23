import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config'
import {
  liveTestsRequested,
  prepareModelEnvironment,
} from '../ai-functions/test/support/model-environment.js'
import { endWorkerdOnExit } from '../config/testing/end-workerd.js'

endWorkerdOnExit()
prepareModelEnvironment([])

export default defineWorkersConfig({
  test: {
    // CRITICAL: Limit concurrency to prevent resource exhaustion
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,

    setupFiles: liveTestsRequested() ? [] : ['./test/support/offline.ts'],
    include: ['test/worker/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 30_000,

    poolOptions: {
      workers: {
        // Disable isolated storage for SQLite DO tests
        // SQLite DOs require non-isolated mode due to how miniflare handles SQLite files
        isolatedStorage: false,
        singleWorker: true,
        ...(liveTestsRequested()
          ? // Binds the hosted Workers AI, which needs a Cloudflare login and is billed
            { wrangler: { configPath: './wrangler.jsonc' } }
          : {
              // wrangler.jsonc would bind Workers AI. Without it, DatabaseDO uses its
              // deterministic embeddings.
              main: './test/worker/main.ts',
              experimental_remoteBindings: false,
              miniflare: {
                compatibilityDate: '2025-01-20',
                compatibilityFlags: ['nodejs_compat_v2'],
                bindings: { DATABASE_NAMESPACE: 'bound' },
                durableObjects: {
                  DATABASE: { className: 'DatabaseDO', useSQLite: true },
                  NS: { className: 'NS', useSQLite: true },
                },
                outboundService: async () => {
                  throw new Error('Outbound Worker fetch is disabled in the offline suite')
                },
              },
            }),
      },
    },
  },
})
