import { defineConfig } from 'vitest/config'
import { prepareModelEnvironment } from '../ai-functions/test/support/model-environment.js'

prepareModelEnvironment([])

// The other tests run in workerd, which cannot start a bundler
export default defineConfig({
  test: {
    setupFiles: ['./test/support/offline.ts'],
    include: ['test/bundle/*.test.ts'],
    testTimeout: 60_000,
  },
})
