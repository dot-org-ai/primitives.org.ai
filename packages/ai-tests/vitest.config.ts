import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config'
import { prepareModelEnvironment } from '../ai-functions/test/support/model-environment.js'

prepareModelEnvironment([])

export default defineWorkersConfig({
  test: {
    // CRITICAL: Limit concurrency to prevent resource exhaustion
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,

    setupFiles: ['./test/support/offline.ts'],
    // The first test of a file also starts its Worker: seconds, not milliseconds
    testTimeout: 60000,
    hookTimeout: 30000,

    poolOptions: {
      workers: {
        // Not wrangler.toml: with it, the tests get what is in .dev.vars
        main: './dist/worker.js',
        miniflare: { compatibilityDate: '2024-12-01' },
      },
    },

    // Coverage configuration
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/__tests__/**', '**/node_modules/**'],
      thresholds: {
        statements: 65,
        branches: 60,
        functions: 60,
        lines: 65,
      },
    },
  },
})
