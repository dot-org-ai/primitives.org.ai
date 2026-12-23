/** An agentic step runs the real tool loop of the AI SDK, here with a scripted model. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type * as AiFunctions from 'ai-functions'
import { Agentic, Code, Generative, registry } from 'digital-tools'
import { Service, type InvocationEvent } from '../../src/v3/index.js'

const { model } = vi.hoisted(() => ({ model: { current: undefined as unknown } }))

vi.mock('ai-functions', async (original) => {
  const real = await original<typeof AiFunctions>()
  return {
    ...real,
    generateText: (options: Parameters<typeof real.generateText>[0]) =>
      real.generateText({ ...options, model: model.current as never }),
    generateObject: (options: Parameters<typeof real.generateObject>[0]) =>
      real.generateObject({ ...options, model: model.current as never }),
  }
})

const handler = vi.fn()

beforeEach(() => {
  handler.mockReset().mockResolvedValue({ temperature: 21 })
  registry.register({
    id: 'weather',
    name: 'Weather',
    description: 'The weather in a city',
    category: 'data',
    parameters: [
      { name: 'city', description: 'Name of the city', required: true },
      { name: 'day', description: 'Which day', required: false },
    ],
    handler,
  } as never)
})
afterEach(() => {
  registry.unregister('weather')
})

/** One answer of the model. It costs a dollar at Sonnet rates: 100,000 tokens in, 46,667 out. */
interface Call {
  tools?: Array<{ name: string }>
  prompt: unknown
}
type Reply = {
  text?: string
  tool?: boolean
  name?: string
  input?: string
  finish?: string
  /** The stop reason in the body of the response */
  stop?: string
  /** The length of the prompt that the provider counts */
  promptTokens?: number
  /** What the provider charged, in dollars */
  charged?: number
}
type Answer = Reply | Error | ((options: Call) => Reply)
const DOLLAR = 100_000_000n

/** Run one agentic step with a model that gives these answers, the last one again and again */
const run = (
  ...given: Answer[] | [{ permissions: string[]; answers: Answer[]; modelHint?: string }]
) => {
  const [first] = given
  if (first && 'answers' in first) {
    return runWith(first.permissions, first.answers, first.modelHint)
  }
  return runWith(['weather'], given as Answer[])
}

async function runWith(permissions: string[], answers: Answer[], modelHint?: string) {
  const doGenerate = vi.fn(async (options: Call) => {
    const answer = answers[Math.min(doGenerate.mock.calls.length, answers.length) - 1]!
    if (answer instanceof Error) throw answer
    const reply: Reply = typeof answer === 'function' ? answer(options) : answer
    const {
      text,
      tool,
      name = 'weather',
      input = '{"city":"Rome"}',
      finish,
      stop,
      promptTokens = 100_000,
      charged,
    } = reply
    const call = {
      type: 'tool-call',
      toolCallId: 'c',
      toolName: name,
      input,
    }
    return {
      content: [...(text === undefined ? [] : [{ type: 'text', text }]), ...(tool ? [call] : [])],
      finishReason: { unified: finish ?? (tool ? 'tool-calls' : 'stop'), raw: undefined },
      usage: { inputTokens: { total: promptTokens }, outputTokens: { total: 46_667 } },
      warnings: [],
      ...(stop && { response: { body: { stop_reason: stop } } }),
      ...(charged !== undefined && {
        providerMetadata: { openrouter: { usage: { cost: charged, isByok: false } } },
      }),
    }
  })
  model.current = {
    specificationVersion: 'v3',
    provider: 'scripted',
    modelId: 'scripted',
    supportedUrls: {},
    doGenerate,
  }
  const next = vi.fn((input: unknown) => input)
  const handle = Service.define({
    $id: 'svc:weather',
    name: 'Weather',
    promise: 'Tell the weather',
    audience: 'business',
    archetype: 'transactional-workflow',
    schema: { input: z.string(), output: z.string() },
    binding: {
      cascade: [
        Agentic({
          name: 'research',
          mode: 'autonomous',
          toolPermissions: permissions,
          ...(modelHint !== undefined && { modelHint }),
        }),
        Code({ name: 'next', handler: next }),
      ],
      toolPermissions: permissions,
      clarificationPolicy: { enabled: false },
    },
  }).invoke('Rome')
  handle.result.catch(() => {})
  const events: InvocationEvent<string>[] = []
  for await (const event of handle.events) events.push(event)
  const costs = events.flatMap((e) =>
    e.kind === 'cost-incurred' && e.functionRef === 'research' ? [e] : []
  )
  return { doGenerate, next, costs, last: events.at(-1)! }
}

/** The amount of the only cost event, in dollars */
function dollars(costs: Array<{ cost: { amount: bigint } }>): number {
  expect(costs).toHaveLength(1)
  return Number(costs[0]!.cost.amount) / Number(DOLLAR)
}

describe('an agentic step with tools', () => {
  it('goes on after a tool call until the model answers, and reports the cost of all calls', async () => {
    const { doGenerate, costs, last } = await run({ tool: true }, { tool: true }, { text: 'Sunny' })
    expect(last).toMatchObject({ kind: 'delivered', payload: 'Sunny' })
    expect(doGenerate).toHaveBeenCalledTimes(3)
    expect(handler).toHaveBeenCalledTimes(2)
    expect(dollars(costs)).toBeCloseTo(3, 3)
    // The model sees what the tool returned
    expect(JSON.stringify(doGenerate.mock.calls[1]![0].prompt)).toContain('"temperature":21')
  })

  it('reports what the provider charged for each call, and the list price of a call without that', async () => {
    const { costs } = await run(
      { tool: true, charged: 0.25 },
      { tool: true },
      { text: 'Sunny', charged: 0.000_000_01 }
    )
    // A call at list price is 1.000005 dollars
    expect(costs).toHaveLength(1)
    expect(costs[0]!.cost.amount).toBe(125_000_501n)
  })

  it('tells the model the parameters of a tool, and gives the tool its arguments', async () => {
    const { doGenerate } = await run({ tool: true }, { text: 'Sunny' })
    expect(doGenerate.mock.calls[0]![0].tools).toMatchObject([
      {
        name: 'weather',
        description: 'The weather in a city',
        inputSchema: {
          properties: {
            city: { description: 'Name of the city' },
            day: { description: 'Which day' },
          },
          required: ['city'],
        },
      },
    ])
    expect(handler.mock.calls).toEqual([[{ city: 'Rome' }]])
  })

  it('tells the model about a call without a required parameter, and does not run the tool', async () => {
    const { doGenerate, last } = await run({ tool: true, input: '{}' }, { text: 'Which city?' })
    expect(handler).not.toHaveBeenCalled()
    expect(JSON.stringify(doGenerate.mock.calls[1]![0].prompt)).toContain('city')
    expect(last).toMatchObject({ kind: 'delivered', payload: 'Which city?' })
  })

  it('gives each tool a name that every provider accepts, and calls the right one', async () => {
    const [dots, colons] = [vi.fn(async () => 'dots'), vi.fn(async () => 'colons')]
    const text = { type: 'array', items: { type: 'string' } }
    const add = (id: string, handler: unknown) =>
      registry.register({
        id,
        name: id,
        description: `The tool ${id}`,
        category: 'communication',
        parameters: [
          { name: 'to', description: 'Recipients', required: true, schema: text },
          { name: 'copy', description: 'Copies', schema: z.enum(['none', 'all']).default('none') },
        ],
        handler,
      } as never)
    add('mail.send', dots)
    add('mail:send', colons)
    try {
      const sent: string[] = []
      const { doGenerate, last } = await run({
        permissions: ['mail.send', 'mail:send'],
        answers: [
          // The model calls the second tool by the name that it was given
          (options) => {
            sent.push(...options.tools!.map(({ name }) => name))
            return { tool: true, name: sent[1], input: '{"to":["a@example.com"]}' }
          },
          { tool: true, name: 'unknown' },
          (options) => ({ tool: true, name: options.tools![0]!.name, input: '{"to":[]}' }),
        ],
      })
      expect(new Set(sent).size).toBe(2)
      for (const name of sent) expect(name).toMatch(/^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/)
      expect(colons.mock.calls).toEqual([[{ to: ['a@example.com'] }]])
      expect(dots).toHaveBeenCalledTimes(8)
      const { tools, prompt } = doGenerate.mock.calls[0]![0]
      expect(tools![0]).toMatchObject({
        description: 'The tool mail.send',
        inputSchema: {
          properties: {
            to: { ...text, description: 'Recipients' },
            copy: { type: 'string', enum: ['none', 'all'], description: 'Copies' },
          },
          required: ['to'],
        },
      })
      expect(JSON.stringify(prompt)).toContain(`Available tools: ${sent.join(', ')}`)
      // The caller sees the own name of the tool
      expect(last).toMatchObject({ kind: 'failed', detail: expect.stringMatching(/: mail\.send$/) })
    } finally {
      registry.unregister('mail.send')
      registry.unregister('mail:send')
    }
  })

  it('goes on when a tool fails', async () => {
    handler.mockRejectedValue(new Error('no network'))
    const { doGenerate, last } = await run({ tool: true }, { text: 'I could not look' })
    expect(JSON.stringify(doGenerate.mock.calls[1]![0].prompt)).toContain('no network')
    expect(last).toMatchObject({ kind: 'delivered', payload: 'I could not look' })
  })

  it.each([
    { finish: 'length' },
    // As the installed package of Anthropic gives it
    { finish: 'other', stop: 'model_context_window_exceeded' },
  ])('fails when the last answer was cut off, and still reports the cost: %j', async (end) => {
    const { costs, last } = await run({ tool: true }, { text: 'It is 2', ...end })
    expect(last).toMatchObject({ kind: 'failed', detail: expect.stringContaining('cut off') })
    expect(dollars(costs)).toBeCloseTo(2, 3)
  })

  it('takes an answer in the last call that the limit allows', async () => {
    const nine = Array.from({ length: 9 }, () => ({ tool: true }))
    const { doGenerate, last } = await run(...nine, { text: 'Sunny' })
    expect(doGenerate).toHaveBeenCalledTimes(10)
    expect(last).toMatchObject({ kind: 'delivered', payload: 'Sunny' })
  })

  it.each([
    ['without', {}],
    ['with', { text: 'Let me look again' }],
    ['and with another finish reason and', { text: 'Let me look again', finish: 'stop' }],
  ])('fails after 10 calls of a model that never stops, %s text', async (_how, text) => {
    const { doGenerate, next, costs, last } = await run({ tool: true, ...text })
    expect(last).toMatchObject({
      kind: 'failed',
      reason: 'external-failure',
      detail: expect.stringMatching(/'research'.*limit of 10 model calls/),
    })
    expect(doGenerate).toHaveBeenCalledTimes(10)
    expect(next).not.toHaveBeenCalled()
    expect(dollars(costs)).toBeCloseTo(10, 3)
  })

  it.each([
    ['nothing', [{}], 1],
    ['only white space', [{ text: ' \n' }], 1],
    ['nothing after a tool', [{ tool: true }, {}], 2],
  ] as const)('fails when the model answers with %s', async (_what, answers, calls) => {
    const { doGenerate, next, costs, last } = await run(...answers)
    expect(last).toMatchObject({
      kind: 'failed',
      reason: 'external-failure',
      detail: expect.stringMatching(/'research'.*no text.*'stop'/),
    })
    expect(doGenerate).toHaveBeenCalledTimes(calls)
    expect(next).not.toHaveBeenCalled()
    expect(dollars(costs)).toBeCloseTo(calls, 3)
  })

  it('fails when the second call fails, and still reports the cost of the first', async () => {
    const { doGenerate, next, costs, last } = await run({ tool: true }, new Error('model is down'))
    expect(last).toMatchObject({ kind: 'failed', detail: expect.stringContaining('model is down') })
    expect(doGenerate).toHaveBeenCalledTimes(2)
    expect(next).not.toHaveBeenCalled()
    expect(dollars(costs)).toBeCloseTo(1, 3)
  })

  // Haiku 5.5 costs $0.10 and $0.50 per million tokens, above 100,000 prompt tokens $0.50 and $2.50
  const short = 0.006 + 0.0233335
  const long = 0.075 + 0.1166675
  it.each([
    ['answers', { text: 'Sunny', promptTokens: 60_000 }, 'delivered', short + long + short],
    ['fails', new Error('model is down'), 'failed', short + long],
  ])(
    'prices each call by its own prompt when the last call %s',
    async (_what, lastAnswer, kind, expected) => {
      const { costs, last } = await run({
        permissions: ['weather'],
        modelHint: 'claude-haiku-5-5',
        answers: [
          { tool: true, promptTokens: 60_000 },
          { tool: true, promptTokens: 150_000 },
          lastAnswer,
        ],
      })
      expect(last.kind).toBe(kind)
      expect(dollars(costs)).toBeCloseTo(expected, 6)
    }
  )

  it('reports no cost when the first call fails', async () => {
    const { costs, last } = await run(new Error('model is down'))
    expect(last.kind).toBe('failed')
    expect(costs).toEqual([])
  })
})

/** Run one generative step with a model that gives this answer, and return its cost events */
async function generate(answer: { text: string; finish?: string; charged?: number }) {
  const { text, finish = 'stop', charged } = answer
  model.current = {
    specificationVersion: 'v3',
    provider: 'scripted',
    modelId: 'scripted',
    supportedUrls: {},
    doGenerate: async () => ({
      content: [{ type: 'text', text }],
      finishReason: { unified: finish, raw: undefined },
      usage: { inputTokens: { total: 100_000 }, outputTokens: { total: 46_667 } },
      warnings: [],
      ...(charged !== undefined && {
        providerMetadata: { openrouter: { usage: { cost: charged, isByok: false } } },
      }),
    }),
  }
  const handle = Service.define({
    $id: 'svc:forecast',
    name: 'Forecast',
    promise: 'Tell the weather',
    audience: 'business',
    archetype: 'transactional-workflow',
    schema: { input: z.string(), output: z.object({ answer: z.string() }) },
    binding: {
      cascade: [Generative({ name: 'write' })],
      clarificationPolicy: { enabled: false },
    },
  }).invoke('Rome')
  handle.result.catch(() => {})
  const events: InvocationEvent<unknown>[] = []
  for await (const event of handle.events) events.push(event)
  const costs = events.flatMap((e) => (e.kind === 'cost-incurred' ? [e] : []))
  return { costs, last: events.at(-1)! }
}

describe('a generative step', () => {
  it('reports what the provider charged', async () => {
    const { costs } = await generate({ text: '{"answer":"Sunny"}', charged: 0.25 })
    expect(dollars(costs)).toBe(0.25)
  })

  it.each([
    ['was cut off', { text: '{"answer":"Sun', finish: 'length' }, 'cut off'],
    ['does not fit the schema', { text: '{"other":1}' }, 'did not match schema'],
  ])('fails when the answer %s, and still reports the cost', async (_what, answer, detail) => {
    for (const [charged, expected] of [
      [undefined, 1],
      [0.25, 0.25],
    ] as const) {
      const { costs, last } = await generate({
        ...answer,
        ...(charged !== undefined && { charged }),
      })
      expect(last).toMatchObject({ kind: 'failed', detail: expect.stringContaining(detail) })
      expect(dollars(costs)).toBeCloseTo(expected, 3)
      expect(costs[0]).toMatchObject({ functionRef: 'write', model: 'sonnet' })
    }
  })
})
