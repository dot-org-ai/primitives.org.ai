import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config'
import { endWorkerdOnExit } from '../config/testing/end-workerd.js'
import { prepareModelEnvironment } from '../ai-functions/test/support/model-environment.js'

prepareModelEnvironment([])

endWorkerdOnExit()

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
            AGENT_STATE: { className: 'AgentStateDO', useSQLite: true },
          },
          // The one scope that AgentService.open() serves
          bindings: {
            AGENT_SCOPE: {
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

    setupFiles: ['./test/support/offline.ts'],
    include: ['test/**/*.test.ts'],
    // These need a bundler, see vitest.bundle.config.ts
    exclude: ['**/node_modules/**', 'test/bundle/**'],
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
