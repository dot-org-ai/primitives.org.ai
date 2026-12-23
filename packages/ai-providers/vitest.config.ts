import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config'
import { resolve } from 'path'
import {
  liveEnvironment,
  liveSkipReason,
  liveTestsRequested,
  prepareModelEnvironment,
} from '../ai-functions/test/support/model-environment.js'

// Offline unless AI_LIVE_TESTS=true. A live run also reads the root .env.
prepareModelEnvironment([resolve(__dirname, '../../.env')])

const live = liveTestsRequested()
const skipReason = liveSkipReason('CLOUDFLARE_ACCOUNT_ID+CLOUDFLARE_API_TOKEN')
// The reporters do not print the names of skipped suites
if (skipReason) console.log(`Skipping the live tests of ai-providers: ${skipReason}`)

export default defineWorkersConfig({
  plugins: [
    {
      // For Workers targets Vite replaces `process.env` with a separate empty object
      // in each module, so a variable that a test sets never reaches the source.
      // Workers with nodejs_compat_v2 have a real `process.env`: keep it. This is a
      // plugin because Vitest removes the key from the config's own `define`.
      name: 'keep-process-env',
      config: () => ({ define: { 'process.env': 'process.env' } }),
    },
  ],

  test: {
    // CRITICAL: Limit concurrency to prevent resource exhaustion
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,

    poolOptions: {
      workers: {
        // Not wrangler.jsonc: that binds the hosted Workers AI and loads .dev.vars
        main: './src/worker.ts',
        miniflare: {
          compatibilityDate: '2025-01-20',
          compatibilityFlags: ['nodejs_compat_v2'],
          bindings: {
            LIVE_MODEL_ENVIRONMENT: liveEnvironment(
              'CLOUDFLARE_ACCOUNT_ID',
              'CLOUDFLARE_API_TOKEN'
            ),
          },
        },
      },
    },

    setupFiles: live ? [] : ['./test/support/offline.ts'],
    include: ['test/**/*.test.ts'],
    testTimeout: 60000, // AI calls can take time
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
