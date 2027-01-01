/** Calls WorkflowService through a service binding, so every value crosses real Workers RPC. */
import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkflowService, WorkflowServiceSession } from '../../src/worker.js'

const binding = (env as unknown as { WORKFLOWS: Service<WorkflowService> }).WORKFLOWS
const open = async () => (await binding.open()) as unknown as WorkflowServiceSession

describe('WorkflowService over Workers RPC', () => {
  // RPC stubs make every method async; the tests await each call.
  let service: WorkflowServiceSession

  beforeEach(async () => {
    service = await open()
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
    await vi.waitFor(() => expect(received).toEqual([['Order.placed', { id: 1 }]]), 10_000)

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

  it('answers every method that it describes', async () => {
    const { id } = await service.createFromDefinition({
      name: 'orders',
      events: [{ noun: 'Order', event: 'placed' }],
      schedules: [{ type: 'hour' }],
      initialContext: { total: 1 },
    })
    const event = { event: 'Order.placed', data: { total: 5 } }
    const info = { id, name: 'orders' }
    const done = { successful: [id], failed: [] }
    const handler = { noun: 'Order', event: 'placed' }

    // In this order: each call sees what the earlier ones did
    const calls: [keyof WorkflowServiceSession, args: unknown[], answer: unknown][] = [
      ['hasStatePersistence', [], expect.any(Boolean)],
      ['create', ['other'], expect.objectContaining({ name: 'other' })],
      ['createFromDefinition', [{ name: 'third' }], expect.objectContaining({ name: 'third' })],
      ['clone', [id, 'copy'], expect.objectContaining({ name: 'copy' })],
      ['export', [id], expect.objectContaining({ name: 'orders' })],
      ['start', [id], undefined],
      ['pause', [id], undefined],
      ['getStatus', [id], expect.objectContaining({ status: 'paused' })],
      ['resume', [id], undefined],
      ['stop', [id], undefined],
      ['restart', [id], undefined],
      ['startBatch', [[id]], expect.objectContaining(done)],
      ['emit', [id, event.event, event.data], expect.anything()],
      ['emitBatch', [id, [event, event]], expect.anything()],
      ['emitToAll', ['Order.paid', {}], expect.anything()],
      ['getEventHistory', [id], expect.objectContaining({ length: 4 })],
      ['getPendingEvents', [id], []],
      ['setState', [id, 'a', 1], undefined],
      ['setValues', [id, { b: 2, c: 3 }], undefined],
      ['mergeState', [id, { d: { e: 4 } }], undefined],
      ['deleteValue', [id, 'c'], expect.anything()],
      ['getValue', [id, 'a'], 1],
      ['getValues', [id, ['a', 'b']], { a: 1, b: 2 }],
      ['hasValue', [id, 'c'], false],
      [
        'getState',
        [id],
        expect.objectContaining({ context: { total: 1, a: 1, b: 2, d: { e: 4 } } }),
      ],
      ['getStateSnapshot', [id], expect.objectContaining({ context: expect.anything() })],
      ['get', [id], expect.objectContaining(info)],
      ['has', [id], true],
      ['list', [], expect.arrayContaining([id])],
      ['listByName', ['ord*'], [id]],
      ['listByStatus', ['running'], [id]],
      ['count', [], 4],
      ['getAll', [], expect.arrayContaining([expect.objectContaining(info)])],
      ['find', [(found: { id: string }) => found.id === id], [expect.objectContaining(info)]],
      ['getDefinition', [id], expect.objectContaining({ name: 'orders' })],
      ['getRegisteredEvents', [id], ['Order.placed']],
      ['getRegisteredSchedules', [id], expect.objectContaining({ length: 1 })],
      ['canHandle', [id, 'Order.placed'], true],
      ['getErrors', [id], []],
      ['setErrorHandler', [id, () => {}], undefined],
      ['clearErrors', [id], undefined],
      ['retry', [id], expect.objectContaining({ success: false })],
      ['getMetrics', [id], expect.objectContaining({ eventsEmitted: 4 })],
      ['getAggregateMetrics', [], expect.objectContaining({ totalWorkflows: 4 })],
      ['resetMetrics', [id], undefined],
      ['toJSON', [id], expect.objectContaining({ name: 'orders' })],
      ['parseEvent', ['Order.placed'], handler],
      ['toCron', ['hour'], '0 * * * *'],
      ['intervalToMs', [{ type: 'hour' }], 3_600_000],
      ['formatInterval', [{ type: 'hour' }], expect.any(String)],
      ['stopBatch', [[id]], expect.objectContaining(done)],
      ['destroyBatch', [[id]], expect.objectContaining(done)],
      ['clear', [], undefined],
    ]
    const call = (name: keyof WorkflowServiceSession, ...args: unknown[]) =>
      (service[name] as (...args: unknown[]) => Promise<unknown>)(...args)
    for (const [name, args, answer] of calls)
      expect(await call(name, ...args), name).toEqual(answer)

    // The rest hand something back that the next call needs
    const copy = await service.import(
      await service.export((await service.create('exported', { context: { kept: true } })).id)
    )
    expect(await service.getValue(copy.id, 'kept')).toBe(true)
    const delayed = await service.emitWithDelay(copy.id, 'Order.placed', {}, 60_000)
    await service.cancelScheduledEvent(copy.id, delayed)
    expect(await service.getPendingEvents(copy.id)).toEqual([])
    const subscription = await service.subscribeToEvents(copy.id, () => {})
    subscription[Symbol.dispose]()
    await service.destroy(copy.id)
    expect(await service.has(copy.id)).toBe(false)

    const { methods } = await service.describe()
    const called = [
      ...calls.map(([name]) => name),
      ...['import', 'emitWithDelay', 'cancelScheduledEvent', 'subscribeToEvents'],
      ...['destroy', 'describe'],
    ]
    expect(called.sort()).toEqual([...methods].sort())
  })

  it('keeps concurrent calls of several connections apart, and loses none', async () => {
    const connections = await Promise.all([open(), open(), open()])
    const ids = await Promise.all(connections.map(async (one, n) => (await one.create(`w${n}`)).id))
    await Promise.all(
      connections.flatMap((one) =>
        ids.flatMap((id, owner) =>
          Array.from({ length: 10 }, () => one.emit(id, 'Order.placed', { owner }))
        )
      )
    )
    for (const [owner, id] of ids.entries()) {
      const events = await service.getEventHistory(id)
      expect(events).toHaveLength(30)
      expect(events.every(({ data }) => (data as { owner: number }).owner === owner)).toBe(true)
    }
  })

  it('carries state as large as an object can store, and refuses more', async () => {
    const { id } = await service.create('large')
    const large = 'x'.repeat(1_500_000)
    await service.setState(id, 'large', large)
    expect(await service.getValue(id, 'large')).toBe(large)
    await expect(service.setState(id, 'more', large)).rejects.toThrow()
    expect(await service.hasValue(id, 'more')).toBe(false)
    expect(await service.getValue(id, 'large')).toBe(large)
  })

  it('drops a listener when its client lets go of the subscription', async () => {
    const { id } = await service.create('left')
    const received: unknown[] = []
    const listen = (_: unknown, data: unknown) => void received.push(data)
    const subscription = await service.subscribeToEvents(id, listen)
    await service.emit(id, 'Order.placed', 1)
    await vi.waitFor(() => expect(received).toEqual([1]), 10_000)
    subscription[Symbol.dispose]()
    await service.emit(id, 'Order.placed', 2)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(received).toEqual([1])
  })
})
