/**
 * Tests for the extensible $: money, workflow members and extensions on one object.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { Workflow, createIsolatedContext, createWorkflowRuntime } from 'ai-workflows'
import { workers, type Worker } from 'digital-workers'
import { $, createDollar, getContext, resetContext, updateContext } from '../src/dollar.js'
import type { DollarExtension } from '../src/dollar.js'

const greeter = {
  name: 'greeter',
  members: () => ({ greet: (name: string) => `Hello ${name}` }),
}

describe('unbound $', () => {
  afterEach(() => resetContext())

  it('keeps the finance members and has no workflow members', () => {
    expect($.margin(100, 60)).toBe(40)
    expect(Object.keys($)).toEqual([
      'format',
      'percent',
      'growth',
      'margin',
      'roi',
      'ltv',
      'cac',
      'burnRate',
      'runway',
      'context',
      'log',
    ])
    expect('on' in $).toBe(false)
    expect((createDollar() as { typo?: unknown }).typo).toBeUndefined()
  })

  it('can be awaited and serialized', async () => {
    const plain = createDollar({ context: { region: 'EU' } })
    expect(await plain).toBe(plain)
    expect(JSON.parse(JSON.stringify(plain))).toEqual({ context: { region: 'EU' } })
  })
})

describe('members as test seams', () => {
  it('can be spied on and restored', () => {
    const plain = createDollar()
    const spy = vi.spyOn(plain, 'format').mockReturnValue('stub')
    expect(plain.format(1)).toBe('stub')
    spy.mockRestore()
    expect(plain.format(1)).toBe('$1')
  })
})

describe('$.extend()', () => {
  afterEach(() => resetContext())

  it('returns a new $ and leaves the shared $ unchanged', () => {
    const keys = Object.keys($)
    const extended = $.extend(greeter)
    expect(extended.greet('Ada')).toBe('Hello Ada')
    expect(extended.margin(100, 60)).toBe(40)
    expect(Object.keys($)).toEqual(keys)
    expect('greet' in $).toBe(false)
    expect('greet' in createDollar()).toBe(false)
  })

  it('isolates the business context of the new $', () => {
    updateContext({ region: 'EU' })
    const extended = $.extend(greeter)
    extended.context['region'] = 'US'
    expect(getContext()['region']).toBe('EU')
  })

  it('lets an extension build on $ and on earlier extensions', () => {
    const extended = createDollar()
      .extend(greeter)
      .extend({
        name: 'report',
        members: ($) => ({ report: (name: string) => `${$.greet(name)}: ${$.margin(10, 5)}%` }),
      })
    expect(extended.report('Ada')).toBe('Hello Ada: 50%')
  })

  it.each(['format', 'extend', 'context', 'toString', 'constructor', 'then', 'toJSON'])(
    'refuses to redefine $.%s',
    (key) => {
      const extension = { name: 'bad', members: () => ({ [key]: () => 0 }) }
      expect(() => createDollar().extend(extension)).toThrow(`cannot redefine $.${key}`)
    }
  )

  it('refuses a duplicate name and members that are not a plain object', () => {
    const extended = createDollar().extend(greeter)
    expect(() => extended.extend(greeter)).toThrow('already added: greeter')
    expect(() => createDollar().extend({ name: 'map', members: () => new Map() })).toThrow(
      'plain object'
    )
  })

  it('does not run getters while adding members', () => {
    const read = vi.fn(() => 42)
    const extended = createDollar().extend({
      name: 'lazy',
      members: () => ({
        get answer() {
          return read()
        },
      }),
    })
    expect(read).not.toHaveBeenCalled()
    expect(extended.answer).toBe(42)
  })
})

describe('$ bound to a workflow', () => {
  it('puts money and workflow members on one object', async () => {
    const runtime = createWorkflowRuntime()
    const $ = createDollar({ workflow: runtime.$ })
    $.on.Order.priced<{ total: number; cost: number }>((order, $) =>
      $.margin(order.total, order.cost)
    )
    expect(await $.do('Order.priced', { total: 100, cost: 60 })).toBe(40)
    expect(await $.try('Order.priced', { total: 100, cost: 50 })).toBe(50)
    expect(await runtime.$.do('Order.priced', { total: 100, cost: 75 })).toBe(25)
  })

  it('shares state, history and logging with the workflow', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const runtime = createWorkflowRuntime({ context: { seen: 1 } })
    const $ = createDollar({ workflow: runtime.$ })
    $.set('seen', 2)
    $.state['other'] = 3
    $.log('checked')
    expect(runtime.$.state).toEqual({ seen: 2, other: 3 })
    expect($.get('seen')).toBe(2)
    expect($.getState().history).toHaveLength(1)
    vi.restoreAllMocks()
  })

  it('preserves the workflow members when extended with workers', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const { $: workflow } = createWorkflowRuntime()
    const spies = {
      send: vi.spyOn(workflow, 'send'),
      do: vi.spyOn(workflow, 'do'),
      log: vi.spyOn(workflow, 'log'),
    }
    const $ = createDollar({ workflow }).extend(workers)
    $.on.Order.placed(() => 'placed')

    $.send('Order.seen', { id: '1' })
    expect(await $.do('Order.placed', { id: '1' })).toBe('placed')
    $.log('checked')
    expect(spies.send).toHaveBeenCalledWith('Order.seen', { id: '1' })
    expect(spies.do).toHaveBeenCalledWith('Order.placed', { id: '1' })
    expect(spies.log).toHaveBeenCalledWith('checked')
    expect($.state).toBe(workflow.state)
    vi.restoreAllMocks()
  })

  it('gives event handlers the extended $ they were registered on', async () => {
    const runtime = createWorkflowRuntime()
    const $ = createDollar({ workflow: runtime.$ }).extend(greeter)
    const received: unknown[] = []
    $.on.Customer.created<{ name: string }>((customer, inner) => {
      received.push(inner, inner.greet(customer.name))
    })
    await runtime.dispatch('Customer.created', { name: 'Ada' })
    expect(received).toEqual([$, 'Hello Ada'])
    expect(received[0]).toBe($)
  })

  it('gives schedule handlers the extended $ through every form of $.every', async () => {
    const runtime = createWorkflowRuntime()
    const $ = createDollar({ workflow: runtime.$ }).extend(greeter)
    const handler = vi.fn()
    $.every['hour']!(handler as never)
    $.every.Monday.at9am(handler)
    $.every.minutes(5)(handler)
    $.every('first Monday of the month', handler)
    const schedules = runtime.getScheduleRegistry()
    expect(schedules).toHaveLength(4)
    for (const schedule of schedules) await schedule.handler(runtime.$)
    expect(handler).toHaveBeenCalledTimes(4)
    for (const [received] of handler.mock.calls) expect(received).toBe($)
  })

  it('rebinds to another delivered context, keeping extensions', async () => {
    const runtime = createWorkflowRuntime()
    const $ = createDollar({ workflow: runtime.$ }).extend(greeter)
    $.on.Order.placed((_order, inner) => {
      inner.send('Order.greeted', { text: inner.greet('Ada') })
    })
    const other = createIsolatedContext()
    await runtime.getEventRegistry()[0]!.handler({}, other)
    expect(other.getEmittedEvents()).toMatchObject([
      { event: 'Order.greeted', data: { text: 'Hello Ada' } },
    ])
    expect(runtime.state.history).toEqual([])
  })

  it('preserves handler source and dependencies for the registry', () => {
    const runtime = createWorkflowRuntime()
    const $ = createDollar({ workflow: runtime.$ })
    const handler = () => 'original source'
    $.on.Step.complete(handler, { dependsOn: ['Step.start'] })
    const [registration] = runtime.getEventRegistry()
    expect(registration!.source).toBe(handler.toString())
    expect(registration!.dependencies).toEqual({ dependsOn: ['Step.start'] })
  })

  it('runs a path as the action of the same name', async () => {
    const runtime = createWorkflowRuntime()
    const $ = createDollar<{ Order: { ship(input: { id: string }): Promise<string> } }>({
      workflow: runtime.$,
    })
    $.on.Order.ship<{ id: string }>((order) => `shipped ${order.id}`)
    expect(await $.Order.ship({ id: 'o1' })).toBe('shipped o1')
    const loose = $ as unknown as { Order: { ship(...args: unknown[]): Promise<unknown> } }
    await expect(loose.Order.ship(1, 2)).rejects.toThrow('takes one input')
  })

  it('works inside Workflow()', async () => {
    const seen: number[] = []
    const workflow = Workflow((workflow) => {
      const $ = createDollar({ workflow })
      $.on.Order.placed<{ total: number }>((order, $) => {
        seen.push($.percent(order.total, 200))
      })
    })
    await workflow.send('Order.placed', { total: 50 })
    await vi.waitFor(() => expect(seen).toEqual([25]), 10_000)
    await workflow.destroy()
  })
})

describe('installing handlers', () => {
  it('registers once per workflow, however many $s add the extension', async () => {
    const handle = vi.fn()
    const audit: DollarExtension<object, ReturnType<typeof bound>> = {
      name: 'audit',
      members: () => ({}),
      install: ($) => $.on.Audit.requested(handle),
    }
    function bound(workflow = createWorkflowRuntime().$) {
      return createDollar({ workflow })
    }
    const runtime = createWorkflowRuntime()
    bound(runtime.$).extend(audit)
    bound(runtime.$).extend(greeter).extend(audit)
    await runtime.dispatch('Audit.requested', {})
    expect(handle).toHaveBeenCalledTimes(1)

    const second = createWorkflowRuntime()
    bound(second.$).extend(audit)
    expect(second.getEventRegistry()).toHaveLength(1)
  })

  it('adds digital-workers in one call, with its verbs on the handler $', async () => {
    const runtime = createWorkflowRuntime()
    const $ = createDollar({ workflow: runtime.$ }).extend(workers)
    const notify = vi.fn(async () => ({ sent: true }))
    const ann: Worker = {
      id: 'ann',
      name: 'Ann',
      type: 'human',
      status: 'available',
      contacts: {},
      dispatch: { ask: async () => ({ answer: '' as never }), notify },
    }
    $.on.Expense.submitted(async (_expense, $) => $.notify(ann, 'New expense'))
    expect(await runtime.$.do('Expense.submitted', {})).toMatchObject({ sent: true })
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ message: 'New expense' }))
    expect(runtime.getEventRegistry().filter(({ noun }) => noun === 'Worker')).toHaveLength(5)
  })
})

/** The shape of an rpc.do client: a path proxy over transport.call('a.b', args). */
function rpcClient(call: (path: string, args: unknown[]) => unknown) {
  const at = (path: string[]): unknown =>
    new Proxy(() => {}, {
      get: (_target, key) =>
        key === 'then' || typeof key !== 'string' ? undefined : at([...path, key]),
      apply: (_target, _self, args) => call(path.join('.'), args),
    })
  return at([]) as object
}

describe('$ over an injected remote', () => {
  type Api = {
    users: { create(input: { name: string }): Promise<{ id: string }> }
    sql(strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]>
  }

  it('sends paths, tagged templates and runtime names through the client', async () => {
    const call = vi.fn(async (_path: string, _args: unknown[]) => ({ id: 'u1' }))
    const $ = createDollar({ remote: rpcClient(call) as Api })
    expect(await $.users.create({ name: 'Ada' })).toEqual({ id: 'u1' })
    await $.do('users.create', { name: 'Grace' })
    await $.sql`SELECT ${1}`
    expect(call.mock.calls[0]).toEqual(['users.create', [{ name: 'Ada' }]])
    expect(call.mock.calls[1]).toEqual(['users.create', [{ name: 'Grace' }]])
    const [strings, value] = call.mock.calls[2]![1] as [TemplateStringsArray, number]
    expect(strings.raw).toEqual(['SELECT ', ''])
    expect(value).toBe(1)
    expect($.margin(100, 60)).toBe(40)
  })

  it('returns the remote promise itself, so pipelining survives', () => {
    const pipelined = Object.assign(Promise.resolve({ id: 'u1' }), { profile: 'stub' })
    const $ = createDollar({ remote: rpcClient(() => pipelined) as Api })
    expect($.users.create({ name: 'Ada' })).toBe(pipelined)
    expect($.do('users.create', {})).toBe(pipelined)
  })

  it('does not call the remote when awaited, serialized or extended', async () => {
    const call = vi.fn()
    const $ = createDollar({ remote: rpcClient(call) as Api }).extend(greeter)
    expect(await $).toBe($)
    JSON.stringify($)
    expect($.greet('Ada')).toBe('Hello Ada')
    expect(call).not.toHaveBeenCalled()
  })

  it('keeps `this` for a client that is a class instance', async () => {
    class Local {
      #count = 0
      increment(by: number) {
        return (this.#count += by)
      }
    }
    const $ = createDollar({ remote: new Local() })
    expect($.increment(2)).toBe(2)
    expect(await $.do('increment', 3)).toBe(5)
  })

  it('rejects unknown and inherited action names', async () => {
    const $ = createDollar({ remote: { ping: () => 'pong' } })
    await expect($.do('missing', {})).rejects.toThrow('No remote action named missing')
    await expect($.do('ping.constructor', 'return 1')).rejects.toThrow('Invalid action name')
    await expect($.do('__proto__.x', {})).rejects.toThrow('Invalid action name')
  })

  it('with a workflow too, keeps $.do on the workflow and paths on the remote', async () => {
    const runtime = createWorkflowRuntime()
    const $ = createDollar({ workflow: runtime.$, remote: { ping: () => 'remote' } })
    $.on.Ping.run(() => 'workflow')
    expect($.ping()).toBe('remote')
    expect(await $.do('Ping.run', {})).toBe('workflow')
  })
})
