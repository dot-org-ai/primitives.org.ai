/** Exercise durable execution semantics without a backend. */

import { describe, expect, it, vi } from 'vitest'

import {
  createInMemoryDurableExecution,
  createInProcessDurableExecution,
  DurableStepError,
  WaitForEventTimeoutError,
} from '../src/durable-execution.js'

it('keeps the in-memory stub on a one-second tick regardless of the expression', async () => {
  vi.useFakeTimers()
  try {
    const task = vi.fn(async () => {})
    const sub = createInMemoryDurableExecution().schedule('sync', 'opaque', task)
    await vi.advanceTimersByTimeAsync(999)
    expect(task).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1001)
    sub.unsubscribe()
    await vi.advanceTimersByTimeAsync(1000)
    expect(task).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

describe.each([
  { adapter: 'in-memory', create: createInMemoryDurableExecution },
  { adapter: 'in-process', create: createInProcessDurableExecution },
])('$adapter durable execution', ({ create }) => {
  it('exposes the documented kind discriminant', () => {
    const dx = create()
    expect(dx.kind).toBe('in-process')
  })

  it('runs a workflow body with the supplied input', async () => {
    const dx = create()
    const result = await dx.run<number, { x: number; y: number }>(
      'sum',
      async (ctx) => ctx.input.x + ctx.input.y,
      { x: 2, y: 3 }
    )
    expect(result).toBe(5)
  })

  it('passes a context with stable instanceId and name', async () => {
    const dx = create()
    const ctx = await dx.run('named', async (ctx) => ctx, undefined)
    expect(ctx.name).toBe('named')
    expect(ctx.instanceId).toEqual(expect.any(String))
    expect(ctx.instanceId.length).toBeGreaterThan(0)
  })

  it('keeps overlapping runs and standalone calls independent', async () => {
    const dx = create()
    const run = (name: string) =>
      dx.run(
        name,
        async (ctx) => {
          await ctx.waitForEvent('start-' + name)
          const value = await ctx.step('reserve', async () => name)
          dx.emit('ready-' + name, true)
          await ctx.waitForEvent('end-' + name)
          return value
        },
        undefined
      )
    const a = run('A')
    const b = run('B')
    const readyB = dx.waitForEvent('ready-B')
    dx.emit('start-B', true)
    await readyB
    const readyA = dx.waitForEvent('ready-A')
    dx.emit('start-A', true)
    await readyA
    expect(dx.emit('end-A', true)).toBe(true)
    expect(dx.emit('end-B', true)).toBe(true)
    expect(await Promise.all([a, b])).toEqual(['A', 'B'])
    expect(await dx.step('reserve', async () => 'outside')).toBe('outside')
    expect(await dx.step('reserve', async () => 'again')).toBe('again')
  })

  it('shares an in-flight step but lets a later call retry after failure', async () => {
    const dx = create()
    await dx.run(
      'charge',
      async (ctx) => {
        const fn = vi.fn(async () => 'paid').mockRejectedValueOnce(Error('offline'))
        const attempts = await Promise.allSettled([ctx.step('pay', fn), ctx.step('pay', fn)])
        expect(attempts.map((step) => step.status)).toEqual(['rejected', 'rejected'])
        expect(await ctx.step('pay', fn)).toBe('paid')
        expect(fn).toHaveBeenCalledTimes(2)
      },
      undefined
    )
  })

  it('memoizes step results within a run', async () => {
    const dx = create()
    const fn = vi.fn(async () => 'persisted')
    const result = await dx.run(
      'memo',
      async (ctx) => {
        const a = await ctx.step('once', fn)
        const b = await ctx.step('once', fn)
        return [a, b]
      },
      undefined
    )
    expect(fn).toHaveBeenCalledTimes(1)
    expect(result).toEqual(['persisted', 'persisted'])
  })

  it.each([
    ['constant', [10, 10, 10]],
    ['linear', [10, 20, 30]],
    ['exponential', [10, 20, 40]],
  ] as const)('retries failing steps with %s backoff', async (backoff, expected) => {
    const delay = vi.fn(async (_ms: number) => {})
    const dx = create({ delay })
    let attempts = 0
    const result = await dx.run(
      'retry',
      async (ctx) => {
        return ctx.step('flaky', { retries: { limit: 4, delay: '10ms', backoff } }, async () => {
          attempts++
          if (attempts < 4) throw new Error('transient')
          return 'ok'
        })
      },
      undefined
    )
    expect(attempts).toBe(4)
    expect(delay.mock.calls.map(([ms]) => ms)).toEqual(expected)
    expect(result).toBe('ok')
  })

  it('calls a failing step as often as attempts says', async () => {
    const dx = create({ delay: async () => {} })
    for (const attempts of [1, 3]) {
      const fn = vi.fn(async () => Promise.reject(new Error('persistent')))
      const failure = dx.step('fails', { retries: { attempts } }, fn)
      await expect(failure).rejects.toMatchObject({ name: 'DurableStepError', attempts })
      expect(fn).toHaveBeenCalledTimes(attempts)
    }
  })

  it.each([0, -1, 1.5, NaN, Infinity, '2'])('refuses %s attempts', async (attempts) => {
    const fn = vi.fn(async () => 'ok')
    const retries = { attempts } as { attempts: number }
    await expect(create().step('s', { retries }, fn)).rejects.toThrow('attempts must be')
    expect(fn).not.toHaveBeenCalled()
  })

  it('refuses attempts together with limit', async () => {
    const retries = { attempts: 2, limit: 2 } as never
    await expect(create().step('s', { retries }, async () => 'ok')).rejects.toThrow('not both')
  })

  it('throws DurableStepError when retries are exhausted', async () => {
    const dx = create({ delay: async () => {} })
    const cause = new Error('persistent')
    const failure = dx.run(
      'exhaust',
      async (ctx) => {
        return ctx.step('always-fails', { retries: { limit: 2 } }, async () => {
          throw cause
        })
      },
      undefined
    )
    await expect(failure).rejects.toBeInstanceOf(DurableStepError)
    await expect(failure).rejects.toMatchObject({
      name: 'DurableStepError',
      stepName: 'always-fails',
      attempts: 2,
      retryable: true,
      cause,
    })
  })

  it('uses the configured clock and delay for top-level sleeps', async () => {
    const sleeps: number[] = []
    const dx = create({
      now: () => 1000,
      delay: async (ms) => {
        sleeps.push(ms)
      },
    })
    await dx.sleep('100ms')
    await dx.sleepUntil(new Date(1050))
    await dx.sleep('30 days')
    expect(sleeps).toEqual([100, 50, 2_592_000_000])
  })

  it('keeps long sleeps and event deadlines pending until the last timer chunk', async () => {
    vi.useFakeTimers()
    try {
      const dx = create()
      const ms = 30 * 86_400_000
      const awake = vi.fn()
      const timeout = vi.fn()
      void dx.sleep('30 days').then(awake)
      void dx.sleepUntil(new Date(Date.now() + ms)).then(awake)
      void dx.waitForEvent('review', '30 days').catch(timeout)

      await vi.advanceTimersByTimeAsync(ms - 1)
      expect(awake).not.toHaveBeenCalled()
      expect(timeout).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(awake).toHaveBeenCalledTimes(2)
      expect(timeout).toHaveBeenCalledWith(new WaitForEventTimeoutError('review', '30 days'))
      expect(dx.emit('review', 'late')).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('sleeps for the requested duration (string form)', async () => {
    const sleeps: number[] = []
    const dx = create({
      delay: async (ms) => {
        sleeps.push(ms)
      },
    })
    await dx.run(
      'sleeper',
      async (ctx) => {
        await ctx.sleep('500ms')
        await ctx.sleep(250)
        await ctx.sleep('1 second')
      },
      undefined
    )
    expect(sleeps).toEqual([500, 250, 1000])
  })

  it('sleeps until a future date', async () => {
    let nowVal = 1_000_000
    const sleeps: number[] = []
    const dx = create({
      now: () => nowVal,
      delay: async (ms) => {
        sleeps.push(ms)
        nowVal += ms
      },
    })
    await dx.run(
      'until',
      async (ctx) => {
        await ctx.sleepUntil(new Date(nowVal + 750))
      },
      undefined
    )
    expect(sleeps).toEqual([750])
  })

  it('does not sleep when sleepUntil is in the past', async () => {
    const sleeps: number[] = []
    const dx = create({
      now: () => 5_000,
      delay: async (ms) => {
        sleeps.push(ms)
      },
    })
    await dx.run(
      'past',
      async (ctx) => {
        await ctx.sleepUntil(new Date(0))
      },
      undefined
    )
    expect(sleeps).toEqual([])
  })

  it('rejects unrecognised duration strings', async () => {
    const dx = create({ delay: async () => {} })
    await expect(
      dx.run('bad', async (ctx) => ctx.sleep('two fortnights'), undefined)
    ).rejects.toThrow('Unrecognised duration: "two fortnights"')
    for (const duration of ['1w', '1 week', '2 weeks']) {
      await expect(dx.sleep(duration)).rejects.toThrow(`Unrecognised duration: "${duration}"`)
    }
  })

  it('waitForEvent resolves when emit is called with matching name', async () => {
    const dx = create()
    const promise = dx.waitForEvent<number>('Order.placed')
    expect(dx.emit('Order.placed', 42)).toBe(true)
    await expect(promise).resolves.toBe(42)
  })

  it('removes the timeout after delivery and rejects invalid durations before queuing', async () => {
    vi.useFakeTimers()
    try {
      const dx = create()
      const timers = vi.getTimerCount()
      await expect(dx.waitForEvent('decision', 'invalid')).rejects.toThrow(/duration/)
      const pending = dx.waitForEvent('decision', '30 days')
      await vi.advanceTimersByTimeAsync(29 * 86_400_000)
      expect(dx.emit('decision', 'approve')).toBe(true)
      await expect(pending).resolves.toBe('approve')
      expect(vi.getTimerCount()).toBe(timers)
    } finally {
      vi.useRealTimers()
    }
  })

  it('releases losing waits when a race ends so the next run receives its event', async () => {
    vi.useFakeTimers()
    try {
      const dx = create()
      const timers = vi.getTimerCount()
      const first = dx.run(
        'decision',
        (ctx) => Promise.race([ctx.waitForEvent('review', '1 hour'), ctx.waitForEvent('cancel')]),
        undefined
      )
      expect(dx.emit('cancel', 'cancelled')).toBe(true)
      await expect(first).resolves.toBe('cancelled')
      expect(vi.getTimerCount()).toBe(timers)

      const next = dx.run('decision', (ctx) => ctx.waitForEvent('review'), undefined)
      expect(dx.emit('review', 'approved')).toBe(true)
      expect(dx.emit('review', 'duplicate')).toBe(false)
      await expect(next).resolves.toBe('approved')
    } finally {
      vi.useRealTimers()
    }
  })

  it('removes waits from failed runs and preserves other waiters in order', async () => {
    const dx = create()
    const failed = dx.run(
      'aborted',
      async (ctx) => {
        void ctx.waitForEvent('review')
        throw new Error('aborted')
      },
      undefined
    )
    const standalone = dx.waitForEvent('review')
    const other = dx.run('other', (ctx) => ctx.waitForEvent('review'), undefined)
    await expect(failed).rejects.toThrow('aborted')
    expect(dx.emit('review', 'first')).toBe(true)
    expect(dx.emit('review', 'second')).toBe(true)
    expect(dx.emit('review', 'extra')).toBe(false)
    await expect(Promise.all([standalone, other])).resolves.toEqual(['first', 'second'])
  })

  it('rejects a wait registered by a losing race branch after its run finished', async () => {
    const dx = create()
    let resume!: () => void
    const gate = new Promise<void>((resolve) => {
      resume = resolve
    })
    let late!: Promise<unknown>
    await dx.run(
      'cancelled',
      (ctx) => {
        late = gate.then(() => ctx.waitForEvent('review'))
        return Promise.race([Promise.resolve('cancelled'), late])
      },
      undefined
    )
    resume()
    await gate
    const current = dx.run('current', (ctx) => ctx.waitForEvent('review'), undefined)
    expect(dx.emit('review', 'approved')).toBe(true)
    expect(dx.emit('review', 'extra')).toBe(false)
    await expect(current).resolves.toBe('approved')
    await expect(late).rejects.toThrow(/finished/)
  })

  it('waitForEvent times out with WaitForEventTimeoutError', async () => {
    const dx = create()
    await expect(dx.waitForEvent('never', 10)).rejects.toBeInstanceOf(WaitForEventTimeoutError)
  })

  it('emit returns false when no waiter is pending', () => {
    const dx = create()
    expect(dx.emit('nothing', null)).toBe(false)
  })

  it('waitForEvent inside a workflow run resolves via emit', async () => {
    const dx = create()
    const completion = dx.run<string, undefined>(
      'await-event',
      async (ctx) => ctx.waitForEvent<string>('approved'),
      undefined
    )
    expect(dx.emit('approved', 'go')).toBe(true)
    await expect(completion).resolves.toBe('go')
  })

  it('schedule returns a subscription with a stable id and unsubscribe', () => {
    const dx = create()
    const sub = dx.schedule('midnight', '0 0 * * *', async () => undefined)
    expect(typeof sub.id).toBe('string')
    expect(sub.id.length).toBeGreaterThan(0)
    sub.unsubscribe()
    // Calling unsubscribe twice is a no-op, not an error.
    sub.unsubscribe()
  })

  it('top-level step() executes outside a run', async () => {
    const dx = create()
    const fn = vi.fn(async () => 'value')
    const result = await dx.step('once', fn)
    expect(result).toBe('value')
    expect(fn).toHaveBeenCalledTimes(1)
  })
})
