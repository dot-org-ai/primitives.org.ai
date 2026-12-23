import { WorkerEntrypoint } from 'cloudflare:workers'
import type { Scope } from 'digital-objects/scope'
import { TestWorkflow as Workflow, WorkflowServiceSession, type Env } from '../../../src/worker.js'
import { createCloudflareWorkflowsDurableExecution } from '../../../src/durable-execution-cloudflare.js'
import {
  type AllTiersFailed,
  DurableStep,
  type StepConfig,
} from '../../../src/worker/durable-step.js'
import { DurableGraph, TopologicalExecutor } from '../../../src/worker/topological-executor.js'
import { WorkflowBuilder } from '../../../src/worker/workflow-builder.js'
import { durableScenarios } from './durable-scenarios.js'

type Step = Parameters<Workflow['run']>[1]

/** Diamond graph that records each step function it actually calls */
function diamond(executed: string[], failing?: string) {
  const step = (name: string) => async () => {
    executed.push(name)
    if (name === failing) throw new Error(`${name} interrupted`)
    return { [name]: true }
  }
  // One attempt, so an interruption does not wait for the default Workflows retries
  return DurableGraph.fromBuilder(
    WorkflowBuilder.create('diamond', { retries: { limit: 0, delay: 0 } })
      .step('A', step('A'))
      .step('B', step('B'))
      .dependsOn('A')
      .step('C', step('C'))
      .dependsOn('A')
      .step('D', step('D'))
      .dependsOn('B', 'C')
  )
}

/** Stop after A, store the progress in a real durable step, then resume from what was stored */
async function interruptAndResume(step: Step) {
  const interrupted = new TopologicalExecutor(diamond([], 'B'))
  const error = await interrupted.run(step, {}).then(
    () => undefined,
    (thrown: Error) => thrown.message
  )
  const resumeFrom = await step.do('save-progress', async () => {
    const { completedSteps, results } = interrupted.getStateSnapshot()
    return { completedSteps, results: results as Record<string, { [name: string]: boolean }> }
  })

  const stepsExecuted: string[] = []
  // Workflows numbers repeated step names, so B runs here as a new step
  const resumed = await new TopologicalExecutor(diamond(stepsExecuted), { resumeFrom }).run(
    step,
    {}
  )
  return { error, resumeFrom, stepsExecuted, resumed }
}

/** How often each path calls a step that always fails and has these settings */
async function callsOf(step: Step, name: string, config: StepConfig) {
  const calls = { adapter: 0, durableStep: 0, nested: 0, executor: 0 }
  const fail = (path: keyof typeof calls) => async (): Promise<never> => {
    calls[path]++
    throw new Error('Not today')
  }
  const messages = new Set<string>()
  const settle = (work: Promise<unknown>) =>
    work.catch((error: Error) => void messages.add(error.message))

  const dx = createCloudflareWorkflowsDurableExecution({ binding: () => ({} as never) })
  dx.register('body', (ctx) => ctx.step(`${name}-adapter`, config, fail('adapter')))
  const event = { payload: { __wfName: 'body', __wfInput: null } }
  await settle(dx.entrypointHandler(event, step as never))
  await settle(new DurableStep(`${name}-durable`, config, fail('durableStep')).run(step, {}))
  const outer = new DurableStep(`${name}-outer`, { retries: { limit: 0 } }, (_: unknown, ctx) =>
    ctx!.do(`${name}-nested`, config, fail('nested'))
  )
  await settle(outer.run(step, {}))
  const executor = new TopologicalExecutor()
  await settle(executor.addStep(`${name}-topo`, [], fail('executor'), config).run(step, {}))
  return { ...calls, messages: [...messages] }
}

const scenarios: Record<string, (step: Step) => Promise<unknown>> = {
  ...durableScenarios,
  'short-durations-test': async (step) => {
    const elapsed = async (wait: () => Promise<unknown>) => {
      const started = Date.now()
      const outcome = await wait().then(
        () => 'done',
        (error: Error) => error.name
      )
      return { outcome, ms: Date.now() - started }
    }
    const dx = createCloudflareWorkflowsDurableExecution({ binding: () => ({} as never) })
    dx.register('body', async (ctx) => ({
      sleep: await elapsed(() => ctx.sleep('500ms')),
      sleepLong: await elapsed(() => ctx.sleep('1 second')),
      event: await elapsed(() => ctx.waitForEvent('never', '500ms')),
      noTime: await elapsed(() => ctx.waitForEvent('never', '0ms')),
      zero: await elapsed(() => ctx.waitForEvent('never', 0)),
    }))
    const event = { payload: { __wfName: 'body', __wfInput: null } }
    const body = (await dx.entrypointHandler(event, step as never)) as Record<string, unknown>
    const inStep = await new DurableStep('naps', async (_: unknown, ctx) =>
      elapsed(() => ctx!.sleep('nap', '500ms'))
    ).run(step, {})
    const until = await new DurableStep('until', async (_: unknown, ctx) => ({
      date: await elapsed(() => ctx!.sleepUntil('date', new Date(Date.now() + 500))),
      timestamp: await elapsed(() => ctx!.sleepUntil('timestamp', Date.now() + 500)),
    })).run(step, {})
    return { ...body, inStep, untilDate: until.date, untilTimestamp: until.timestamp }
  },
  'no-binding-test': (step) =>
    DurableStep.cascade<unknown, unknown>('no-binding', {
      generative: (_input, { ai }) => ai.run('model', { messages: [] }),
      human: (_input, { requestHumanReview }) => requestHumanReview({ type: 'approval', data: 1 }),
    })
      .run(step, {})
      .then(
        ({ tier, value }) => ({ tier, value }),
        (error: AllTiersFailed) => error.history.map((result) => String(result.error?.message))
      ),
  'retry-delays-test': async (step) => {
    const settings: Record<string, StepConfig> = {
      zero: { retries: { limit: 1, delay: 0 } },
      'zero-text': { retries: { limit: 1, delay: '0' } },
      short: { retries: { limit: 1, delay: '5ms' }, timeout: '30s' },
      long: { retries: { limit: 1, delay: '1 second' }, timeout: '1 minute' },
      once: { retries: { limit: 0 } },
    }
    const results: Record<string, unknown> = {}
    for (const [name, config] of Object.entries(settings))
      results[name] = await callsOf(step, name, config)
    return results
  },
  'default-retries-test': async (step) => {
    const attempts: number[] = []
    let retries: number | undefined
    const failing = new DurableStep('failing', async (_input: unknown, ctx) => {
      attempts.push(ctx!.metadata.attempt)
      retries = ctx!.metadata.retries
      throw new Error('Not today')
    })
    await failing.run(step, {}).catch(() => {})
    return { attempts, retries }
  },
  'tier-timeout-test': async (step) => {
    const never = () => new Promise<never>(() => {})
    const { tier, history } = await DurableStep.cascade('tier-timeouts', {
      code: never,
      generative: never,
      human: async () => 'done',
      timeouts: { generative: 50 },
      tierConfig: { code: { timeout: 50 }, generative: { timeout: 60_000 } },
    }).run(step, {})
    const timedOut = history.filter((result) => result.timedOut)
    return { tier, timedOut: timedOut.map((result) => [result.tier, result.error?.message]) }
  },
  'cascade-calls-test': async (step) => {
    // The handlers count their own calls, whoever makes them
    const calls = { code: 0, generative: 0, agentic: 0 }
    const { tier, history } = await DurableStep.cascade('calls', {
      code: async () => {
        calls.code++
        throw new Error('Not here')
      },
      generative: async () => {
        calls.generative++
        throw new Error('Nor here')
      },
      agentic: async () => {
        calls.agentic++
        return new Promise<never>(() => {})
      },
      human: async () => 'done',
      timeouts: { agentic: 50 },
      tierConfig: { generative: { retries: { limit: 2 } } },
    }).run(step, {})
    return { calls, tier, attempts: history.map((result) => [result.tier, result.attempts]) }
  },
  'cascade-waits-test': async (step) => {
    // Notes each wait and passes it on to the step of Workflows
    const waits: Array<[name: string, duration: unknown]> = []
    const noting = {
      do: (name: string, config: never, callback: never) => step.do(name, config, callback),
      sleep: (name: string, duration: number) => {
        waits.push([name, duration])
        return step.sleep(name, duration)
      },
    } as unknown as Step
    const started = Date.now()
    for (const backoff of ['constant', 'linear', 'exponential', undefined] as const) {
      await DurableStep.cascade(`waits-${backoff}`, {
        code: async () => {
          throw new Error('Not here')
        },
        human: async () => 'done',
        tierConfig: { code: { retries: { limit: 3, delay: 100, ...(backoff && { backoff }) } } },
      }).run(noting, {})
    }
    return { waits, ms: Date.now() - started }
  },
  'topo-exec-test': async (step) => {
    const result = await new TopologicalExecutor(diamond([])).run(step, {})
    return { executionOrder: result.executionOrder, stepResults: result.results }
  },
  'persist-test': async (step) => {
    const executor = new TopologicalExecutor(diamond([]))
    const result = await executor.run(step, {})
    return {
      checkpointedSteps: executor.getStateSnapshot().completedSteps,
      allCompleted: result.status === 'complete',
    }
  },
  'topo-resume-test': async (step) => {
    const { error, resumeFrom, stepsExecuted } = await interruptAndResume(step)
    return {
      error,
      resumedFromStep: stepsExecuted[0],
      stepsSkipped: resumeFrom.completedSteps,
      stepsExecuted,
    }
  },
  'real-workflow-exec': async (step) => {
    const result = await new TopologicalExecutor(diamond([])).run(step, {})
    return { finalResult: result['D'], executionComplete: result.status === 'complete' }
  },
  'topo-durability-test': async (step) => {
    const { resumeFrom, resumed } = await interruptAndResume(step)
    return {
      checkpoints: resumeFrom.completedSteps.length,
      recoveredState:
        resumed.status === 'complete' &&
        JSON.stringify(resumed['A']) === JSON.stringify(resumeFrom.results['A']),
    }
  },
  'topo-concurrency-test': async (step) => {
    let running = 0
    let peak = 0
    const executor = new TopologicalExecutor({ maxConcurrency: 2 })
    for (const id of ['A', 'B', 'C', 'D', 'E']) {
      executor.addStep(id, [], async () => {
        peak = Math.max(peak, ++running)
        await new Promise((resolve) => setTimeout(resolve, 20))
        running--
        return id
      })
    }
    const { succeeded } = await executor.run(step, {})
    return { peak, succeeded }
  },
  'topo-dependency-timeout-test': async (step) => {
    let finishSlow!: () => void
    const dependentRan = new Promise<void>((resolve) => (finishSlow = resolve))
    const graph = DurableGraph.fromBuilder(
      WorkflowBuilder.create('dependency-timeout')
        .step('slow', async () => {
          await dependentRan
          return { late: true }
        })
        .step('dependent', async (_input, ctx) => {
          finishSlow()
          return { saw: Object.keys(ctx.results) }
        })
        .dependsOn('slow', { type: 'soft', timeout: 50 })
    )
    const { results } = await graph.execute(step, {})
    return { results }
  },
  'durable-step-integration': async (step) => {
    // Each DurableStep makes a nested durable call through its own StepContext
    const nested = (name: string) =>
      new DurableStep(name, async (_input: unknown, ctx) =>
        ctx!.do(`${name}-nested`, async () => ({ id: ctx!.metadata.id }))
      )
    const graph = DurableGraph.fromBuilder(
      WorkflowBuilder.create('durable-steps')
        .step(nested('first'))
        .step(nested('second'))
        .dependsOn('first')
    )
    const executor = new TopologicalExecutor(graph)
    const { results } = await executor.run(step, {})
    return {
      stepsDurable: ['first', 'second'].every(
        (name) => (results[name] as { id: string }).id === name
      ),
      allStepsCheckpointed:
        executor.getStateSnapshot().completedSteps.length === executor.getStepCount(),
    }
  },
}

export { WorkflowService, WorkflowStateDO } from '../../../src/worker.js'

export const scopeOf = (tenant: string): Scope => ({
  tenant,
  env: 'test',
  ns: 'shop',
  branch: 'main',
  variant: 'control',
})

/** A host with several tenants. The binding of each client Worker names its tenant. */
export class TenantHost extends WorkerEntrypoint<Env, { tenant: string }> {
  open() {
    return new WorkflowServiceSession(this.env, { scope: scopeOf(this.ctx.props.tenant) })
  }
}
export { NS, DigitalObjectsWorker } from 'digital-objects/worker'

// Miniflare reports the errored terminal status but drops the exception and its history.
// Record the actual exception in local test storage and propagate it to the runtime.
export class TestWorkflow extends Workflow {
  override async run(...args: Parameters<Workflow['run']>) {
    const scenario = Object.keys(scenarios).find((prefix) => args[0].instanceId.startsWith(prefix))
    if (scenario) return scenarios[scenario]!(args[1])

    try {
      return await super.run(...args)
    } catch (error) {
      const { CASCADE_FAILURES } = this.env as Env & { CASCADE_FAILURES: KVNamespace }
      await CASCADE_FAILURES.put(
        args[0].instanceId,
        JSON.stringify({
          ...(error as Error),
          name: (error as Error).name,
          message: (error as Error).message,
        })
      )
      throw error
    }
  }
}
