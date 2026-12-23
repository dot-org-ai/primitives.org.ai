/** `test:live`: the few tests that ask the real npm registry and esm.sh. CI does not run them. */
import { cloudflareTest } from '@cloudflare/vitest-pool-workers'
import { defineConfig } from 'vitest/config'
import { WRANGLER_TEST_CONFIG_PATH } from './vitest.workers.config.js'

export default defineConfig({
  plugins: [cloudflareTest({ wrangler: { configPath: WRANGLER_TEST_CONFIG_PATH } })],
  test: {
    maxWorkers: 1,
    include: ['test/live/**/*.test.ts'],
    testTimeout: 60000,
  },
})
