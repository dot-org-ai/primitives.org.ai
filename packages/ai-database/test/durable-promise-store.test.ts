/** A DurablePromise that saves its action in a store */
import { describe, expect, it, vi } from 'vitest'
import { DurablePromise } from '../src/durable-promise.js'
import { createExecutionQueue } from '../src/execution-queue.js'
import { createMemoryProvider } from '../src/memory-provider.js'

const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('DurablePromise with a store', () => {
  it('does its work and records it under actionId', async () => {
    const provider = createMemoryProvider()
    const promise = new DurablePromise({
      method: 'report.write',
      args: ['q3'],
      actor: 'ann',
      provider,
      executor: async () => 'done',
    })

    expect(await promise).toBe('done')
    expect(promise.status).toBe('completed')
    expect(await provider.getAction(promise.actionId)).toMatchObject({
      id: promise.actionId,
      actor: 'ann',
      object: 'report.write',
      status: 'completed',
      result: { value: 'done' },
    })
    expect(await provider.listActions()).toHaveLength(1)
  })

  it('records a failure, and the retry after it', async () => {
    const provider = createMemoryProvider()
    let runs = 0
    const promise = new DurablePromise({
      method: 'report.write',
      provider,
      executor: async () => {
        if (++runs === 1) throw new Error('no paper')
        return runs
      },
    })

    await expect(promise.then()).rejects.toThrow('no paper')
    expect(await provider.getAction(promise.actionId)).toMatchObject({
      status: 'failed',
      error: 'no paper',
    })

    await promise.retry()
    expect(await promise).toBe(2)
    expect((await provider.getAction(promise.actionId))?.status).toBe('completed')
  })

  it('waits for the promises it depends on', async () => {
    const provider = createMemoryProvider()
    const order: string[] = []
    const first = new DurablePromise({
      method: 'a.first',
      provider,
      executor: async () => {
        await later(30)
        order.push('first')
      },
    })
    const second = new DurablePromise({
      method: 'a.second',
      provider,
      dependsOn: [first.actionId],
      executor: async () => order.push('second'),
    })

    await second
    expect(order).toEqual(['first', 'second'])
  })

  it('stays cancelled when the work ends after cancel()', async () => {
    const provider = createMemoryProvider()
    const promise = new DurablePromise({
      method: 'report.write',
      provider,
      executor: () => later(20),
    })
    await later(5)
    await promise.cancel()
    await expect(promise.then()).rejects.toThrow('cancelled')
    await later(40)
    expect((await provider.getAction(promise.actionId))?.status).toBe('cancelled')
  })

  it('does not start work that was cancelled before', async () => {
    const provider = createMemoryProvider()
    let started = false
    const promise = new DurablePromise({
      method: 'report.write',
      provider,
      executor: async () => {
        started = true
      },
    })
    await promise.cancel()
    await later(10)
    expect(started).toBe(false)
    expect((await provider.getAction(promise.actionId))?.status).toBe('cancelled')
  })

  it('works with a store that gives its own ID', async () => {
    const provider = createMemoryProvider()
    const create = provider.createAction.bind(provider)
    provider.createAction = (data) => create(data)
    const promise = new DurablePromise({ method: 'a.b', provider, executor: async () => 1 })
    expect(await promise).toBe(1)
    expect(await provider.listActions()).toMatchObject([{ object: 'a.b', status: 'completed' }])
  })

  it('cancels before the store has answered, also if that gives its own ID', async () => {
    const provider = createMemoryProvider()
    const create = provider.createAction.bind(provider)
    provider.createAction = async (data) => {
      await later(10)
      return create(data)
    }
    let started = false
    const promise = new DurablePromise({
      method: 'a.b',
      provider,
      executor: async () => {
        started = true
      },
    })
    await promise.cancel()
    await expect(promise.then()).rejects.toThrow('cancelled')
    expect(started).toBe(false)
    expect((await provider.listActions()).map(({ status }) => status)).toEqual(['cancelled'])
  })

  it('does the work after all if the store cannot cancel it', async () => {
    const provider = createMemoryProvider()
    provider.cancelAction = async () => {
      await later(10)
      throw new Error('store is away')
    }
    const promise = new DurablePromise({ method: 'a.b', provider, executor: async () => 1 })
    await expect(promise.cancel()).rejects.toThrow('store is away')
    expect(await promise).toBe(1)
    expect((await provider.getAction(promise.actionId))?.status).toBe('completed')
  })

  it('says that a cancelled promise cannot be retried', async () => {
    const promise = new DurablePromise({
      method: 'a.b',
      provider: createMemoryProvider(),
      executor: async () => 1,
    })
    await promise.cancel()
    await expect(promise.retry()).rejects.toThrow('Cannot retry a cancelled promise')
  })
})

describe('cancel() called more than once', () => {
  type Store = ReturnType<typeof createMemoryProvider>
  /** Every call to the store takes time, and cancelAction() can fail */
  function open(isAway = false) {
    const provider = createMemoryProvider()
    const names = ['createAction', 'updateAction', 'cancelAction', 'retryAction'] as const
    for (const name of names) {
      const call = provider[name].bind(provider) as (...given: unknown[]) => Promise<unknown>
      const slow = async (...given: unknown[]) => {
        await later(5)
        if (isAway && name === 'cancelAction') throw new Error('store is away')
        return call(...given)
      }
      ;(provider as unknown as Record<string, unknown>)[name] = vi.fn(slow)
    }
    return provider
  }
  const make = (provider: Store, work: () => Promise<unknown>, priority?: 'batch') =>
    new DurablePromise({
      method: 'a.b',
      provider,
      executor: work,
      ...(priority && { priority }),
    })
  /** Waits for the work itself: on a busy machine it can start late */
  const started = (work: () => unknown) =>
    vi.waitFor(() => expect(work).toHaveBeenCalled(), { interval: 1, timeout: 5000 })
  const outcomes = async (calls: Promise<unknown>[]) =>
    (await Promise.allSettled(calls)).map(({ status }) => status)
  const stored = async (provider: Store, { actionId }: DurablePromise<unknown>) =>
    (await provider.getAction(actionId))?.status

  // The work is held at the start, or runs already, when they are called
  for (const [moment, isRunning] of [
    ['before the work', false],
    ['during the work', true],
  ] as const) {
    for (const count of [2, 3]) {
      it(`cancels once for ${count} overlapping calls ${moment}`, async () => {
        const provider = open()
        const work = vi.fn(() => later(30))
        const promise = make(provider, work)
        const outcome = expect(promise.then()).rejects.toThrow('Promise cancelled')
        await (isRunning ? started(work) : later(0))
        const calls = Array.from({ length: count }, () => promise.cancel())
        expect(await outcomes(calls)).toEqual(calls.map(() => 'fulfilled'))
        await outcome
        await later(60)
        expect(work).toHaveBeenCalledTimes(isRunning ? 1 : 0)
        expect(provider.cancelAction).toHaveBeenCalledOnce()
        expect(await stored(provider, promise)).toBe('cancelled')
        await expect(promise.cancel()).rejects.toThrow('Cannot cancel a resolved or rejected')
      })
    }

    it(`does the work once if several calls fail ${moment}`, async () => {
      const provider = open(true)
      let finish = (_: number) => {}
      const result = new Promise<number>((resolve) => (finish = resolve))
      const work = vi.fn(() => result)
      const promise = make(provider, work)
      await (isRunning ? started(work) : later(0))
      const calls = [promise.cancel(), promise.cancel(), promise.cancel()]
      expect(await outcomes(calls)).toEqual(['rejected', 'rejected', 'rejected'])
      await expect(promise.cancel()).rejects.toThrow('store is away')
      await expect(promise.cancel()).rejects.toThrow('store is away')
      finish(1)
      expect(await promise).toBe(1)
      await later(40)
      expect(work).toHaveBeenCalledOnce()
      expect(await stored(provider, promise)).toBe('completed')
    })
  }

  it('records the result of work that ends while a cancel() fails', async () => {
    const provider = open(true)
    const promise = make(provider, () => later(4))
    await later(12)
    await expect(promise.cancel()).rejects.toThrow('store is away')
    await promise
    expect(await stored(provider, promise)).toBe('completed')
  })

  it('does not start the work if cancel() comes while the store marks it active', async () => {
    const provider = open()
    const work = vi.fn(async () => 1)
    const promise = make(provider, work)
    await vi.waitFor(() => expect(provider.updateAction).toHaveBeenCalled(), { interval: 1 })
    await promise.cancel()
    await later(20)
    expect(work).not.toHaveBeenCalled()
    expect(await stored(provider, promise)).toBe('cancelled')
  })

  for (const isAway of [false, true]) {
    it(`${isAway ? 'runs once' : 'does not run'} in a batch when cancel() ${
      isAway ? 'fails' : 'works'
    }`, async () => {
      const queue = createExecutionQueue({ flushOnExit: false })
      try {
        const provider = open(isAway)
        const work = vi.fn(async () => 1)
        const promise = make(provider, work, 'batch')
        const settled = promise.then(
          () => 'done',
          (error) => (error as Error).message
        )
        await later(20)
        const calls = [promise.cancel(), promise.cancel(), promise.cancel()]
        const flushed = queue.flush()
        expect(new Set(await outcomes(calls))).toEqual(new Set([isAway ? 'rejected' : 'fulfilled']))
        if (isAway) await expect(promise.cancel()).rejects.toThrow()
        await flushed
        await later(20)
        expect(await settled).toBe(isAway ? 'done' : 'Promise cancelled')
        expect(work).toHaveBeenCalledTimes(isAway ? 1 : 0)
        expect(await stored(provider, promise)).toBe(isAway ? 'completed' : 'cancelled')
      } finally {
        queue.destroy()
      }
    })
  }

  for (const isAway of [false, true]) {
    it(`runs the work of a retry() once when cancel() ${isAway ? 'fails' : 'works'}`, async () => {
      const provider = open(isAway)
      let runs = 0
      const promise = make(provider, async () => {
        if (++runs === 1) throw new Error('no paper')
        await later(30)
        return runs
      })
      await expect(promise.then()).rejects.toThrow('no paper')

      const retries = outcomes([promise.retry(), promise.retry()])
      await vi.waitFor(() => expect(runs).toBe(2), { interval: 1, timeout: 5000 })
      const calls = [promise.cancel(), promise.cancel()]
      expect(new Set(await outcomes(calls))).toEqual(new Set([isAway ? 'rejected' : 'fulfilled']))
      // retry() returns the promise, so it has the same outcome
      expect(new Set(await retries)).toEqual(new Set([isAway ? 'fulfilled' : 'rejected']))
      if (isAway) expect(await promise).toBe(2)
      else await expect(promise.then()).rejects.toThrow('Promise cancelled')
      expect(runs).toBe(2)
      expect(await stored(provider, promise)).toBe(isAway ? 'completed' : 'cancelled')
    })
  }
})
