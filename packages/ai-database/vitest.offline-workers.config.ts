import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config'

// The two suites reuse named Durable Object IDs. Run them in different
// workerd processes so Vite reloading a module cannot invalidate a live stub.
const suite = process.env['AI_DATABASE_WORKER_SUITE'] ?? 'worker'
if (suite !== 'worker' && suite !== 'core') {
  throw new Error('AI_DATABASE_WORKER_SUITE must be core or worker')
}

export default defineWorkersConfig({
  test: {
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,
    include: [suite === 'core' ? 'test/core-schema.test.ts' : 'test/worker/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 30_000,
    poolOptions: {
      workers: {
        main: './src/worker.ts',
        // Keep the SQLite settings used by vitest.workers.config.ts.
        isolatedStorage: false,
        singleWorker: true,
        experimental_remoteBindings: false,
        // Loading wrangler.jsonc would bind Workers AI. Omit it entirely
        // and exercise DatabaseDO's deterministic embedding fallback.
        miniflare: {
          compatibilityDate: '2025-01-20',
          compatibilityFlags: ['nodejs_compat_v2'],
          durableObjects: { DATABASE: { className: 'DatabaseDO', useSQLite: true } },
          outboundService: async () => {
            throw new Error('Outbound Worker fetch is disabled in the offline suite')
          },
        },
      },
    },
  },
})
