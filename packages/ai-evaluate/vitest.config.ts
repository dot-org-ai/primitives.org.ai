import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { prepareModelEnvironment } from '../ai-functions/test/support/model-environment.js'

prepareModelEnvironment([])

const source = (file: string) => fileURLToPath(new URL(`./src/${file}`, import.meta.url))
const test = (file: string) => fileURLToPath(new URL(`./test/${file}`, import.meta.url))

/**
 * Node-pool vitest config. Tests under `test/workers/**` run inside workerd
 * via `vitest.workers.config.ts` and are excluded here. So are the tests in
 * `test/live`, which need the internet (`vitest.live.config.ts`).
 */
export default defineConfig({
  resolve: {
    // The example imports this package by name
    alias: [
      { find: /^ai-evaluate$/, replacement: source('index.ts') },
      { find: /^ai-evaluate\/worker$/, replacement: source('worker.ts') },
      // The same Miniflare, without a way to other machines
      { find: /^miniflare$/, replacement: test('support/offline-miniflare.ts') },
    ],
  },
  test: {
    // CRITICAL: Limit concurrency to prevent resource exhaustion
    maxConcurrency: 1,
    maxWorkers: 1,
    fileParallelism: false,

    globals: false,
    environment: 'node',
    include: ['test/**/*.test.ts'],
    exclude: ['test/workers/**', 'test/live/**', '**/node_modules/**'],
    setupFiles: ['./test/support/offline.ts'],
    testTimeout: 30000, // Allow time for Miniflare startup
    // `@cloudflare/codemode` imports `cloudflare:workers` at load; run it
    // through Vite so test/codemode.test.ts can mock that module for Node.
    server: { deps: { inline: ['@cloudflare/codemode'] } },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/types.ts', '**/*.test.ts', '**/__tests__/**'],
      thresholds: {
        statements: 65,
        branches: 60,
        functions: 60,
        lines: 65,
      },
    },
  },
})
