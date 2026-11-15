import { defineConfig } from 'vitest/config'

/**
 * The offline suite: Node, no key, no network (test/setup/offline.ts removes
 * credential env vars and makes fetch throw). Nothing here loads a .env file.
 *
 * Online-only tests run under vitest.online.config.ts (`pnpm test:online`):
 *   - test/integration.test.ts: real gateway / provider / Cloudflare calls
 *   - test/worker.test.ts: needs the workerd pool and the Workers AI binding
 *     (its last block makes a real AI Gateway call)
 */
export default defineConfig({
  test: {
    // CRITICAL: Limit concurrency to prevent resource exhaustion
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,

    environment: 'node',
    setupFiles: ['./test/setup/offline.ts'],
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    exclude: ['node_modules/**', 'dist/**', 'test/integration.test.ts', 'test/worker.test.ts'],
    testTimeout: 30000,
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
