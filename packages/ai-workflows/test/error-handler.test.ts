/** What an error handler of a step can do: retry(), abort(), throw and return */
import { describe, expect, it } from 'vitest'
import { type StepContext, workflow, type WorkflowBuilder } from '../src/workflow-builder.js'

type Builder = WorkflowBuilder<unknown, unknown>

/** Runs a workflow whose first step fails `failures` times, and counts */
function flaky(failures: number) {
  const count = { runs: 0, calls: 0 }
  const fn = async () => {
    if (++count.runs <= failures) throw new Error(`failure ${count.runs}`)
    return { done: count.runs }
  }
  const run = (
    builder: Builder,
    handler: (error: Error, ctx: StepContext) => unknown = (_, ctx) => ctx.retry()
  ) =>
    builder
      .onError(async (error, ctx) => {
        count.calls++
        return (await handler(error, ctx)) as Record<string, unknown>
      })
      .step('next', async () => ({ next: true }))
      .build()
      .execute({ n: 1 })
  return { count, fn, run }
}

describe('ctx.retry()', () => {
  it.each<[string, (fn: () => Promise<{ done: number }>) => Builder, object]>([
    ['parallel()', (fn) => workflow('w').parallel([{ name: 'a', fn }]), { a: { done: 3 } }],
    [
      'loop()',
      (fn) => workflow('w').loop(({ result }) => !result['done'], workflow('body').step('a', fn)),
      { done: 3 },
    ],
    [
      'forEach()',
      (fn) => workflow('w').forEach(() => ['x'], workflow('body').step('a', fn)),
      { forEachResults: [{ done: 3 }] },
    ],
    [
      'a condition',
      (fn) =>
        workflow('w')
          .when(() => true)
          .then(workflow('body').step('a', fn)),
      { done: 3 },
    ],
  ])('runs %s again', async (_name, build, expected) => {
    const { count, fn, run } = flaky(2)
    expect(await run(build(fn))).toMatchObject({ ...expected, next: true })
    expect(count).toEqual({ runs: 3, calls: 2 })
  })

  it('keeps to the time limit of the step', async () => {
    let runs = 0
    const fn = () => (++runs === 1 ? Promise.reject(new Error('x')) : new Promise<object>(() => {}))
    const { run } = flaky(0)
    const errors: string[] = []
    const result = await run(workflow('w').step('a', fn).timeout(5), (error, ctx) => {
      errors.push(error.message)
      return errors.length === 1 ? ctx.retry() : { late: true }
    })
    expect(errors).toEqual(['x', expect.stringMatching(/time/i)])
    expect(result).toMatchObject({ late: true, next: true })
  })

  it('ends with the error of the step if it never succeeds', async () => {
    const { count, fn, run } = flaky(Infinity)
    await expect(run(workflow('w').step('a', fn))).rejects.toThrow('failure 101')
    expect(count.calls).toBe(100)
  })
})

describe('an error handler of a step', () => {
  it('ends the workflow with abort()', async () => {
    const { count, fn, run } = flaky(Infinity)
    const running = run(workflow('w').step('a', fn), (_, ctx) => ctx.abort('stop'))
    await expect(running).rejects.toThrow('stop')
    expect(count).toEqual({ runs: 1, calls: 1 })
  })

  it('ends the workflow with an error, also after a retry', async () => {
    const { count, fn, run } = flaky(Infinity)
    const running = run(workflow('w').step('a', fn), async (_, ctx) => {
      await ctx.retry().catch(() => {
        throw new Error('no use')
      })
    })
    await expect(running).rejects.toThrow('no use')
    expect(count).toEqual({ runs: 2, calls: 1 })
  })

  it('can give a value when a retry fails', async () => {
    const { count, fn, run } = flaky(Infinity)
    const result = await run(workflow('w').step('a', fn), (_, ctx) =>
      ctx.retry().catch(() => ({ value: 'other' }))
    )
    expect(result).toMatchObject({ value: 'other', next: true })
    expect(count).toEqual({ runs: 2, calls: 1 })
  })
})
