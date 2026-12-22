/** Calls WorkflowServiceCore through a service binding, so every value crosses real Workers RPC. */
import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkflowServiceCore } from '../../src/worker.js'
import type { WorkflowServiceHost } from './fixtures/workflow-worker.js'

const binding = (env as unknown as { WORKFLOWS: Service<WorkflowServiceHost> }).WORKFLOWS

describe('WorkflowServiceCore over Workers RPC', () => {
  // RPC stubs make every method async; the tests await each call.
  let service: WorkflowServiceCore

  beforeEach(async () => {
    service = (await binding.open()) as unknown as WorkflowServiceCore
  })

  afterEach(async () => {
    await service.clear()
  })

  it('returns only serializable values from the data methods', async () => {
    const { id } = await service.createFromDefinition({
      name: 'orders',
      events: [{ noun: 'Order', event: 'placed' }],
      schedules: [{ type: 'hour' }],
      initialContext: { total: 0 },
    })
    await service.start(id)
    await service.emit(id, 'Order.placed', { total: 5 })
    await service.emitWithDelay(id, 'Order.placed', { total: 6 }, 60_000)

    expect(await service.getStatus(id)).toMatchObject({
      status: 'running',
      eventsPending: 1,
      lastActivity: expect.any(Date),
    })
    expect(await service.getMetrics(id)).toMatchObject({ eventsEmitted: 1 })
    expect(await service.getEventHistory(id)).toMatchObject([{ data: { total: 5 } }])
    expect(await service.getPendingEvents(id)).toMatchObject([{ scheduledFor: expect.any(Date) }])
    expect(await service.getErrors(id)).toEqual([])
    expect(await service.toJSON(id)).toMatchObject({ name: 'orders', started: true })

    const copy = await service.import(await service.export(id))
    expect(await service.getDefinition(copy.id)).toEqual(await service.getDefinition(id))
  })

  it('keeps a listener after the subscribing call returns and drops it on unsubscribe', async () => {
    const { id } = await service.create('subscribed')
    const received: unknown[] = []
    const subscription = await service.subscribeToEvents(id, (event, data) => {
      received.push([event, data])
    })

    await service.emit(id, 'Order.placed', { id: 1 })
    await vi.waitFor(() => expect(received).toEqual([['Order.placed', { id: 1 }]]))

    await subscription.unsubscribe()
    await service.emit(id, 'Order.placed', { id: 2 })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(received).toHaveLength(1)
  })

  it('evaluates a remote predicate', async () => {
    await service.create('a', { context: { type: 'order' } })
    await service.create('b', { context: { type: 'customer' } })

    const found = await service.find(({ state }) => state.context['type'] === 'order')

    expect(found).toMatchObject([{ name: 'a' }])
  })

  it('exposes the methods it describes and no internal ones', async () => {
    const { methods } = await service.describe()

    expect(methods).toContain('emitBatch')
    expect(methods.filter((name) => /^#|parseSchedule/.test(name))).toEqual([])
  })
})
