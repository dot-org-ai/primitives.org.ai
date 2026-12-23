import { defineConfig } from 'vitest/config'
import { prepareModelEnvironment } from '../ai-functions/test/support/model-environment.js'

// These tests never call a hosted model, so AI_LIVE_TESTS has no effect here
prepareModelEnvironment([])

export default defineConfig({
  test: {
    // CRITICAL: Limit concurrency to prevent resource exhaustion
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,

    globals: true,
    testTimeout: 60_000,
    environment: 'node',
    setupFiles: ['./test/support/offline.ts'],
    include: ['test/**/*.test.ts'],
    // Exclude worker tests that require cloudflare:test module
    exclude: ['test/worker/**/*.test.ts', '**/node_modules/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.d.ts', '**/*.test.ts', '**/__tests__/**'],
      thresholds: {
        statements: 65,
        branches: 60,
        functions: 60,
        lines: 65,
      },
    },
  },
})
