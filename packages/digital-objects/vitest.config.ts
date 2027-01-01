import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config'
import { configDefaults } from 'vitest/config'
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
        main: './src/worker.ts',
        miniflare: {
          compatibilityDate: '2025-01-20',
          compatibilityFlags: ['nodejs_compat_v2'],
          bindings: { NS_NAMESPACE: 'bound' },
        },
      },
    },
    setupFiles: ['./test/support/offline.ts'],
    include: ['test/**/*.test.ts'],
    // Needs a real clock: see vitest.benchmark.config.ts
    exclude: [...configDefaults.exclude, 'test/benchmark.test.ts', 'test/long-definitions.test.ts'],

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
