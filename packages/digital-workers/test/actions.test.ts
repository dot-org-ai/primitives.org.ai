/**
 * Tests for worker actions module
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import type * as AiFunctions from 'ai-functions/generate'
import { generateObject } from 'ai-functions/generate'
import { createWorkflowRuntime } from 'ai-workflows'
import {
  handleNotify,
  handleAsk,
  handleApprove,
  handleDecide,
  handleDo,
  workers,
  notify,
  ask,
  approve,
  decide,
} from '../src/actions.js'
import type { MessagePayload, TransportRegistry } from '../src/transports.js'
import type { Worker, Team, WorkerDispatcher } from '../src/types.js'

vi.mock('ai-functions/generate', async (importOriginal) => {
  const original = await importOriginal<typeof AiFunctions>()
  return { ...original, generateObject: vi.fn() }
})

// Mock WorkflowContext
const createMockContext = () => {
  const handlers: Record<string, Record<string, unknown>> = {}

  return {
    send: vi.fn().mockResolvedValue(undefined),
    do: vi.fn().mockImplementation(async (event, _data) => {
      // Simulate action execution
      if (event === 'Worker.notify') {
        return { sent: true, via: ['slack'], messageId: 'msg_123' }
      }
      if (event === 'Worker.ask') {
        return { answer: 'test response', answeredAt: new Date() }
      }
      if (event === 'Worker.approve') {
        return { approved: true, approvedAt: new Date() }
      }
      if (event === 'Worker.decide') {
        return { choice: 'A', reasoning: 'Best option', confidence: 0.8 }
      }
      return {}
    }),
    try: vi.fn(),
    on: new Proxy({} as Record<string, Record<string, (handler: unknown) => void>>, {
      get: (_, namespace: string) => {
        if (!handlers[namespace]) {
          handlers[namespace] = {}
        }
        return new Proxy(
          {},
          {
            get: (_, event: string) => {
              return (handler: unknown) => {
                handlers[namespace][event] = handler
              }
            },
          }
        )
      },
    }),
    every: {} as any,
    state: {},
    log: vi.fn(),
  }
}

// Test fixtures
const alice: Worker = {
  id: 'alice',
  name: 'Alice',
  type: 'human',
  status: 'available',
  contacts: {
    email: 'alice@company.com',
    slack: { workspace: 'acme', user: 'U123' },
  },
}

const bob: Worker = {
  id: 'bob',
  name: 'Bob',
  type: 'human',
  status: 'available',
  contacts: {
    email: 'bob@company.com',
    slack: { workspace: 'acme', user: 'U456' },
  },
}

const engineering: Team = {
  id: 'team_eng',
  name: 'Engineering',
  members: [{ id: 'alice' }, { id: 'bob' }],
  contacts: {
    slack: '#engineering',
    email: 'eng@company.com',
  },
  lead: { id: 'alice' },
}

/** Transports that record what they send */
function recorder(...names: Array<'slack' | 'email'>) {
  const sent: MessagePayload[] = []
  const transports: TransportRegistry = new Map()
  for (const name of names) {
    transports.set(name, async (payload) => {
      sent.push(payload)
      return { success: true, transport: name }
    })
  }
  return { sent, transports }
}

/** A worker that answers by itself */
const answering = (dispatch: Partial<WorkerDispatcher>): Worker => ({
  ...alice,
  dispatch: { ask: vi.fn(), ...dispatch } as WorkerDispatcher,
})

const from = { actor: 'system' } as const
const SENT = /Nothing was sent/

beforeEach(() => {
  vi.mocked(generateObject).mockReset()
})

describe('Action Handlers', () => {
  let $: ReturnType<typeof createMockContext>
  const events = () => $.send.mock.calls.map(([event]) => event)

  beforeEach(() => {
    $ = createMockContext()
  })

  describe('handleNotify', () => {
    const data = {
      ...from,
      action: 'notify',
      object: alice,
      message: 'Hello',
      via: 'slack',
    } as const

    it('sends through the transport and then reports it', async () => {
      const { sent, transports } = recorder('slack')
      const result = await handleNotify({ ...data, transports }, $ as any)

      expect(sent).toMatchObject([{ to: 'U123', body: 'Hello', type: 'notification' }])
      expect(result).toMatchObject({ sent: true, via: ['slack'], recipients: [{ id: 'alice' }] })
      expect($.send).toHaveBeenCalledWith(
        'Worker.notified',
        expect.objectContaining({ message: 'Hello', result })
      )
      expect($.send.mock.calls[0]![1]).not.toHaveProperty('transports')
    })

    it('says which channel has no transport when another one works', async () => {
      const { sent, transports } = recorder('slack')
      const result = await handleNotify({ ...data, via: ['slack', 'email'], transports }, $ as any)
      expect(sent).toHaveLength(1)
      expect(result.sent).toBe(true)
      expect(result.delivery).toEqual([
        { channel: 'slack', status: 'sent' },
        { channel: 'email', status: 'failed', error: expect.stringMatching(/no transport.*email/) },
      ])
    })

    it('reports a transport that fails, without an event', async () => {
      const transports: TransportRegistry = new Map([
        ['slack', async () => ({ success: false, transport: 'slack' as const, error: 'down' })],
      ])
      const result = await handleNotify({ ...data, transports }, $ as any)
      expect(result.sent).toBe(false)
      expect(result.delivery?.[0]?.error).toMatch(/down/)
      expect(events()).toEqual([])
    })

    it.each([
      ['there is no transport', alice],
      ['there is only an ID', 'alice'],
      ['the reference has no contacts', { id: 'alice' }],
    ])('throws when %s', async (_, object) => {
      const { transports } = recorder()
      await expect(handleNotify({ ...data, object, transports }, $ as any)).rejects.toThrow(SENT)
      expect(events()).toEqual([])
    })

    it('uses the other channels when fallback is set', async () => {
      const { sent, transports } = recorder('email')
      const result = await handleNotify({ ...data, fallback: true, transports }, $ as any)
      expect(sent).toMatchObject([{ to: 'alice@company.com' }])
      expect(result.sent).toBe(true)
    })

    it('uses the dispatcher of the worker', async () => {
      const dispatched = vi.fn(async () => ({ sent: true }))
      const object = answering({ notify: dispatched })
      const result = await handleNotify({ ...data, object, metadata: { a: 1 } }, $ as any)
      expect(dispatched).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Hello', via: 'slack', metadata: { a: 1 } })
      )
      expect(result.sent).toBe(true)
    })
  })

  describe('handleAsk', () => {
    const data = {
      ...from,
      action: 'ask',
      object: alice,
      question: 'Ready?',
      via: 'slack',
    } as const

    it('returns the answer of a worker that answers', async () => {
      const object = answering({ ask: (async () => ({ answer: 'yes' })) as any })
      const result = await handleAsk({ ...data, object }, $ as any)

      expect(result).toMatchObject({ answer: 'yes', answeredBy: { id: 'alice' } })
      expect(result.pending).toBeUndefined()
      expect(events()).toEqual(['Worker.answered'])
    })

    it('does not present a question that was only sent as an answer', async () => {
      const { sent, transports } = recorder('slack')
      const result = await handleAsk({ ...data, transports }, $ as any)

      expect(sent).toMatchObject([{ to: 'U123', body: 'Ready?', type: 'question' }])
      expect(result).toEqual({
        answer: undefined,
        via: 'slack',
        pending: { sent: true, requestId: sent[0]!.threadId },
      })
      expect(events()).toEqual([])
    })

    it('passes the schema, the context and the timeout on', async () => {
      const dispatched = vi.fn(async () => ({ answer: 'yes' }))
      const details = { schema: { a: 'b' }, context: { c: 1 }, timeout: 5000 }
      await handleAsk(
        { ...data, ...details, object: answering({ ask: dispatched as any }) },
        $ as any
      )
      expect(dispatched).toHaveBeenCalledWith(expect.objectContaining(details))
    })

    it('throws without a transport or a contact', async () => {
      const { transports } = recorder()
      await expect(handleAsk({ ...data, transports }, $ as any)).rejects.toThrow(SENT)
      await expect(
        handleAsk({ ...data, object: { id: 'unknown' }, transports }, $ as any)
      ).rejects.toThrow('No valid channel available')
      expect(events()).toEqual([])
    })
  })

  describe('handleApprove', () => {
    const data = {
      ...from,
      action: 'approve',
      object: alice,
      request: 'Expense: $500',
      via: 'slack',
    } as const

    it.each([
      [true, 'Worker.approved'],
      [false, 'Worker.rejected'],
    ])('reports the decision %s as %s', async (approved, event) => {
      const object = answering({ approve: async () => ({ approved, notes: 'Seen' }) })
      const result = await handleApprove({ ...data, object }, $ as any)
      expect(result).toMatchObject({ approved, approvedBy: { id: 'alice' }, notes: 'Seen' })
      expect(events()).toEqual([event])
    })

    it('names no approver and sends no event for a request that was only sent', async () => {
      const { sent, transports } = recorder('slack')
      const result = await handleApprove({ ...data, transports }, $ as any)

      expect(sent).toMatchObject([{ to: 'U123', body: 'Expense: $500', type: 'approval' }])
      expect(result).toEqual({
        approved: false,
        notes: expect.stringContaining('Awaiting response'),
        via: 'slack',
        pending: { sent: true, requestId: sent[0]!.threadId },
      })
      expect(events()).toEqual([])
    })

    it('throws without a transport or a contact', async () => {
      const { transports } = recorder()
      await expect(handleApprove({ ...data, transports }, $ as any)).rejects.toThrow(SENT)
      await expect(
        handleApprove({ ...data, object: 'alice', transports }, $ as any)
      ).rejects.toThrow('No valid channel available')
      expect(events()).toEqual([])
    })

    it('keeps the decision when the event cannot be sent, so that nobody is asked again', async () => {
      const asked = vi.fn(async () => ({ approved: true }))
      $.send.mockImplementation(() => {
        throw new Error('The database is down')
      })
      const object = answering({ approve: asked })
      await expect(handleApprove({ ...data, object }, $ as any)).resolves.toMatchObject({
        approved: true,
      })
      expect(asked).toHaveBeenCalledTimes(1)
      expect($.log).toHaveBeenCalledWith(expect.stringContaining('Worker.approved'), {
        error: 'The database is down',
      })
    })
  })

  describe('handleDecide', () => {
    const data = {
      actor: 'ai',
      object: 'decision',
      action: 'decide',
      options: ['A', 'B'],
      criteria: ['cost'],
    } as const
    const answer = { reasoning: 'Cheaper', confidence: 0.8, alternatives: [] }
    const reply = { ...answer, choiceIndex: 1 }

    it('asks the AI', async () => {
      vi.mocked(generateObject).mockResolvedValue({ object: reply } as any)
      const result = await handleDecide(
        { ...data, options: ['A', 'B'], criteria: ['cost'] },
        $ as any
      )
      expect(result).toEqual({ ...answer, choice: 'B' })
      expect(vi.mocked(generateObject).mock.calls[0]![0].prompt).toContain('cost')
      expect(events()).toEqual(['Worker.decided'])
    })

    it('announces no decision when the AI or a worker chooses none of the options', async () => {
      vi.mocked(generateObject).mockResolvedValue({ object: { ...reply, choiceIndex: 5 } } as any)
      const choices = { ...data, options: ['A', 'B'], criteria: [] }
      await expect(handleDecide(choices, $ as any)).rejects.toThrow('none of the options')
      const object = { ...alice, dispatch: { decide: async () => ({ decision: 'C' }) } } as never
      await expect(handleDecide({ ...choices, object }, $ as any)).rejects.toThrow(
        'none of the options'
      )
      expect(events()).toEqual([])
    })

    it('invents nothing when the AI fails', async () => {
      vi.mocked(generateObject).mockRejectedValue(new Error('No API key'))
      await expect(
        handleDecide({ ...data, options: ['A', 'B'], criteria: [] }, $ as any)
      ).rejects.toThrow('No API key')
      expect(events()).toEqual([])
    })

    it('asks the worker that must decide, and never the AI in its place', async () => {
      const object = answering({ decide: (async () => ({ decision: 'A' })) as any })
      const request = { ...data, options: ['A', 'B'], criteria: [] }
      expect((await handleDecide({ ...request, object }, $ as any)).choice).toBe('A')
      await expect(handleDecide({ ...request, object: alice }, $ as any)).rejects.toThrow(
        /alice.*cannot decide/
      )
      expect(generateObject).not.toHaveBeenCalled()
    })

    it('needs an option', async () => {
      await expect(handleDecide({ ...data, options: [], criteria: [] }, $ as any)).rejects.toThrow(
        'At least one option'
      )
    })
  })

  describe('handleDo', () => {
    const data = { ...from, action: 'do', instruction: 'Deploy v2.0' } as const

    it('gives the task to the worker', async () => {
      const run = vi.fn(async () => ({ result: 'v2.0 is live' }))
      const object = answering({ do: run as any })
      const result = await handleDo({ ...data, object, timeout: 5000 }, $ as any)
      expect(run).toHaveBeenCalledWith({ task: 'Deploy v2.0', timeout: 5000 })
      expect(result).toMatchObject({ success: true, result: 'v2.0 is live' })
      expect(events()).toEqual(['Worker.done'])
    })

    it('reports a failure, and does not repeat work that may be half done', async () => {
      const run = vi.fn(async () => {
        throw new Error('Out of disk space')
      })
      const object = answering({ do: run as any })
      const result = await handleDo({ ...data, object, maxRetries: 2 }, $ as any)
      expect(result).toMatchObject({ success: false, error: 'Out of disk space' })
      expect(run).toHaveBeenCalledTimes(1)
      expect(events()).toEqual(['Worker.failed'])
    })

    it.each([['production'], [alice]])('throws when nobody can do the work', async (object) => {
      await expect(handleDo({ ...data, object }, $ as any)).rejects.toThrow(/Nothing was done/)
      expect(generateObject).not.toHaveBeenCalled()
      expect(events()).toEqual([])
    })
  })
})

describe('workers extension', () => {
  it('registers every handler on a context', () => {
    const registered: Record<string, unknown> = {}
    const on = {
      Worker: new Proxy(
        {},
        {
          get: (_, event: string) => (handler: unknown) => {
            registered[event] = handler
          },
        }
      ),
    }
    workers.install?.({ ...createMockContext(), on } as any)

    expect(registered).toEqual({
      notify: handleNotify,
      ask: handleAsk,
      approve: handleApprove,
      decide: handleDecide,
      do: handleDo,
    })
  })

  it('registers the handlers its verbs dispatch to', async () => {
    const { $, getEventRegistry } = createWorkflowRuntime()
    const members = workers.members($)
    workers.install?.({ ...$, ...members })

    expect(getEventRegistry().map(({ noun, event }) => `${noun}.${event}`)).toEqual([
      'Worker.notify',
      'Worker.ask',
      'Worker.approve',
      'Worker.decide',
      'Worker.do',
    ])
    const { sent, transports } = recorder('slack')
    const result = await members.notify(alice, 'Hello', { via: 'slack', transports })
    expect(result.via).toEqual(['slack'])
    expect(sent).toHaveLength(1)
  })

  it('adds only the worker verbs', () => {
    const members = workers.members(createMockContext() as any)
    expect(Object.keys(members)).toEqual(['notify', 'ask', 'approve', 'decide'])
  })
})

describe('workers extension verbs', () => {
  let mockContext: ReturnType<typeof createMockContext>
  const extend = () => workers.members(mockContext as any)

  beforeEach(() => {
    mockContext = createMockContext()
  })

  it('should extend context with notify', async () => {
    const $ = extend()

    const result = await $.notify(alice, 'Test message', { via: 'slack' })

    expect(mockContext.do).toHaveBeenCalledWith(
      'Worker.notify',
      expect.objectContaining({
        action: 'notify',
        message: 'Test message',
      })
    )
    expect(result.sent).toBe(true)
  })

  it('should extend context with ask', async () => {
    const $ = extend()

    const result = await $.ask<string>(alice, 'Question?')

    expect(mockContext.do).toHaveBeenCalledWith(
      'Worker.ask',
      expect.objectContaining({
        action: 'ask',
        question: 'Question?',
      })
    )
    expect(result.answer).toBeDefined()
  })

  it('should extend context with approve', async () => {
    const $ = extend()

    const result = await $.approve('Request', alice)

    expect(mockContext.do).toHaveBeenCalledWith(
      'Worker.approve',
      expect.objectContaining({
        action: 'approve',
        request: 'Request',
      })
    )
    expect(result.approved).toBe(true)
  })

  it('should extend context with decide', async () => {
    const $ = extend()

    const result = await $.decide({
      options: ['A', 'B'],
      criteria: ['speed'],
    })

    expect(mockContext.do).toHaveBeenCalledWith(
      'Worker.decide',
      expect.objectContaining({
        action: 'decide',
        options: ['A', 'B'],
      })
    )
    expect(result.choice).toBeDefined()
  })

  it('should leave the original context members alone', () => {
    const { send, do: run, state, log } = mockContext
    const members = extend()

    expect(Object.keys(members).filter((key) => key in mockContext)).toEqual([])
    expect(mockContext).toMatchObject({ send, do: run, state, log })
    expect('notify' in mockContext).toBe(false)
  })
})

describe('Standalone Functions', () => {
  it('send, and say when there is no answer yet', async () => {
    const { sent, transports } = recorder('slack')
    const options = { via: 'slack', transports } as const

    expect(await notify(engineering, 'Hello', options)).toMatchObject({
      sent: true,
      recipients: [{ id: 'alice' }, { id: 'bob' }],
    })
    const asked = await ask(alice, 'Ready?', options)
    const requested = await approve('Deploy', bob, options)

    expect(sent.map(({ to }) => to)).toEqual(['#engineering', 'U123', 'U456'])
    expect(asked.pending?.requestId).toBe(sent[1]!.threadId)
    expect(asked).not.toHaveProperty('answeredBy')
    expect(requested.pending?.requestId).toBe(sent[2]!.threadId)
    expect(requested).not.toHaveProperty('approvedBy')
    expect(requested).not.toHaveProperty('approvedAt')
  })

  it('throw when nothing can reach the worker', async () => {
    const { transports } = recorder()
    await expect(notify(alice, 'Hello', { transports })).rejects.toThrow(SENT)
    await expect(ask(alice, 'Ready?', { transports })).rejects.toThrow(SENT)
    await expect(approve('Deploy', alice, { transports })).rejects.toThrow(SENT)
  })

  it('refuse transports without a value, and never use the shared ones instead', async () => {
    const options = { transports: undefined } as any
    await expect(notify(alice, 'Hello', options)).rejects.toThrow('has no value')
    await expect(ask(alice, 'Ready?', options)).rejects.toThrow('has no value')
    await expect(approve('Deploy', alice, options)).rejects.toThrow('has no value')
  })

  it('decide with the AI', async () => {
    const answer = { reasoning: 'Cheaper', confidence: 0.8, alternatives: [] }
    vi.mocked(generateObject).mockResolvedValue({ object: { ...answer, choiceIndex: 1 } } as any)
    expect(await decide({ options: ['A', 'B'] })).toEqual({ ...answer, choice: 'B' })
    await expect(decide({ options: [] })).rejects.toThrow('At least one option')
  })
})
