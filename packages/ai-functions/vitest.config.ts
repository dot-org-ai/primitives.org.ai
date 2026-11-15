import { defineConfig } from 'vitest/config'

/**
 * The offline suite: no key, no network. test/setup/offline.ts removes every
 * credential env var and makes fetch throw. Nothing here loads a .env file
 * (this config used to load one from up to three directories above, which in
 * apis.directory reached a real key).
 *
 * Tests gated on a key (describe.skipIf(!process.env.X)) skip here. They,
 * test/e2e-*.test.ts and test/evals/** run under vitest.online.config.ts
 * (pnpm test:online), which needs an explicit opt-in.
 */
export default defineConfig({
  test: {
    // CRITICAL: Limit concurrency to prevent resource exhaustion
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,

    globals: false,
    environment: 'node',
    include: ['test/**/*.test.ts'],
    setupFiles: ['./test/setup/offline.ts'],
    // Exclude runtime-specific tests (use separate configs)
    exclude: [
      'test/rpc/workers/**',
      'test/rpc/bun/**',
      // online-only: real model calls
      'test/e2e-*',
      'test/evals/**',
      'node_modules/**',
    ],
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
