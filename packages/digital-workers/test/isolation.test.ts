/** Two client Workers share one deployment, over real service bindings and Durable Objects. */
import { createExecutionContext, env as testEnv, runInDurableObject } from 'cloudflare:test'
import { scopeName, type Scope } from 'digital-objects/scope'
import { describe, expect, it } from 'vitest'
import {
  DigitalWorkersService,
  DigitalWorkersServiceCore,
  WorkerStateDO,
  type Env,
} from '../src/worker.js'
import { scopeOf } from './fixtures/host.js'

type Client = { open(): Promise<DigitalWorkersServiceCore> }
const env = testEnv as unknown as Env & Record<'TENANT_A' | 'TENANT_B', Client>

async function clients() {
  return [await env.TENANT_A.open(), await env.TENANT_B.open()] as const
}

// Construct a second owner over the same storage, as eviction and restart do.
function restarted<T>(
  tenant: string,
  use: (owner: WorkerStateDO, storage: DurableObjectStorage) => Promise<T>
): Promise<T> {
  const id = env.WORKER_STATE.idFromName(scopeName(scopeOf(tenant))) as never
  const stub = env.WORKER_STATE.get(id) as unknown as DurableObjectStub<WorkerStateDO>
  return runInDurableObject(stub, (_, state) => use(new WorkerStateDO(state, env), state.storage))
}

async function staff(service: DigitalWorkersServiceCore) {
  const first = await service.spawn({ name: 'First', metadata: { note: 'Secret of A' } })
  const second = await service.spawn({ name: 'Second' })
  const message = await service.send(first.id, second.id, 'note', { text: 'Secret message' })
  const task = await service.fanOut(first.id, [second.id], 'work', { text: 'Secret task' })
  return { first, second, message, task }
}

describe('two client Workers that share one deployment', () => {
  it('cannot list, read, change or terminate the workers of each other', async () => {
    const [a, b] = await clients()
    const { first, second, message, task } = await staff(a)
    const own = await b.spawn({ name: 'B' })
    const contents = async () => ({
      workers: await a.list(),
      messages: await a.receive(second.id),
      task: await a.getTaskStatus(task.id),
    })
    const before = await contents()
    expect(before).toMatchObject({ workers: [first, second], messages: [message, {}], task })

    expect(await b.list({ includeTerminated: true })).toEqual([own])
    expect(await b.getState(first.id)).toBeNull()
    expect(await b.getTaskStatus(task.id)).toBeNull()
    await expect(b.receive(second.id)).rejects.toThrow('not found')
    await expect(b.acknowledge(second.id, message.id)).rejects.toThrow('not found')
    await expect(b.send(own.id, second.id, 'note', {})).rejects.toThrow('not found')
    await expect(b.send(first.id, own.id, 'note', {})).rejects.toThrow('not found')
    await expect(b.setState(first.id, { metadata: { note: 'B' } })).rejects.toThrow('not found')
    expect(await b.pause(first.id)).toBe(false)
    expect(await b.resume(first.id)).toBe(false)
    expect(await b.terminate(first.id)).toBe(false)
    expect(await b.broadcast(own.id, [second.id], 'note', {})).toMatchObject([{ success: false }])
    await expect(b.fanOut(own.id, [second.id], 'work', {})).rejects.toThrow('not found')
    await expect(b.pipeline([second.id], 'work', {})).rejects.toThrow('not found')
    await expect(b.race([second.id], 'work', {})).rejects.toThrow('not found')
    await expect(b.consensus([second.id], 'work', {})).rejects.toThrow('not found')

    expect(await contents()).toEqual(before)
  })
})

describe('storage', () => {
  it('keeps workers, messages and tasks after an eviction', async () => {
    const [a] = await clients()
    const { first, second, message, task } = await staff(a)
    await a.pause(first.id)
    const workers = await a.list()
    const messages = await a.receive(second.id)
    expect(messages[0]).toEqual(message)
    const after = await restarted('a', async (owner) => ({
      workers: await owner.list(),
      messages: await owner.receive(second.id),
      task: await owner.getTaskStatus(task.id),
    }))
    expect(after).toEqual({ workers, messages: { value: messages }, task })
  })

  it('lists workers and messages in the order of creation', async () => {
    const [a] = await clients()
    const names = Array.from({ length: 12 }, (_, i) => `worker ${i}`)
    const ids: string[] = []
    for (const name of names) ids.push((await a.spawn({ name })).id)
    for (const name of names) await a.send(ids[0]!, ids[1]!, name, null)
    await a.pause(ids[0]!)
    expect((await a.list()).map(({ name }) => name)).toEqual(names)
    expect((await a.receive(ids[1]!)).map(({ type }) => type)).toEqual(names)
  })

  it('delivers to more workers than one storage call accepts', async () => {
    const [a] = await clients()
    const ids = await Promise.all(Array.from({ length: 130 }, async () => (await a.spawn()).id))
    await a.race(ids, 'work', null)
    expect(await a.receive(ids[0]!)).toHaveLength(1)
    expect(await a.receive(ids[129]!)).toHaveLength(1)
  })

  it('records a task with all of its messages or not at all', async () => {
    const [a] = await clients()
    const { id } = await a.spawn()
    await restarted('a', async (owner) => {
      const attempt = owner.coordinate('race', [id], { type: 'x', payload: 'x'.repeat(2_300_000) })
      await expect(attempt).rejects.toThrow('The stored entry "message:')
    })
    await restarted('a', async (_, storage) => {
      expect([...(await storage.list({ prefix: 'task:' })).keys()]).toEqual([])
    })
  })
})

describe('the scope of a deployment', () => {
  const host = (overrides: object) =>
    new DigitalWorkersService(createExecutionContext(), { ...env, ...overrides })

  it('refuses connections until the host configures it', () => {
    expect(() => host({ WORKER_SCOPE: undefined }).open()).toThrow('WORKER_SCOPE')
    expect(() => host({ WORKER_SCOPE: { tenant: 'a' } }).open()).toThrow('invalid_scope')
    expect(() => host({ WORKER_STATE: undefined }).open()).toThrow(
      'bind WORKER_STATE to WorkerStateDO'
    )
    expect(() => new DigitalWorkersServiceCore(env, undefined as never)).toThrow('missing_scope')
  })

  it('ignores a scope supplied by the caller', async () => {
    const [a] = await clients()
    await staff(a)
    const worker = host({})
    const open = worker.open.bind(worker) as (scope: Scope) => DigitalWorkersServiceCore
    expect(await open(scopeOf('a')).list({ scope: scopeOf('a') } as never)).toEqual([])
  })

  it('denies every operation on a held connection after access is revoked', async () => {
    let granted = true
    const run = async () => {
      throw new Error('The model was called')
    }
    const held = new DigitalWorkersServiceCore(
      { ...env, AI: { run } },
      { scope: scopeOf('a'), authorize: () => granted }
    )
    const { id } = await held.spawn()
    granted = false
    const operations = Object.getOwnPropertyNames(DigitalWorkersServiceCore.prototype).filter(
      (name) => name !== 'constructor'
    )
    expect(operations).toHaveLength(19)
    for (const name of operations) {
      await expect(held[name as 'getState'](id), name).rejects.toThrow('scope_denied')
    }
  })
})
