import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config'
import { configDefaults } from 'vitest/config'
import { nodeTests } from './vitest.node.config'
import { endWorkerdOnExit } from '../config/testing/end-workerd.js'
import { prepareModelEnvironment } from '../ai-functions/test/support/model-environment.js'

prepareModelEnvironment([])

endWorkerdOnExit()

export default defineWorkersConfig({
  test: {
    // CRITICAL: Limit concurrency to prevent resource exhaustion
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,

    poolOptions: {
      workers: {
        main: './src/worker.ts',
        miniflare: {
          compatibilityDate: '2025-01-20',
          compatibilityFlags: ['nodejs_compat_v2'],
          durableObjects: {
            HUMAN_REVIEW_STATE: 'HumanReviewStateDO',
          },
          // The one scope that open() serves
          bindings: {
            HUMAN_REVIEW_SCOPE: {
              tenant: 'test-tenant',
              env: 'test',
              ns: 'shop',
              branch: 'main',
              variant: 'control',
            },
          },
        },
      },
    },

    setupFiles: ['./test/support/offline.ts'],
    include: ['test/**/*.test.ts'],
    exclude: [...configDefaults.exclude, ...nodeTests],
    testTimeout: 60000, // Human review operations can take time
    hookTimeout: 30000,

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
