/** A session lives in the Worker of its caller, which can stop during a model call. */
import { env as testEnv, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { scopeName } from 'digital-objects/scope'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentServiceCore, type AgentStateDO, type Env } from '../src/worker.js'
import { scopeOf } from './fixtures/host.js'

const env = testEnv as unknown as Env
const MINUTE = 60_000
const warn = vi.fn()
const error = vi.fn()

const owner = () =>
  env.AGENT_STATE.get(
    env.AGENT_STATE.idFromName(scopeName(scopeOf('a'))) as never
  ) as unknown as DurableObjectStub<AgentStateDO>
const alarm = () => runDurableObjectAlarm(owner())
/** Works in the object, as a subclass can */
const inOwner = <T>(work: (owner: AgentStateDO, storage: DurableObjectStorage) => Promise<T>) =>
  runInDurableObject(owner(), (instance, state) => work(instance, state.storage))

/** A session whose model answers when the test says so */
function session(AGENT_STATE = env.AGENT_STATE) {
  const calls: Array<(text: string) => void> = []
  const run = () =>
    new Promise((resolve) => calls.push((response: string) => resolve({ response })))
  const service = new AgentServiceCore(
    { ...env, AGENT_STATE, AI: { run } as never },
    { scope: scopeOf('a') }
  )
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

/** The clock moves on, and the timers of the sessions do not run */
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms)
/** The Worker of the session is gone: its run gets half a minute more, and then it ends */
async function stopped() {
  pass(MINUTE)
  await alarm()
  pass(MINUTE / 2)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
  vi.stubGlobal('console', { ...console, warn, error })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  warn.mockClear()
  error.mockClear()
})

describe('a run whose Worker stopped during a model call', () => {
  it('leaves the agent idle, and says so in the log', async () => {
    const { service, called } = session()
    const { id } = await service.create({ name: 'A' })
    void service.execute(id, 'think')
    await called(1)
    expect(await service.get(id)).toMatchObject({ status: 'acting' })

    await stopped()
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

    await stopped()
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

    await stopped()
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

    await stopped()
    await alarm()
    expect(await service.get(id)).toMatchObject({ status: 'idle', plan })
  })

  it('leaves an agent acting that another session still uses, until that one ends', async () => {
    const dead = session()
    const live = session()
    const { id } = await dead.service.create({ name: 'A' })
    void dead.service.execute(id, 'think')
    await dead.called(1)
    await stopped()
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
    await stopped()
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

describe('the end of interrupted runs', () => {
  it.each([50, 60, 62, 65, 90, 600])(
    'spares a live run when the object itself was away for %i s',
    async (seconds) => {
      const live = session()
      const dead = session()
      const { id } = await planned(live.service)
      const other = await dead.service.create({ name: 'Dead' })
      const results = live.service.executePlan(id)
      await live.called(1)
      void dead.service.execute(other.id, 'think')
      await dead.called(1)

      // The alarm comes before the next renewal
      pass(seconds * 1000)
      await alarm()
      expect(await live.service.get(id)).toMatchObject({ status: 'acting' })
      live.calls[0]?.('first')
      await live.called(2)
      live.calls[1]?.('second')
      expect(await results).toMatchObject([{ result: 'first' }, { result: 'second' }])
      expect(await live.service.getPlan(id)).toMatchObject({ status: 'completed' })
      expect(await dead.service.get(other.id)).toMatchObject({ status: 'acting' })

      // The dead one ends, also when the next alarms are late
      pass(90_000)
      await alarm()
      pass(90_000)
      await alarm()
      expect(await dead.service.get(other.id)).toMatchObject({ status: 'idle' })
      expect(warn).toHaveBeenCalledTimes(1)
    }
  )

  it('gives a run more time again after a renewal', async () => {
    const { service, called } = session()
    const { id } = await service.create({ name: 'A' })
    void service.execute(id, 'think')
    await called(1)
    const run = async () =>
      inOwner(async (_, storage) => [...(await storage.list({ prefix: 'run:' })).values()][0])
    for (let outage = 0; outage < 3; outage++) {
      pass(MINUTE)
      await alarm()
      expect(await run()).toMatchObject({ extended: true })
      vi.advanceTimersByTime(MINUTE / 4)
      await vi.waitFor(async () => expect(await run()).toMatchObject({ extended: false }))
    }
    expect(await service.get(id)).toMatchObject({ status: 'acting' })
  })

  it.each(['the same plan', 'a new plan'])(
    'leaves no agent acting when only the end of its step can be recorded, with %s',
    async (kind) => {
      // `idle` never reaches the object
      const lost = vi.fn(async () => Promise.reject(new Error('not now')))
      const { service, calls, called } = session({
        idFromName: (name: string) => env.AGENT_STATE.idFromName(name),
        get: () => {
          const stub = owner()
          return new Proxy(stub, {
            get: (_, method: 'setStatus') =>
              method === 'setStatus'
                ? (...args: Parameters<AgentStateDO['setStatus']>) =>
                    args[1] === 'idle' ? lost() : stub.setStatus(...args)
                : (...args: Parameters<AgentStateDO['setStatus']>) => stub[method](...args),
          })
        },
      } as never)
      const { id } = await planned(service)
      const failed = expect(service.executeStep(id, '1')).rejects.toThrow('not now')
      await called(1)
      if (kind === 'a new plan') await owner().setPlan(id, 'other', [])
      calls[0]?.('answer')
      await failed
      expect(lost).toHaveBeenCalledTimes(2)
      expect(await service.get(id)).toMatchObject({ status: 'idle' })
    }
  )

  it('goes on after a run that cannot be ended, and tries that one again', async () => {
    const broken = session()
    const dead = session()
    const { id } = await planned(broken.service)
    void broken.service.executeStep(id, '1')
    await broken.called(1)
    // The runs end in the order of their random IDs, so these are on both sides of the broken one
    const others: string[] = []
    for (let n = 1; n <= 6; n++) {
      const other = await dead.service.create({ name: `Other ${n}` })
      void dead.service.execute(other.id, 'think')
      await dead.called(n)
      others.push(other.id)
    }
    const { steps } = (await broken.service.getPlan(id))!
    await owner().updatePlan(id, { steps: {} as never })

    await stopped()
    await alarm()
    for (const other of others) {
      expect(await dead.service.get(other)).toMatchObject({ status: 'idle' })
    }
    expect(error).toHaveBeenCalledWith(expect.stringContaining(id), expect.any(Error))

    await owner().updatePlan(id, { steps })
    pass(MINUTE)
    expect(await alarm()).toBe(true)
    expect(await broken.service.get(id)).toMatchObject({
      status: 'idle',
      plan: { steps: [{ status: 'failed' }, { status: 'pending' }] },
    })
  })

  it('needs no steps in the plan', async () => {
    const { service, called } = session()
    const { id } = await planned(service)
    void service.executePlan(id)
    await called(1)
    await owner().updatePlan(id, { steps: undefined as never })

    await stopped()
    await alarm()
    expect(await service.get(id)).toMatchObject({ status: 'idle', plan: { status: 'failed' } })
    expect(error).not.toHaveBeenCalled()
  })

  it('works on an agent that has no room for the reason', async () => {
    const { service, called } = session()
    const { id } = await planned(service)
    void service.executeStep(id, '1')
    await called(1)
    await inOwner(async (instance) => {
      let [fits, tooLong] = [0, 2 ** 22]
      while (tooLong - fits > 1) {
        const length = (fits + tooLong) >> 1
        const isStored = await instance
          .updateMemory(id, { longTerm: { fill: 'x'.repeat(length) } })
          .then(
            () => true,
            () => false
          )
        if (isStored) fits = length
        else tooLong = length
      }
      await instance.updateMemory(id, { longTerm: { fill: 'x'.repeat(fits) } })
    })

    await stopped()
    await alarm()
    const agent = await service.get(id)
    expect(agent?.status).toBe('idle')
    expect(agent?.plan?.steps[0]?.status).toBe('failed')
    expect(agent?.plan?.steps[0]?.result).toBeUndefined()
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('shares the alarm with a subclass: the earlier time counts', async () => {
    const { service, called } = session()
    const { id } = await service.create({ name: 'A' })
    const start = Date.now()
    await inOwner((_, storage) => storage.setAlarm(start + 60 * MINUTE))
    void service.execute(id, 'think')
    await called(1)
    // vi.waitFor() moves the clock on a little
    const next = await inOwner((_, storage) => storage.getAlarm())
    expect(next).toBeLessThan(start + 2 * MINUTE)

    const earlier = await inOwner(async (instance, storage) => {
      await storage.setAlarm(start + 30_000)
      await instance.alarm()
      return storage.getAlarm()
    })
    expect(earlier).toBe(start + 30_000)
  })

  it('has an alarm for every run that is stored', async () => {
    const { service, called } = session()
    const { id } = await service.create({ name: 'A' })
    const runs = () => inOwner(async (_, storage) => (await storage.list({ prefix: 'run:' })).size)
    const failing = await inOwner(async (instance, storage) => {
      const setAlarm = vi.spyOn(storage, 'setAlarm').mockRejectedValue(new Error('no alarm'))
      const answer = await instance
        .setStatus(id, 'acting', { id: 'r', first: true })
        .catch((cause: Error) => cause.message)
      setAlarm.mockRestore()
      return answer
    })
    expect(failing).toBe('no alarm')
    expect(await runs()).toBe(0)

    void service.execute(id, 'think')
    await called(1)
    await inOwner((_, storage) => storage.deleteAlarm())
    vi.advanceTimersByTime(MINUTE / 4)
    await vi.waitFor(async () =>
      expect(await inOwner((_, storage) => storage.getAlarm())).not.toBeNull()
    )
  })

  it('leaves no reason on a step that starts again', async () => {
    const { service, calls, called } = session()
    const { id } = await planned(service)
    void service.executeStep(id, '1')
    await called(1)
    await stopped()
    await alarm()

    const again = service.executeStep(id, '1')
    await called(2)
    const step = (await service.getPlan(id))?.steps[0]
    expect(step?.status).toBe('in_progress')
    expect(step?.result).toBeUndefined()
    calls[1]?.('answer')
    await again
    expect((await service.getPlan(id))?.steps[0]).toMatchObject({ result: 'answer' })
  })

  it('reports nothing about a run that ended because its plan was replaced', async () => {
    for (const method of ['executeStep', 'executePlan'] as const) {
      const { service, calls, called } = session()
      const { id } = await planned(service)
      const refused = expect(service[method](id, '1')).rejects.toThrow('replaced')
      await called(1)
      await owner().setPlan(id, 'other', [])
      calls[0]?.('answer')
      await refused
    }
    await stopped()
    await alarm()
    expect(warn).not.toHaveBeenCalled()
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
