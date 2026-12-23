import { defineConfig } from 'vitest/config'
import { resolve } from 'path'
import { liveTestsRequested, prepareModelEnvironment } from './test/support/model-environment.js'

// Offline unless AI_LIVE_TESTS=true. A live run also reads .env from parent directories, which
// supports primitives being used as a submodule.
prepareModelEnvironment(
  ['.env', '../.env', '../../.env', '../../../.env'].map((path) => resolve(process.cwd(), path))
)

export default defineConfig({
  test: {
    // CRITICAL: Limit concurrency to prevent resource exhaustion
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,

    globals: false,
    environment: 'node',
    setupFiles: liveTestsRequested() ? [] : ['./test/support/offline.ts'],
    include: ['test/**/*.test.ts'],
    // Exclude runtime-specific tests (use separate configs)
    exclude: ['test/rpc/workers/**', 'test/rpc/bun/**', 'node_modules/**'],
    testTimeout: 60000, // AI calls can take time
    hookTimeout: 30000,
    // Run tests sequentially to avoid rate limiting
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
