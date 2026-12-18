/**
 * Tests for DurableWorkflow
 */

import { setImmediate } from 'node:timers/promises'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createMemoryProvider, type DigitalObjectsProvider } from 'digital-objects'
import type { EveryProxy, WorkflowContext } from '../src/types.js'
import {
  DurableWorkflow,
  createDurableWorkflow,
  type DurableHistoryEntry,
  type DurableWorkflowState,
} from '../src/durable-workflow.js'

// Simulate a remote provider that takes a snapshot before a slow write.
function delayNextUpdate(provider: DigitalObjectsProvider) {
  const update = provider.update.bind(provider)
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  const write = vi.spyOn(provider, 'update').mockImplementationOnce(async (id, changes) => {
    const snapshot = structuredClone(changes)
    await pending
    return update(id, snapshot)
  })
  return { write, release }
}

describe('DurableWorkflow', () => {
  let provider: DigitalObjectsProvider

  beforeEach(() => {
    provider = createMemoryProvider()
  })

  afterEach(async () => {
    // Clean up any workflows
    await provider.close?.()
  })

  describe('initialization', () => {
    it('should create a new workflow instance', async () => {
      const workflow = new DurableWorkflow(provider)

      await workflow.initialize('test-workflow', ($) => {
        $.on.Test.event(async () => {})
      })

      // Verify workflow was created in digital-objects
      const thing = await provider.get<DurableWorkflowState>(workflow.id)
      expect(thing).not.toBeNull()
      expect(thing?.noun).toBe('Workflow')
      expect(thing?.data.name).toBe('test-workflow')
      expect(thing?.data.status).toBe('running')
    })

    it('should use provided instance ID', async () => {
      const workflow = new DurableWorkflow(provider, { instanceId: 'my-workflow-id' })

      await workflow.initialize('named-workflow', () => {})

      expect(workflow.id).toBe('my-workflow-id')

      const thing = await provider.get('my-workflow-id')
      expect(thing).not.toBeNull()
    })

    it.each(['', '   '])('rejects a blank instance ID %j before setup', async (instanceId) => {
      const workflow = new DurableWorkflow(provider, { instanceId })
      const setup = vi.fn()
      await expect(workflow.initialize('orders', setup)).rejects.toThrow('instance ID')
      expect(setup).not.toHaveBeenCalled()
      expect(await provider.get(instanceId)).toBeNull()
    })

    it.each([
      ['Artifact', 'orders'],
      ['Workflow', 'billing'],
    ])('leaves an existing %s named %s untouched, including during cleanup', async (noun, name) => {
      const instanceId = 'taken'
      const original = structuredClone(
        await provider.create(noun, { name, context: {} }, instanceId)
      )
      const workflow = new DurableWorkflow(provider, { instanceId })
      const setup = vi.fn()
      const history = vi.spyOn(provider, 'listActions')

      await expect(workflow.initialize('orders', setup)).rejects.toThrow('taken')
      await workflow.stop()
      await workflow.destroy()

      expect(setup).not.toHaveBeenCalled()
      expect(history).not.toHaveBeenCalled()
      expect(await provider.get(instanceId)).toEqual(original)
      expect(await provider.listActions({ subject: instanceId })).toEqual([])
    })

    it('should register event handlers', async () => {
      const workflow = new DurableWorkflow(provider)

      await workflow.initialize('event-workflow', ($) => {
        $.on.Customer.created(async () => {})
        $.on.Order.completed(async () => {})
      })

      const thing = await provider.get<DurableWorkflowState>(workflow.id)
      expect(thing?.data.registeredEvents).toContain('Customer.created')
      expect(thing?.data.registeredEvents).toContain('Order.completed')
    })

    it.each([
      ['0 * * * *', (every: EveryProxy) => every.hour(() => {})],
      ['0 9 * * 1', (every: EveryProxy) => every.Monday.at9am(() => {})],
      ['first business day', (every: EveryProxy) => every('first business day', () => {})],
    ])('persists "%s" but rejects it before starting timers', async (expected, register) => {
      const workflow = new DurableWorkflow(provider)
      await workflow.initialize('schedule-workflow', ($) => {
        $.every.minutes(30)(() => {})
        register($.every)
      })

      const thing = await provider.get<DurableWorkflowState>(workflow.id)
      expect(thing?.data.registeredSchedules).toEqual(['minute:30', expected])
      try {
        await expect(workflow.start()).rejects.toThrow(
          `Cron scheduling not yet implemented: "${expected}". Use interval-based patterns instead.`
        )
        expect(workflow.timerCount).toBe(0)
      } finally {
        await workflow.destroy()
      }
    })

    it('should reject double initialization', async () => {
      const workflow = new DurableWorkflow(provider)

      await workflow.initialize('test', () => {})

      await expect(workflow.initialize('test2', () => {})).rejects.toThrow(
        'Workflow already initialized'
      )
    })

    it('rejects concurrent initialization before either setup can be duplicated', async () => {
      const workflow = new DurableWorkflow(provider)
      const setup = vi.fn()
      const first = workflow.initialize('orders', setup)
      await expect(workflow.initialize('orders', setup)).rejects.toThrow('already initialized')
      await first
      expect(setup).toHaveBeenCalledOnce()
    })

    it('discards event and schedule registrations when initialization fails', async () => {
      const workflow = new DurableWorkflow(provider)
      const handle = vi.fn()
      const setup = ($: WorkflowContext) => {
        $.set('attempts', ($.get<number>('attempts') ?? 0) + 1)
        $.on.Order.created(handle)
        $.every.minutes(5)(() => {})
      }
      vi.spyOn(provider, 'update').mockRejectedValueOnce(new Error('registration failed'))
      await expect(workflow.initialize('orders', setup)).rejects.toThrow('registration failed')
      await expect(workflow.send('Order.created', {})).rejects.toThrow('not initialized')

      await workflow.initialize('orders', setup)
      await workflow.send('Order.created', {})
      expect(handle).toHaveBeenCalledOnce()
      const saved = await provider.get<DurableWorkflowState>(workflow.id)
      expect(saved?.data.context).toEqual({ attempts: 1 })
      expect(saved?.data.registeredEvents).toEqual(['Order.created'])
      expect(saved?.data.registeredSchedules).toEqual(['minute:5'])
    })

    it('should initialize with context', async () => {
      const workflow = new DurableWorkflow(provider, {
        context: { userId: 'user-123', tenant: 'acme' },
      })

      await workflow.initialize('context-workflow', () => {})

      const thing = await provider.get<DurableWorkflowState>(workflow.id)
      expect(thing?.data.context).toMatchObject({
        userId: 'user-123',
        tenant: 'acme',
      })
    })
  })

  describe('state management', () => {
    it('should get current state', async () => {
      const workflow = new DurableWorkflow(provider, {
        context: { counter: 0 },
      })

      await workflow.initialize('state-workflow', ($) => {
        $.state.counter = 1
      })

      const state = workflow.getState()
      expect(state.context.counter).toBe(1)
    })

    it('should persist state changes', async () => {
      const workflow = new DurableWorkflow(provider)

      await workflow.initialize('persist-workflow', ($) => {
        $.set('key1', 'value1')
        $.set('key2', { nested: true })
      })

      const thing = await provider.get<DurableWorkflowState>(workflow.id)
      expect(thing?.data.context.key1).toBe('value1')
      expect(thing?.data.context.key2).toMatchObject({ nested: true })
    })

    it('keeps local changes private on creation and recovery with autoPersist disabled', async () => {
      const options = { instanceId: 'orders', autoPersist: false }
      const initial = { count: 0, order: { total: 1 } }
      const first = new DurableWorkflow(provider, { ...options, context: initial })
      const second = new DurableWorkflow(provider, options)
      for (const workflow of [first, second]) {
        await workflow.initialize('orders', ($) => {
          expect($.getState().context).toEqual({ count: 0, order: { total: 1 } })
          $.set('count', 1)
          $.get<typeof initial.order>('order')!.total = 2
        })
        await workflow.stop()
        const saved = await provider.get<DurableWorkflowState>(workflow.id)
        expect(saved?.data.context).toEqual({ count: 0, order: { total: 1 } })
      }
      expect(initial.order.total).toBe(1)
    })

    it('flushes each context snapshot in order before send and stop finish', async () => {
      const workflow = new DurableWorkflow(provider)
      await workflow.initialize('orders', ($) => {
        $.on.Order.created(() => {
          const order = { count: 1 }
          $.set('order', order)
          order.count = 2
          $.set('order', order)
          order.count = 3
        })
      })
      const { write, release } = delayNextUpdate(provider)
      const sent = vi.fn()
      const sending = workflow.send('Order.created', {}).then(sent)
      await setImmediate()
      const stopping = workflow.stop()
      try {
        await setImmediate()
        expect(sent).not.toHaveBeenCalled()
        expect(write).toHaveBeenCalledOnce()
        expect(write.mock.calls[0]?.[1]).toMatchObject({ context: { order: { count: 1 } } })
      } finally {
        release()
        await Promise.all([sending, stopping])
      }

      const saved = await provider.get<DurableWorkflowState>(workflow.id)
      expect(saved?.data).toMatchObject({ status: 'paused', context: { order: { count: 2 } } })
      const restored = new DurableWorkflow(provider, { instanceId: workflow.id })
      await restored.initialize('orders', () => {})
      expect(restored.getState().context).toEqual({ order: { count: 2 } })
    })

    it('should support $.get and $.set', async () => {
      const workflow = new DurableWorkflow(provider)

      let capturedValue: unknown

      await workflow.initialize('getset-workflow', ($) => {
        $.set('myKey', 'myValue')
        capturedValue = $.get('myKey')
      })

      expect(capturedValue).toBe('myValue')
    })
  })

  describe('event handling', () => {
    it('should send events and trigger handlers', async () => {
      const workflow = new DurableWorkflow(provider)
      const handler = vi.fn()

      await workflow.initialize('event-workflow', ($) => {
        $.on.Test.triggered(handler)
      })

      await workflow.start()
      await workflow.send('Test.triggered', { value: 42 })

      expect(handler).toHaveBeenCalledTimes(1)
      expect(handler).toHaveBeenCalledWith(
        expect.objectContaining({ value: 42 }),
        expect.anything()
      )

      await workflow.destroy()
    })

    it('persists the same event despite later caller and handler edits', async () => {
      const workflow = new DurableWorkflow(provider)
      const received = vi.fn()
      const input = { id: 'order-1', terms: { amount: '250' } }
      await workflow.initialize('orders', ($) => {
        $.on.Order.created((event) => {
          received(structuredClone(event))
          ;(event as typeof input).terms.amount = '500'
        })
      })
      const sent = workflow.send('Order.created', input)
      input.id = 'changed'
      input.terms.amount = '999'
      const eventId = await sent
      const expected = { id: 'order-1', terms: { amount: '250' } }
      expect(received).toHaveBeenCalledWith({ ...expected, _eventId: eventId })
      const restored = new DurableWorkflow(provider, { instanceId: workflow.id })
      await restored.initialize('orders', () => {})
      for (const instance of [workflow, restored]) {
        expect(instance.getState().history).toMatchObject([{ data: expected }])
      }
    })

    it.each(['emit', 'event'])(
      'does not deliver an order when the %s write fails and delivers its retry once',
      async (verb) => {
        const workflow = new DurableWorkflow(provider)
        const bill = vi.fn()
        await workflow.initialize('orders', ($) => {
          $.on.Order.created(bill)
        })
        const perform = provider.perform.bind(provider)
        const fault = vi.spyOn(provider, 'perform').mockImplementation(async (name, ...args) => {
          if (name === verb) throw new Error('write failed')
          return perform(name, ...args)
        })
        await expect(workflow.send('Order.created', { id: 'o-1' })).rejects.toThrow('write failed')
        fault.mockRestore()
        expect(bill).not.toHaveBeenCalled()
        expect(workflow.getState().history).toEqual([])

        const eventId = await workflow.send('Order.created', { id: 'o-1' })
        expect(bill).toHaveBeenCalledTimes(1)
        expect(bill).toHaveBeenCalledWith({ id: 'o-1', _eventId: eventId }, expect.anything())
        const restored = new DurableWorkflow(provider, { instanceId: workflow.id })
        await restored.initialize('orders', () => {})
        expect(restored.getState().history).toMatchObject([
          { type: 'event', name: 'Order.created', data: { id: 'o-1' } },
        ])
      }
    )

    it('delivers nested sends once and restores only the original history entries', async () => {
      const workflow = new DurableWorkflow(provider)
      const invoice = vi.fn()
      const order = vi.fn()
      let invoiceId: string | undefined
      await workflow.initialize('orders', ($) => {
        $.on.Order.created((data, ctx) => {
          order(data)
          invoiceId = ctx.send('Invoice.generate', { orderId: 'o-1' })
        })
        $.on.Invoice.generate(invoice)
      })

      const orderId = await workflow.send('Order.created', { id: 'o-1' })

      expect(order).toHaveBeenCalledTimes(1)
      expect(order).toHaveBeenCalledWith({ id: 'o-1', _eventId: orderId })
      expect(invoice).toHaveBeenCalledTimes(1)
      expect(invoice).toHaveBeenCalledWith(
        { orderId: 'o-1', _eventId: invoiceId },
        expect.anything()
      )
      const events = await provider.listActions({ verb: 'emit', subject: workflow.id })
      expect(events).toMatchObject([
        { data: { event: 'Order.created', eventId: orderId, data: { _eventId: orderId } } },
        { data: { event: 'Invoice.generate', eventId: invoiceId, data: { _eventId: invoiceId } } },
      ])

      const restored = new DurableWorkflow(provider, { instanceId: workflow.id })
      await restored.initialize('orders', () => {})
      expect(restored.getState().history).toMatchObject([
        { type: 'event', name: 'Order.created', data: { id: 'o-1' } },
        { type: 'event', name: 'Invoice.generate', data: { orderId: 'o-1' } },
      ])
    })

    it('links the durable result to its execute action and skips actions for $.try', async () => {
      const workflow = new DurableWorkflow(provider)
      let context!: WorkflowContext
      await workflow.initialize('billing', ($) => {
        context = $
        $.on.Invoice.total(() => 25)
      })
      await expect(context.try('Invoice.total', {})).resolves.toBe(25)
      expect(await provider.listActions({ verb: 'execute' })).toEqual([])
      expect(await provider.listActions({ verb: 'complete' })).toEqual([])

      await expect(context.do('Invoice.total', {})).resolves.toBe(25)
      const actions = await provider.listActions({ verb: 'execute' })
      expect(actions).toMatchObject([{ object: 'Invoice.total' }])
      expect(await provider.listActions({ verb: 'complete' })).toMatchObject([
        { object: actions[0]!.id, data: { result: 25 } },
      ])
    })

    it('should throw for uninitialized workflow', async () => {
      const workflow = new DurableWorkflow(provider)

      await expect(workflow.send('Test.event', {})).rejects.toThrow('Workflow not initialized')
    })
  })

  describe('history', () => {
    it('uses the saved action time and original input in live and recovered history', async () => {
      const workflow = new DurableWorkflow(provider)
      let context!: WorkflowContext
      await workflow.initialize('orders', ($) => {
        context = $
        $.on.Order.inspect((order) => {
          ;(order as { id: string }).id = 'changed'
        })
      })
      const perform = provider.perform.bind(provider)
      vi.spyOn(provider, 'perform').mockImplementationOnce(async (...args) => {
        const action = await perform(...args)
        action.createdAt = new Date(123)
        return action
      })
      await context.try('Order.inspect', { id: 'original' })

      const entry = { type: 'action', name: 'try:Order.inspect', data: { id: 'original' } }
      expect(await provider.listActions({ subject: workflow.id })).toMatchObject([{ data: entry }])
      const restored = new DurableWorkflow(provider, { instanceId: workflow.id })
      await restored.initialize('orders', () => {})
      for (const instance of [workflow, restored]) {
        expect(instance.getState().history).toEqual([{ ...entry, timestamp: 123 }])
      }
    })

    it('should track history entries', async () => {
      const workflow = new DurableWorkflow(provider)

      await workflow.initialize('history-workflow', ($) => {
        $.on.Step.one(async () => {})
      })

      await workflow.start()
      await workflow.send('Step.one', {})

      const state = workflow.getState()
      expect(state.history.length).toBeGreaterThan(0)
      expect(state.history.some((h) => h.name === 'workflow.started')).toBe(true)

      await workflow.destroy()
    })

    it('should persist history as Actions', async () => {
      const workflow = new DurableWorkflow(provider)

      await workflow.initialize('persist-history', ($) => {
        $.log('Test log message')
      })

      const actions = await provider.listActions<DurableHistoryEntry>({
        verb: 'action',
        subject: workflow.id,
      })
      expect(actions.some((a) => a.data?.name === 'log')).toBe(true)

      await workflow.destroy()
    })
  })

  describe('lifecycle', () => {
    it('leaves no timers after a failed start and shares a concurrent retry', async () => {
      const workflow = new DurableWorkflow(provider)
      await workflow.initialize('retry', ($) => $.every.seconds(1)(() => {}))
      vi.spyOn(provider, 'perform').mockRejectedValueOnce(new Error('start failed'))
      try {
        await expect(workflow.start()).rejects.toThrow('start failed')
        expect(workflow.timerCount).toBe(0)

        await Promise.all([workflow.start(), workflow.start()])
        expect(workflow.timerCount).toBe(1)
        expect(workflow.getState().history).toMatchObject([{ name: 'workflow.started' }])
      } finally {
        await workflow.destroy()
      }
    })

    it.each(['stop', 'destroy'] as const)(
      'does not install timers when %s interrupts startup',
      async (method) => {
        const workflow = new DurableWorkflow(provider)
        await workflow.initialize('interrupted', ($) => $.every.seconds(1)(() => {}))
        try {
          const starting = workflow.start()
          expect(workflow.timerCount).toBe(0)
          await workflow[method]()
          await starting
          expect(workflow.timerCount).toBe(0)
        } finally {
          await workflow.destroy()
        }
      }
    )

    it.each([
      ['stop', 'paused'],
      ['destroy', 'completed'],
    ] as const)(
      'keeps the %s status when a restart write is still pending',
      async (method, status) => {
        const workflow = new DurableWorkflow(provider)
        await workflow.initialize('interrupted', ($) => $.every.seconds(1)(() => {}))
        await workflow.start()
        await workflow.stop()
        const { write, release } = delayNextUpdate(provider)
        try {
          const restarting = workflow.start()
          await setImmediate()
          expect(write).toHaveBeenCalledOnce()
          const stopping = workflow[method]()
          release()
          await Promise.all([restarting, stopping])
          expect(workflow.timerCount).toBe(0)
          expect((await provider.get<DurableWorkflowState>(workflow.id))?.data.status).toBe(status)
        } finally {
          release()
          await workflow.destroy()
        }
      }
    )

    it('keeps a long interval cancellable under one timer ID across chunks and ticks', async () => {
      vi.useFakeTimers()
      const workflow = new DurableWorkflow(provider)
      const tick = vi.fn()
      const ms = 30 * 86_400_000
      try {
        const timers = vi.getTimerCount()
        await workflow.initialize('billing', ($) => $.every.days(30)(tick))
        await workflow.start()
        const ids = workflow.getTimerIds()
        expect(ids).toHaveLength(1)

        // Check for an overflowing 1 ms interval before advancing by a month.
        await vi.advanceTimersByTimeAsync(1)
        expect(tick).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(ms - 2)
        expect(tick).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)
        expect(tick).toHaveBeenCalledOnce()
        await vi.advanceTimersByTimeAsync(ms - 1)
        expect(vi.getTimerCount()).toBe(timers + 1)
        expect(workflow.getTimerIds()).toEqual(ids)
        await workflow.stop()
        expect(vi.getTimerCount()).toBe(timers)
        await vi.advanceTimersByTimeAsync(1)
        expect(tick).toHaveBeenCalledOnce()
      } finally {
        await workflow.destroy()
        vi.useRealTimers()
      }
    })

    it('isolates handlers and timers when providers share a workflow ID', async () => {
      vi.useFakeTimers()
      const otherProvider = createMemoryProvider()
      const first = new DurableWorkflow(provider, { instanceId: 'orders' })
      const second = new DurableWorkflow(otherProvider, { instanceId: 'orders' })
      const onOrder = vi.fn()
      const tick = vi.fn()
      const otherTick = vi.fn()
      try {
        await first.initialize('first', ($) => {
          $.on.Order.created(onOrder)
          $.every.seconds(2)(tick)
        })
        await second.initialize('second', ($) => {
          $.on.Order.created(() => {})
          $.every.seconds(1)(otherTick)
        })
        await first.start()
        await second.start()
        expect(first.timerCount).toBe(1)
        expect(second.timerCount).toBe(1)
        expect(first.getTimerIds()).not.toEqual(second.getTimerIds())
        await second.send('Order.created', {})
        expect(onOrder).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1999)
        expect(tick).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)
        expect(tick).toHaveBeenCalledTimes(1)
        expect(first.getState().history.at(-1)).toMatchObject({
          type: 'schedule',
          name: '2 seconds',
        })

        await first.stop()
        expect(first.timerCount).toBe(0)
        expect(second.timerCount).toBe(1)
        await vi.advanceTimersByTimeAsync(2000)
        expect(tick).toHaveBeenCalledTimes(1)
        expect(otherTick).toHaveBeenCalledTimes(4)
      } finally {
        await first.destroy()
        await second.destroy()
        await otherProvider.close?.()
        vi.useRealTimers()
      }
      expect(second.timerCount).toBe(0)
    })

    it('restores running status only on restart and shares concurrent starts', async () => {
      const workflow = new DurableWorkflow(provider)
      await workflow.initialize('lifecycle-workflow', ($) => $.every.seconds(1)(() => {}))
      const status = async () =>
        (await provider.get<DurableWorkflowState>(workflow.id))?.data.status
      const update = vi.spyOn(provider, 'update')
      try {
        await workflow.start()
        expect(await status()).toBe('running')
        expect(update).not.toHaveBeenCalled()

        await workflow.stop()
        expect(await status()).toBe('paused')
        expect(workflow.timerCount).toBe(0)

        await Promise.all([workflow.start(), workflow.start()])
        expect(await status()).toBe('running')
        expect(update).toHaveBeenCalledTimes(2)
        expect(workflow.timerCount).toBe(1)
      } finally {
        await workflow.destroy()
      }
    })

    it('should destroy workflow', async () => {
      const workflow = new DurableWorkflow(provider)

      await workflow.initialize('destroy-workflow', () => {})
      await workflow.start()
      await workflow.destroy()

      const thing = await provider.get<DurableWorkflowState>(workflow.id)
      expect(thing?.data.status).toBe('completed')
    })

    it('should reject start before initialization', async () => {
      const workflow = new DurableWorkflow(provider)

      await expect(workflow.start()).rejects.toThrow('Workflow not initialized')
    })
  })

  describe('recovery', () => {
    it('restores the full ordered history across pages of mixed event and emit actions', async () => {
      const workflow = new DurableWorkflow(provider)
      await workflow.initialize('orders', () => {})
      const orders = Array.from({ length: 501 }, (_, id) => ({ id }))
      for (const order of orders) await workflow.send('Order.created', order)

      const restored = new DurableWorkflow(provider, { instanceId: workflow.id })
      await restored.initialize('orders', () => {})
      expect(restored.getState().history.map((entry) => entry.data)).toEqual(orders)
    })

    it('stops recovery if a provider repeats the first page despite the offset', async () => {
      const workflow = new DurableWorkflow(provider)
      await workflow.initialize('orders', () => {})
      for (let i = 0; i < 50; i++) await workflow.send('Order.created', { id: i })
      const page = await provider.listActions({ subject: workflow.id })
      const list = vi
        .spyOn(provider, 'listActions')
        .mockResolvedValueOnce(page)
        .mockResolvedValueOnce(page)

      const restored = new DurableWorkflow(provider, { instanceId: workflow.id })
      await expect(restored.initialize('orders', () => {})).rejects.toThrow('repeated action')
      expect(list).toHaveBeenCalledTimes(2)
    })

    it('should restore workflow from existing state', async () => {
      // Create initial workflow
      const workflow1 = new DurableWorkflow(provider, { instanceId: 'recovery-test' })

      await workflow1.initialize('recoverable', ($) => {
        $.set('data', 'original')
      })

      await workflow1.start()
      await workflow1.stop()

      // Create new workflow with same ID - should restore
      const workflow2 = new DurableWorkflow(provider, { instanceId: 'recovery-test' })

      await workflow2.initialize('recoverable', () => {})

      const state = workflow2.getState()
      expect(state.context.data).toBe('original')

      await workflow2.destroy()
    })
  })

  describe('createDurableWorkflow factory', () => {
    it('should create workflow instance', () => {
      const workflow = createDurableWorkflow(provider)
      expect(workflow).toBeInstanceOf(DurableWorkflow)
    })

    it('should pass options', () => {
      const workflow = createDurableWorkflow(provider, { instanceId: 'factory-test' })
      expect(workflow.id).toBe('factory-test')
    })
  })
})
