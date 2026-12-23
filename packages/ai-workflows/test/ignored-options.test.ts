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
