/** A store call that never returns may not hold up other answers, or let two of them win. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  createHumanRequestProcessor,
  InMemoryRequestStore,
  type HumanRequestStore,
} from '../src/runtime.js'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const SECOND = 1000

/** A store without updatePending(), of which some calls wait until they are released */
async function setup(options: { timeout?: number; storeTimeoutMs?: number } = {}) {
  const memory = new InMemoryRequestStore()
  const held: Array<() => void> = []
  const hang = { get: false, update: false }
  const hold = async <T>(isHeld: boolean, run: () => Promise<T>): Promise<T> => {
    if (isHeld) await new Promise<void>((resolve) => held.push(resolve))
    return run()
  }
  let reads = 0
  const store: HumanRequestStore = {
    create: (data) => memory.create(data),
    // The first get() of a call finds the request, and the second checks it before the write
    get: (id) =>
      hold(hang.get && ++reads % 2 === 0, async () => structuredClone(await memory.get(id))),
    update: (id, data) => hold(hang.update, () => memory.update(id, data)),
    findByExternalId: (id) => memory.findByExternalId(id),
    listPending: () => memory.listPending(),
    listExpired: () => memory.listExpired(),
  }
  const onComplete = vi.fn()
  const onTimeout = vi.fn()
  const processor = createHumanRequestProcessor({
    store,
    transports: {},
    onComplete,
    onTimeout,
    checkIntervalMs: 40 * SECOND,
    ...(options.storeTimeoutMs !== undefined && { storeTimeoutMs: options.storeTimeoutMs }),
  })
  const create = async () =>
    (
      await memory.create({
        type: 'approval',
        target: 'UANN',
        content: 'Deploy',
        transport: 'slack',
        ...(options.timeout !== undefined && { expiresAt: new Date(Date.now() + options.timeout) }),
      })
    ).id
  const id = await create()
  const respond = (approved: boolean) =>
    processor.handleWebhook('slack', {
      type: 'approval_response',
      requestId: id,
      approved,
      respondedBy: { id: 'UANN' },
    })
  const release = async () => {
    for (const go of held.splice(0)) go()
    await vi.advanceTimersByTimeAsync(0)
  }
  return { memory, processor, onComplete, onTimeout, hang, release, id, create, respond }
}

it('gives up on a read that never returns, and accepts the next answer', async () => {
  const { memory, onComplete, hang, release, id, respond } = await setup()
  hang.get = true
  const first = respond(true)
  await vi.advanceTimersByTimeAsync(31 * SECOND)
  expect(await first).toMatchObject({
    success: false,
    error: expect.stringMatching(/not recorded/),
  })

  hang.get = false
  expect(await respond(false)).toMatchObject({ success: true })
  // The first answer may not be written after all
  await release()
  expect((await memory.get(id))?.result?.approved).toBe(false)
  expect(onComplete).toHaveBeenCalledOnce()
})

it('accepts no other answer while a write may still arrive', async () => {
  const { memory, onComplete, hang, release, id, respond } = await setup()
  hang.update = true
  const first = respond(true)
  await vi.advanceTimersByTimeAsync(31 * SECOND)
  expect(await first).toMatchObject({
    success: false,
    error: expect.stringMatching(/may still be recorded/),
  })

  // Refused at once, because no wait or retry can help until the store answers
  hang.update = false
  const started = Date.now()
  for (let i = 0; i < 3; i++) {
    const { success, error } = await respond(false)
    expect(success).toBe(false)
    expect(error).toMatch(/not recorded.*earlier change .* still open/)
    expect(error).not.toMatch(/try again\./i)
  }
  expect(Date.now()).toBe(started)
  expect((await memory.get(id))?.status).toBe('pending')

  // The host still learns of the decision when it is recorded
  await release()
  expect((await memory.get(id))?.result?.approved).toBe(true)
  expect(onComplete).toHaveBeenCalledOnce()
  expect(onComplete.mock.calls[0]![0].result.approved).toBe(true)
  expect(await respond(false)).toMatchObject({ error: expect.stringMatching(/'completed'/) })
})

it('does not count the time that onComplete takes', async () => {
  const { processor, onComplete, id, respond } = await setup()
  onComplete.mockImplementation(() => new Promise((resolve) => setTimeout(resolve, 60 * SECOND)))
  const answer = respond(true)
  await vi.advanceTimersByTimeAsync(61 * SECOND)
  expect(await answer).toMatchObject({ success: true })
  expect(await processor.cancelRequest(id)).toMatchObject({
    error: expect.stringMatching(/'completed'/),
  })
})

it('refuses the answers that wait for a write when it stays open', async () => {
  const { memory, hang, release, id, respond } = await setup()
  hang.update = true
  const first = respond(true)
  await vi.advanceTimersByTimeAsync(20 * SECOND)
  hang.update = false
  const waiting = [respond(false), respond(false)]
  await vi.advanceTimersByTimeAsync(11 * SECOND)
  expect(await first).toMatchObject({ error: expect.stringMatching(/may still be recorded/) })
  for (const answer of waiting) {
    expect(await answer).toMatchObject({ error: expect.stringMatching(/still open/) })
  }
  await release()
  expect((await memory.get(id))?.result?.approved).toBe(true)
})

it('tries to expire an overdue request once while its write is open', async () => {
  const memory = new InMemoryRequestStore()
  const update = vi.fn(() => new Promise<never>(() => {}))
  const store: HumanRequestStore = {
    create: (data) => memory.create(data),
    get: (id) => memory.get(id),
    update,
    findByExternalId: (id) => memory.findByExternalId(id),
    listPending: () => memory.listPending(),
    listExpired: () => memory.listExpired(),
  }
  const processor = createHumanRequestProcessor({
    store,
    transports: {},
    onTimeout: vi.fn(),
    checkIntervalMs: SECOND,
  })
  for (let i = 0; i < 2; i++) {
    await memory.create({
      type: 'approval',
      target: 'UANN',
      content: 'Deploy',
      transport: 'slack',
      expiresAt: new Date(),
    })
  }
  // Each attempt has a timer, and so has the checker
  await vi.advanceTimersByTimeAsync(20 * SECOND)
  expect(vi.getTimerCount()).toBe(3)
  await vi.advanceTimersByTimeAsync(180 * SECOND)
  expect(vi.getTimerCount()).toBe(1)
  processor.destroy()
  expect(update).toHaveBeenCalledTimes(2)
})

it('accepts another answer once the late write has failed', async () => {
  const { memory, onComplete, hang, id, respond } = await setup()
  const { update } = memory
  let fail = () => {}
  memory.update = () => new Promise((_, reject) => (fail = () => reject(new Error('offline'))))
  const first = respond(true)
  await vi.advanceTimersByTimeAsync(31 * SECOND)
  expect(await first).toMatchObject({ success: false })
  fail()
  memory.update = update
  hang.update = false
  expect(await respond(false)).toMatchObject({ success: true })
  expect((await memory.get(id))?.result?.approved).toBe(false)
  expect(onComplete).toHaveBeenCalledOnce()
})

it('answers a cancellation too', async () => {
  const { processor, hang, id } = await setup()
  hang.update = true
  const cancelled = processor.cancelRequest(id)
  await vi.advanceTimersByTimeAsync(31 * SECOND)
  expect(await cancelled).toMatchObject({
    success: false,
    error: expect.stringMatching(/may still be recorded/),
  })
})

it('expires other requests when one write never returns', async () => {
  const { memory, processor, onTimeout, hang, create } = await setup({ timeout: SECOND })
  const other = await create()
  const { update } = memory
  hang.update = false
  let calls = 0
  memory.update = (id, data) =>
    ++calls === 1 ? new Promise(() => {}) : update.call(memory, id, data)
  await vi.advanceTimersByTimeAsync(75 * SECOND)
  processor.destroy()
  expect((await memory.get(other))?.status).toBe('expired')
  expect(onTimeout).toHaveBeenCalledOnce()
})

it('waits as long as the host says', async () => {
  const { hang, release, respond } = await setup({ storeTimeoutMs: 60 * SECOND })
  hang.update = true
  const answer = respond(true)
  await vi.advanceTimersByTimeAsync(59 * SECOND)
  await release()
  expect(await answer).toMatchObject({ success: true })
})

/** Fails or holds each read after the decision was recorded */
async function readsAfterDecision(read: () => Promise<undefined>, atomic: boolean) {
  const memory = new InMemoryRequestStore()
  const get = memory.get.bind(memory)
  let recorded = false
  const record = async <T>(result: Promise<T>) => {
    recorded = true
    return result
  }
  const store: HumanRequestStore = {
    create: (data) => memory.create(data),
    get: (id) => (recorded ? read() : get(id)),
    update: (id, data) => record(memory.update(id, data)),
    ...(atomic && { updatePending: (id, data) => record(memory.updatePending(id, data)) }),
    findByExternalId: (id) => memory.findByExternalId(id),
    listPending: () => memory.listPending(),
    listExpired: () => memory.listExpired(),
  }
  const onComplete = vi.fn()
  const processor = createHumanRequestProcessor({ store, transports: {}, onComplete })
  const { id } = await memory.create({
    type: 'approval',
    target: 'UANN',
    content: 'Deploy',
    transport: 'slack',
  })
  const answer = processor.handleWebhook('slack', {
    type: 'approval_response',
    requestId: id,
    approved: true,
    respondedBy: { id: 'UANN' },
  })
  await vi.advanceTimersByTimeAsync(31 * SECOND)
  return { id, answer, onComplete }
}

const lostReads: Array<[string, () => Promise<undefined>]> = [
  ['never returns', () => new Promise(() => {})],
  ['fails', () => Promise.reject(new Error('offline'))],
  ['finds nothing', async () => undefined],
]
for (const atomic of [true, false]) {
  it.each(lostReads)(
    `reports a recorded decision when the next read %s (updatePending: ${atomic})`,
    async (_, read) => {
      const { id, answer, onComplete } = await readsAfterDecision(read, atomic)
      expect(await answer).toEqual({ success: true, requestId: id })
      expect(onComplete).toHaveBeenCalledOnce()
      expect(onComplete.mock.calls[0]![0]).toMatchObject({
        requestId: id,
        result: { approved: true },
        request: {
          id,
          content: 'Deploy',
          status: 'completed',
          result: { approved: true },
          completedAt: expect.any(Date),
        },
      })
    }
  )
}
