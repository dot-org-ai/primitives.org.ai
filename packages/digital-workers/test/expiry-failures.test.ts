/** A store that fails for one overdue request may not keep the others open. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  createHumanRequestProcessor,
  InMemoryRequestStore,
  type HumanRequestStore,
} from '../src/runtime.js'
import type { Logger } from '../src/logger.js'

const SECOND = 1000
beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const offline = new Error('offline')

/** Three overdue requests, and a store that treats the first one specially */
async function setup(atomic: boolean, first: () => Promise<never>, options = {}) {
  const memory = new InMemoryRequestStore()
  const ids: string[] = []
  for (let i = 0; i < 3; i++) {
    const { id } = await memory.create({
      type: 'approval',
      target: 'UANN',
      content: 'Deploy',
      transport: 'slack',
      expiresAt: new Date(),
    })
    ids.push(id)
  }
  const state = { isBroken: true, listFails: false, listHangs: false }
  const broken = (id: string) => state.isBroken && id === ids[0]
  const store: HumanRequestStore = {
    create: (data) => memory.create(data),
    get: (id) => memory.get(id),
    update: (id, data) => (broken(id) ? first() : memory.update(id, data)),
    ...(atomic && {
      updatePending: (id, data) => (broken(id) ? first() : memory.updatePending(id, data)),
    }),
    findByExternalId: (id) => memory.findByExternalId(id),
    listPending: () => memory.listPending(),
    listExpired: () => {
      if (state.listHangs) return hangs()
      return state.listFails ? Promise.reject(offline) : memory.listExpired()
    },
  }
  const onTimeout = vi.fn()
  const error = vi.fn()
  const logger: Logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error }
  const processor = createHumanRequestProcessor({
    store,
    transports: {},
    onTimeout,
    checkIntervalMs: SECOND,
    logger,
    ...options,
  })
  const statuses = async () => Promise.all(ids.map(async (id) => (await memory.get(id))?.status))
  return { processor, memory, state, ids, onTimeout, error, statuses }
}

const fails = () => Promise.reject(offline)
const hangs = () => new Promise<never>(() => {})

it.each([true, false])('expires the others in the same run (updatePending: %s)', async (atomic) => {
  const { processor, state, ids, onTimeout, error, statuses } = await setup(atomic, fails)
  await vi.advanceTimersByTimeAsync(SECOND)
  expect(await statuses()).toEqual(['pending', 'expired', 'expired'])
  expect(onTimeout).toHaveBeenCalledTimes(2)
  expect(error).toHaveBeenCalledOnce()
  expect(error).toHaveBeenCalledWith(expect.stringMatching(/expire/), offline, {
    requestId: ids[0],
  })

  // It is tried again
  state.isBroken = false
  await vi.advanceTimersByTimeAsync(SECOND)
  expect((await statuses())[0]).toBe('expired')
  expect(onTimeout).toHaveBeenCalledTimes(3)
  processor.destroy()
})

it.each([true, false])('goes on after a write that hangs (updatePending: %s)', async (atomic) => {
  const { processor, state, statuses } = await setup(atomic, hangs, { storeTimeoutMs: Infinity })
  await vi.advanceTimersByTimeAsync(3 * SECOND)
  expect(await statuses()).toEqual(['pending', 'expired', 'expired'])
  if (atomic) {
    // Another attempt is safe there, and can succeed
    state.isBroken = false
    await vi.advanceTimersByTimeAsync(SECOND)
    expect((await statuses())[0]).toBe('expired')
  }
  processor.destroy()
})

it('reports a store that did not answer in time', async () => {
  const { processor, ids, error } = await setup(false, hangs, { storeTimeoutMs: 5 * SECOND })
  await vi.advanceTimersByTimeAsync(20 * SECOND)
  expect(error).toHaveBeenCalledOnce()
  expect(error.mock.calls[0]![1].message).toMatch(/did not answer in time/)
  expect(error.mock.calls[0]![2]).toEqual({ requestId: ids[0] })
  processor.destroy()
})

it('reports a failed search for overdue requests, and searches again', async () => {
  const { processor, state, error, statuses } = await setup(false, fails)
  state.isBroken = false
  state.listFails = true
  await vi.advanceTimersByTimeAsync(SECOND)
  expect(error).toHaveBeenCalledWith(expect.any(String), offline)
  state.listFails = false
  await vi.advanceTimersByTimeAsync(SECOND)
  expect(await statuses()).toEqual(['expired', 'expired', 'expired'])
  processor.destroy()
})

it('goes on when the logger fails, or there is none', async () => {
  const error = () => {
    throw new Error('disk full')
  }
  for (const logger of [{ debug: error, info: error, warn: error, error }, undefined]) {
    const { processor, statuses } = await setup(true, fails, { logger })
    await vi.advanceTimersByTimeAsync(SECOND)
    expect(await statuses()).toEqual(['pending', 'expired', 'expired'])
    processor.destroy()
  }
})

it('reports an onTimeout callback that throws, and still expires every request', async () => {
  const broken = new Error('no pager')
  const onTimeout = vi.fn().mockRejectedValueOnce(broken)
  const { processor, state, ids, error, statuses } = await setup(true, fails, { onTimeout })
  state.isBroken = false
  await vi.advanceTimersByTimeAsync(SECOND)
  expect(await statuses()).toEqual(['expired', 'expired', 'expired'])
  expect(onTimeout).toHaveBeenCalledTimes(3)
  expect(error.mock.calls).toEqual([
    [expect.stringMatching(/onTimeout/), broken, { requestId: ids[0] }],
  ])
  processor.destroy()
})

it('reports an onComplete callback that throws, and still counts the decision', async () => {
  const broken = new Error('no webhook')
  const onComplete = () => {
    throw broken
  }
  const { processor, memory, error } = await setup(true, fails, { onComplete })
  const { id: requestId } = await memory.create({
    type: 'approval',
    target: 'UANN',
    content: 'Deploy',
    transport: 'slack',
  })
  const respondedBy = { id: 'UANN' }
  const answer = { type: 'approval_response', requestId, approved: true, respondedBy } as const
  expect(await processor.handleWebhook('slack', answer)).toMatchObject({ success: true })
  expect((await memory.get(requestId))?.status).toBe('completed')
  expect(error.mock.calls).toEqual([[expect.stringMatching(/onComplete/), broken, { requestId }]])
  processor.destroy()
})

it('reports a store with updatePending() that hangs, once and without giving up', async () => {
  const { processor, state, ids, error, statuses } = await setup(true, hangs, {
    storeTimeoutMs: 5 * SECOND,
  })
  await vi.advanceTimersByTimeAsync(5 * SECOND)
  expect(error).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(20 * SECOND)
  expect(error.mock.calls).toEqual([
    [expect.stringMatching(/expire/), expect.any(Error), { requestId: ids[0] }],
  ])
  expect(error.mock.calls[0]![1].message).toMatch(/not answered/)

  // It still tries again
  state.isBroken = false
  await vi.advanceTimersByTimeAsync(SECOND)
  expect((await statuses())[0]).toBe('expired')
  processor.destroy()
})

it.each([
  ['a later attempt works in time', { storeTimeoutMs: 5 * SECOND }],
  ['there is no limit', { storeTimeoutMs: Infinity }],
])('reports no hanging store when %s', async (_, options) => {
  const { processor, state, error } = await setup(true, hangs, options)
  await vi.advanceTimersByTimeAsync(2 * SECOND)
  if (options.storeTimeoutMs !== Infinity) state.isBroken = false
  await vi.advanceTimersByTimeAsync(20 * SECOND)
  expect(error).not.toHaveBeenCalled()
  processor.destroy()
})

it('does not blame the store when onTimeout takes long', async () => {
  const onTimeout = () => new Promise(() => {})
  const { processor, state, error } = await setup(true, hangs, {
    onTimeout,
    storeTimeoutMs: 5 * SECOND,
  })
  state.isBroken = false
  await vi.advanceTimersByTimeAsync(20 * SECOND)
  expect(error).not.toHaveBeenCalled()
  processor.destroy()
})

it('reports a listExpired() that hangs, and goes on with the next check', async () => {
  const { processor, state, error, statuses } = await setup(true, fails, {
    checkIntervalMs: 10 * SECOND,
    storeTimeoutMs: 5 * SECOND,
  })
  state.isBroken = false
  state.listHangs = true
  await vi.advanceTimersByTimeAsync(14 * SECOND)
  expect(error).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(SECOND)
  expect(error.mock.calls).toEqual([[expect.stringMatching(/look for expired/), expect.any(Error)]])
  expect(error.mock.calls[0]![1].message).toMatch(/not answered for 5000 ms/)

  state.listHangs = false
  await vi.advanceTimersByTimeAsync(5 * SECOND)
  expect(await statuses()).toEqual(['expired', 'expired', 'expired'])
  processor.destroy()
})

it('reports nothing about listExpired() after destroy()', async () => {
  const { processor, state, error } = await setup(true, fails, { storeTimeoutMs: 5 * SECOND })
  state.listHangs = true
  await vi.advanceTimersByTimeAsync(SECOND)
  processor.destroy()
  await vi.advanceTimersByTimeAsync(20 * SECOND)
  expect(error).not.toHaveBeenCalled()
})
