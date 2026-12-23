import { defineConfig } from 'vitest/config'

/**
 * Tests that read very long emails. They use no Workers API, and in CI they kept
 * workerd so busy that it dropped the connection to the test runner. The logger tests
 * need the `unhandledRejection` event of Node.
 */
export const nodeTests = [
  'test/async-logger.test.ts',
  'test/slack-async-logger.test.ts',
  'test/speed-check.test.ts',
  'test/lines-in-text.test.ts',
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
