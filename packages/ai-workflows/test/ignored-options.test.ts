/** Options which were accepted and had no effect */
import { describe, expect, it, vi } from 'vitest'
import { waitForAny } from '../src/barrier.js'
import { createInMemoryDurableExecution, DurableStepError } from '../src/durable-execution.js'
import { workflow } from '../src/workflow-builder.js'

const never = () => new Promise<never>(() => {})

describe('signal of waitForAny()', () => {
  it('ends the wait', async () => {
    const abort = new AbortController()
    const waiting = waitForAny(1, [never()], { signal: abort.signal })
    abort.abort()
    await expect(waiting).rejects.toThrow('Operation aborted')
  })

  it('ends it at once if it is aborted already', async () => {
    const options = { signal: AbortSignal.abort() }
    await expect(waitForAny(1, [Promise.resolve(1)], options)).rejects.toThrow('Operation aborted')
    await expect(waitForAny(1, [Promise.reject(new Error('x'))], options)).rejects.toThrow(
      'Operation aborted'
    )
  })

  it('has no listener left after the wait', async () => {
    const { signal } = new AbortController()
    const add = vi.spyOn(signal, 'addEventListener')
    const remove = vi.spyOn(signal, 'removeEventListener')
    await waitForAny(1, [Promise.resolve(1)], { signal })
    await waitForAny(1, [never()], { signal, timeout: 1, returnPartialOnTimeout: true })
    expect(add).toHaveBeenCalledTimes(2)
    expect(remove).toHaveBeenCalledTimes(2)
  })
})

describe('timeout of a step in memory', () => {
  it('limits each attempt', async () => {
    const attempt = vi.fn(never)
    const config = { timeout: '5ms', retries: { limit: 2, delay: 0 } } as const
    const error = await createInMemoryDurableExecution()
      .run('w', (ctx) => ctx.step('slow', config, attempt), undefined)
      .catch((error: unknown) => error)
    expect(error).toBeInstanceOf(DurableStepError)
    expect((error as Error).cause).toMatchObject({
      message: 'Step "slow" took longer than 5 ms',
    })
    expect(attempt).toHaveBeenCalledTimes(2)
  })

  it('leaves a step alone that is in time', async () => {
    const dx = createInMemoryDurableExecution()
    const run = dx.run('w', (ctx) => ctx.step('s', { timeout: 1000 }, async () => 1), undefined)
    await expect(run).resolves.toBe(1)
  })
})

describe('timeout() and retry() after a group of steps', () => {
  const slow = workflow('slow').step('wait', never)
  const flaky = () => {
    let calls = 0
    return vi.fn(async () => {
      if (++calls === 1) throw new Error('first call')
      return { ok: true }
    })
  }

  it.each([
    ['loop', workflow('w').loop(() => true, slow)],
    ['forEach', workflow('w').forEach(() => [1], slow)],
    [
      'conditional',
      workflow('w')
        .when(() => true)
        .then(slow),
    ],
  ])('timeout() limits %s', async (name, builder) => {
    const run = builder.timeout(5).build().execute({})
    await expect(run).rejects.toThrow(`Timeout: step "${name}" exceeded 5ms`)
  })

  it.each([
    ['loop()', workflow('w').loop(() => false, slow)],
    ['forEach()', workflow('w').forEach(() => [], slow)],
    [
      'a condition',
      workflow('w')
        .when(() => true)
        .then(slow),
    ],
    [
      'a condition',
      workflow('w')
        .step('a', async () => ({}))
        .retry({ attempts: 2 })
        .when(() => true)
        .then(slow),
    ],
  ])('retry() is refused after %s', (name, builder) => {
    expect(() => builder.retry({ attempts: 2 })).toThrow(`retry() is not supported for ${name}`)
  })

  it('retry() is also refused after the timeout() of a group', () => {
    const builder = workflow('w')
      .loop(() => false, slow)
      .timeout(500)
    expect(() => builder.retry({ attempts: 2 })).toThrow('retry() is not supported for loop()')
  })

  it('onError() after a single condition is that of the condition, as after loop()', async () => {
    const failing = workflow('body').step('x', async () => Promise.reject(new Error('x')))
    const groups = [
      (w: ReturnType<typeof workflow>) => w.when(() => true).then(failing),
      (w: ReturnType<typeof workflow>) => w.loop(() => true, failing),
    ]
    for (const group of groups) {
      const result = await group(workflow('w').timeout(1000))
        .onError(async () => ({ handled: true }))
        .step('after', async () => ({ after: true }))
        .build()
        .execute({})
      expect(result).toEqual({ handled: true, after: true })
    }
  })

  it('retry() repeats the parallel step that failed, not the others', async () => {
    const [good, bad] = [vi.fn(async () => 1), flaky()]
    const steps = [
      { name: 'good', fn: good },
      { name: 'bad', fn: bad },
    ]
    const retry = { attempts: 2, delay: 1 }
    await expect(
      workflow('w').parallel(steps).retry(retry).build().execute({})
    ).resolves.toMatchObject({ good: 1, bad: { ok: true } })
    expect(good).toHaveBeenCalledTimes(1)
    expect(bad).toHaveBeenCalledTimes(2)
  })

  it('the default retry() holds for parallel steps', async () => {
    const bad = flaky()
    const builder = workflow('w').retry({ attempts: 2, delay: 1 })
    await builder
      .parallel([{ name: 'bad', fn: bad }])
      .build()
      .execute({})
    expect(bad).toHaveBeenCalledTimes(2)
  })
})

/** What runs already cannot be stopped, but nothing more is started */
describe('after the end of the time limit', () => {
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  /** Counts the calls, and fails the test if there are more after the end */
  const settles = async (
    run: Promise<unknown>,
    error: string,
    fn: { mock: { calls: unknown[] } }
  ) => {
    await expect(run).rejects.toThrow(error)
    const calls = fn.mock.calls.length
    await wait(60)
    expect(fn.mock.calls.length).toBe(calls)
    return calls
  }
  const step = (ms = 5) => vi.fn(async () => (await wait(ms), {}))

  it.each<[string, (fn: ReturnType<typeof step>) => ReturnType<typeof workflow>]>([
    ['a loop', (fn) => workflow('w').loop(() => true, workflow('b').step('x', fn))],
    [
      'forEach()',
      (fn) => workflow('w').forEach(() => Array(20).fill(0), workflow('b').step('x', fn)),
    ],
    [
      'forEach() with concurrency',
      (fn) =>
        workflow('w').forEach(() => Array(20).fill(0), workflow('b').step('x', fn), {
          concurrency: 2,
        }),
    ],
    [
      'the steps of a condition',
      (fn) =>
        workflow('w')
          .when(() => true)
          .then(
            Array.from({ length: 20 }, (_, i) => `s${i}`).reduce(
              (b, n) => b.step(n, fn),
              workflow('b')
            )
          ),
    ],
  ])('%s starts nothing more', async (_name, build) => {
    const fn = step()
    expect(await settles(build(fn).timeout(18).build().execute({}), 'Timeout', fn)).toBeLessThan(12)
    // The same with the limit of the whole workflow
    const outer = step()
    const all = workflow('all').timeout(18)
    const nested = all.when(() => true).then(build(outer).step('last', outer))
    await settles(nested.build().execute({}), 'Timeout', outer)
  })

  it('a loop ends that never waits for anything', async () => {
    const fn = vi.fn(async () => ({}))
    const run = workflow('w')
      .loop(() => true, workflow('b').step('x', fn))
      .timeout(20)
    await settles(run.build().execute({}), 'Timeout: step "loop" exceeded 20ms', fn)
  })

  it('a parallel step is not tried again', async () => {
    const fn = vi.fn(async () => (await wait(5), Promise.reject(new Error('x'))))
    const run = workflow('w')
      .parallel([{ name: 'a', fn }])
      .retry({ attempts: 5, delay: 10 })
      .timeout(20)
    expect(await settles(run.build().execute({}), 'Timeout', fn)).toBeLessThan(4)
  })

  it('no parallel step or item is tried again when another one has failed for good', async () => {
    const other = vi.fn(async () => Promise.reject(new Error('other')))
    const retry = { attempts: 9, delay: 10, retryIf: (error: Error) => error.message === 'other' }
    const bad = async () => (await wait(15), Promise.reject(new Error('bad')))
    const steps = [
      { name: 'bad', fn: bad },
      { name: 'other', fn: other },
    ]
    await settles(workflow('w').parallel(steps).retry(retry).build().execute({}), 'bad', other)

    const item = workflow('b')
      .retry(retry)
      .step('x', (input) => ((input as { index: number }).index === 0 ? bad() : other()))
    const each = workflow('w').forEach(() => [0, 1], item, { concurrency: 2 })
    await settles(each.build().execute({}), 'bad', other)
  })

  it('an error handler does not go on with retry()', async () => {
    const failing = () => vi.fn(async () => (await wait(5), Promise.reject(new Error('x'))))
    const step = (builder: ReturnType<typeof workflow>, fn: () => Promise<never>, pause = 0) =>
      builder.step('x', fn).onError(async (_error, ctx) => {
        if (pause) await wait(pause)
        return ctx.retry()
      })
    const [inLoop, nested, direct, late] = [failing(), failing(), failing(), failing()]
    const loop = workflow('w').loop(() => true, step(workflow('b'), inLoop))
    await settles(loop.timeout(20).build().execute({}), 'Timeout', inLoop)
    const outer = workflow('w').timeout(20)
    const condition = outer.when(() => true).then(step(workflow('b'), nested))
    const all = condition.step('after', async () => ({}))
    await settles(all.build().execute({}), 'Timeout', nested)
    await settles(step(workflow('w').timeout(20), direct).build().execute({}), 'Timeout', direct)
    const slow = step(workflow('w').timeout(20), late, 30)
    expect(await settles(slow.build().execute({}), 'Timeout', late)).toBe(1)
  })

  it('an error handler does not go on when another item has failed for good', async () => {
    const other = vi.fn(async () => (await wait(2), Promise.reject(new Error('other'))))
    const item = workflow('b')
      .step('x', async (input) =>
        (input as { index: number }).index === 0
          ? (await wait(15), Promise.reject(new Error('bad')))
          : other()
      )
      .onError((error, ctx) => {
        if (error.message === 'bad') throw error
        return ctx.retry()
      })
    // Without retry(), the first item ends at once
    const first = workflow('b').when((ctx) => (ctx.input as { index: number }).index === 0)
    const body = first
      .then(async () => (await wait(15), Promise.reject(new Error('bad'))))
      .when((ctx) => (ctx.input as { index: number }).index === 1)
      .then(item)
    const each = workflow('w').forEach(() => [0, 1], body, { concurrency: 2 })
    await settles(each.build().execute({}), 'bad', other)
  })

  it('a step that blocks past the limit and then fails gives the timeout', async () => {
    const run = workflow('w')
      .timeout(10)
      .step('x', async () => {
        const end = Date.now() + 20
        while (Date.now() < end);
        throw new Error('late')
      })
    const error = await run
      .build()
      .execute({})
      .catch((error: unknown) => error)
    expect(error).toMatchObject({ message: expect.stringContaining('Timeout') })
    expect((error as Error).cause).toMatchObject({ message: 'late' })
  })

  it('a loop without a limit needs no timer', async () => {
    vi.useFakeTimers()
    try {
      const body = workflow('b').step('x', async () => ({}))
      let left = 150
      await workflow('w')
        .loop(() => left-- > 0, body)
        .build()
        .execute({})
      expect(left).toBe(-1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('runs a workflow of a second copy of the package', async () => {
    vi.resetModules()
    const copy = await import('../src/workflow-builder.js')
    expect(copy.workflow).not.toBe(workflow)
    const body = copy.workflow('b').step('x', async () => ({ done: true }))
    const each = workflow('w').forEach(() => [1], body as unknown as ReturnType<typeof workflow>)
    expect(JSON.stringify(await each.build().execute({}))).toContain('"done":true')
  })

  it('no error handler of the steps inside is asked', async () => {
    const handler = vi.fn(async () => ({}))
    const body = workflow('b')
      .step('x', async () => (await wait(5), {}))
      .step('y', async () => ({}))
      .onError(handler)
    const run = workflow('w')
      .loop(() => true, body)
      .timeout(18)
    await expect(run.build().execute({})).rejects.toThrow('Timeout')
    await wait(20)
    expect(handler).not.toHaveBeenCalled()
  })
})
