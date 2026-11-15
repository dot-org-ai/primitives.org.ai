import { defineConfig } from 'vitest/config'
import { config } from 'dotenv'
import { resolve } from 'path'
import { existsSync } from 'fs'

/**
 * Online tests: real, possibly paid, model calls. Run with `pnpm test:online`,
 * which sets the opt-in flag; this config refuses to load without it.
 *
 * Runs every test file, including the key-gated blocks inside otherwise
 * offline files, test/e2e-*.test.ts and test/evals/**. Keys come from the
 * shell, or from a .env file named by AI_FUNCTIONS_ENV_FILE (nothing is
 * searched for in parent directories).
 */
if (process.env['AI_FUNCTIONS_ONLINE_TESTS'] !== '1') {
  throw new Error(
    'vitest.online.config.ts makes real model calls; set AI_FUNCTIONS_ONLINE_TESTS=1 (pnpm test:online) to run it'
  )
}
const envFile = process.env['AI_FUNCTIONS_ENV_FILE']
if (envFile && existsSync(resolve(envFile))) config({ path: resolve(envFile) })

export default defineConfig({
  test: {
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,
    globals: false,
    environment: 'node',
    include: ['test/**/*.test.ts'],
    exclude: ['test/rpc/workers/**', 'test/rpc/bun/**', 'node_modules/**'],
    testTimeout: 60000,
    hookTimeout: 30000,
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
  },
})
