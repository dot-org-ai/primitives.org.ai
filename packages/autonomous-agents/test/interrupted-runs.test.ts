/** A session lives in the Worker of its caller, which can stop during a model call. */
import { env as testEnv, runDurableObjectAlarm } from 'cloudflare:test'
import { scopeName } from 'digital-objects/scope'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentServiceCore, type AgentStateDO, type Env } from '../src/worker.js'
import { scopeOf } from './fixtures/host.js'

const env = testEnv as unknown as Env
const MINUTE = 60_000
const warn = vi.fn()

const owner = () =>
  env.AGENT_STATE.get(
    env.AGENT_STATE.idFromName(scopeName(scopeOf('a'))) as never
  ) as unknown as DurableObjectStub<AgentStateDO>
const alarm = () => runDurableObjectAlarm(owner())

/** A session whose model answers when the test says so */
function session() {
  const calls: Array<(text: string) => void> = []
  const run = () =>
    new Promise((resolve) => calls.push((response: string) => resolve({ response })))
  const service = new AgentServiceCore({ ...env, AI: { run } as never }, { scope: scopeOf('a') })
  /** Waits for model call `n`, the first of which is 1 */
  const called = (n: number) => vi.waitFor(() => expect(calls).toHaveLength(n))
  return { service, calls, called }
}

async function planned(service: AgentServiceCore) {
  const { id } = await service.create({ name: 'A' })
  const plan = accepted(
    await owner().setPlan(
      id,
      'goal',
      ['1', '2'].map((step) => ({
        id: step,
        action: 'think',
        description: 'Think',
        status: 'pending' as const,
      }))
    )
  )
  return { id, plan }
}
const accepted = <T>(answer: { value: T } | { denied: string }) => {
  if ('denied' in answer) throw new Error(answer.denied)
  return answer.value
}

/** The Worker of the session is gone: time passes, and its timers do not run */
const stopped = () => vi.setSystemTime(Date.now() + 2 * MINUTE)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
  vi.stubGlobal('console', { ...console, warn })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  warn.mockClear()
})

describe('a run whose Worker stopped during a model call', () => {
  it('leaves the agent idle, and says so in the log', async () => {
    const { service, called } = session()
    const { id } = await service.create({ name: 'A' })
    void service.execute(id, 'think')
    await called(1)
    expect(await service.get(id)).toMatchObject({ status: 'acting' })

    stopped()
    expect(await alarm()).toBe(true)
    expect(await service.get(id)).toMatchObject({ status: 'idle' })
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(`${id}.*interrupted`))
    expect(await alarm()).toBe(false)
  })

  it('ends its step as failed, with the reason, and does not repeat it', async () => {
    const { service, calls, called } = session()
    const { id } = await planned(service)
    void service.executeStep(id, '1')
    await called(1)

    stopped()
    await alarm()
    expect(await service.get(id)).toMatchObject({
      status: 'idle',
      plan: {
        status: 'pending',
        steps: [
          { status: 'failed', result: expect.stringContaining('interrupted') },
          { status: 'pending' },
        ],
      },
    })
    expect(calls).toHaveLength(1)
  })

  it('ends its plan as failed, and leaves the steps that did not start', async () => {
    const { service, calls, called } = session()
    const { id } = await planned(service)
    void service.executePlan(id)
    await called(1)
    calls[0]?.('first')
    await called(2)

    stopped()
    await alarm()
    expect(await service.getPlan(id)).toMatchObject({
      status: 'failed',
      steps: [
        { status: 'completed', result: 'first' },
        { status: 'failed', result: expect.stringContaining('interrupted') },
      ],
    })
    expect(calls).toHaveLength(2)
  })

  it('does not touch a plan that has replaced its own', async () => {
    const { service, called } = session()
    const { id } = await planned(service)
    void service.executePlan(id)
    await called(1)
    const steps = [{ id: '1', action: 'x', description: 'x', status: 'in_progress' as const }]
    const plan = accepted(await owner().setPlan(id, 'other', steps))

    stopped()
    await alarm()
    expect(await service.get(id)).toMatchObject({ status: 'idle', plan })
  })

  it('leaves an agent acting that another session still uses, until that one ends', async () => {
    const dead = session()
    const live = session()
    const { id } = await dead.service.create({ name: 'A' })
    void dead.service.execute(id, 'think')
    await dead.called(1)
    stopped()
    const result = live.service.execute(id, 'think')
    await live.called(1)

    await alarm()
    expect(await live.service.get(id)).toMatchObject({ status: 'acting' })
    live.calls[0]?.('answer')
    expect(await result).toMatchObject({ status: 'success' })
    expect(await live.service.get(id)).toMatchObject({ status: 'idle' })
  })

  it('cannot change the end of its step when it was only cut off', async () => {
    const { service, calls, called } = session()
    const { id } = await planned(service)
    const late = service.executePlan(id)
    const refused = expect(late).rejects.toThrow('interrupted')
    await called(1)
    stopped()
    await alarm()

    calls[0]?.('late')
    await refused
    expect(await service.getPlan(id)).toMatchObject({
      status: 'failed',
      steps: [{ status: 'failed' }, { status: 'pending' }],
    })
    expect(calls).toHaveLength(1)
  })
})

describe('a run whose Worker works', () => {
  it('may take as long as it needs', async () => {
    const { service, calls, called } = session()
    const { id } = await planned(service)
    const results = service.executePlan(id)
    for (const n of [1, 2]) {
      await called(n)
      for (let minute = 0; minute < 30; minute++) {
        for (let i = 0; i < 4; i++) {
          vi.advanceTimersByTime(MINUTE / 4)
          await service.get(id)
        }
        expect(await alarm()).toBe(true)
      }
      expect(await service.get(id)).toMatchObject({ status: 'acting' })
      calls[n - 1]?.(`answer ${n}`)
    }
    expect(await results).toHaveLength(2)
    expect(await service.get(id)).toMatchObject({
      status: 'idle',
      plan: { status: 'completed', steps: [{ status: 'completed' }, { status: 'completed' }] },
    })
    // Nothing is left to watch
    vi.advanceTimersByTime(MINUTE)
    await alarm()
    expect(await alarm()).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
    expect(warn).not.toHaveBeenCalled()
  })
})
