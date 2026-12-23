/** Two client Workers share one deployment, over real service bindings and Durable Objects. */
import { createExecutionContext, env as testEnv, runInDurableObject } from 'cloudflare:test'
import { scopeName, type Scope } from 'digital-objects/scope'
import { describe, expect, it } from 'vitest'
import { AgentService, AgentServiceCore, AgentStateDO, type Env } from '../src/worker.js'
import { scopeOf } from './fixtures/host.js'

type Client = { open(): Promise<AgentServiceCore> }
const env = testEnv as unknown as Env & Record<'TENANT_A' | 'TENANT_B', Client>

async function clients() {
  return [await env.TENANT_A.open(), await env.TENANT_B.open()] as const
}

// Construct a second owner over the same storage, as eviction and restart do.
function restarted<T>(tenant: string, use: (owner: AgentStateDO) => Promise<T>): Promise<T> {
  const id = env.AGENT_STATE.idFromName(scopeName(scopeOf(tenant))) as never
  const stub = env.AGENT_STATE.get(id) as unknown as DurableObjectStub<AgentStateDO>
  return runInDurableObject(stub, (_, state) => use(new AgentStateDO(state, env)))
}

/** A session of tenant A whose model is `run` */
const session = (run: () => Promise<unknown>, authorize = () => true) =>
  new AgentServiceCore({ ...env, AI: { run } as never }, { scope: scopeOf('a'), authorize })

async function hire(service: AgentServiceCore) {
  const agent = await service.create({ name: 'Agent of A', system: 'Secret of A' })
  const goal = await service.setGoal(agent.id, { description: 'Secret goal', priority: 'high' })
  const plan = await service.plan(agent.id)
  await service.addToMemory(agent.id, 'longTerm', { note: 'Secret memory' })
  return { id: agent.id, goal, plan }
}

describe('two client Workers that share one deployment', () => {
  it('cannot list, read, change or terminate the agents of each other', async () => {
    const [a, b] = await clients()
    const { id, goal, plan } = await hire(a)
    const own = await b.create({ name: 'Agent of B' })
    const before = await a.get(id)
    expect(before).toMatchObject({ goals: [goal], plan, memory: { longTerm: { note: /Secret/ } } })

    expect((await b.list()).map((agent) => agent.id)).toEqual([own.id])
    expect(await b.get(id)).toBeNull()
    expect(await b.terminate(id)).toBe(false)
    await b.broadcast([id], 'From B')
    expect((await b.coordinate({ type: 'parallel', agents: [id], goal: 'x' })).results).toEqual({})
    const denied: [string, Promise<unknown>][] = [
      ['setGoal', b.setGoal(id, { description: 'B', priority: 'low' })],
      ['getGoals', b.getGoals(id)],
      ['updateGoal', b.updateGoal(id, goal.id, { description: 'B' })],
      ['removeGoal', b.removeGoal(id, goal.id)],
      ['plan', b.plan(id)],
      ['getPlan', b.getPlan(id)],
      ['updatePlan', b.updatePlan(id, { status: 'failed' })],
      ['execute', b.execute(id, 'think')],
      ['executeStep', b.executeStep(id, 'step-1')],
      ['executePlan', b.executePlan(id)],
      ['getMemory', b.getMemory(id)],
      ['updateMemory', b.updateMemory(id, { context: { b: 1 } })],
      ['addToMemory', b.addToMemory(id, 'context', { b: 1 })],
      ['clearMemory', b.clearMemory(id)],
      ['coordinate', b.coordinate({ type: 'hierarchical', agents: [id], goal: 'x' })],
      ['delegate from', b.delegate(id, own.id, 'x')],
      ['delegate to', b.delegate(own.id, id, 'x')],
    ]
    for (const [name, attempt] of denied) {
      await expect(attempt, name).rejects.toThrow(`Agent not found: ${id}`)
    }
    // Creating an agent with the same ID does not replace the other one
    await b.create({ id, name: 'Impostor' })

    expect(await a.get(id)).toEqual(before)
  })
})

describe('storage', () => {
  it('keeps agents with their goals, plan and memory after an eviction', async () => {
    const [a] = await clients()
    const { id } = await hire(a)
    expect(await restarted('a', (owner) => owner.get(id))).toEqual(await a.get(id))
  })

  it('lists agents in the order of creation', async () => {
    const [a] = await clients()
    const names = Array.from({ length: 12 }, (_, i) => `agent ${i}`)
    const first = await a.create({ name: names[0]! })
    for (const name of names.slice(1)) await a.create({ name })
    await a.terminate(first.id)
    expect((await a.list()).map(({ name }) => name)).toEqual(names)
    expect(await a.list({ limit: 2, status: 'idle' })).toHaveLength(2)
  })

  it('broadcasts to more agents than one storage call accepts', async () => {
    const [a] = await clients()
    const ids = await Promise.all(
      Array.from({ length: 130 }, async (_, i) => (await a.create({ name: `${i}` })).id)
    )
    await a.broadcast([...ids, 'missing'], 'hello')
    expect((await a.getMemory(ids[129]!)).shortTerm).toMatchObject([{ content: 'hello' }])
  })

  it('keeps changes made while the model is running', async () => {
    const [a] = await clients()
    const { id } = await hire(a)
    const service = session(async () => {
      expect((await a.get(id))!.status).toBe('acting')
      await a.addToMemory(id, 'longTerm', { added: true })
      return { response: 'done' }
    })
    expect(await service.executeStep(id, 'step-1')).toMatchObject({ status: 'failure' })
    const agent = (await a.get(id))!
    expect(agent.memory.longTerm).toMatchObject({ note: 'Secret memory' })
    expect(agent.plan!.steps[0]).toMatchObject({ status: 'failed' })
    await service.execute(id, 'think')
    expect((await a.get(id))!).toMatchObject({
      status: 'idle',
      memory: { longTerm: { added: true } },
    })
  })

  it('does not revive an agent that was terminated while the model was running', async () => {
    const [a] = await clients()
    const { id } = await hire(a)
    const service = session(async () => {
      await a.terminate(id)
      return { response: 'done' }
    })
    await service.execute(id, 'think')
    expect((await a.get(id))!.status).toBe('terminated')
  })

  it('does not write the outcome of an old plan into a new one', async () => {
    const [a] = await clients()
    const { id } = await hire(a)
    await a.updatePlan(id, {
      steps: [{ id: 'step-1', action: 'think', description: 'x', status: 'pending' }],
    })
    let replaced
    const service = session(async () => {
      replaced = await a.plan(id)
      return { response: 'done' }
    })
    await expect(service.executePlan(id)).rejects.toThrow('replaced')
    expect(await a.getPlan(id)).toEqual(replaced)
  })
})

describe('a change to several agents', () => {
  it('reaches all of them or none', async () => {
    const [a] = await clients()
    const { id } = await a.create({ name: 'Large' })
    const small = await a.create({ name: 'Small' })
    // Close to the 2 MB limit of a stored value
    await a.addToMemory(id, 'longTerm', { text: 'x'.repeat(2_150_000) })
    const message = 'x'.repeat(100_000)
    await restarted('a', async (owner) => {
      await expect(owner.broadcast([small.id, id], message)).rejects.toThrow(
        `The stored entry "agent:${id}" would be too large`
      )
      await expect(owner.recordDelegation(small.id, id, message)).rejects.toThrow('too large')
      expect(await owner.get(small.id)).toEqual(small)
    })
  })
})

describe('an agent that is too large', () => {
  it('is named in the error and stays as it was', async () => {
    const [a] = await clients()
    const text = 'x'.repeat(9_000_000)
    await expect(a.create({ id: 'huge', name: 'Huge', system: text })).rejects.toThrow(
      'The stored entry "agent:huge" would be too large'
    )
    expect(await a.get('huge')).toBeNull()
    const { id } = await a.create({ name: 'Small' })
    await expect(a.addToMemory(id, 'longTerm', { text })).rejects.toThrow(
      `The stored entry "agent:${id}" would be too large`
    )
    await a.addToMemory(id, 'longTerm', { text: 'fits' })
    expect((await a.getMemory(id)).longTerm).toEqual({ text: 'fits' })
  })
})

describe('a session', () => {
  it('works again after a failure, without repeating the failed call', async () => {
    const service = session(async () => ({}))
    const { id } = await service.create({ name: 'A' })
    const name = env.AGENT_STATE.idFromName(scopeName(scopeOf('a'))) as never
    const stub = env.AGENT_STATE.get(name) as unknown as DurableObjectStub<AgentStateDO>
    await runInDurableObject(stub, (_, state) => state.abort('deployed')).catch(() => {})

    const add = (note: string) => service.addToMemory(id, 'longTerm', { [note]: true })
    await expect(add('first')).rejects.toThrow()
    await add('second')
    expect((await service.getMemory(id)).longTerm).toEqual({ second: true })
  })
})

describe('the scope of a deployment', () => {
  const host = (overrides: object) =>
    new AgentService(createExecutionContext(), { ...env, ...overrides })

  it('refuses connections until the host configures it', () => {
    expect(() => host({ AGENT_SCOPE: undefined }).open()).toThrow('AGENT_SCOPE')
    expect(() => host({ AGENT_SCOPE: { tenant: 'a' } }).open()).toThrow('invalid_scope')
    expect(() => host({ AGENT_STATE: undefined }).open()).toThrow(
      'bind AGENT_STATE to AgentStateDO'
    )
    expect(() => new AgentServiceCore(env, undefined as never)).toThrow('missing_scope')
  })

  it('ignores a scope supplied by the caller', async () => {
    const [a] = await clients()
    await hire(a)
    const worker = host({})
    const open = worker.open.bind(worker) as (scope: Scope) => AgentServiceCore
    expect(await open(scopeOf('a')).list({ scope: scopeOf('a') } as never)).toEqual([])
  })

  it('denies every operation on a held connection after access is revoked', async () => {
    let granted = true
    const held = session(
      async () => {
        throw new Error('The model was called')
      },
      () => granted
    )
    const { id } = await held.create({ name: 'A' })
    granted = false
    const operations = Object.getOwnPropertyNames(AgentServiceCore.prototype).filter(
      (name) => name !== 'constructor'
    )
    expect(operations).toHaveLength(21)
    for (const name of operations) {
      const argument = name === 'coordinate' ? { type: 'other', agents: [] } : id
      await expect(held[name as 'get'](argument as string), name).rejects.toThrow('scope_denied')
    }
  })

  it('does not return the answer of a model when access was revoked meanwhile', async () => {
    let granted = true
    const [a] = await clients()
    const { id } = await hire(a)
    const run = async () => {
      granted = false
      return { response: 'private' }
    }
    await expect(session(run, () => granted).execute(id, 'think')).rejects.toThrow('scope_denied')
    granted = true
    await expect(session(run, () => granted).plan(id)).rejects.toThrow('scope_denied')
  })

  it('leaves no work marked as running when access is revoked meanwhile', async () => {
    let granted = true
    const [a] = await clients()
    const run = async () => {
      granted = false
      return { response: 'private' }
    }
    const revoked = session(run, () => granted)
    const start = async () => {
      granted = true
      const { id } = await a.create({
        name: 'A',
        tools: [{ name: 'look', description: 'Look', parameters: {} }],
      })
      await a.plan(id)
      const steps = ['1', '2'].map((n) => ({
        id: n,
        action: 'think',
        description: 'Think',
        status: 'pending' as const,
      }))
      await a.updatePlan(id, { steps })
      return id
    }

    const acting = await start()
    await expect(revoked.execute(acting, 'think')).rejects.toThrow('scope_denied')
    expect(await a.get(acting)).toMatchObject({ status: 'idle' })

    const stepping = await start()
    await expect(revoked.executeStep(stepping, '1')).rejects.toThrow('scope_denied')
    expect(await a.get(stepping)).toMatchObject({
      status: 'idle',
      plan: { steps: [{ status: 'failed', result: 'scope_denied' }, { status: 'pending' }] },
    })

    const planned = await start()
    await expect(revoked.executePlan(planned)).rejects.toThrow('scope_denied')
    const left = await a.get(planned)
    expect(left).toMatchObject({
      status: 'idle',
      plan: { status: 'failed', steps: [{ status: 'failed' }, { status: 'pending' }] },
    })
    expect(JSON.stringify(left)).not.toContain('private')
  })

  it('records the end of an action also when the object was reset meanwhile', async () => {
    const id = env.AGENT_STATE.idFromName(scopeName(scopeOf('a'))) as never
    const stub = env.AGENT_STATE.get(id) as unknown as DurableObjectStub<AgentStateDO>
    const service = session(async () => {
      await runInDurableObject(stub, (_, state) => state.abort('deployed')).catch(() => {})
      return { response: 'answer' }
    })
    const agent = await service.create({ name: 'A' })
    expect(await service.execute(agent.id, 'think')).toMatchObject({ result: 'answer' })
    expect(await service.get(agent.id)).toMatchObject({ status: 'idle' })
  })
})
