/** A step that needs a person is delivered only after that person has approved its output. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type * as AiFunctions from 'ai-functions'
import {
  Agentic,
  Code,
  Generative,
  Human,
  type AgenticFunctionSpec,
  type FunctionRef,
  type HumanRationale,
} from 'digital-tools'
import {
  configureMarketplaceRepo,
  InMemoryMarketplaceRepo,
  Service,
  type ClarificationRequest,
  type ClarificationResponse,
  type InvocationEvent,
  type InvokeOpts,
} from '../../src/v3/index.js'

const usage = { inputTokens: 1000, outputTokens: 1000 }
const model = vi.hoisted(() => ({ text: vi.fn(), object: vi.fn() }))
vi.mock('ai-functions', async (original) => ({
  ...(await original<typeof AiFunctions>()),
  generateText: async (options: { onStepFinish: (step: object) => void }) => {
    const step = { text: await model.text(), finishReason: 'stop', usage, toolCalls: [] }
    options.onStepFinish(step)
    return { ...step, steps: [step] }
  },
  generateObject: async () => ({ object: await model.object(), usage }),
}))

beforeEach(() => {
  model.text.mockReset().mockResolvedValue('draft')
  model.object.mockReset().mockResolvedValue('draft')
})

function define(cascade: FunctionRef[], options: object = {}) {
  return Service.define({
    $id: 'svc:signed',
    name: 'Signed',
    promise: 'Deliver what a person approved',
    audience: 'business',
    archetype: 'transactional-workflow',
    schema: { input: z.string(), output: z.string() },
    binding: { cascade, toolPermissions: [], clarificationPolicy: { enabled: false } },
    ...options,
  })
}

const agent = (options: Partial<AgenticFunctionSpec>) =>
  Agentic({ name: 'work', mode: 'autonomous', toolPermissions: [], ...options })

type Answer = Omit<ClarificationResponse, 'requestId'>

/** Invoke the service, give each question this answer, and return what happened */
async function run(
  service: ReturnType<typeof define>,
  answer?: Answer | ((request: ClarificationRequest) => Answer),
  options?: InvokeOpts
) {
  const handle = service.invoke('42', options)
  handle.result.catch(() => {})
  const events: InvocationEvent<string>[] = []
  const requests: ClarificationRequest[] = []
  for await (const event of handle.events) {
    events.push(event)
    if (event.kind !== 'clarification-needed') continue
    requests.push(event.request)
    const reply = typeof answer === 'function' ? answer(event.request) : answer
    if (reply) await handle.clarify({ requestId: event.request.id, ...reply })
  }
  return { handle, events, requests, last: events.at(-1)! }
}

const approve = { choice: 'approve' }

/** Every way to say that a step needs a person */
const gated: Array<[string, FunctionRef]> = [
  ['mode manual', agent({ mode: 'manual' })],
  ['mode supervised', agent({ mode: 'supervised' })],
  ['signOff human', agent({ signOff: 'human' })],
  // The mode says that a person reviews every output
  ['mode manual and signOff none', agent({ mode: 'manual', signOff: 'none' })],
  ['mode supervised and signOff panel', agent({ mode: 'supervised', signOff: 'panel' })],
  ['oversight manual', agent({ oversight: { mode: 'manual' } })],
  ['oversight supervised', agent({ oversight: { mode: 'supervised' } })],
  ['a mode that does not exist', agent({ mode: 'Manual' as never })],
  ['a signOff that does not exist', agent({ signOff: 'must-approve' as never })],
  [
    'oversight of a generative step',
    Generative({ name: 'work', oversight: { mode: 'supervised' } }),
  ],
  [
    'oversight of a code step',
    Code({ name: 'work', handler: () => 'draft', oversight: { mode: 'manual' } }),
  ],
]

describe.each(gated)('a step with %s', (_, step) => {
  it('asks a person once, shows the output, and delivers it after the approval', async () => {
    const { requests, last, events } = await run(define([step]), approve)
    expect(requests).toEqual([
      {
        id: expect.any(String),
        question: expect.stringContaining("'work'"),
        choices: ['approve', 'reject'],
        output: 'draft',
      },
    ])
    expect(last).toMatchObject({ kind: 'delivered', payload: 'draft' })
    // Nothing shows the output before that
    const asked = events.findIndex(({ kind }) => kind === 'clarification-needed')
    expect(
      JSON.stringify(events.slice(0, asked), (_k, v) => (typeof v === 'bigint' ? 0 : v))
    ).not.toContain('draft')
  })

  it('fails after a refusal, and starts no other step', async () => {
    const next = vi.fn()
    const service = define([step, Code({ name: 'next', handler: next })])
    const { handle, last } = await run(service, { choice: 'reject', payload: 'wrong total' })
    expect(last).toEqual({
      kind: 'failed',
      reason: 'evaluator-blocked',
      detail: expect.stringMatching(/'work'.*wrong total/),
    })
    expect(handle.state).toBe('FAILED')
    await expect(handle.result).rejects.toThrow('evaluator-blocked')
    expect(next).not.toHaveBeenCalled()
  })

  it('fails after five seconds without a reader, even without a time limit', async () => {
    vi.useFakeTimers()
    try {
      const handle = define([step]).invoke('42', { clarificationTimeout: 0 })
      const failed = expect(handle.result).rejects.toThrow(/'work'.*nobody.*handle\.events/i)
      await vi.advanceTimersByTimeAsync(4_999)
      expect(handle.state).toBe('DELIVERING')
      await vi.advanceTimersByTimeAsync(1)
      await failed
      expect(handle.state).toBe('FAILED')
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

it.each<[string, Answer]>([
  ['an acknowledgement', {}],
  ['only a payload', { payload: 'approve' }],
  ['another choice', { choice: 'yes' }],
])('does not take %s for an approval', async (_, answer) => {
  const { last } = await run(define([agent({ mode: 'manual' })]), answer)
  expect(last).toMatchObject({ kind: 'failed', detail: expect.stringContaining("'approve'") })
})

it('fails when no answer comes in time', async () => {
  const { last } = await run(define([agent({ mode: 'manual' })]), undefined, {
    clarificationTimeout: 20,
  })
  expect(last).toMatchObject({ kind: 'failed', reason: 'timeout' })
})

it('ends the wait when the invocation is cancelled', async () => {
  const handle = define([agent({ mode: 'manual' })]).invoke('42', { clarificationTimeout: 0 })
  for await (const event of handle.events) {
    if (event.kind === 'clarification-needed') await handle.cancel('enough')
  }
  await expect(handle.result).rejects.toThrow('enough')
  expect(handle.state).toBe('CANCELLED')
})

it('asks for each step, and passes on only what was approved', async () => {
  const next = vi.fn((input: unknown) => `${input}!`)
  const { requests, last } = await run(
    define([
      agent({ mode: 'manual' }),
      Code({ name: 'next', handler: next }),
      // The same step again
      agent({ mode: 'manual' }),
    ]),
    ({ output }) => {
      expect(next).toHaveBeenCalledTimes(model.text.mock.calls.length - 1)
      expect(output).toBe('draft')
      return approve
    }
  )
  expect(new Set(requests.map(({ id }) => id)).size).toBe(2)
  expect(next.mock.calls).toEqual([['draft']])
  expect(last.kind).toBe('delivered')
})

it('reports the cost of the work once, also after a refusal', async () => {
  const cost = async (answer: Answer) => {
    const { events } = await run(define([agent({ mode: 'manual' })]), answer)
    return events.filter(({ kind }) => kind === 'cost-incurred')
  }
  const refused = await cost({ choice: 'reject' })
  expect(refused).toHaveLength(1)
  expect(refused).toEqual(await cost(approve))
})

it('opens no dispute after a refusal, because nothing was delivered', async () => {
  const { handle } = await run(define([agent({ mode: 'manual' })]), { choice: 'reject' })
  await handle.dispute('bad work')
  expect(handle.state).toBe('FAILED')
})

it('takes the mode of the service for an agentic step without one', async () => {
  const step = agent({ mode: undefined as never })
  const supervised = await run(define([step], { oversight: { mode: 'supervised' } }), approve)
  expect(supervised.requests).toHaveLength(1)
  const { requests, last } = await run(define([step], { oversight: { mode: 'autonomous' } }))
  expect(requests).toEqual([])
  expect(last).toEqual({ kind: 'delivered', payload: 'draft' })
})

it('asks nobody for an autonomous step, whatever the service says', async () => {
  const service = define([agent({ signOff: 'none' })], { oversight: { mode: 'manual' } })
  const { requests, last } = await run(service)
  expect(requests).toEqual([])
  expect(last).toEqual({ kind: 'delivered', payload: 'draft' })
})

it.each(['self', 'peer', 'panel'] as const)(
  'says that nothing did the review of signOff %s',
  async (signOff) => {
    const delivered = { kind: 'delivered', payload: 'draft', notReviewed: true }
    expect((await run(define([agent({ signOff })]))).last).toEqual(delivered)
    const supervised = await run(define([agent({ signOff, mode: 'supervised' })]), approve)
    expect(supervised.last).toEqual(delivered)
  }
)

it('does not call an approved step unreviewed', async () => {
  const { last } = await run(define([agent({ mode: 'supervised' })]), approve)
  expect(last).toEqual({ kind: 'delivered', payload: 'draft' })
})

describe('what is approved is what is delivered', () => {
  type Total = { total: number; lines: number[] }
  const total = (): Total => ({ total: 1, lines: [1] })
  const spoil = (value: unknown) => {
    ;(value as Total).total = 999
    ;(value as Total).lines.push(999)
  }
  const work = (handler: () => unknown) =>
    Code({ name: 'work', handler, oversight: { mode: 'manual' } })
  const human = Human({ name: 'check', rationale: 'approval', expirationPolicy: {} })

  it.each<[string, FunctionRef[]]>([
    ['a step that needs a sign-off', [work(total)]],
    ['a human step', [Code({ name: 'work', handler: total }), human]],
  ])('if a reader changes the output in the question of %s', async (_, cascade) => {
    const { last } = await run(define(cascade), ({ output }) => {
      expect(output).toEqual(total())
      spoil(output)
      return approve
    })
    expect(last).toMatchObject({ kind: 'delivered', payload: total() })
  })

  it('if the step changes its output during the question', async () => {
    const output = total()
    const { last } = await run(define([work(() => output)]), () => {
      spoil(output)
      return approve
    })
    expect(last).toMatchObject({ payload: total() })
  })

  it('if another reader changes the question or the preview', async () => {
    model.text.mockResolvedValue('{"total":1,"lines":[1]}')
    const step = agent({ mode: 'manual' })
    const schema = { input: z.string(), output: z.object({}).passthrough() }
    const handle = define([step], { schema }).invoke('42')
    void (async () => {
      for await (const event of handle.events) {
        if (event.kind === 'clarification-needed') {
          spoil(event.request.output)
          event.request.choices!.length = 0
        }
        if (event.kind === 'preview-available' && event.slot === 'work') spoil(event.payload)
      }
    })()
    for await (const event of handle.events) {
      if (event.kind !== 'clarification-needed') continue
      await new Promise((resolve) => setTimeout(resolve, 5))
      expect(event.request).toMatchObject({ output: total(), choices: ['approve', 'reject'] })
      await handle.clarify({ requestId: event.request.id, ...approve })
    }
    expect(await handle.result).toEqual(total())
  })

  it.each<[string, FunctionRef[]]>([
    ['a step that needs a sign-off', [work(total)]],
    ['a human step', [Code({ name: 'work', handler: total }), human]],
    ['an earlier step', [work(() => 'plan'), Code({ name: 'last', handler: total })]],
  ])('if a reader changes the delivered output of %s', async (_, cascade) => {
    const handle = define(cascade).invoke('42')
    const other = (async () => {
      for await (const event of handle.events) if (event.kind === 'delivered') return event.payload
      return undefined
    })()
    for await (const event of handle.events) {
      if (event.kind === 'clarification-needed') {
        await handle.clarify({ requestId: event.request.id, ...approve })
      }
      if (event.kind === 'delivered') spoil(event.payload)
    }
    expect(await other).toEqual(total())
    expect(await handle.result).toEqual(total())
  })

  it('and otherwise every reader gets the output itself', async () => {
    const output = { send: () => 1 }
    const last = Code({ name: 'last', handler: () => output })
    const skipped = Human({ ...human, oversight: { mode: 'autonomous' } } as never)
    for (const cascade of [[last], [last, skipped], [work(() => 'plan'), last]]) {
      const { handle, last: delivered } = await run(define(cascade), approve)
      expect(delivered).toMatchObject({ kind: 'delivered' })
      expect((delivered as { payload: unknown }).payload).toBe(output)
      expect(await handle.result).toBe(output)
    }
  })

  class Rows extends Array<number> {
    count = 7
  }
  const once = (reads = 0) =>
    Object.defineProperty({}, 'total', {
      enumerable: true,
      get: () => {
        if (reads++ > 0) throw new Error('read twice')
        return 1
      },
    })

  it.each<[string, () => unknown]>([
    ['the result of match()', () => 'abc'.match(/b/)],
    ['rows of a database client', () => new Rows()],
    ['an object with a symbol as a key', () => ({ [Symbol.for('s')]: 1 })],
    ['an array with such an object', () => [{ [Symbol.for('s')]: 1 }]],
  ])('and %s from a later step is delivered whole', async (_, create) => {
    const output = create()
    const last = Code({ name: 'last', handler: () => output })
    const { handle, last: delivered } = await run(define([work(() => 'plan'), last]), approve)
    expect((delivered as { payload: unknown }).payload).toBe(output)
    expect(await handle.result).toBe(output)
  })

  it('and a getter of a later output is read once for all readers', async () => {
    const last = Code({ name: 'last', handler: () => once() })
    const handle = define([work(() => 'plan'), last]).invoke('42')
    const second = (async () => {
      for await (const event of handle.events) if (event.kind === 'delivered') return event.payload
      return undefined
    })()
    for await (const event of handle.events) {
      if (event.kind === 'clarification-needed') {
        await handle.clarify({ requestId: event.request.id, ...approve })
      }
      if (event.kind === 'delivered') expect(event.payload).toEqual({ total: 1 })
    }
    expect(await second).toEqual({ total: 1 })
    expect(await handle.result).toEqual({ total: 1 })
  })

  it('if a reader changes the preview of a later step that needs no approval', async () => {
    model.object.mockResolvedValue(total())
    const schema = { input: z.string(), output: z.object({}).passthrough() }
    const service = define([work(() => 'plan'), Generative({ name: 'last' })], { schema })
    const handle = service.invoke('42')
    for await (const event of handle.events) {
      if (event.kind === 'clarification-needed') {
        await handle.clarify({ requestId: event.request.id, ...approve })
      }
      if (event.kind === 'preview-available') spoil(event.payload)
    }
    expect(await handle.result).toEqual(total())
  })

  it('and a preview that cannot be copied does not end the invocation', async () => {
    model.object.mockResolvedValue({ total: 1 })
    const parsed = z.object({ total: z.number() }).transform(({ total }) => new Rows(total))
    const schema = { input: z.string(), output: parsed }
    const service = define([work(() => 'plan'), Generative({ name: 'last' })], { schema })
    expect((await run(service, approve)).last).toMatchObject({ kind: 'delivered' })
  })

  it('and fails without a question if the output cannot be copied', async () => {
    const { requests, last } = await run(define([work(() => ({ send: () => 1 }))]), approve)
    expect(requests).toEqual([])
    expect(last).toMatchObject({
      kind: 'failed',
      detail: expect.stringMatching(/'work'.*output\.send is a function.*plain data/),
    })
  })
})

describe('a human step', () => {
  const draft = Code({ name: 'draft', handler: () => 'draft' })
  const human = (rationale: string, options: object = {}) =>
    Human({
      name: 'check',
      rationale: rationale as HumanRationale,
      expirationPolicy: {},
      ...options,
    })

  // A reason that does not exist counts as an approval too
  describe.each(['approval', 'regulatory', 'Trust'])('for the reason %s', (rationale) => {
    it('asks for an approval of what it got, and passes that on', async () => {
      const { requests, last } = await run(define([draft, human(rationale)]), {
        choice: 'approve',
        payload: 'looks good',
      })
      expect(requests).toMatchObject([{ choices: ['approve', 'reject'], output: 'draft' }])
      expect(last).toEqual({ kind: 'delivered', payload: 'draft' })
    })

    it.each<[string, Answer]>([
      ['an acknowledgement', {}],
      ['another choice', { choice: 'signed' }],
      ['only a payload', { payload: 'approve' }],
      ['another choice with a payload', { choice: 'no', payload: { approved: true } }],
    ])('does not take %s for an approval', async (_name, answer) => {
      const { last } = await run(define([draft, human(rationale)]), answer)
      expect(last).toMatchObject({ kind: 'failed', detail: expect.stringContaining("'approve'") })
    })
  })

  const reasons = ['approval', 'regulatory', 'physical', 'trust', 'premium']
  it.each(reasons)('ends like a refused sign-off for the reason %s', async (rationale) => {
    const next = vi.fn()
    const service = define([draft, human(rationale), Code({ name: 'next', handler: next })])
    const { handle, last } = await run(service, { choice: 'reject', payload: 'wrong total' })
    expect(last).toEqual({
      kind: 'failed',
      reason: 'evaluator-blocked',
      detail: expect.stringMatching(/'check'.*wrong total/),
    })
    expect(handle.state).toBe('FAILED')
    expect(next).not.toHaveBeenCalled()
  })

  it.each<[string, Answer, string]>([
    ['a payload', { payload: 'my text' }, 'my text'],
    ['a payload with a choice', { choice: 'long', payload: 'my text' }, 'my text'],
    ['a choice', { choice: 'long' }, 'long'],
    ['an approval', { choice: 'approve' }, 'draft'],
    ['an acknowledgement', {}, 'draft'],
  ])('that is work passes on %s', async (_name, answer, payload) => {
    for (const rationale of ['physical', 'trust', 'premium']) {
      const { requests, last } = await run(define([draft, human(rationale)]), answer)
      expect(requests[0]).not.toHaveProperty('choices')
      expect(requests[0]).toHaveProperty('refuseWith', 'reject')
      expect(last).toEqual({ kind: 'delivered', payload })
    }
  })

  it.each(['Reject', ' REJECT\n'])('is refused with the choice %j', async (choice) => {
    for (const step of [agent({ mode: 'manual' }), ...reasons.map((reason) => human(reason))]) {
      const { last } = await run(define([draft, step]), { choice })
      expect(last).toMatchObject({ kind: 'failed', reason: 'evaluator-blocked' })
    }
  })

  it.each(['Approve', ' approve'])('is not approved with the choice %j', async (choice) => {
    for (const step of [agent({ mode: 'manual' }), human('approval')]) {
      const { last } = await run(define([draft, step]), { choice })
      expect(last).toMatchObject({ kind: 'failed', reason: 'external-failure' })
    }
  })

  it('asks with its description', async () => {
    const step = human('approval', { description: 'Is the total right?' })
    const { requests } = await run(define([draft, step]), approve)
    expect(requests).toMatchObject([{ question: 'Is the total right?' }])
  })
})

describe('verify()', () => {
  const service = () => define([agent({ mode: 'supervised' })])

  it('fails at once without anybody who answers', async () => {
    const report = await service().verify({ fixtures: [{ input: '42' }] })
    expect(report.failures).toEqual([
      { reason: 'external-failure', detail: expect.stringContaining('onClarification') },
    ])
  })

  it('passes with an approval, and fails with a refusal', async () => {
    const onClarification = vi.fn<(request: ClarificationRequest) => Answer>(() => approve)
    const fixtures = [{ input: '42' }]
    expect(await service().verify({ fixtures, onClarification })).toMatchObject({ passed: true })
    expect(onClarification.mock.calls).toEqual([[expect.objectContaining({ output: 'draft' })]])
    onClarification.mockReturnValue({ choice: 'reject' })
    const { failures } = await service().verify({ fixtures, onClarification })
    expect(failures).toMatchObject([{ reason: 'evaluator-blocked' }])
    onClarification.mockImplementation(() => {
      throw new Error('nobody is there')
    })
    expect((await service().verify({ fixtures, onClarification })).failures).toMatchObject([
      { detail: 'nobody is there' },
    ])
  })
  describe('with the action log', () => {
    const create = vi.fn(async (_action: object) => ({ $id: 'action' }))
    beforeEach(() => {
      create.mockClear()
      configureMarketplaceRepo(
        Object.assign(new InMemoryMarketplaceRepo(), { db: { actions: { create } } })
      )
    })
    afterEach(() => configureMarketplaceRepo(new InMemoryMarketplaceRepo()))

    const log = async (cascade: FunctionRef[], answer: Answer) => {
      await define(cascade).verify({
        fixtures: [{ input: '42' }],
        onClarification: () => answer,
        emitToCascadeEventLog: true,
      })
      return create.mock.calls.map(([action]) => (action as { objectData: LogEntry }).objectData)
    }
    type LogEntry = { event: string; payload: Record<string, unknown> }
    const human = Human({ name: 'check', rationale: 'approval', expirationPolicy: {} })

    it.each<[string, FunctionRef[]]>([
      ['a step that needs a sign-off', [agent({ mode: 'manual' })]],
      // The step before the human step has a preview
      ['a human step', [Generative({ name: 'work' }), human]],
    ])('does not write the output that a person refused at %s', async (_, cascade) => {
      for (const answer of [{ choice: 'reject' }, {}]) {
        create.mockClear()
        const entries = await log(cascade, answer)
        expect(
          JSON.stringify(entries, (_key, v) => (typeof v === 'bigint' ? `${v}` : v))
        ).not.toContain('draft')
        const asked = entries.find(({ event }) => event === 'clarification-needed')
        expect(asked!.payload['request']).toMatchObject({ choices: ['approve', 'reject'] })
        expect(entries.at(-1)).toMatchObject({ event: 'failed' })
      }
    })

    it('writes an approved output with the preview and the delivery only', async () => {
      const entries = await log([Generative({ name: 'work' }), human], approve)
      const having = entries.filter(({ payload }) => payload['payload'] === 'draft')
      expect(having.map(({ event }) => event)).toEqual(['preview-available', 'delivered'])
      const asked = entries.find(({ event }) => event === 'clarification-needed')
      expect(asked!.payload['request']).not.toHaveProperty('output')
    })
  })
})
