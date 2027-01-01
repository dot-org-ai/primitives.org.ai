/** `deferUntil`: the work of a DurablePromise does not begin before that time */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DurablePromise } from '../src/durable-promise.js'
import { createExecutionQueue } from '../src/execution-queue.js'
import { createMemoryProvider } from '../src/memory-provider.js'

const DAY = 24 * 60 * 60 * 1000
const after = (ms: number) => new Date(Date.now() + ms)

describe('deferUntil', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it.each([true, false])('waits for the time (with a store: %s)', async (hasStore) => {
    const provider = createMemoryProvider()
    const work = vi.fn(async () => 'done')
    const promise = new DurablePromise({
      method: 'a.b',
      deferUntil: after(1000),
      executor: work,
      ...(hasStore && { provider }),
    })
    await vi.advanceTimersByTimeAsync(999)
    expect(work).not.toHaveBeenCalled()
    expect(promise.status).toBe('pending')
    await vi.advanceTimersByTimeAsync(1)
    expect(await promise).toBe('done')
    if (hasStore) expect((await provider.getAction(promise.actionId))?.status).toBe('completed')
  })

  it('waits longer than one timer can, and not at all for a time that has passed', async () => {
    const work = vi.fn(async () => 1)
    new DurablePromise({ method: 'a.b', deferUntil: after(60 * DAY), executor: work })
    await vi.advanceTimersByTimeAsync(59 * DAY)
    expect(work).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(DAY)
    expect(work).toHaveBeenCalledOnce()

    const past = new DurablePromise({ method: 'a.b', deferUntil: after(-1), executor: work })
    expect(await past).toBe(1)
  })

  it('ends the wait when the promise is cancelled, and leaves no timer', async () => {
    const provider = createMemoryProvider()
    const work = vi.fn(async () => 1)
    const promise = new DurablePromise({
      method: 'a.b',
      provider,
      deferUntil: after(DAY),
      executor: work,
    })
    await vi.advanceTimersByTimeAsync(10)
    await promise.cancel()
    await expect(promise.then()).rejects.toThrow('cancelled')
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(2 * DAY)
    expect(work).not.toHaveBeenCalled()
    expect((await provider.getAction(promise.actionId))?.status).toBe('cancelled')
  })

  it('goes on waiting if the store cannot cancel it', async () => {
    const provider = createMemoryProvider()
    provider.cancelAction = async () => {
      throw new Error('store is away')
    }
    const work = vi.fn(async () => 1)
    const promise = new DurablePromise({
      method: 'a.b',
      provider,
      deferUntil: after(1000),
      executor: work,
    })
    await expect(promise.cancel()).rejects.toThrow('store is away')
    await vi.advanceTimersByTimeAsync(999)
    expect(work).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(await promise).toBe(1)
  })

  it('joins the batch only when it is due, so that flush() does not wait for it', async () => {
    const queue = createExecutionQueue({ batchWindow: 10 * DAY, flushOnExit: false })
    const work = vi.fn(async () => 1)
    const promise = new DurablePromise({
      method: 'a.b',
      priority: 'batch',
      provider: createMemoryProvider(),
      deferUntil: after(1000),
      executor: work,
    })
    await vi.advanceTimersByTimeAsync(500)
    expect(queue.pending).toBe(0)
    await queue.flush()
    expect(work).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(500)
    expect(queue.pending).toBe(1)
    expect(work).not.toHaveBeenCalled()
    await queue.flush()
    expect(await promise).toBe(1)
    queue.destroy()
  })

  it('refuses a date that is not valid', () => {
    const make = () =>
      new DurablePromise({ method: 'a.b', deferUntil: new Date('soon'), executor: async () => 1 })
    expect(make).toThrow('deferUntil')
  })
})
