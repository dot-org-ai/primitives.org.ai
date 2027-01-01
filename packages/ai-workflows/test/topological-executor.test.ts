/**
 * TopologicalExecutor and DurableGraph behavior that needs no Cloudflare binding.
 * test/worker/topological-executor.test.ts covers the Workers runtime.
 */
import { describe, it, expect, vi } from 'vitest'
import {
  DurableGraph,
  TopologicalExecutor,
  type StepExecutor,
} from '../src/worker/topological-executor.js'
import { DurableStep, type StepConfig, type WorkflowStep } from '../src/worker/durable-step.js'
import { WorkflowBuilder } from '../src/worker/workflow-builder.js'

/** Records what is passed to step.do() */
function recordingStep() {
  const calls: Array<{ name: string; config: StepConfig | undefined }> = []
  const step = {
    do: async (name: string, ...rest: unknown[]) => {
      const callback = rest.pop() as () => Promise<unknown>
      calls.push({ name, config: rest[0] as StepConfig | undefined })
      return callback()
    },
    sleep: async () => {},
    sleepUntil: async () => {},
  } as WorkflowStep
  return { step, calls }
}

const fail = (message: string) => async () => {
  throw new Error(message)
}

describe('DurableGraph.fromBuilder()', () => {
  it('passes step settings to step.do(), falling back to workflow defaults', async () => {
    const graph = DurableGraph.fromBuilder(
      WorkflowBuilder.create('settings', { timeout: '1 minute', retries: { limit: 2 } })
        .step('defaults', async () => 1)
        .step('own', async () => 2)
        .timeout('5 seconds')
    )
    const { step, calls } = recordingStep()

    await graph.execute(step, {})

    const retries = { limit: 2, delay: 10_000 }
    expect(calls).toEqual([
      { name: 'defaults', config: { timeout: '1 minute', retries } },
      { name: 'own', config: { timeout: '5 seconds', retries } },
    ])
  })

  it('uses the error handler result once the step has failed', async () => {
    const graph = DurableGraph.fromBuilder(
      WorkflowBuilder.create('handler')
        .step('A', async () => 'a')
        .step('B', fail('B failed'))
        .dependsOn('A')
        .onError((error, ctx) => `${ctx.getStepResult('A')}: ${error.message}`)
        .step('C', async (_input, ctx) => ctx.getStepResult('B'))
        .dependsOn('B')
    )
    const { step, calls } = recordingStep()

    const result = await graph.execute(step, {})

    expect(result['C']).toBe('a: B failed')
    expect(result.status).toBe('complete')
    expect(calls.map(({ name }) => name)).toEqual(['A', 'B', 'B:on-error', 'C'])
  })

  it('runs a step whose soft dependency failed', async () => {
    const graph = DurableGraph.fromBuilder(
      WorkflowBuilder.create('soft')
        .step('optional', fail('unavailable'))
        .step('report', async (_input, ctx) => Object.keys(ctx.results))
        .dependsOn('optional', { type: 'soft' })
    )

    const result = await new TopologicalExecutor(graph, { continueOnError: true }).run({})

    expect(result['report']).toEqual([])
    expect(result.blocked).toEqual([])
    expect(result.failed).toEqual(['optional'])
  })

  it('gives a DurableStep its StepContext', async () => {
    const graph = DurableGraph.fromBuilder(
      WorkflowBuilder.create('durable-step').step(
        new DurableStep('fetch', { retries: { limit: 3 } }, async (_input: unknown, ctx) =>
          ctx!.do('nested', async () => ctx!.metadata)
        )
      )
    )
    const { step, calls } = recordingStep()

    const result = await graph.execute(step, {})

    expect(result['fetch']).toEqual({ id: 'fetch', attempt: 1, retries: 3 })
    expect(calls.map(({ name }) => name)).toEqual(['fetch', 'nested'])
  })

  it.each([
    [{ retries: { limit: 0 } }, { retries: { limit: 0, delay: 10_000 } }],
    [{ retries: { limit: 2, delay: 0 } }, { retries: { limit: 2, delay: '0 seconds' } }],
    [
      { retries: { limit: 2, delay: '5 s', backoff: 'linear' }, timeout: '500ms' },
      { retries: { limit: 2, delay: 5_000, backoff: 'linear' }, timeout: 500 },
    ],
    [
      { retries: { limit: 2, delay: '1 month' }, timeout: '2 minutes' },
      { retries: { limit: 2, delay: '1 month' }, timeout: '2 minutes' },
    ],
  ] as [StepConfig, StepConfig][])(
    'gives Workflows %j in a form it accepts',
    async (config, expected) => {
      const { step, calls } = recordingStep()
      const nested = new DurableStep('B', config, async (_input: unknown, ctx) =>
        ctx!.do('C', config, async () => 1)
      )
      await nested.run(step, {})
      await new TopologicalExecutor().addStep('A', [], async () => 1, config).run(step, {})

      expect(calls).toEqual(['B', 'C', 'A'].map((name) => ({ name, config: expected })))
    }
  )

  it('takes the number of the attempt from Workflows, which outlives a restart', async () => {
    const attempts: number[] = []
    const executor = new TopologicalExecutor().addStep(
      'A',
      [],
      async (_input, _results, { attempt, step }) => {
        attempts.push(attempt, step.metadata.attempt)
        throw new Error('Not today')
      }
    )
    /** Calls the step once for each number, as Workflows does after it made the calls before */
    const run = async (...numbers: (number | undefined)[]) => {
      const { step } = recordingStep()
      step.do = async (_name: string, ...rest: unknown[]) => {
        const callback = rest.pop() as (context?: { attempt: number }) => Promise<never>
        let failure: unknown
        for (const attempt of numbers)
          await callback(attempt === undefined ? undefined : { attempt }).catch((error) => {
            failure = error
          })
        throw failure
      }
      await executor.run(step, {}).catch(() => {})
      return attempts.splice(0)
    }

    expect(await run(3, 4)).toEqual([3, 3, 4, 4])
    // An engine that passes nothing
    expect(await run(undefined, undefined)).toEqual([1, 1, 2, 2])
  })

  it('gives onError the number of the attempt that failed last', async () => {
    const seen: number[] = []
    const executor = new TopologicalExecutor().addDefinition({
      id: 'A',
      dependencies: [],
      executor: fail('down'),
      config: undefined,
      onError: (_error, _input, _results, { attempt }) => seen.push(attempt),
    })
    const { step } = recordingStep()
    const { do: run } = step
    step.do = (async (name: string, ...rest: unknown[]) => {
      const callback = rest.pop() as (context: { attempt: number }) => Promise<unknown>
      return run(name, () => callback({ attempt: name === 'A' ? 4 : 1 }))
    }) as WorkflowStep['do']
    await executor.run(step, {}).catch(() => {})
    expect(seen).toEqual([4])
  })

  it.each([
    ['nothing', undefined, 5, 0],
    ['a timeout', { timeout: 1_000 }, 5, 0],
    ['a limit of 0', { retries: { limit: 0 } }, 0, 0],
    ['a limit of 2', { retries: { limit: 2 } }, 2, 2],
  ])('reports the retries that apply with %s set', async (_, config, inWorkflows, here) => {
    const executor = new TopologicalExecutor()
    executor.addStep('A', [], async (_input, _results, { step }) => step.metadata.retries, config)

    expect((await executor.run(recordingStep().step, {}))['A']).toBe(inWorkflows)
    expect((await executor.run({}))['A']).toBe(here)
  })
})

describe('DurableGraph.validate()', () => {
  it('returns missing dependencies unless strict', () => {
    const graph = new DurableGraph().addStep('A', async () => 1, ['missing'])

    expect(graph.validate()).toEqual({
      valid: false,
      errors: ["Step 'A' depends on missing step 'missing'"],
    })
    expect(() => graph.validate({ strict: true })).toThrow(/missing/i)
  })
})

describe('TopologicalExecutor.run()', () => {
  it('still accepts steps added directly and a workflow step', async () => {
    const executor = new TopologicalExecutor<{ value: number }>({
      defaultStepConfig: { timeout: 1000 },
    })
      .addStep('double', [], async ({ value }) => value * 2)
      .addStep(
        'add',
        ['double'],
        async ({ value }, results) => value + (results['double'] as number)
      )
    const { step, calls } = recordingStep()

    const result = await executor.run(step, { value: 2 })

    expect(result.results).toEqual({ double: 4, add: 6 })
    expect(result.executionOrder).toEqual(['double', 'add'])
    expect(result.metrics.levelDurations).toHaveLength(2)
    expect(calls[0]).toEqual({ name: 'double', config: { timeout: 1000 } })
  })

  it('treats a lone workflow step as a durable run, not as input', async () => {
    const received = vi.fn(async () => 1)
    const { step, calls } = recordingStep()

    await new TopologicalExecutor().addStep('A', [], received).run(step)

    expect(calls).toHaveLength(1)
    expect(received).toHaveBeenCalledWith(undefined, expect.anything(), expect.anything())
  })

  it('retries in process and reports the original error', async () => {
    const attempts: number[] = []
    const executor = new TopologicalExecutor().addStep(
      'flaky',
      [],
      async (_input, _results, { attempt }) => {
        attempts.push(attempt)
        throw new Error('still down')
      },
      { retries: { limit: 2 } }
    )

    await expect(executor.run({})).rejects.toThrow(/^still down$/)
    // The first attempt plus two retries, as in Cloudflare Workflows
    expect(attempts).toEqual([1, 2, 3])
  })

  it('keeps step outputs readable when an ID matches a report field', async () => {
    const result = await new TopologicalExecutor().addStep('status', [], async () => 'mine').run({})

    expect(result.status).toBe('complete')
    expect(result.results['status']).toBe('mine')
  })

  it('reports failed when no step succeeds', async () => {
    const executor = new TopologicalExecutor({ continueOnError: true })
      .addStep('A', [], fail('A failed'))
      .addStep('B', ['A'], async () => 1)

    const result = await executor.run({})

    expect(result.status).toBe('failed')
    expect(result.affectedChains).toEqual([['A', 'B']])
  })

  it('lists one affected chain per last blocked step in a deeply connected graph', async () => {
    const executor = new TopologicalExecutor({ continueOnError: true }).addStep('0', [], fail('no'))
    let previous = ['0']
    for (let level = 1; level <= 20; level++) {
      const current = [`${level}a`, `${level}b`, `${level}c`]
      for (const id of current) executor.addStep(id, previous, async () => 1)
      previous = current
    }

    const { affectedChains } = await executor.run({})

    expect(affectedChains.map((chain) => chain.at(-1)).sort()).toEqual(['20a', '20b', '20c'])
    expect(affectedChains.every((chain) => chain.length === 21)).toBe(true)
  })
})

describe('resuming', () => {
  function interruptible() {
    const executed: string[] = []
    let healthy = false
    const record =
      (id: string): StepExecutor =>
      async () => {
        executed.push(id)
        if (id === 'B' && !healthy) throw new Error('interrupted')
        return id
      }
    const graph = new DurableGraph()
      .addStep('A', record('A'))
      .addStep('B', record('B'), ['A'])
      .addStep('C', record('C'), ['B'])
    return { graph, executed, recover: () => (healthy = true) }
  }

  it('continues after the last completed step with enableCheckpoints', async () => {
    const { graph, executed, recover } = interruptible()
    const executor = new TopologicalExecutor(graph, { enableCheckpoints: true })
    await expect(executor.run({})).rejects.toThrow('interrupted')
    recover()

    const result = await executor.run({})

    expect(executed).toEqual(['A', 'B', 'B', 'C'])
    expect(result.results).toEqual({ A: 'A', B: 'B', C: 'C' })
    expect(result.executionOrder).toEqual(['B', 'C'])
  })

  it('starts over without enableCheckpoints', async () => {
    const { graph, executed, recover } = interruptible()
    const executor = new TopologicalExecutor(graph)
    await expect(executor.run({})).rejects.toThrow('interrupted')
    recover()

    await executor.run({})

    expect(executed).toEqual(['A', 'B', 'A', 'B', 'C'])
  })

  it('resumes a new executor from a stored snapshot', async () => {
    const { graph, executed, recover } = interruptible()
    const first = new TopologicalExecutor(graph)
    await expect(first.run({})).rejects.toThrow('interrupted')
    const resumeFrom = JSON.parse(JSON.stringify(first.getStateSnapshot()))
    recover()

    const result = await new TopologicalExecutor(graph, { resumeFrom }).run({})

    expect(executed).toEqual(['A', 'B', 'B', 'C'])
    expect(result.succeeded).toEqual(['A', 'B', 'C'])
  })

  it('does not carry checkpoints between Workflows instances', async () => {
    const { graph, executed, recover } = interruptible()
    recover()
    const executor = new TopologicalExecutor(graph, { enableCheckpoints: true })

    await executor.run(recordingStep().step, {})
    await executor.run(recordingStep().step, {})

    expect(executed).toEqual(['A', 'B', 'C', 'A', 'B', 'C'])
  })
})
