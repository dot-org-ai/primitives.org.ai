/** How long a human step waits for `handle.clarify()`. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { Human } from 'digital-tools'
import { Service, type InvocationEvent, type InvokeOpts } from '../../src/v3/index.js'

const service = Service.define({
  $id: 'svc:sign',
  name: 'Sign',
  promise: 'Get a signature',
  audience: 'business',
  archetype: 'transactional-workflow',
  schema: { input: z.string(), output: z.string() },
  binding: {
    cascade: [Human({ name: 'sign', rationale: 'approval', expirationPolicy: {} as never })],
    toolPermissions: [],
    clarificationPolicy: { enabled: false },
  },
})

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

const DAY = 24 * 60 * 60 * 1000

/** Start an invocation, and let this much time pass without an answer */
async function waitFor(ms: number, options?: InvokeOpts) {
  const handle = service.invoke('contract', options)
  handle.result.catch(() => {})
  const events: InvocationEvent<string>[] = []
  void (async () => {
    for await (const event of handle.events) events.push(event)
  })()
  await vi.advanceTimersByTimeAsync(ms)
  const asked = events.find((event) => event.kind === 'clarification-needed')
  const answer = () => handle.clarify({ requestId: asked!.request.id, choice: 'approve' })
  return { handle, events, answer }
}

it.each([
  [undefined, 30_000],
  [{ clarificationTimeout: 1000 }, 1000],
])('fails with the options %o after %i ms without an answer', async (options, ms) => {
  const { events } = await waitFor(ms - 1, options)
  expect(events.at(-1)!.kind).toBe('clarification-needed')
  await vi.advanceTimersByTimeAsync(1)
  expect(events).toContainEqual({
    kind: 'failed',
    reason: 'timeout',
    detail: expect.stringContaining(`${ms}ms`),
  })
})

it('says how long it waited when the timeout was cut', async () => {
  const cut = 2 ** 31 - 1
  const { events } = await waitFor(cut, { clarificationTimeout: 40 * DAY })
  expect(events.at(-1)).toMatchObject({
    reason: 'timeout',
    detail: expect.stringMatching(new RegExp(`${cut}ms.*longest possible.*${40 * DAY}ms`)),
  })
})

// setTimeout fires at once for more than about 25 days
it.each([DAY, 40 * DAY, Infinity, 0])(
  'takes an answer within a timeout of %d ms',
  async (limit) => {
    const { handle, answer } = await waitFor(DAY - 1, { clarificationTimeout: limit })
    await answer()
    expect(await handle.result).toBe('contract')
    expect(vi.getTimerCount()).toBe(0)
  }
)

it.each([-1, NaN])('refuses the timeout %d', (clarificationTimeout) => {
  expect(() => service.invoke('contract', { clarificationTimeout })).toThrow(
    /clarificationTimeout must be 0 or more/
  )
})
