import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config'
import { configDefaults } from 'vitest/config'
import { resolve } from 'path'
import {
  liveSkipReason,
  liveTestsRequested,
  prepareModelEnvironment,
} from '../ai-functions/test/support/model-environment.js'
import { nodeTests } from './vitest.node.config'

// Offline unless AI_LIVE_TESTS=true. A live run also reads the root .env.
prepareModelEnvironment([resolve(__dirname, '../../.env')])

const live = liveTestsRequested()
const skipReason = liveSkipReason(
  'AI_GATEWAY_URL+AI_GATEWAY_TOKEN',
  'OPENROUTER_API_KEY',
  'IMAGE_GATEWAY_URL+OPENAI_API_KEY'
)
// The reporters do not print the names of skipped suites
if (skipReason) console.log(`Skipping the live tests of digital-workers: ${skipReason}`)

/** What a live run passes to workerd, for test/support/live.ts */
const LIVE_VARIABLES = [
  'AI_LIVE_TESTS',
  'AI_GATEWAY_TOKEN',
  'AI_GATEWAY_URL',
  'IMAGE_GATEWAY_URL',
  'OPENAI_API_KEY',
  'OPENROUTER_API_KEY',
]
const liveEnvironment = Object.fromEntries(
  LIVE_VARIABLES.flatMap((name) => {
    const value = process.env[name]
    return live && value ? [[name, value]] : []
  })
)

// The value of miniflare's kCurrentWorker, which is not a direct dependency
const kCurrentWorker = Symbol.for('miniflare.kCurrentWorker')
const client = (tenant: string) => ({
  name: kCurrentWorker,
  entrypoint: 'TenantHost',
  props: { tenant },
})

export default defineWorkersConfig({
  test: {
    // CRITICAL: Limit concurrency to prevent resource exhaustion
    maxConcurrency: 1,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,

    poolOptions: {
      workers: {
        main: './test/fixtures/host.ts',
        // Not wrangler.jsonc: that binds the hosted Workers AI and loads .dev.vars
        miniflare: {
          compatibilityDate: '2025-01-20',
          compatibilityFlags: ['nodejs_compat_v2'],
          durableObjects: {
            WORKER_STATE: { className: 'WorkerStateDO', useSQLite: true },
          },
          // The one scope that DigitalWorkersService.open() serves
          bindings: {
            LIVE_MODEL_ENVIRONMENT: liveEnvironment,
            WORKER_SCOPE: {
              tenant: 'test-tenant',
              env: 'test',
              ns: 'shop',
              branch: 'main',
              variant: 'control',
            },
          },
          // Two clients of one deployment
          serviceBindings: { TENANT_A: client('a'), TENANT_B: client('b') },
        },
      },
    },

    setupFiles: [live ? './test/support/live.ts' : './test/support/offline.ts'],
    include: ['test/**/*.test.ts'],
    // The bundle tests need a bundler, see vitest.bundle.config.ts
    exclude: [...configDefaults.exclude, ...nodeTests, 'test/bundle/**'],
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
