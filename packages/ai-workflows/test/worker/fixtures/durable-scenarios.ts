/** What DurableStep and its cascade do in a real workflow. Every result is measured or recorded. */
import type { TestWorkflow } from '../../../src/worker.js'
import type { FiveWHEvent } from '../../../src/cascade-context.js'
import {
  DurableStep,
  type CascadeResult,
  type StepConfig,
} from '../../../src/worker/durable-step.js'

type Step = Parameters<TestWorkflow['run']>[1]
type Call = { name: string; config?: StepConfig }
type AnyDo = (name: string, ...rest: unknown[]) => Promise<unknown>

/** The same step, which also records what `do()` gets */
function recorded(step: Step): { step: Step; calls: Call[] } {
  const calls: Call[] = []
  const record: AnyDo = (name, ...rest) => {
    calls.push({ name, ...(typeof rest[0] === 'object' && { config: rest[0] as StepConfig }) })
    return (step.do as AnyDo)(name, ...rest)
  }
  return { step: { do: record } as unknown as Step, calls }
}

/**
 * The same step, which gives what an earlier run saved under a name and does not call again. This is
 * what Workflows does after a restart, which a local test cannot cause.
 */
function replaying(step: Step, saved: Map<string, unknown>): Step {
  const replay: AnyDo = async (name, ...rest) => {
    if (!saved.has(name)) saved.set(name, await (step.do as AnyDo)(name, ...rest))
    return saved.get(name)
  }
  return { do: replay } as unknown as Step
}

/**
 * workerd counts a timer from the start of the turn of its event loop. After 300 ms of work, a wait of
 * 500 ms ends after 200. This starts a new turn.
 */
const newTurn = () => new Promise((resolve) => setTimeout(resolve, 1))

/** How long it waits. All of the time counts, because the turn starts after the clock was read. */
export async function elapsed(wait: () => Promise<unknown>): Promise<number> {
  const started = Date.now()
  await newTurn()
  await wait()
  return Date.now() - started
}

/** How far ahead the times for `sleepUntil()` are */
const AHEAD = 2000

/**
 * How many ms after its time `sleepUntil()` ends, for a Date and for a timestamp. Less than 0 if work in the
 * turn that sets the timer took long: see `newTurn`.
 */
export async function untilTimes(step: {
  sleepUntil(name: string, time: Date | number): Promise<void>
}): Promise<{ date: number; timestamp: number }> {
  const late = async (name: string, form: (time: number) => Date | number) => {
    const time = Date.now() + AHEAD
    await step.sleepUntil(name, form(time))
    return Date.now() - time
  }
  await newTurn()
  const [date, timestamp] = await Promise.all([
    late('date', (time) => new Date(time)),
    late('timestamp', (time) => time),
  ])
  return { date, timestamp }
}

/** Waits until `Date.now()` has moved by 20 ms. A timer in workerd can end before that. */
async function waitByClock(): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < 20) await new Promise((resolve) => setTimeout(resolve, 20))
}

const outcome = ({ tier, history }: CascadeResult) => ({
  tier,
  history: history.map(({ tier, success, value, error }) => ({
    ...{ tier, success, value },
    error: error?.message,
  })),
})
const fail = (message: string) => async (): Promise<never> => {
  throw new Error(message)
}

export const durableScenarios: Record<string, (step: Step) => Promise<unknown>> = {
  'step-calls-test': async (real) => {
    const { step, calls } = recorded(real)
    const run = async () => 'done'
    await new DurableStep('plain', run).run(step)
    for (const backoff of ['constant', 'linear', 'exponential'] as const) {
      const config: StepConfig = {
        retries: { limit: 3, delay: '10ms', backoff },
        timeout: '30 seconds',
      }
      await new DurableStep(backoff, config, run).run(step)
    }
    return calls
  },
  'sleep-test': async (step) => ({
    text: await elapsed(() => step.sleep('text', '1 second')),
    number: await elapsed(() => step.sleep('number', 500)),
    until: await untilTimes(step),
  }),
  'retry-behavior-test': async (step) => {
    const attempts: number[] = []
    const config = { retries: { limit: 3, delay: 0 } }
    const flaky = new DurableStep('flaky', config, async (_input: unknown, ctx) => {
      attempts.push(ctx!.metadata.attempt)
      if (attempts.length < 3) throw new Error('Not yet')
      return 'done'
    })
    return { value: await flaky.run(step, {}), attempts }
  },
  'parallel-test': async (step) => {
    // Each step ends only when all have started, so steps that run one by one would time out
    let started = 0
    let start!: () => void
    const allStarted = new Promise<void>((resolve) => (start = resolve))
    const config = { timeout: '20 seconds', retries: { limit: 0 } }
    const member = (name: string) =>
      new DurableStep(name, config, async () => {
        if (++started === 3) start()
        await allStarted
        return name
      }).run(step)
    return Promise.all(['a', 'b', 'c'].map(member))
  },
  'empty-input-test': (step) =>
    new DurableStep('empty', async (input: unknown) => ({ input: typeof input })).run(
      step,
      undefined
    ),
  'tier-timeout-config-test': async (real) => {
    const tiers = {
      code: fail('no'),
      generative: fail('no'),
      agentic: fail('no'),
      human: async () => 'done',
    }
    const timeoutsOf = async (timeouts: Record<string, number>) => {
      const { step, calls } = recorded(real)
      await DurableStep.cascade<unknown, unknown>('timeouts', { ...tiers, timeouts }).run(step, {})
      return calls.map(({ name, config }) => [name, config?.timeout])
    }
    return {
      defaults: await timeoutsOf({}),
      own: await timeoutsOf({ code: 1_000, generative: 2_000, agentic: 3_000, human: 4_000 }),
    }
  },
  'success-condition-test': async (step) => {
    let seen: unknown
    const result = await DurableStep.cascade<unknown, { confidence: number }>('success-condition', {
      code: async () => ({ confidence: 0.5 }),
      human: async (_input, { previousErrors }) => {
        seen = previousErrors
        return { confidence: 1 }
      },
      tierConfig: {
        code: { successCondition: (value) => (value as { confidence: number }).confidence > 0.8 },
      },
    }).run(step, {})
    return { ...outcome(result), seen }
  },
  'throw-failure-test': async (step) =>
    outcome(
      await DurableStep.cascade<unknown, unknown>('throw-failure', {
        code: fail('Code tier failed'),
        generative: async () => ({ approved: true }),
      }).run(step, {})
    ),
  'cascade-resume-test': async (real) => {
    const saved = new Map<string, unknown>()
    const calls: string[] = []
    let isDown = true
    const cascade = DurableStep.cascade<{ amount: number }, unknown>('resume', {
      code: async ({ amount }) => {
        calls.push('code')
        return { amount, confidence: 0.5 }
      },
      generative: async () => {
        calls.push('generative')
        if (isDown) throw new Error('Interrupted')
        return { approved: true }
      },
      tierConfig: { code: { successCondition: () => false } },
    })
    const interrupted = await cascade.run(replaying(real, saved), { amount: 100 }).then(
      () => 'done',
      (error: Error) => error.message
    )
    isDown = false
    const { tier, value } = await cascade.run(replaying(real, saved), { amount: 100 })
    return { interrupted, saved: Object.fromEntries(saved), calls, tier, value }
  },
  'audit-test': async (step) => {
    const events: FiveWHEvent[] = []
    await DurableStep.cascade<unknown, unknown>('audit', {
      code: fail('Amount too large'),
      generative: async () => ({ approved: true }),
      actor: 'refund-bot',
      onEvent: (event) => events.push(event),
    }).run(step, { amount: 100 })
    return events
  },
  'metrics-test': async (step) => {
    const { metrics } = await DurableStep.cascade<unknown, unknown>('metrics', {
      code: async () => {
        await waitByClock()
        throw new Error('Escalate')
      },
      generative: async () => {
        await waitByClock()
        return 'done'
      },
    }).run(step, {})
    return metrics
  },
}
