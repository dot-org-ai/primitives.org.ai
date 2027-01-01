import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import { createContext } from 'digital-objects/context'
import { workflowsContext, type WorkflowEvent } from '../src/context-extension.js'
import { createWorkflowRuntime } from '../src/runtime.js'
import { createMemoryDatabaseContext } from '../src/database-context.js'

type Order = { customer: string }

describe('workflowsContext', () => {
  it('keeps selection and trigger local across overlapping asynchronous handlers', async () => {
    const runtime = createWorkflowRuntime({ db: createMemoryDatabaseContext() })
    const calls: Array<{ selected: WorkflowEvent; values: unknown[] }> = []
    const contexts: object[] = []
    const $ = createContext(
      workflowsContext(runtime, (selected) => {
        const agent = (_strings: TemplateStringsArray, ...values: unknown[]) => {
          calls.push({ selected, values })
          return Promise.resolve(selected.$id)
        }
        return createContext({ id: 'test', members: { agent }, tag: agent })
      })
    )
    let resume!: () => void
    const gate = new Promise<void>((resolve) => {
      resume = resolve
    })
    $.on.Order.shipped<Order>(async (order, $) => {
      contexts.push($)
      const { event, agent } = $
      if (order.customer === 'A') await gate
      await agent`Notify ${order.customer} about ${event}`
      return $`Check ${order.customer} against ${$.event}`
    })

    const first = runtime.dispatch('Order.shipped', { customer: 'A' })
    await runtime.dispatch('Order.shipped', { customer: 'B' })
    resume()
    await first

    expect(calls.map((call) => call.values[0])).toEqual(['B', 'B', 'A', 'A'])
    for (const { selected, values } of calls) {
      expect(selected).toBe(values[1])
      expect(Object.isFrozen(selected)).toBe(true)
      expect(selected).toMatchObject({ noun: 'Order', event: 'shipped', name: 'Order.shipped' })
    }
    expect(new Set(calls.map((call) => call.selected.$id)).size).toBe(2)
    expect(new Set(contexts).size).toBe(2)
    for (const context of contexts) expect(context).not.toHaveProperty('db')
    expect($).not.toHaveProperty('event')
    expect(runtime.$).not.toHaveProperty('event')
  })

  it('gives subscribers one ID with separate contexts and preserves legacy delivery', async () => {
    const runtime = createWorkflowRuntime()
    const $ = createContext(workflowsContext(runtime))
    const legacy = vi.fn()
    const calls: Array<{ data: unknown; context: { readonly event: WorkflowEvent } }> = []
    runtime.register('Order', 'shipped', legacy)
    for (let i = 0; i < 2; i++) {
      $.on.Order.shipped((data, context) => calls.push({ data, context }))
    }
    const payload = Object.freeze({ customer: 'C', _eventId: 'application value' })
    const id = $.send('Order.shipped', payload)
    expect(legacy).toHaveBeenCalledWith({ customer: 'C', _eventId: id }, runtime.$)
    expect(calls).toHaveLength(2)
    expect(calls[0]!.context).not.toBe(calls[1]!.context)
    for (const { data, context } of calls) {
      expect(data).toBe(payload)
      expect(context.event.$id).toBe(id)
    }
    await runtime.dispatch('Order.shipped', payload)
    expect(calls).toHaveLength(4)
    const next = calls[2]!.context.event.$id
    expect(next).toBe(calls[3]!.context.event.$id)
    expect(next).not.toBe(id)
    expect(next).not.toBe(payload._eventId)
  })

  it('dispatches to legacy RPC proxies alongside scoped subscribers without probing paths', async () => {
    const runtime = createWorkflowRuntime()
    const $ = createContext(workflowsContext(runtime))
    const legacy = vi.fn()
    const fallback = vi.fn()
    // RPC paths also capture inherited names like toString during registration.
    const proxy = new Proxy(legacy, { get: () => fallback })
    const scoped = vi.fn()
    runtime.register('Order', 'shipped', proxy)
    runtime.registerSchedule({ type: 'hour', value: 1 }, proxy)
    expect(fallback).not.toHaveBeenCalled()
    $.on.Order.shipped(scoped)
    const data = { customer: 'Sam' }
    await runtime.dispatch('Order.shipped', data)
    expect(fallback).not.toHaveBeenCalled()
    expect(legacy).toHaveBeenCalledWith(data, runtime.$)
    expect(scoped).toHaveBeenCalledWith(
      data,
      expect.objectContaining({
        event: expect.objectContaining({ name: 'Order.shipped' }),
      })
    )
  })

  it('requires a synchronous factory returning a composed context', () => {
    const runtime = createWorkflowRuntime()
    // @ts-expect-error Plain records have no context provenance.
    workflowsContext(runtime, () => ({ plain: 1 }))
    // @ts-expect-error The event context must be ready synchronously.
    workflowsContext(runtime, async () => createContext())
    const $ = createContext(workflowsContext(runtime, () => createContext()))
    expect($).toHaveProperty('on')
  })

  it('uses the selected runtime for schedules and both single-result paths', async () => {
    const runtime = createWorkflowRuntime()
    const $ = createContext(workflowsContext(runtime))
    const { every, on, try: attempt, do: perform } = $
    every.hour(() => {})
    expect(runtime.getScheduleRegistry()).toHaveLength(1)
    on.Order.shipped((order: Order, { event }) => {
      expectTypeOf(event).toEqualTypeOf<WorkflowEvent>()
      return [order.customer, event.name]
    })
    await expect(attempt('Order.shipped', { customer: 'A' })).resolves.toEqual([
      'A',
      'Order.shipped',
    ])
    await expect(perform('Order.shipped', { customer: 'B' })).resolves.toEqual([
      'B',
      'Order.shipped',
    ])
  })

  it('rejects an invocation context that shadows event metadata', async () => {
    const runtime = createWorkflowRuntime()
    const $ = createContext(
      workflowsContext(runtime, () => createContext({ id: 'bad', members: { event: 'old' } }))
    )
    const handler = vi.fn()
    $.on.Order.shipped(handler)
    await expect($.try('Order.shipped', {})).rejects.toThrow(/duplicate context member/)
    expect(handler).not.toHaveBeenCalled()
  })
})
