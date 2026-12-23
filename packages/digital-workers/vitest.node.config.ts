import { defineConfig } from 'vitest/config'
import { prepareModelEnvironment } from '../ai-functions/test/support/model-environment.js'

prepareModelEnvironment([])

/**
 * Tests that read very long emails. They use no Workers API, and in CI they kept
 * workerd so busy that it dropped the connection to the test runner. `expectFast()` also
 * needs the processor time, which workerd does not tell. The logger tests
 * need the `unhandledRejection` event of Node.
 */
export const nodeTests = [
  'test/async-logger.test.ts',
  'test/slack-async-logger.test.ts',
  'test/speed-check.test.ts',
  'test/lines-in-text.test.ts',
  'test/long-from-headers.test.ts',
  'test/transports/approval-replies.test.ts',
  'test/transports/quoted-replies.test.ts',
  'test/transports/reply-speed.test.ts',
]

export default defineConfig({
  test: {
    setupFiles: ['./test/support/offline.ts'],
    include: nodeTests,
    testTimeout: 120_000,
  },
})
