import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config'
import { resolve } from 'path'
import {
  liveSkipReason,
  liveTestsRequested,
  prepareModelEnvironment,
} from '../ai-functions/test/support/model-environment.js'
import { FIXTURE_GATEWAY_URL, fixtureGateway } from './test/worker/support/fixture-gateway.js'
import { endWorkerdOnExit } from '../config/testing/end-workerd.js'

endWorkerdOnExit()

// Offline unless AI_LIVE_TESTS=true. A live run also reads the root .env.
prepareModelEnvironment([resolve(__dirname, '../../.env')])

const live = liveTestsRequested()
const skipReason = liveSkipReason('AI_GATEWAY_URL+AI_GATEWAY_TOKEN', 'OPENROUTER_API_KEY')
// The reporters do not print the names of skipped suites
if (skipReason) console.log(`Skipping test/worker/live-model.test.ts: ${skipReason}`)

export default defineWorkersConfig({
  test: {
    // CRITICAL: Limit concurrency to prevent resource exhaustion
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,

    poolOptions: {
      workers: {
        // One file at a time, because all files share the call log of the fixture gateway
        singleWorker: true,
        // Not the package's wrangler.jsonc: that binds the hosted Workers AI and loads .dev.vars
        wrangler: { configPath: './test/worker/wrangler.jsonc' },
        experimental_remoteBindings: false,
        miniflare: {
          bindings: {
            AI_GATEWAY_URL: FIXTURE_GATEWAY_URL,
            AI_GATEWAY_TOKEN: 'fixture',
            // Read by live-model.test.ts only
            LIVE_SKIP_REASON: skipReason || '',
            LIVE_AI_GATEWAY_URL: process.env['AI_GATEWAY_URL'] ?? '',
            LIVE_AI_GATEWAY_TOKEN: process.env['AI_GATEWAY_TOKEN'] ?? '',
            LIVE_OPENROUTER_API_KEY: process.env['OPENROUTER_API_KEY'] ?? '',
          },
          outboundService: async (request: Request) => {
            if (new URL(request.url).origin === FIXTURE_GATEWAY_URL) return fixtureGateway(request)
            if (live) return fetch(request)
            throw new Error('Outbound Worker fetch is disabled in the offline suite')
          },
        },
      },
    },

    // Only include worker-specific tests
    include: ['test/worker/**/*.test.ts'],
    // Setup file to configure AI providers from bindings
    setupFiles: [...(live ? [] : ['./test/support/offline.ts']), './test/worker/setup.ts'],
    testTimeout: 60000,
    hookTimeout: 30000,

    // Coverage configuration
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/__tests__/**', '**/node_modules/**'],
    },
  },
})
