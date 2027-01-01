/** Runs in Node, where an unhandled rejection ends the process by default. */
import { afterEach, expect, it, vi } from 'vitest'
import { createSlackTransport } from '../src/transports/slack.js'

const unhandled = vi.fn()
process.on('unhandledRejection', unhandled)
afterEach(() => {
  process.off('unhandledRejection', unhandled)
  vi.unstubAllGlobals()
})

it('survives an async logger that fails', async () => {
  vi.stubGlobal('fetch', async () => Promise.reject(new Error('offline')))
  const logged: string[] = []
  // No vi.fn(): that handles the rejection itself
  const log = async (message: string) => {
    logged.push(message)
    throw new Error('the log server is offline')
  }
  const transport = createSlackTransport({
    botToken: 'xoxb-test',
    signingSecret: 'test',
    logger: { debug: log, info: log, warn: log, error: log },
  })
  expect(await transport.lookupUserByEmail('ann@example.com')).toBeNull()

  const parts = transport as unknown as {
    parseWebhookPayload(request: { body: string }): unknown
    parseActionValue(value: string): unknown
  }
  expect(parts.parseWebhookPayload({ body: '{' })).toBeNull()
  expect(parts.parseActionValue('approve')).toBe('approve')

  expect(logged).toHaveLength(3)
  // Node reports it after the microtasks of the turn
  await new Promise((resolve) => setTimeout(resolve, 10))
  expect(unhandled).not.toHaveBeenCalled()
})
