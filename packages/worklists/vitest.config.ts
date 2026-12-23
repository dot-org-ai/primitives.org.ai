import { defineConfig } from 'vitest/config'
import { prepareModelEnvironment } from '../ai-functions/test/support/model-environment.js'

prepareModelEnvironment([])

export default defineConfig({
  test: { setupFiles: ['./test/support/offline.ts'] },
})
