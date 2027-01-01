/**
 * Concurrency limits, dependency timeouts and in-process step timeouts.
 * Steps are held open by promises the test controls, so nothing depends on machine speed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { DependencyTimeoutError } from '../src/worker/step-scheduler.js'
import {
  DurableGraph,
  TopologicalExecutor,
  type ExecutorConfig,
} from '../src/worker/topological-executor.js'
import type { StepConfig, WorkflowStep } from '../src/worker/durable-step.js'
import { WorkflowBuilder, type BuiltWorkflow } from '../src/worker/workflow-builder.js'

function deferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/** A workflow step that runs callbacks directly and stores results by name, as an instance does */
function memoizingStep(stored = new Map<string, unknown>()) {
  const configs = new Map<string, StepConfig>()
  const step = {
    do: async (name: string, ...rest: unknown[]) => {
      const callback = rest.pop() as () => Promise<unknown>
      if (rest[0]) configs.set(name, rest[0] as StepConfig)
      if (!stored.has(name)) stored.set(name, await callback())
      return stored.get(name)
    },
    sleep: async () => {},
    sleepUntil: async () => {},
  } as WorkflowStep
  return { step, stored, configs }
}

const tick = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe.each(['in process', 'durable'])('maxConcurrency, %s', (mode) => {
  const run = (executor: TopologicalExecutor) =>
    mode === 'durable' ? executor.run(memoizingStep().step, {}) : executor.run({})

  function tracked(ids: string[], config: ExecutorConfig, failing?: string) {
    const running = new Set<string>()
    const started: string[] = []
    const gates = new Map(ids.map((id) => [id, deferred()]))
    let peak = 0
    const executor = new TopologicalExecutor(config)
    for (const id of ids) {
      executor.addStep(id, [], async () => {
        running.add(id)
        started.push(id)
        peak = Math.max(peak, running.size)
        await gates.get(id)!.promise
        running.delete(id)
        if (id === failing) throw new Error(`${id} failed`)
        return id
      })
    }
    return { executor, started, gates, peak: () => peak }
  }
  const ids = ['a', 'b', 'c', 'd', 'e']

  it('never runs more steps at once than the limit, and reaches it', async () => {
    const { executor, started, gates, peak } = tracked(ids, { maxConcurrency: 2 })
    const result = run(executor)
    await tick()
    expect(started).toEqual(['a', 'b'])

    // A free slot goes to the next step without waiting for the other one
    gates.get('b')!.resolve()
    await tick()
    expect(started).toEqual(['a', 'b', 'c'])

    for (const gate of gates.values()) gate.resolve()
    expect((await result).succeeded.sort()).toEqual(ids)
    expect(peak()).toBe(2)
  })

  it('runs a whole level at once without a limit', async () => {
    const { executor, gates, peak } = tracked(ids, {})
    const result = run(executor)
    await tick()
    expect(peak()).toBe(5)
    for (const gate of gates.values()) gate.resolve()
    await result
  })

  it('does not start queued steps after a failure', async () => {
    const { executor, started, gates } = tracked(ids, { maxConcurrency: 2 }, 'a')
    const result = expect(run(executor)).rejects.toThrow('a failed')
    await tick()
    gates.get('a')!.resolve()
    await result
    gates.get('b')!.resolve()
    await tick()
    expect(started).toEqual(['a', 'b'])
  })

  it('frees the slot of a failed step with continueOnError', async () => {
    const { executor, gates, peak } = tracked(
      ids,
      { maxConcurrency: 1, continueOnError: true },
      'a'
    )
    for (const gate of gates.values()) gate.resolve()
    const result = await run(executor)
    expect(result.failed).toEqual(['a'])
    expect(result.succeeded).toEqual(['b', 'c', 'd', 'e'])
    expect(peak()).toBe(1)
  })
})

describe('maxConcurrency', () => {
  it.each([0, -1, 1.5, NaN])('rejects %s', (maxConcurrency) => {
    expect(() => new TopologicalExecutor({ maxConcurrency })).toThrow(RangeError)
  })
})

type RunWorkflow = (workflow: BuiltWorkflow) => Promise<Record<string, unknown>>
const runners: Array<[string, RunWorkflow]> = [
  ['BuiltWorkflow.execute()', (workflow) => workflow.execute({})],
  [
    'TopologicalExecutor in process',
    async (workflow) =>
      (await new TopologicalExecutor(DurableGraph.fromBuilt(workflow)).run({})).results,
  ],
  [
    'TopologicalExecutor durable',
    async (workflow) =>
      (await DurableGraph.fromBuilt(workflow).execute(memoizingStep().step, {})).results,
  ],
]

describe.each(runners)('dependency timeout, %s', (_name, run) => {
  function workflow(type: 'hard' | 'soft') {
    const slow = deferred<string>()
    const dependent = vi.fn(async (_input: unknown, ctx: { results: object }) =>
      Object.keys(ctx.results)
    )
    const built = WorkflowBuilder.create('timeouts')
      .step('slow', () => slow.promise)
      .step('dependent', dependent)
      .dependsOn('slow', { type, timeout: '5 seconds' })
      .build()
    return { slow, dependent, built }
  }

  it('fails a hard dependent when the time is up', async () => {
    const { built, dependent } = workflow('hard')
    const outcome = run(built).then(
      () => undefined,
      (error: unknown) => error
    )
    let settled = false
    void outcome.then(() => (settled = true))

    await vi.advanceTimersByTimeAsync(4_999)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)

    const error = await outcome
    expect(error).toBeInstanceOf(DependencyTimeoutError)
    expect(error).toMatchObject({ step: 'dependent', dependency: 'slow', timeout: 5_000 })
    expect(dependent).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('runs a soft dependent without the result, and still returns the late result', async () => {
    const { built, dependent, slow } = workflow('soft')
    const result = run(built)

    await vi.advanceTimersByTimeAsync(4_999)
    expect(dependent).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(dependent).toHaveBeenCalledOnce()

    slow.resolve('late')
    expect(await result).toEqual({ dependent: [], slow: 'late' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('clears the timer when the dependency finishes in time', async () => {
    const { built, slow } = workflow('hard')
    const result = run(built)
    await vi.advanceTimersByTimeAsync(1_000)
    slow.resolve('done')
    expect(await result).toEqual({ slow: 'done', dependent: ['slow'] })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('clears the timer when the run fails first', async () => {
    const { built, slow } = workflow('hard')
    const result = expect(run(built)).rejects.toThrow('broken')
    await tick()
    slow.reject(new Error('broken'))
    await result
    expect(vi.getTimerCount()).toBe(0)
  })

  it('fails at the deadline even while another dependency is still running', async () => {
    const never = new Promise<string>(() => {})
    const built = WorkflowBuilder.create('two')
      .step('other', () => never)
      .step('slow', () => never)
      .step('dependent', async () => 1)
      .dependsOn('other')
      .dependsOn('slow', { timeout: 100 })
      .build()
    const result = expect(run(built)).rejects.toThrow(DependencyTimeoutError)
    await vi.advanceTimersByTimeAsync(100)
    await result
  })

  it('measures from the start of the dependency, not of the run', async () => {
    const first = deferred()
    const slow = deferred<string>()
    const built = WorkflowBuilder.create('chain')
      .step('first', () => first.promise)
      .step('slow', () => slow.promise)
      .dependsOn('first')
      .step('dependent', async () => 'ran')
      .dependsOn('slow', { timeout: 1_000 })
      .build()
    const result = run(built)
    await vi.advanceTimersByTimeAsync(5_000)
    first.resolve()
    await vi.advanceTimersByTimeAsync(900)
    slow.resolve('in time')
    expect(await result).toMatchObject({ dependent: 'ran' })
  })
})

describe('dependency timeout reporting', () => {
  it('records the failure and blocks later steps with continueOnError', async () => {
    const slow = deferred<string>()
    const executor = new TopologicalExecutor({ continueOnError: true })
      .addStep('slow', [], () => slow.promise)
      .addStepWithTypes('dependent', [{ id: 'slow', timeout: 50 }], async () => 1)
      .addStep('last', ['dependent'], async () => 2)
    const run = executor.run({})
    await vi.advanceTimersByTimeAsync(50)
    slow.resolve('late')

    const result = await run
    expect(result.failed).toEqual(['dependent'])
    expect(result.errors['dependent']).toBeInstanceOf(DependencyTimeoutError)
    expect(result.blocked).toEqual(['last'])
    expect(result.succeeded).toEqual(['slow'])
    expect(result.affectedChains).toEqual([['slow', 'dependent', 'last']])
  })

  it('makes the same decision when Workflows replays the run', async () => {
    const slow = deferred<string>()
    const graph = () =>
      DurableGraph.fromBuilder(
        WorkflowBuilder.create('replay')
          .step('slow', () => slow.promise)
          .step('dependent', async () => 1)
          .dependsOn('slow', { timeout: 50 })
      )
    const first = memoizingStep()
    const interrupted = expect(graph().execute(first.step, {})).rejects.toThrow(
      DependencyTimeoutError
    )
    await vi.advanceTimersByTimeAsync(50)
    await interrupted
    slow.resolve('late')
    await tick()
    expect(first.stored.get('slow')).toBe('late')

    await expect(graph().execute(memoizingStep(first.stored).step, {})).rejects.toThrow(
      DependencyTimeoutError
    )
  })

  it('counts a timed-out dependency toward maxConcurrency while it runs', async () => {
    const slow = deferred<string>()
    const dependent = vi.fn(async () => 1)
    const executor = new TopologicalExecutor({ maxConcurrency: 1 })
      .addStep('slow', [], () => slow.promise)
      .addStepWithTypes('dependent', [{ id: 'slow', type: 'soft', timeout: 50 }], dependent)
    const run = executor.run({})
    await vi.advanceTimersByTimeAsync(100)
    expect(dependent).not.toHaveBeenCalled()
    slow.resolve('late')
    await run
    expect(dependent).toHaveBeenCalledOnce()
  })

  it('rejects an invalid duration before running any step', async () => {
    const root = vi.fn(async () => 1)
    const built = WorkflowBuilder.create('invalid')
      .step('root', root)
      .step('dependent', async () => 2)
      .dependsOn('root', { timeout: 'soon' })
      .build()
    await expect(built.execute({})).rejects.toThrow('Unrecognised duration')
    await expect(DurableGraph.fromBuilt(built).execute(memoizingStep().step, {})).rejects.toThrow(
      'Unrecognised duration'
    )
    expect(root).not.toHaveBeenCalled()
  })
})

describe('in-process step timeout', () => {
  it('fails the attempt, retries it, and clears its timers', async () => {
    const attempts = vi
      .fn<() => Promise<string>>()
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValueOnce('second')
    const run = new TopologicalExecutor()
      .addStep('A', [], attempts, { timeout: '1 second', retries: { limit: 1 } })
      .run({})
    await vi.advanceTimersByTimeAsync(999)
    expect(attempts).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)

    expect((await run).results).toEqual({ A: 'second' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('reports the timeout once retries are used up', async () => {
    const run = new TopologicalExecutor()
      .addStep('A', [], () => new Promise(() => {}), { timeout: 100 })
      .run({})
    const result = expect(run).rejects.toThrow('Step "A" timed out after 100ms')
    await vi.advanceTimersByTimeAsync(100)
    await result
  })
})
