import { defineConfig } from 'vitest/config'
import { prepareModelEnvironment } from '../ai-functions/test/support/model-environment.js'

prepareModelEnvironment([])

export default defineConfig({
  test: {
    testTimeout: 60_000,
    setupFiles: ['./test/support/offline.ts'],
    include: ['test/noun.test.ts', 'test/pipelining.test.ts', 'test/rpc-promise.test.ts'],
  },
})
