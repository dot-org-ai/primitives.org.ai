import { defineConfig } from 'vitest/config'
import { resolve } from 'path'
import {
  liveTestsRequested,
  prepareModelEnvironment,
} from '../ai-functions/test/support/model-environment.js'

// Offline unless AI_LIVE_TESTS=true. A live run also reads the root .env.
prepareModelEnvironment([resolve(__dirname, '../../.env')])

// Tests choose their own provider: never open a database configured for this machine.
delete process.env['DATABASE_URL']

export default defineConfig({
  test: {
    // CRITICAL: Limit concurrency to prevent resource exhaustion
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,

    globals: true,
    environment: 'node',
    include: ['test/**/*.test.ts'],
    setupFiles: [...(liveTestsRequested() ? [] : ['./test/support/offline.ts']), './test/setup.ts'],
    // These import 'cloudflare:test' and need workerd, so `pnpm test:workers` runs them with
    // vitest.workers.config.ts.
    exclude: ['node_modules/**', 'dist/**', 'test/worker/**'],
    testTimeout: 30000,
    hookTimeout: 15000,
    // Run tests sequentially for database operations
    pool: 'forks',
    poolOptions: {
      forks: {
        singleFork: true,
      },
    },
    // Coverage configuration - targeting 85% line coverage
    // Current coverage: ~59% lines, ~85% branches, ~81% functions
    // See: https://vitest.dev/config/#coverage
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html', 'lcov'],
      reportsDirectory: './coverage',
      include: ['src/**/*.ts'],
      exclude: [
        '**/*.test.ts',
        '**/__tests__/**',
        '**/node_modules/**',
        'src/**/*.d.ts',
        'src/tests.ts', // Test utilities export, not production code
      ],
      // Thresholds set to current passing levels with goal of 85% lines
      // Incrementally increase as coverage improves
      thresholds: {
        statements: 58,
        branches: 84,
        functions: 80,
        lines: 58,
      },
      // Clean coverage directory before running
      clean: true,
      // Show all files including uncovered
      all: true,
    },
  },
})
