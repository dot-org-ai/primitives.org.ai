import { defineConfig, defaultExclude } from 'vitest/config'
import { prepareModelEnvironment } from '../ai-functions/test/support/model-environment.js'

prepareModelEnvironment([])

export default defineConfig({
  test: {
    // CRITICAL: Limit concurrency to prevent resource exhaustion
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,

    globals: true,
    environment: 'node',
    setupFiles: ['./test/support/offline.ts'],
    include: ['test/**/*.test.ts'],
    // cloudflare:test bindings live in the Workflows and state-machine Workers pools.
    // The RPC and service-core unit tests in test/*.test.ts still run in Node.
    exclude: [...defaultExclude, 'test/worker/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 15000,

    // Run tests sequentially with better memory isolation
    pool: 'forks',
    poolOptions: {
      forks: {
        singleFork: true,
      },
    },

    // Coverage configuration
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/node_modules/**'],
      thresholds: {
        statements: 65,
        branches: 60,
        functions: 60,
        lines: 65,
      },
    },

    // Alias for cloudflare:workers mock (shared across monorepo)
    alias: {
      'cloudflare:workers': new URL('../config/mocks/cloudflare-workers.ts', import.meta.url)
        .pathname,
    },
  },
})
