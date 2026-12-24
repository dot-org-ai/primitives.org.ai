/**
 * What providers charge above the list price: for a faster tier and for a region.
 *
 * - https://platform.claude.com/docs/en/about-claude/pricing#fast-mode-pricing and #data-residency-pricing
 * - https://developers.openai.com/api/docs/pricing
 */
import { configureRegistry, model as modelOf } from 'ai-providers'
import { generateText as generateWithSdk, wrapLanguageModel } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BudgetTracker,
  budgetMiddleware,
  cacheTokens,
  createBatch,
  createBatchMap,
  generateText,
  streamText,
  withBudget,
  withContext,
  write,
} from '../src/index.js'
import { configureAnthropic } from '../src/batch/anthropic.js'
import { configureOpenAI } from '../src/batch/openai.js'

const fetchMock = vi.fn<typeof fetch>()
beforeEach(async () => {
  vi.stubGlobal('fetch', fetchMock)
  await configureRegistry({ anthropicApiKey: 'test', openaiApiKey: 'test' })
  configureAnthropic({ apiKey: 'test' })
  configureOpenAI({ apiKey: 'test', baseUrl: 'https://api.openai.com/v1' })
})
afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

const costWith = (model: string, given: object, config = {}) => {
  const tracker = new BudgetTracker(config)
  tracker.recordUsage({ inputTokens: 1000, outputTokens: 100, model, ...given })
  return tracker.getTotalCost() * 1e6
}

describe('recordUsage()', () => {
  it.each([
    ['claude-opus-5-6', 'fast', 1000 * 8 + 100 * 40],
    ['anthropic/claude-fable-5.2', 'fast', 1000 * 16 + 100 * 80],
    ['openai/gpt-6.3-astra', 'fast', 1000 * 16 + 100 * 80],
    ['gpt-5.5', 'priority', 1000 * 12.5 + 100 * 75],
    ['gpt-5.4-mini', 'priority', 1000 * 1.5 + 100 * 9],
    ['openai:gpt-4.1', 'priority', 1000 * 3.5 + 100 * 14],
    ['gpt-4o', 'priority', 1000 * 4.25 + 100 * 17],
    // The highest of the list from March 2027 on
    ['gpt-6.2-sol', 'ultrafast', (1000 * 2 + 100 * 10) * 6],
    // No price is listed, so the highest factor of the others counts
    ['gpt-5', 'priority', (1000 * 1.25 + 100 * 10) * 2.5],
    ['gpt-5.4', 'default', 1000 * 2.5 + 100 * 15],
    ['gpt-5.4', 'flex', 1000 * 2.5 + 100 * 15],
  ])('counts %s with the tier %s', (model, serviceTier, cost) => {
    expect(costWith(model, { serviceTier })).toBeCloseTo(cost, 6)
  })

  it.each([
    ['claude-opus-5-6', 1.1, 1000 * 4 + 100 * 20],
    ['gpt-5.4', 1.1, 1000 * 2.5 + 100 * 15],
    ['openai/gpt-6.3-astra', 1.1, 1000 * 8 + 100 * 40],
    // Older than March 5, 2026
    ['gpt-5.2', 1, 1000 * 1.75 + 100 * 14],
    ['gpt-5-2025-08-07', 1, 1000 * 1.25 + 100 * 10],
    ['gpt-4o', 1, 1000 * 2.5 + 100 * 10],
    ['openai/o3', 1, 1000 * 2 + 100 * 8],
    ['o3-2025-04-16', 1, 1000 * 2 + 100 * 8],
    ['gpt', 1, 1000 * 2.5 + 100 * 10],
    ['openai:gpt', 1, 1000 * 2.5 + 100 * 10],
    ['openai:o3', 1, 1000 * 2 + 100 * 8],
    // An alias of gpt-6.2-sol
    ['o3', 1.1, 1000 * 2 + 100 * 10],
  ])('counts %s in a region at %s times the price', (model, factor, cost) => {
    expect(costWith(model, { isRegional: true })).toBeCloseTo(cost * factor, 6)
  })

  it('counts no tier of OpenAI for Claude, and knows its short names', () => {
    const list = 1000 * 4 + 100 * 20
    expect(costWith('claude-opus-5-6', { serviceTier: 'priority' })).toBeCloseTo(list, 6)
    const known = costWith('opus', {})
    expect(costWith('opus', { serviceTier: 'fast' })).toBeCloseTo(known * 2, 6)
  })

  it('counts both, also for the cache, and a price of your own as it is', () => {
    const both = { serviceTier: 'fast', isRegional: true, cachedInputTokens: 1000 }
    const cost = (1000 * 0.2 + 100 * 20) * 2 * 1.1
    expect(costWith('claude-opus-5-6', both)).toBeCloseTo(cost, 6)
    const price = { inputPricePerMillion: 1, outputPricePerMillion: 2 }
    const customPricing = { 'claude-opus-5-6': price }
    expect(costWith('claude-opus-5-6', both, { customPricing })).toBeCloseTo(1200, 6)
    expect(costWith('claude-opus-5-6', { ...both, pricing: price })).toBeCloseTo(1200, 6)
  })
})

describe('Anthropic', () => {
  const answerWith = (extra: object) => ({
    type: 'message',
    id: 'm',
    role: 'assistant',
    model: 'claude-opus-5-6',
    content: [{ type: 'text', text: 'Hi' }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 1000, output_tokens: 100, ...extra },
  })
  const list = 1000 * 4 + 100 * 20
  const model = 'anthropic:claude-opus-5-6'

  it('says in the answer that it was fast and in the US', async () => {
    const extra = { speed: 'fast', inference_geo: 'us' }
    fetchMock.mockImplementation(async () => Response.json(answerWith(extra)))
    await withBudget({}, async (tracker) => {
      const { steps } = await generateText({ model, prompt: 'Hi' })
      expect(tracker.getTotalCost() * 1e6).toBeCloseTo(list * 2.2, 6)
      expect(cacheTokens(steps[0]!)).toEqual({ serviceTier: 'fast', isRegional: true })
    })
    const tracker = new BudgetTracker()
    const wrapped = wrapLanguageModel({
      model: (await modelOf(model)) as never,
      middleware: budgetMiddleware({ tracker }),
    })
    await generateWithSdk({ model: wrapped, prompt: 'Hi' })
    expect(tracker.getTotalCost() * 1e6).toBeCloseTo(list * 2.2, 6)
  })

  it('counts the list price for the others', async () => {
    const extra = { speed: 'standard', inference_geo: 'global', service_tier: 'priority' }
    fetchMock.mockImplementation(async () => Response.json(answerWith(extra)))
    await withBudget({}, async (tracker) => {
      await generateText({ model, prompt: 'Hi' })
      expect(tracker.getTotalCost() * 1e6).toBeCloseTo(list, 6)
    })
  })

  it('counts the region in a batch, on top of the discount', async () => {
    fetchMock.mockImplementation(async (url) => {
      if (String(url).endsWith('/results')) {
        const result = { type: 'succeeded', message: answerWith({ inference_geo: 'us' }) }
        return Response.json({ custom_id: 'item_1', result })
      }
      const results_url = 'https://api.anthropic.com/v1/messages/batches/b/results'
      const status = { processing_status: 'ended', request_counts: {}, results_url }
      return Response.json({ id: 'b', ...status })
    })
    await withBudget({}, async (tracker) => {
      const batch = createBatch({ provider: 'anthropic', model: 'claude-opus-5-6' })
      batch.add('Hi')
      await (
        await batch.submit()
      ).completion
      expect(tracker.getTotalCost() * 1e6).toBeCloseTo((list / 2) * 1.1, 6)
    })
  })

  it('counts them in an answer that the package cannot read', async () => {
    const { content: _, ...unreadable } = answerWith({ speed: 'fast' })
    fetchMock.mockImplementation(async () => Response.json(unreadable))
    await withBudget({}, async (tracker) => {
      await generateText({ model, prompt: 'Hi' }).catch(() => {})
      expect(tracker.getTotalCost() * 1e6).toBeCloseTo(list * 2, 6)
    })
  })
})

describe('OpenAI', () => {
  const list = 1000 * 2.5 + 100 * 15
  const model = 'openai:gpt-5.4'
  const answerWith = (extra: object) => ({
    id: 'r',
    object: 'response',
    created_at: 1,
    model: 'gpt-5.4',
    status: 'completed',
    output: [
      {
        type: 'message',
        id: 'm',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'Hi', annotations: [] }],
      },
    ],
    usage: { input_tokens: 1000, output_tokens: 100, total_tokens: 1100 },
    ...extra,
  })
  const chat = (extra: object) => ({
    id: 'c',
    choices: [{ index: 0, message: { role: 'assistant', content: 'Hi' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100 },
    ...extra,
  })

  it('says in the answer that it was fast, also if only the project asks for it', async () => {
    fetchMock.mockImplementation(async () =>
      Response.json(answerWith({ service_tier: 'priority' }))
    )
    await withBudget({}, async (tracker) => {
      await generateText({ model, prompt: 'Hi' })
      expect(tracker.getTotalCost() * 1e6).toBeCloseTo(list * 2, 6)
    })
  })

  it('counts the list price if it answered at the usual speed', async () => {
    fetchMock.mockImplementation(async () => Response.json(answerWith({ service_tier: 'default' })))
    const providerOptions = { openai: { serviceTier: 'priority' } }
    await withBudget({}, async (tracker) => {
      await generateText({ model, prompt: 'Hi', providerOptions })
      expect(tracker.getTotalCost() * 1e6).toBeCloseTo(list, 6)
    })
  })

  it('counts what the request asks for if the answer does not tell', async () => {
    const model = {
      specificationVersion: 'v2',
      provider: 'openai.chat',
      modelId: 'gpt-5.4',
      supportedUrls: {},
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'Hi' }],
        finishReason: 'stop',
        usage: { inputTokens: 1000, outputTokens: 100, totalTokens: 1100 },
        warnings: [],
        providerMetadata: { openai: {} },
      }),
    } as never
    const providerOptions = { openai: { serviceTier: 'priority' } }
    const own = new BudgetTracker()
    await withBudget({}, async (tracker) => {
      await generateText({ model, prompt: 'Hi', providerOptions })
      expect(tracker.getTotalCost() * 1e6).toBeCloseTo(list * 2, 6)
    })
    const middleware = budgetMiddleware({ tracker: own })
    await generateWithSdk({
      model: wrapLanguageModel({ model, middleware }),
      prompt: 'Hi',
      providerOptions,
    })
    expect(own.getTotalCost() * 1e6).toBeCloseTo(list * 2, 6)
  })

  it('counts the region of the address', async () => {
    await configureRegistry({
      openaiApiKey: 'test',
      baseUrls: { openai: 'https://eu.api.openai.com/v1' },
    })
    fetchMock.mockImplementation(async (_, init) => {
      if (!JSON.parse(String(init?.body)).stream) return Response.json(answerWith({}))
      const events = [
        { type: 'response.created', response: { id: 'r', created_at: 1, model: 'gpt-5.4' } },
        { type: 'response.completed', response: answerWith({}) },
      ]
      const body = events.map((each) => `data: ${JSON.stringify(each)}\n\n`).join('')
      return new Response(body, { headers: { 'content-type': 'text/event-stream' } })
    })
    await withBudget({}, async (tracker) => {
      await generateText({ model, prompt: 'Hi' })
      expect(tracker.getTotalCost() * 1e6).toBeCloseTo(list * 1.1, 6)
      const { textStream } = await streamText({ model, prompt: 'Hi' })
      for await (const _ of textStream);
      expect(tracker.getTotalCost() * 1e6).toBeCloseTo(list * 2.2, 6)
    })
  })

  it('counts both with flex, whose requests are ordinary ones', async () => {
    configureOpenAI({ baseUrl: 'https://eu.api.openai.com/v1' })
    fetchMock.mockImplementation(async () => Response.json(chat({ service_tier: 'priority' })))
    await withBudget({}, async (tracker) => {
      await withContext({ provider: 'openai', model: 'gpt-5.4', batchMode: 'flex' }, () =>
        createBatchMap(['x'], (x) => write`about ${x}`).resolve()
      )
      expect(tracker.getTotalCost() * 1e6).toBeCloseTo(list * 2.2, 6)
    })
  })
})

describe('the tier of the request', () => {
  /** A stream of AI SDK 5 that says two characters and then waits, or ends with an error */
  const streaming = (provider: string, modelId: string, isBroken: boolean) =>
    ({
      specificationVersion: 'v2',
      provider,
      modelId,
      supportedUrls: {},
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] })
            controller.enqueue({ type: 'text-start', id: '1' })
            controller.enqueue({ type: 'text-delta', id: '1', delta: 'x'.repeat(4000) })
          },
          // Only after somebody has read the text
          pull(controller) {
            if (isBroken) controller.error(new Error('Broken'))
          },
        }),
      }),
    } as never)

  const costOf = async (
    provider: string,
    modelId: string,
    isBroken: boolean,
    providerOptions = {},
    config = {}
  ) => {
    let cost = 0
    await withBudget(config, async (tracker) => {
      const abort = new AbortController()
      const model = streaming(provider, modelId, isBroken)
      const options = {
        model,
        prompt: 'Hi',
        providerOptions,
        abortSignal: abort.signal,
        onError: () => {},
      }
      const { textStream } = await streamText(options)
      const reader = (textStream as ReadableStream<string>).getReader()
      await reader.read()
      if (isBroken) await expect(reader.read()).rejects.toThrow('broke off')
      cost = tracker.getTotalCost()
      expect(cost).toBeGreaterThan(0)
      const [byModel] = Object.values(tracker.getCostByModel())
      expect(byModel).toBeCloseTo(cost, 9)
      abort.abort()
      await reader.cancel().catch(() => {})
    })
    return cost
  }

  const openai = { openai: { serviceTier: 'priority' } }
  const claude = { anthropic: { speed: 'fast', inferenceGeo: 'us' } }
  describe.each([
    ['open', false],
    ['broken', true],
  ])('of a stream that is %s', (_, isBroken) => {
    it.each([
      ['openai.responses', 'gpt-5.4', openai, 2],
      ['x.chat', 'gpt-5.4', openai, 2],
      ['azure.responses', 'my-deployment', openai, 2.5],
      ['anthropic.messages', 'claude-opus-5-6', claude, 2.2],
      // They do not read these options
      ['anthropic.messages', 'claude-opus-5-6', openai, 1],
      ['google.generative-ai', 'gemini-2.5-flash', { ...openai, ...claude }, 1],
      ['amazon-bedrock', 'anthropic.claude-opus-5-6', claude, 1],
      ['openai.responses', 'gpt-5.4', { openai: { serviceTier: 'flex' } }, 1],
    ])('counts on %s for %s', async (provider, model, options, factor) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const list = await costOf(provider, model, isBroken)
      expect(await costOf(provider, model, isBroken, options)).toBeCloseTo(list * factor, 9)
    })

    it('leaves a price of your own as it is', async () => {
      const price = { inputPricePerMillion: 1, outputPricePerMillion: 2 }
      const config = { customPricing: { 'gpt-5.4': price } }
      const list = await costOf('openai.responses', 'gpt-5.4', isBroken, {}, config)
      const asked = await costOf('openai.responses', 'gpt-5.4', isBroken, openai, config)
      expect(asked).toBeCloseTo(list, 9)
    })
  })
})

describe('cacheTokens()', () => {
  const usage = { inputTokens: 1000, outputTokens: 100 }
  const tierIn = (providerMetadata: object) => cacheTokens({ usage, providerMetadata }).serviceTier

  it('finds the tier of OpenAI under the name that you gave the provider', () => {
    for (const name of ['openai', 'azure', 'x']) {
      expect(tierIn({ [name]: { responseId: 'r', serviceTier: 'priority' } })).toBe('priority')
      expect(tierIn({ [name]: { responseId: 'r', serviceTier: 'default' } })).toBeUndefined()
    }
  })

  it('leaves a field of the same name of another provider', () => {
    expect(tierIn({ google: { serviceTier: 'priority' } })).toBeUndefined()
    expect(tierIn({ google: { responseId: 'r', serviceTier: 'priority' } })).toBeUndefined()
    expect(tierIn({ x: { serviceTier: 'priority' }, y: null })).toBeUndefined()
  })
})

it.each([
  ['the options of the request', { provider: 'openai.chat', modelId: 'gpt-4o' }],
  ['a model too', undefined],
])('budgetMiddleware() counts also when it is called without %s', async (_, model) => {
  const tracker = new BudgetTracker()
  const middleware = budgetMiddleware({ tracker, modelIdOverride: 'gpt-4o' })
  const usage = { inputTokens: { total: 1000 }, outputTokens: { total: 100 } }
  await middleware.wrapGenerate!({ model, doGenerate: async () => ({ usage }) } as never)
  expect(tracker.getTotalInputTokens()).toBe(1000)

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue({ type: 'finish', usage })
      controller.close()
    },
  })
  const result = await middleware.wrapStream!({
    model,
    doStream: async () => ({ stream }),
  } as never)
  for await (const _ of result.stream as unknown as AsyncIterable<unknown>);
  expect(tracker.getTotalInputTokens()).toBe(2000)
})
