/** Two client Workers share one deployment, over real service bindings and Durable Objects. */
import { createExecutionContext, env as testEnv } from 'cloudflare:test'
import type { Scope } from 'digital-objects/scope'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  WorkflowService,
  WorkflowServiceCore,
  WorkflowServiceSession,
  type Env,
} from '../../src/worker.js'
import { scopeOf } from './fixtures/workflow-worker.js'

type Client = { open(): Promise<WorkflowServiceSession> }
const env = testEnv as unknown as Env & Record<'TENANT_A' | 'TENANT_B', Client>

async function clients() {
  return [await env.TENANT_A.open(), await env.TENANT_B.open()] as const
}

afterEach(async () => {
  for (const client of await clients()) await client.clear()
})

async function order(service: WorkflowServiceSession) {
  const { id } = await service.createFromDefinition({
    name: 'orders',
    events: [{ noun: 'Order', event: 'placed' }],
    initialContext: { secret: 'of A' },
  })
  await service.start(id)
  await service.emit(id, 'Order.placed', { total: 5 })
  const delayed = await service.emitWithDelay(id, 'Order.placed', { total: 6 }, 60_000)
  return { id, delayed }
}

describe('two client Workers that share one deployment', () => {
  it('cannot list, read, change or destroy the workflows of each other', async () => {
    const [a, b] = await clients()
    const { id, delayed } = await order(a)
    const own = await b.create('own')
    const contents = async () => ({
      all: await a.getAll(),
      pending: await a.getPendingEvents(id),
      status: await a.getStatus(id),
    })
    const before = await contents()

    expect(await b.list()).toEqual([own.id])
    expect(await b.getAll()).toHaveLength(1)
    expect(await b.find(async () => true)).toHaveLength(1)
    expect(await b.listByName('*')).toEqual([own.id])
    expect(await b.listByStatus('running')).toEqual([])
    expect(await b.count()).toBe(1)
    expect(await b.getAggregateMetrics()).toMatchObject({ totalWorkflows: 1 })
    expect(await b.get(id)).toBeNull()
    expect(await b.has(id)).toBe(false)
    const denied: [string, Promise<unknown>][] = [
      ['getState', b.getState(id)],
      ['getValue', b.getValue(id, 'secret')],
      ['getEventHistory', b.getEventHistory(id)],
      ['getPendingEvents', b.getPendingEvents(id)],
      ['export', b.export(id)],
      ['clone', b.clone(id, 'copy')],
      ['emit', b.emit(id, 'Order.placed', {})],
      ['subscribeToEvents', b.subscribeToEvents(id, () => {})],
      ['cancelScheduledEvent', b.cancelScheduledEvent(id, delayed)],
      ['setState', b.setState(id, 'secret', 'of B')],
      ['deleteValue', b.deleteValue(id, 'secret')],
      ['stop', b.stop(id)],
      ['restart', b.restart(id)],
      ['destroy', b.destroy(id)],
    ]
    for (const [name, attempt] of denied) {
      await expect(attempt, name).rejects.toThrow(`Workflow "${id}" not found`)
    }
    expect((await b.destroyBatch([id])).failed).toHaveLength(1)
    expect((await b.emitToAll('Order.placed', { from: 'B' })).eventIds).toHaveLength(1)
    await b.clear()

    expect(await contents()).toEqual(before)
  })

  it('shares workflows between the connections of one scope', async () => {
    const [a] = await clients()
    const [again] = await clients()
    const { id } = await order(a)
    expect(await again.getEventHistory(id)).toMatchObject([{ data: { total: 5 } }])
  })

  it('offers no method that reaches the whole process or needs a local function', async () => {
    const [a] = await clients()
    const { methods } = await a.describe()
    const offered = Object.getOwnPropertyNames(WorkflowServiceSession.prototype)
    expect(methods).toEqual(offered.filter((name) => name !== 'constructor'))
    expect(methods.filter((name) => /global|setup|register(?!ed)|adapter/i.test(name))).toEqual([])
    for (const name of ['sendGlobal', 'registerGlobalEvent', 'clearGlobalEventHandlers']) {
      await expect(async () => (a as never)[name]('A.b')).rejects.toThrow()
      expect(name in WorkflowServiceCore.prototype).toBe(false)
    }
  })
})

describe('the scope of a deployment', () => {
  const host = (overrides: object) =>
    new WorkflowService(createExecutionContext(), {
      ...env,
      // Not the configured scope, whose object belongs to the other test file
      WORKFLOW_SCOPE: scopeOf('host'),
      ...overrides,
    })

  it('refuses connections until the host configures it', () => {
    expect(() => host({ WORKFLOW_SCOPE: undefined }).open()).toThrow('WORKFLOW_SCOPE')
    expect(() => host({ WORKFLOW_SCOPE: { tenant: 'a' } }).open()).toThrow('invalid_scope')
    expect(() => host({ WORKFLOW_STATE: undefined }).open()).toThrow(
      'bind WORKFLOW_STATE to WorkflowStateDO'
    )
    expect(() => new WorkflowServiceSession(env, undefined as never)).toThrow('missing_scope')
  })

  it('ignores a scope supplied by the caller', async () => {
    const [a] = await clients()
    const { id } = await order(a)
    const worker = host({})
    const open = worker.open.bind(worker) as (scope: Scope) => WorkflowServiceSession
    expect(await open(scopeOf('a')).has(id)).toBe(false)
  })

  it('denies every operation on a held connection after access is revoked', async () => {
    let granted = true
    const held = new WorkflowServiceSession(env, {
      scope: scopeOf('a'),
      authorize: () => granted,
    })
    const { id } = await held.create('A')
    granted = false
    for (const name of Object.getOwnPropertyNames(WorkflowServiceSession.prototype)) {
      if (name === 'constructor') continue
      const call = held[name as 'get'].bind(held)
      await expect(call(id), name).rejects.toThrow('scope_denied')
    }
  })

  it('delivers nothing more to a listener after access is revoked', async () => {
    const [a] = await clients()
    const { id } = await order(a)
    let granted = true
    const held = new WorkflowServiceSession(env, {
      scope: scopeOf('a'),
      authorize: () => granted,
    })
    const received: unknown[] = []
    const subscription = await held.subscribeToEvents(id, (_, data) => void received.push(data))
    await a.emit(id, 'Order.placed', 1)
    await vi.waitFor(() => expect(received).toEqual([1]), 10_000)
    granted = false
    await a.emit(id, 'Order.placed', 2)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(received).toEqual([1])
    await subscription.unsubscribe()
  })
})
