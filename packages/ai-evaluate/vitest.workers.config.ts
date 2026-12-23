/**
 * Workers-pool vitest config: runs `test/workers/**` inside workerd via
 * `@cloudflare/vitest-pool-workers`, with a real `worker_loaders` binding
 * (`env.loader`) declared in `test/workers/wrangler.test.jsonc`.
 *
 * `@cloudflare/vitest-pool-workers` >= 0.15 targets Vitest 4 and replaces
 * `defineWorkersConfig` / `test.poolOptions.workers` with the `cloudflareTest`
 * Vite plugin; the pool options are the plugin's argument.
 *
 * The Node pool (`vitest.config.ts`) excludes this directory.
 */
import { cloudflareTest } from '@cloudflare/vitest-pool-workers'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { OFFLINE_WORKER, OFFLINE_WORKER_SOURCE } from './test/support/offline-worker.js'
import { prepareModelEnvironment } from '../ai-functions/test/support/model-environment.js'

prepareModelEnvironment([])

const source = (file: string) => fileURLToPath(new URL(`./src/${file}`, import.meta.url))

// The workerd that ai-evaluate/node uses, not the older one of the pool: 1.20260815.1 crashes when a
// sandbox calls connect() and the outbound service is a Worker. Remove this when the pool has a
// newer one. Miniflare reads the variable when it starts.
const miniflare = createRequire(import.meta.url).resolve('miniflare')
const workerd = createRequire(miniflare)('workerd') as { default: string }
process.env['MINIFLARE_WORKERD_PATH'] ??= workerd.default

/** Wrangler config for the workers pool, relative to this file */
export const WRANGLER_TEST_CONFIG_PATH = './test/workers/wrangler.test.jsonc'

/** Test files that run inside workerd */
export const WORKERS_TEST_INCLUDE = ['test/workers/**/*.test.ts']

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: WRANGLER_TEST_CONFIG_PATH },
      // Offline: what goes to another machine ends in this worker (see test/workers/setup.ts)
      miniflare: {
        outboundService: OFFLINE_WORKER,
        workers: [
          {
            name: OFFLINE_WORKER,
            modules: true,
            script: OFFLINE_WORKER_SOURCE,
            compatibilityDate: '2026-01-01',
          },
        ],
      },
    }),
  ],
  resolve: {
    // The example imports this package by name
    alias: [
      { find: /^ai-evaluate$/, replacement: source('index.ts') },
      { find: /^ai-evaluate\/worker$/, replacement: source('worker.ts') },
    ],
  },
  test: {
    // CRITICAL: Limit concurrency to prevent resource exhaustion (one workerd)
    maxConcurrency: 1,
    maxWorkers: 1,
    fileParallelism: false,

    globals: false,
    include: WORKERS_TEST_INCLUDE,
    testTimeout: 30000, // Loader isolates start on first use
    // Expected host-side rejections of the outbound gateway (see the file)
    setupFiles: ['./test/workers/setup.ts'],
  },
})
