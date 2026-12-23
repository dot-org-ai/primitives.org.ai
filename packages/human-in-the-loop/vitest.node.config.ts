import { defineConfig } from 'vitest/config'
import { prepareModelEnvironment } from '../ai-functions/test/support/model-environment.js'

prepareModelEnvironment([])

/** Tests that need the processor time, which workerd does not tell */
export const nodeTests = ['test/long-context.test.ts']

export default defineConfig({
  test: {
    setupFiles: ['./test/support/offline.ts'],
    include: nodeTests,
    testTimeout: 120_000,
  },
})
