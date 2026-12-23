/** Runs in Node, where an unhandled rejection ends the process by default. */
import { afterEach, expect, it, vi } from 'vitest'
import { createHumanRequestProcessor, InMemoryRequestStore } from '../src/runtime.js'

const unhandled = vi.fn()
process.on('unhandledRejection', unhandled)
afterEach(() => void process.off('unhandledRejection', unhandled))

it('survives an async logger that fails', async () => {
  const store = new InMemoryRequestStore()
  store.listExpired = async () => Promise.reject(new Error('offline'))
  let calls = 0
  // No vi.fn(): that handles the rejection itself
  const error = async () => {
    calls++
    throw new Error('the log server is offline')
  }
  const logger = { debug() {}, info() {}, warn() {}, error }
  const processor = createHumanRequestProcessor({
    store,
    transports: {},
    onTimeout: vi.fn(),
    checkIntervalMs: 10,
    logger,
  })
  await vi.waitFor(() => expect(calls).toBeGreaterThan(0), 10_000)
  processor.destroy()
  // Node reports it after the microtasks of the turn
  await new Promise((resolve) => setTimeout(resolve, 10))
  expect(unhandled).not.toHaveBeenCalled()
})
