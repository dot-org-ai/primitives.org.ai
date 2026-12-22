/** Behavior of WorkflowServiceCore that rpc-surface.test.ts does not pin down. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getActiveTimerCount } from '../src/timer-registry.js'
import { WorkflowServiceCore } from '../src/worker.js'

describe('WorkflowServiceCore', () => {
  let service: WorkflowServiceCore

  beforeEach(() => {
    vi.useFakeTimers()
    service = new WorkflowServiceCore()
  })

  afterEach(() => {
    service.clear()
    expect(getActiveTimerCount()).toBe(0)
    vi.useRealTimers()
  })

  describe('delayed events', () => {
    it('sends a delayed event once, when its delay has passed', async () => {
      const handler = vi.fn()
      const { id } = service.createWithSetup(($) => {
        $.on.Order.reminded(handler)
      })
      await service.emitWithDelay(id, 'Order.reminded', { id: 1 }, 1000)

      await vi.advanceTimersByTimeAsync(999)
      expect(handler).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(5000)

      expect(handler).toHaveBeenCalledOnce()
      expect(service.getPendingEvents(id)).toEqual([])
      expect(getActiveTimerCount()).toBe(0)
    })

    it.each(['stop', 'restart', 'destroy'] as const)(
      '%s cancels delayed events',
      async (action) => {
        const handler = vi.fn()
        const { id } = service.createWithSetup(($) => {
          $.on.Order.reminded(handler)
        })
        await service.start(id)
        await service.emitWithDelay(id, 'Order.reminded', {}, 1000)

        await service[action](id)
        expect(getActiveTimerCount()).toBe(0)
        await vi.advanceTimersByTimeAsync(5000)

        expect(handler).not.toHaveBeenCalled()
      }
    )

    it('holds delayed events and schedules while paused', async () => {
      const reminded = vi.fn()
      const tick = vi.fn()
      const { id } = service.createWithSetup(($) => {
        $.on.Order.reminded(reminded)
        $.every.seconds(1)(tick)
      })
      await service.start(id)
      await service.emitWithDelay(id, 'Order.reminded', {}, 1000)

      await service.pause(id)
      expect(getActiveTimerCount()).toBe(0)
      expect(service.getStatus(id)).toMatchObject({
        status: 'paused',
        paused: true,
        eventsPending: 1,
      })
      await vi.advanceTimersByTimeAsync(5000)
      expect(reminded).not.toHaveBeenCalled()
      expect(tick).not.toHaveBeenCalled()

      await service.resume(id)
      await vi.advanceTimersByTimeAsync(0)
      expect(reminded).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(1000)
      expect(tick).toHaveBeenCalledOnce()
    })

    it.each([-1, NaN, Infinity])('rejects a delay of %s', async (delay) => {
      const { id } = service.create()
      await expect(service.emitWithDelay(id, 'Order.reminded', {}, delay)).rejects.toThrow(
        'Invalid delay'
      )
    })
  })

  describe('lifecycle', () => {
    it('refuses to pause or resume a stopped workflow', async () => {
      const { id } = service.create()
      await expect(service.pause(id)).rejects.toThrow('not running')
      await expect(service.resume(id)).rejects.toThrow('not paused')
    })

    it('distinguishes paused from stopped', async () => {
      const { id } = service.create()
      await service.start(id)
      await service.pause(id)
      expect(service.listByStatus('paused')).toEqual([id])
      expect(service.listByStatus('stopped')).toEqual([])
      await service.stop(id)
      expect(service.listByStatus('stopped')).toEqual([id])
    })

    it('restarts from the initial context even if handlers changed nested values', async () => {
      let finish = () => {}
      const { id } = service.createWithSetup(
        ($) => {
          $.on.Order.placed(async (_, $) => {
            ;($.state['totals'] as { count: number }).count++
            await new Promise<void>((resolve) => (finish = resolve))
            $.set('late', true)
          })
        },
        { context: { totals: { count: 0 } } }
      )
      service.emit(id, 'Order.placed', {})
      expect(service.getValue(id, 'totals')).toEqual({ count: 1 })

      await service.restart(id)
      finish()
      await vi.advanceTimersByTimeAsync(0)

      // The handler that was still running cannot write into the new state.
      expect(service.getState(id).context).toEqual({ totals: { count: 0 } })
      expect(service.getEventHistory(id)).toEqual([])
    })
  })

  describe('copies', () => {
    it('gives a clone its own handlers and state', () => {
      const { id } = service.createWithSetup(($) => {
        $.on.Order.placed(() => $.set('seen', true))
      })
      service.setState(id, 'nested', { value: 1 })
      const clone = service.clone(id, 'copy')
      service.emit(clone.id, 'Order.placed', {})
      service.mergeState(clone.id, { nested: { value: 2 } })

      expect(service.getState(clone.id).context).toEqual({ seen: true, nested: { value: 2 } })
      expect(service.getState(id).context).toEqual({ nested: { value: 1 } })
    })

    it('imports an export that went through JSON', async () => {
      const { id } = service.createWithSetup(
        ($) => {
          $.on.Order.placed(() => {})
          $.every.Monday.at9am(() => {})
        },
        { context: { step: 1 } }
      )
      service.setState(id, 'step', 2)
      service.emit(id, 'Order.placed', { id: 1 })

      const copy = await service.import(JSON.parse(JSON.stringify(await service.export(id))))

      expect(copy.id).not.toBe(id)
      expect(service.getDefinition(copy.id)).toEqual(service.getDefinition(id))
      expect(service.getState(copy.id)).toEqual(service.getState(id))
      await service.restart(copy.id)
      expect(service.getValue(copy.id, 'step')).toBe(1)
    })

    it('rejects exports it cannot read', async () => {
      const exported = await service.export(service.create('x').id)
      await expect(service.import({ ...exported, version: 99 })).rejects.toThrow('version 99')
      await expect(service.import({ ...exported, state: null as never })).rejects.toThrow('state')
      expect(service.count()).toBe(1)
    })

    it.each([
      { name: 'x', events: [{ noun: 'Order' }] },
      { name: 'x', events: [{ noun: 'Order', event: 'line.added' }] },
      { name: 'x', schedules: [{ type: 'fortnight' }] },
      { name: 'x', schedules: [{ type: 'hour', value: 0 }] },
      { name: 'x', initialContext: [] },
      null,
    ])('rejects the definition %j', (definition) => {
      expect(() => service.createFromDefinition(definition as never)).toThrow(
        'Invalid workflow definition'
      )
    })
  })

  describe('events', () => {
    it('sends nothing when one event of a batch is invalid', () => {
      const handler = vi.fn()
      const { id } = service.createWithSetup(($) => {
        $.on.Order.placed(handler)
      })
      expect(() =>
        service.emitBatch(id, [
          { event: 'Order.placed', data: {} },
          { event: 'invalid', data: {} },
        ])
      ).toThrow('Invalid event format')
      expect(handler).not.toHaveBeenCalled()
      expect(service.getEventHistory(id)).toEqual([])
    })

    it('reports events sent by handlers, and survives a listener that throws', () => {
      const { id } = service.createWithSetup(($) => {
        $.on.Order.placed(() => {
          $.send('Order.confirmed', {})
        })
      })
      const names: string[] = []
      service.subscribeToEvents(id, () => {
        throw new Error('listener')
      })
      const subscription = service.subscribeToEvents(id, (event) => {
        names.push(event)
      })
      service.emit(id, 'Order.placed', {})
      expect(names).toEqual(['Order.placed', 'Order.confirmed'])

      subscription[Symbol.dispose]()
      service.emit(id, 'Order.placed', {})
      expect(names).toHaveLength(2)
    })
  })

  describe('errors', () => {
    it('retries only the handler that failed', async () => {
      const sibling = vi.fn()
      const flaky = vi.fn().mockRejectedValueOnce(new Error('first')).mockResolvedValue(undefined)
      const { id } = service.createWithSetup(($) => {
        $.on.Order.placed(sibling)
        $.on.Order.placed(flaky)
      })
      service.emit(id, 'Order.placed', { id: 1 })
      await vi.advanceTimersByTimeAsync(0)

      expect(await service.retry(id)).toEqual({ success: true })
      expect(sibling).toHaveBeenCalledOnce()
      expect(flaky.mock.calls[1]![0]).toEqual(flaky.mock.calls[0]![0])
      expect(service.getErrors(id)).toMatchObject([{ message: 'first', resolved: true }])
      expect(await service.retry(id)).toMatchObject({ success: false })
      expect(flaky).toHaveBeenCalledTimes(2)
    })

    it('can retry again after a retry fails', async () => {
      const flaky = vi
        .fn()
        .mockRejectedValueOnce(new Error('first'))
        .mockRejectedValueOnce(new Error('second'))
        .mockResolvedValue(undefined)
      const { id } = service.createWithSetup(($) => {
        $.on.Order.placed(flaky)
      })
      service.emit(id, 'Order.placed', {})
      await vi.advanceTimersByTimeAsync(0)

      expect(await service.retry(id)).toEqual({ success: false, error: 'second' })
      expect(service.getMetrics(id).errorCount).toBe(2)
      expect(await service.retry(id)).toEqual({ success: true })
      expect(await service.retry(id)).toMatchObject({ success: false })
    })

    it('records and retries schedule failures', async () => {
      const tick = vi.fn().mockRejectedValueOnce(new Error('tick failed'))
      const { id } = service.createWithSetup(($) => {
        $.every.seconds(1)(tick)
      })
      await service.start(id)
      await vi.advanceTimersByTimeAsync(1000)

      expect(service.getErrors(id)).toMatchObject([
        { message: 'tick failed', schedule: '1 seconds' },
      ])
      expect(await service.retry(id)).toEqual({ success: true })
    })
  })

  it('counts processed events once their handlers settle', async () => {
    const { id } = service.createWithSetup(($) => {
      $.on.Order.placed(() => new Promise((resolve) => setTimeout(resolve, 100)))
    })
    await service.start(id)
    service.emit(id, 'Order.placed', {})
    expect(service.getMetrics(id)).toMatchObject({ eventsEmitted: 1, eventsProcessed: 0 })
    await vi.advanceTimersByTimeAsync(100)
    expect(service.getMetrics(id)).toMatchObject({ eventsProcessed: 1, uptime: 100 })
  })

  it('merges without changing the objects passed in', () => {
    const user = { name: 'Ada' }
    const { id } = service.create('merge', { context: { user } })
    service.mergeState(id, { user: { age: 36 } })
    service.mergeState(id, JSON.parse('{"__proto__": {"polluted": true}}'))

    expect(user).toEqual({ name: 'Ada' })
    expect(service.getValue(id, 'user')).toEqual({ name: 'Ada', age: 36 })
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined()
    expect(service.hasValue(id, 'toString')).toBe(false)
  })

  it('matches names as globs, not regular expressions', () => {
    const { id } = service.create('a.b-1')
    service.create('axb-1')
    expect(service.listByName('a.b-*')).toEqual([id])
    expect(service.listByName('b')).toEqual([])
  })

  it('converts circular and special values to JSON', () => {
    const loop: Record<string, unknown> = { big: 1n, tags: new Set(['x']) }
    loop['self'] = loop
    const { id } = service.create('json', { context: { loop } })
    expect(JSON.parse(JSON.stringify(service.toJSON(id)))).toMatchObject({
      state: { context: { loop: { big: '1', tags: ['x'], self: '[Circular]' } } },
    })
  })
})
