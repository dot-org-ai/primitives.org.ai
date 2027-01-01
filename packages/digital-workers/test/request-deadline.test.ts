/** A response at or after the deadline must not decide a request, with or without the checker. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHumanRequestProcessor, InMemoryRequestStore } from '../src/runtime.js'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

async function setup(withChecker = false) {
  const store = new InMemoryRequestStore()
  const onComplete = vi.fn()
  const onTimeout = vi.fn()
  const processor = createHumanRequestProcessor({
    store,
    transports: {},
    onComplete,
    ...(withChecker && { onTimeout, checkIntervalMs: 60_000 }),
  })
  const expiresAt = new Date(Date.now() + 1000)
  const add = (transport: 'email' | 'slack', target: string) =>
    store.create({ type: 'approval', target, content: 'Pay', transport, expiresAt })
  const email = await add('email', 'ann@example.com')
  const slack = await add('slack', 'UANN')
  const respond = {
    'an email reply': () =>
      processor.handleWebhook('email', {
        type: 'email_reply',
        requestId: email.id,
        verifiedDomain: 'example.com',
        from: 'ann@example.com',
        content: 'APPROVED',
      }),
    'a Slack response': () =>
      processor.handleWebhook('slack', {
        type: 'approval_response',
        requestId: slack.id,
        approved: true,
        respondedBy: { id: 'UANN' },
      }),
    'an approval response': () =>
      processor.handleWebhook('email', {
        type: 'approval_response',
        requestId: email.id,
        approved: true,
      }),
  }
  return { store, processor, onComplete, onTimeout, respond }
}

const paths = ['an email reply', 'a Slack response', 'an approval response'] as const

describe.each(paths)('%s', (path) => {
  it.each([0, 1, 60_000])('decides nothing %i ms after the deadline', async (late) => {
    const { store, onComplete, respond } = await setup()
    vi.setSystemTime(Date.now() + 1000 + late)
    const result = await respond[path]()
    expect(result).toMatchObject({
      success: false,
      error: expect.stringMatching(/expired at \d{4}-/),
    })
    const request = await store.get(result.requestId!)
    expect(request?.status).toBe('expired')
    expect(request).not.toHaveProperty('result')
    expect(onComplete).not.toHaveBeenCalled()
  })

  it('decides just before the deadline', async () => {
    const { respond } = await setup()
    vi.setSystemTime(Date.now() + 999)
    expect((await respond[path]()).success).toBe(true)
  })
})

it('reports a timeout once when a late response comes before the checker', async () => {
  const { processor, onTimeout, respond } = await setup(true)
  vi.setSystemTime(Date.now() + 1000)
  await respond['a Slack response']()
  await respond['a Slack response']()
  expect(onTimeout).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(120_000)
  expect(onTimeout).toHaveBeenCalledTimes(2) // the other request
  processor.destroy()
})

it('treats an unreadable deadline as passed', async () => {
  const { store, processor } = await setup()
  const { id } = await store.create({
    type: 'approval',
    target: 'UANN',
    content: 'Pay',
    transport: 'slack',
    expiresAt: new Date(NaN),
  })
  const result = await processor.handleWebhook('slack', {
    type: 'approval_response',
    requestId: id,
    approved: true,
    respondedBy: { id: 'UANN' },
  })
  expect(result.success).toBe(false)
})
