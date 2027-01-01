import { defineConfig } from 'vitest/config'
import { prepareModelEnvironment } from '../ai-functions/test/support/model-environment.js'

prepareModelEnvironment([])

export default defineConfig({
  test: {
    // CRITICAL: Limit concurrency to prevent resource exhaustion
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,

    globals: false,
    environment: 'node',
    setupFiles: ['./test/support/offline.ts'],
    include: ['test/**/*.test.ts'],
    exclude: ['node_modules/**', 'dist/**'],
    testTimeout: 30000,
    hookTimeout: 15000,

    // Run tests sequentially with better memory isolation
    pool: 'forks',
    poolOptions: {
      forks: {
        singleFork: true,
      },
    },

    // Server deps configuration for node compatibility
    server: {
      deps: {
        inline: [/@org\.ai\/types/, /zod/],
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
  // Mock cloudflare:workers since it's a worker-specific import
  resolve: {
    alias: {
      'cloudflare:workers': new URL('../config/mocks/cloudflare-workers.ts', import.meta.url)
        .pathname,
    },
  },
})
