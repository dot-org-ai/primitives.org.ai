import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config'
import { defaultExclude } from 'vitest/config'
import { prepareModelEnvironment } from '../ai-functions/test/support/model-environment.js'

prepareModelEnvironment([])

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
        main: './test/worker/fixtures/workflow-worker.ts',
        // Not wrangler.jsonc: with it, the tests get what is in .dev.vars
        // Disable isolated storage for Workflows tests
        // Workflows require non-isolated mode due to how miniflare handles them
        isolatedStorage: false,
        singleWorker: true,
        miniflare: {
          kvNamespaces: ['CASCADE_FAILURES'],
          workflows: { WORKFLOW: { name: 'test-workflow', className: 'TestWorkflow' } },
          bindings: {
            NS_NAMESPACE: 'artifacts',
            // The one scope that WorkflowService.open() serves
            WORKFLOW_SCOPE: {
              tenant: 'test-tenant',
              env: 'test',
              ns: 'shop',
              branch: 'main',
              variant: 'control',
            },
          },
          durableObjects: {
            NS: { className: 'NS', useSQLite: true },
            WORKFLOW_STATE: { className: 'WorkflowStateDO', useSQLite: true },
          },
          // Binds the fixture to itself so tests can call WorkflowService over real RPC
          serviceBindings: {
            WORKFLOWS: { name: kCurrentWorker, entrypoint: 'WorkflowService' },
            // Two clients of one deployment
            TENANT_A: client('a'),
            TENANT_B: client('b'),
            OBJECTS: { name: kCurrentWorker, entrypoint: 'DigitalObjectsWorker' },
          },
          compatibilityDate: '2025-01-20',
          compatibilityFlags: ['nodejs_compat_v2'],
        },
      },
    },

    setupFiles: ['./test/support/offline.ts'],
    // Only include worker-specific tests
    include: ['test/worker/**/*.test.ts'],
    // These need the STATE_MACHINE_DO binding, which this config
    // does not declare. They run under vitest.sm-workers.config.ts and
    // vitest.sm-kv-workers.config.ts via `test:sm-workers`.
    // Excluding it here keeps `test:workers` green (otherwise its DO namespace is
    // undefined and every case errors with "Cannot read properties of undefined").
    exclude: [
      ...defaultExclude,
      'test/worker/state-machine-durable-object.test.ts',
      'test/worker/key-value-storage.test.ts',
    ],
    testTimeout: 60000,
    hookTimeout: 30000,

    // Coverage configuration
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/node_modules/**'],
      thresholds: {
        statements: 65,
        branches: 60,
        functions: 60,
        lines: 65,
      },
    },
  },
})
