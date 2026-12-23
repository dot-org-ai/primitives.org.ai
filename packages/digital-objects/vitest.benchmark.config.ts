import { defineConfig } from 'vitest/config'
import { prepareModelEnvironment } from '../ai-functions/test/support/model-environment.js'

prepareModelEnvironment([])

// In Node, because the clock of the Workers runtime stands still while code runs
export default defineConfig({
  test: {
    testTimeout: 60_000,
    setupFiles: ['./test/support/offline.ts'],
    include: ['test/benchmark.test.ts', 'test/long-definitions.test.ts'],
  },
})
