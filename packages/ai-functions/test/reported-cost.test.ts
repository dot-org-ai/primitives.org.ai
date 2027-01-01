/**
 * The amount that OpenRouter charged, from its answer to the budget. The answers have the form of the
 * Responses API, which `@ai-sdk/openai` calls.
 */
import { configureRegistry } from 'ai-providers'
import { stepCountIs, tool, wrapLanguageModel } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import {
  BudgetTracker,
  budgetMiddleware,
  generateObject,
  generateText,
  reportedCost,
  streamText,
  withBudget,
} from '../src/index.js'

const MODEL = 'z-ai/glm-5.3'
const ROUTE = `openrouter:${MODEL}`

type Usage = Record<string, unknown>
const usageOf = (more: Usage = {}) => ({
  input_tokens: 194,
  input_tokens_details: { cached_tokens: 0, cache_write_tokens: 100 },
  output_tokens: 2,
  output_tokens_details: { reasoning_tokens: 0 },
  total_tokens: 196,
  ...more,
})
const charged = (cost: unknown): Usage => ({
  cost,
  is_byok: false,
  cost_details: {
    upstream_inference_cost: null,
    upstream_inference_input_cost: 18,
    upstream_inference_output_cost: 1,
  },
})

const body = (usage: Usage, output: unknown[]) => ({
  id: 'gen-1',
  object: 'response',
  created_at: 1_766_448_000,
  model: MODEL,
  output,
  incomplete_details: null,
  usage: usageOf(usage),
})
const message = (text: string) => ({
  type: 'message',
  role: 'assistant',
  id: 'msg_1',
  content: [{ type: 'output_text', text, annotations: [] }],
})
const toolCall = {
  type: 'function_call',
  id: 'fc_1',
  call_id: 'c1',
  name: 'weather',
  arguments: '{}',
}

const fetchMock = vi.fn<typeof fetch>()
const answer = (usage: Usage, ...output: unknown[]) =>
  fetchMock.mockImplementationOnce(async () => Response.json(body(usage, output)))
const answerStream = (usage: Usage) =>
  fetchMock.mockImplementationOnce(async () => {
    const { output: _output, ...response } = body(usage, [])
    const events = [
      { type: 'response.created', response },
      {
        type: 'response.output_item.added',
        output_index: 0,
        item: { type: 'message', id: 'msg_1' },
      },
      { type: 'response.output_text.delta', item_id: 'msg_1', delta: 'Hello' },
      {
        type: 'response.output_item.done',
        output_index: 0,
        item: { type: 'message', id: 'msg_1' },
      },
      { type: 'response.completed', response },
    ]
    return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), {
      headers: { 'content-type': 'text/event-stream' },
    })
  })

beforeEach(async () => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  await configureRegistry({ openrouterApiKey: 'test' })
})
afterEach(() => vi.unstubAllGlobals())

const tools = {
  weather: tool({ description: 'Weather', inputSchema: z.object({}), execute: async () => 'Sun' }),
}

describe('the amount that OpenRouter charged', () => {
  it('comes with a text', async () => {
    answer(charged(0.95), message('Hello'))
    const { text, providerMetadata } = await generateText({ model: ROUTE, prompt: 'Hi' })
    expect(text).toBe('Hello')
    expect(providerMetadata).toMatchObject({
      // What @ai-sdk/openai gives stays
      openai: { responseId: 'gen-1' },
      openrouter: {
        usage: {
          promptTokens: 194,
          completionTokens: 2,
          totalTokens: 196,
          cost: 0.95,
          isByok: false,
        },
      },
    })
    expect(reportedCost(providerMetadata)).toBe(0.95)
    expect(String(fetchMock.mock.calls[0]![0])).toBe('https://openrouter.ai/api/v1/responses')
  })

  it('comes with an object', async () => {
    answer(charged(0.5), message('{"name":"Ada"}'))
    const { object, providerMetadata } = await generateObject({
      model: ROUTE,
      schema: z.object({ name: z.string() }),
      prompt: 'Who?',
    })
    expect(object).toEqual({ name: 'Ada' })
    expect(reportedCost(providerMetadata)).toBe(0.5)
  })

  it('comes with a stream, without raw parts that nobody asked for', async () => {
    answerStream(charged(0.25))
    const result = await streamText({ model: ROUTE, prompt: 'Hi' })
    const kinds: string[] = []
    for await (const part of result.fullStream) kinds.push(part.type)
    expect(await result.text).toBe('Hello')
    expect(kinds).not.toContain('raw')
    expect(reportedCost(await result.providerMetadata)).toBe(0.25)
  })

  it('comes through the AI Gateway', async () => {
    await configureRegistry({ gatewayUrl: 'https://gateway.example/v1/a/b', gatewayToken: 't' })
    answer(charged(0.95), message('Hello'))
    const { providerMetadata } = await generateText({ model: ROUTE, prompt: 'Hi' })
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      'https://gateway.example/v1/a/b/openrouter/responses'
    )
    expect(reportedCost(providerMetadata)).toBe(0.95)
  })

  it('comes with each step of a call with tools, and the budget counts each once', async () => {
    const { model } = await import('ai-providers')
    const tracker = new BudgetTracker()
    const budgeted = wrapLanguageModel({
      model: (await model(ROUTE)) as never,
      middleware: budgetMiddleware({ tracker }),
    })
    answer(charged(0.5), toolCall)
    answer(charged(0.25), toolCall)
    answer(charged(0.125), message('Sun'))
    const { steps } = await generateText({
      model: budgeted,
      prompt: 'Weather?',
      tools,
      stopWhen: stepCountIs(5),
    })
    expect(steps.map(({ providerMetadata }) => reportedCost(providerMetadata))).toEqual([
      0.5, 0.25, 0.125,
    ])
    expect(tracker.getTotalCost()).toBe(0.875)

    answerStream(charged(0.0625))
    await (await streamText({ model: budgeted, prompt: 'Hi' })).consumeStream()
    expect(tracker.getTotalCost()).toBe(0.9375)
  })

  it('leaves an answer without an amount as it is', async () => {
    answer({}, message('Hello'))
    const { providerMetadata } = await generateText({ model: ROUTE, prompt: 'Hi' })
    expect(providerMetadata).not.toHaveProperty('openrouter')
  })

  it('has the price of the provider with your own key', async () => {
    const cost_details = { upstream_inference_cost: 19 }
    answer({ cost: 0.95, is_byok: true, cost_details }, message('Hello'))
    const { providerMetadata } = await generateText({ model: ROUTE, prompt: 'Hi' })
    expect(reportedCost(providerMetadata)).toBe(19.95)
  })

  it('adds up the parts of that price if the total is missing', async () => {
    answer({ ...charged(0.95), is_byok: true }, message('Hello'))
    const { providerMetadata } = await generateText({ model: ROUTE, prompt: 'Hi' })
    expect(reportedCost(providerMetadata)).toBe(19.95)
  })

  it('has the fee per request in that sum', async () => {
    const { cost_details } = charged(0) as { cost_details: Usage }
    const parts = { ...cost_details, upstream_inference_request_cost: 4 }
    answer({ cost: 0.95, is_byok: true, cost_details: parts }, message('Hello'))
    const { providerMetadata } = await generateText({ model: ROUTE, prompt: 'Hi' })
    expect(reportedCost(providerMetadata)).toBe(23.95)
  })
})

describe('reportedCost', () => {
  const metadata = (usage: Usage) => ({ openrouter: { usage } })
  it.each([
    ['an amount', { cost: 0.95 }, 0.95],
    [
      'a price of the provider without its own key',
      { cost: 0.95, isByok: false, costDetails: { upstreamInferenceCost: 0.95 } },
      0.95,
    ],
    [
      'the same without the flag',
      { cost: 0.95, costDetails: { upstreamInferenceCost: 0.95 } },
      0.95,
    ],
    [
      'your own key without the flag',
      { cost: 0.95, costDetails: { upstreamInferenceCost: 19 } },
      19.95,
    ],
    [
      'your own key without a fee',
      { cost: 0, isByok: true, costDetails: { upstreamInferenceCost: 19 } },
      19,
    ],
    ['your own key without its price', { cost: 0.95, isByok: true }, undefined],
    [
      'your own key with a price of 0',
      { cost: 0, isByok: true, costDetails: { upstreamInferenceCost: 0 } },
      undefined,
    ],
    ['0', { cost: 0 }, undefined],
    ['a negative amount', { cost: -1 }, undefined],
    ['NaN', { cost: NaN }, undefined],
    ['Infinity', { cost: Infinity }, undefined],
    ['a text', { cost: '0.95' }, undefined],
    ['null', { cost: null }, undefined],
    ['nothing', {}, undefined],
  ])('for %s', (_what, usage, expected) => {
    expect(reportedCost(metadata(usage))).toBe(expected)
  })

  it.each([
    undefined,
    null,
    {},
    { openrouter: null },
    { openrouter: { usage: null } },
    { openai: { usage: { cost: 1 } } },
  ])('has none for %j', (value) => expect(reportedCost(value)).toBeUndefined())
})

describe('BudgetTracker', () => {
  const million = { inputTokens: 1_000_000, outputTokens: 0, model: 'openai/gpt-4o-mini' }

  it('counts the reported cost instead of a price, and needs none', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const tracker = new BudgetTracker()
    tracker.recordUsage({ ...million, model: 'some/unknown-model-x', reportedCost: 0.02 })
    expect(tracker.getTotalCost()).toBe(0.02)
    expect(tracker.getTotalInputTokens()).toBe(1_000_000)
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it.each([undefined, 0, -1, NaN, Infinity])('counts the list price for %s', (value) => {
    const tracker = new BudgetTracker()
    tracker.recordUsage({ ...million, reportedCost: value })
    expect(tracker.getTotalCost()).toBeCloseTo(0.15)
  })

  it('counts it for a request and for the budget around it', async () => {
    await withBudget({}, async (outer) => {
      await withBudget({}, async (inner) => {
        inner.recordUsage({ ...million, reportedCost: 0.02 })
        expect(inner.getTotalCost()).toBe(0.02)
      })
      expect(outer.getTotalCost()).toBe(0.02)
      outer.recordRequest({
        ...million,
        requestId: 'r',
        startTime: 0,
        endTime: 1,
        reportedCost: 0.03,
      })
      expect(outer.getTotalCost()).toBeCloseTo(0.05)
    })
  })
})
