import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config'

/**
 * Online-only tests: they make real, possibly paid, calls with whatever keys
 * the environment holds. Run with `pnpm test:online`, which sets the opt-in
 * flag; this config refuses to load without it. It loads no .env file: export
 * the keys you mean to spend in the shell.
 */
if (process.env['AI_PROVIDERS_ONLINE_TESTS'] !== '1') {
  throw new Error(
    'vitest.online.config.ts makes real provider calls; set AI_PROVIDERS_ONLINE_TESTS=1 (pnpm test:online) to run it'
  )
}

export default defineWorkersConfig({
  test: {
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,

    poolOptions: {
      workers: {
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          compatibilityDate: '2025-01-20',
          compatibilityFlags: ['nodejs_compat_v2'],
        },
      },
    },

    include: ['test/integration.test.ts', 'test/worker.test.ts'],
    testTimeout: 60000, // AI calls can take time
    hookTimeout: 30000,
  },
})
