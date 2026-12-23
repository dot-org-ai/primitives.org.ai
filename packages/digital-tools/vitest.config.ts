import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config'
import { nodeTests } from './vitest.node.config'
import { site } from './test/support/site'
import { prepareModelEnvironment } from '../ai-functions/test/support/model-environment.js'

prepareModelEnvironment([])

export default defineWorkersConfig({
  test: {
    // CRITICAL: Limit concurrency to prevent resource exhaustion
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,
    testTimeout: 60_000,

    poolOptions: {
      workers: {
        // Not wrangler.jsonc: with it, the tests get what is in .dev.vars
        main: './dist/worker.js',
        miniflare: {
          outboundService: site,
          compatibilityDate: '2025-01-20',
          compatibilityFlags: ['nodejs_compat_v2'],
        },
      },
    },

    setupFiles: ['./test/support/offline.ts'],
    include: ['test/**/*.test.ts'],
    // These need a bundler, see vitest.bundle.config.ts
    exclude: ['test/bundle/**', ...nodeTests],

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
