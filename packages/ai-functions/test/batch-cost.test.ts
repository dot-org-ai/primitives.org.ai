/**
 * What a batch costs in a budget: the price that the provider documents for batches, and else the full one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createBatch,
  registerBatchAdapter,
  withBudget,
  withContext,
  write,
  type BatchProvider,
  type BudgetConfig,
} from '../src/index.js'
import { createBatchMap } from '../src/batch-map.js'
import { anthropicAdapter, configureAnthropic } from '../src/batch/anthropic.js'
import { bedrockAdapter, configureAWSBedrock } from '../src/batch/bedrock.js'
import { cloudflareAdapter, configureCloudflare } from '../src/batch/cloudflare.js'
import { configureGoogleGenAI, googleAdapter } from '../src/batch/google.js'
import { memoryAdapter } from '../src/batch/memory.js'
import { configureOpenAI, openaiAdapter } from '../src/batch/openai.js'

const fetchMock = vi.fn<typeof fetch>()
let sent: { claude: object; openai: object; gemini: object }

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  configureAnthropic({ apiKey: 'test', baseUrl: 'https://api.anthropic.com/v1' })
  configureOpenAI({ apiKey: 'test', baseUrl: 'https://api.openai.com/v1' })
  configureGoogleGenAI({ apiKey: 'test' })
  configureCloudflare({ accountId: 'a', gatewayId: 'g', apiToken: 'test' })
  const keys = { accessKeyId: 'test', secretAccessKey: 'test' }
  configureAWSBedrock({ region: 'us-east-1', s3Bucket: 'b', ...keys })
  registerBatchAdapter('anthropic', anthropicAdapter)
  registerBatchAdapter('openai', openaiAdapter)
  registerBatchAdapter('google', googleAdapter)
  registerBatchAdapter('bedrock', bedrockAdapter)
  registerBatchAdapter('cloudflare', cloudflareAdapter)
  sent = {
    claude: { input_tokens: 1000, output_tokens: 100 },
    openai: { prompt_tokens: 1000, completion_tokens: 100 },
    gemini: { promptTokenCount: 1000, candidatesTokenCount: 100 },
  }
  fetchMock.mockImplementation(async (url) => {
    const to = String(url)
    const message = {
      content: [{ type: 'text', text: 'Hi' }],
      stop_reason: 'end_turn',
      usage: sent.claude,
    }
    const reply = {
      choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }],
      usage: sent.openai,
    }
    if (to.includes('bedrock') || to.endsWith('/anthropic/messages')) return Response.json(message)
    if (to.includes('google')) {
      const content = { parts: [{ text: 'Hi' }], role: 'model' }
      const candidates = [{ content, finishReason: 'STOP' }]
      return Response.json({ candidates, usageMetadata: sent.gemini })
    }
    if (to.includes('/messages/batches')) {
      if (to.endsWith('/results')) {
        const result = { type: 'succeeded', message }
        return Response.json({ custom_id: 'item_1', result })
      }
      const results_url = `${to.replace(/\/batches.*/, '/batches')}/b/results`
      return Response.json({
        id: 'b',
        processing_status: 'ended',
        request_counts: {},
        results_url,
      })
    }
    if (to.includes('/chat/completions')) return Response.json(reply)
    if (to.endsWith('/content')) {
      return Response.json({ custom_id: 'item_1', response: { status_code: 200, body: reply } })
    }
    return Response.json({ id: 'b', status: 'completed', output_file_id: 'f', request_counts: {} })
  })
})
afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

/** In millionths of a dollar, so that it is the sum of tokens times price */
async function costOf(provider: BatchProvider, model: string, budget: BudgetConfig = {}) {
  let cost = 0
  await withBudget(budget, async (tracker) => {
    const batch = createBatch({ provider, model })
    batch.add('Hi')
    const [result] = await (await batch.submit()).completion
    expect(result!.status).toBe('completed')
    cost = tracker.getTotalCost() * 1e6
  })
  return cost
}

it('counts the full price of o1 itself for a batch at another address', async () => {
  configureOpenAI({ baseUrl: 'https://proxy.example/v1' })
  expect(await costOf('openai', 'o1')).toBeCloseTo(1000 * 15 + 100 * 60, 6)
  const customPricing = { o1: { inputPricePerMillion: 1, outputPricePerMillion: 1 } }
  expect(await costOf('openai', 'o1', { customPricing })).toBeCloseTo(1100, 6)
})

describe('Anthropic', () => {
  it.each([
    ['claude-sonnet-4-5', 1000 * 1.5 + 100 * 7.5],
    ['claude-opus-5-6', 1000 * 2 + 100 * 10],
    ['claude-haiku-4-5-20251001', 1000 * 0.5 + 100 * 2.5],
  ])('charges half for %s', async (model, cost) => {
    expect(await costOf('anthropic', model)).toBeCloseTo(cost, 6)
  })

  it('charges half for the tokens of the cache too, with the price of an hour', async () => {
    sent.claude = {
      input_tokens: 1000,
      cache_read_input_tokens: 10_000,
      cache_creation_input_tokens: 3000,
      cache_creation: { ephemeral_5m_input_tokens: 1000, ephemeral_1h_input_tokens: 2000 },
      output_tokens: 100,
    }
    // Of Claude Opus 4.5: 5, 0.50 from the cache, 6.25 to it for 5 minutes and 10 for an hour, 25
    const full = 1000 * 5 + 10_000 * 0.5 + 1000 * 6.25 + 2000 * 10 + 100 * 25
    expect(await costOf('anthropic', 'claude-opus-4-5')).toBeCloseTo(full / 2, 6)
  })

  it('charges half of the higher price for a long prompt', async () => {
    sent.claude = { input_tokens: 200_000, output_tokens: 100 }
    const cost = 200_000 * 0.25 + 100 * 1.25
    expect(await costOf('anthropic', 'claude-haiku-5-5')).toBeCloseTo(cost, 6)
  })

  it('counts the full price at another address, which can be another host', async () => {
    configureAnthropic({ baseUrl: 'https://proxy.example/v1' })
    expect(await costOf('anthropic', 'claude-sonnet-4-5')).toBeCloseTo(1000 * 3 + 100 * 15, 6)
  })
})

describe('OpenAI', () => {
  it.each([
    ['gpt-5.4', 1000 * 1.25 + 100 * 7.5],
    ['gpt-4o', 1000 * 1.25 + 100 * 5],
    ['gpt-6.3-astra', 1000 * 4 + 100 * 20],
  ])('charges half for %s', async (model, cost) => {
    expect(await costOf('openai', model)).toBeCloseTo(cost, 6)
  })

  it('charges half for tokens from a cache where it lists that price', async () => {
    sent.openai = {
      prompt_tokens: 11_000,
      completion_tokens: 100,
      prompt_tokens_details: { cached_tokens: 10_000 },
    }
    const cost = 1000 * 0.875 + 10_000 * 0.0875 + 100 * 7
    expect(await costOf('openai', 'gpt-5.2')).toBeCloseTo(cost, 6)
    // Its price list rounds up here, but not for a long prompt
    const rounded = 1000 * 1.25 + 10_000 * 0.13 + 100 * 7.5
    expect(await costOf('openai', 'gpt-5.4')).toBeCloseTo(rounded, 6)
    expect(await costOf('openai', 'openai/gpt-5.4-2026-03-05')).toBeCloseTo(rounded, 6)
    sent.openai.prompt_tokens = 300_000
    const long = 290_000 * 2.5 + 10_000 * 0.25 + 100 * 11.25
    expect(await costOf('openai', 'gpt-5.4')).toBeCloseTo(long, 6)
  })

  it.each([
    ['gpt-4.1', 11_000 * 1 + 100 * 4],
    ['gpt-4o-mini', 11_000 * 0.075 + 100 * 0.3],
    ['o3-2025-04-16', 11_000 * 1 + 100 * 4],
    // A batch asks for o3 itself, not for the model of the alias
    ['o3', 11_000 * 1 + 100 * 4],
    ['o1', 11_000 * 7.5 + 100 * 30],
  ])(
    'has no price for the cache in a batch of %s, so the input price counts',
    async (model, cost) => {
      sent.openai = {
        prompt_tokens: 11_000,
        completion_tokens: 100,
        prompt_tokens_details: { cached_tokens: 10_000 },
      }
      expect(await costOf('openai', model)).toBeCloseTo(cost, 6)
    }
  )

  it('charges half for tokens written to the cache, which cost more than others', async () => {
    sent.openai = {
      prompt_tokens: 13_000,
      completion_tokens: 100,
      prompt_tokens_details: { cached_tokens: 10_000, cache_write_tokens: 2000 },
    }
    const full = 1000 * 8 + 10_000 * 0.4 + 2000 * 10 + 100 * 40
    expect(await costOf('openai', 'gpt-6.3-astra')).toBeCloseTo(full / 2, 6)
  })

  it('charges half of the higher price for a long prompt', async () => {
    sent.openai = { prompt_tokens: 300_000, completion_tokens: 100 }
    expect(await costOf('openai', 'gpt-6.3-astra')).toBeCloseTo(300_000 * 8 + 100 * 30, 6)
  })

  it('counts the full price at another address', async () => {
    configureOpenAI({ baseUrl: 'https://us.api.openai.com/v1' })
    expect(await costOf('openai', 'gpt-4o')).toBeCloseTo(1000 * 2.5 + 100 * 10, 6)
  })

  it('counts the full price of a model that it has to guess', async () => {
    const known = await costOf('openai', 'gpt-4o')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await costOf('openai', 'my-model')).toBeCloseTo(1000 * 1 + 100 * 3, 6)
    expect(known).toBeGreaterThan(0)
  })

  it('does not halve the price of a name that is that of a batch already', async () => {
    expect(await costOf('openai', 'gpt-4o:batch')).toBeCloseTo(1000 * 1.25 + 100 * 5, 6)
  })

  it('counts the full price with flex, whose requests are ordinary ones', async () => {
    await withBudget({}, async (tracker) => {
      await withContext({ provider: 'openai', model: 'gpt-4o', batchMode: 'flex' }, () =>
        createBatchMap(['x'], (x) => write`about ${x}`).resolve()
      )
      expect(tracker.getTotalCost() * 1e6).toBeCloseTo(1000 * 2.5 + 100 * 10, 6)
    })
  })
})

it('takes a custom price as it is', async () => {
  const price = { inputPricePerMillion: 2, outputPricePerMillion: 6 }
  const customPricing = { 'gpt-4o': price }
  expect(await costOf('openai', 'gpt-4o', { customPricing })).toBeCloseTo(1000 * 2 + 100 * 6, 6)
})

it('counts each budget with its own prices', async () => {
  const customPricing = { 'gpt-4o': { inputPricePerMillion: 2, outputPricePerMillion: 6 } }
  await withBudget({ customPricing }, async (outer) => {
    expect(await costOf('openai', 'gpt-4o')).toBeCloseTo(1000 * 1.25 + 100 * 5, 6)
    expect(outer.getTotalCost() * 1e6).toBeCloseTo(1000 * 2 + 100 * 6, 6)
  })
})

// Their adapters send one ordinary request for each item, so there is no discount
it.each([
  ['google', 'gemini-2.5-flash', 1000 * 0.3 + 100 * 2.5],
  ['bedrock', 'global.anthropic.claude-sonnet-4-5-20250929-v1:0', 1000 * 3 + 100 * 15],
  ['cloudflare', 'claude-sonnet-4-5', 1000 * 3 + 100 * 15],
  ['cloudflare', 'gpt-4o', 1000 * 2.5 + 100 * 10],
] as const)('counts the full price on %s for %s', async (provider, model, cost) => {
  expect(await costOf(provider, model)).toBeCloseTo(cost, 6)
})

it('counts cached tokens on Workers AI at their price', async () => {
  const prompt_tokens_details = { cached_tokens: 10_000 }
  sent.openai = { prompt_tokens: 11_000, completion_tokens: 100, prompt_tokens_details }
  const cost = 1000 * 1.4 + 10_000 * 0.26 + 100 * 4.4
  expect(await costOf('cloudflare', '@cf/zai-org/glm-5.3')).toBeCloseTo(cost, 6)
})

it('gives no discount to an adapter of your own, unless it has a price', async () => {
  const usage = { promptTokens: 1000, completionTokens: 100, totalTokens: 1100 }
  const submit = async () => ({
    job: { id: 'b' } as never,
    completion: Promise.resolve([
      { id: 'item_1', status: 'completed' as const, result: 'Hi', usage },
    ]),
  })
  registerBatchAdapter('openai', { ...memoryAdapter, submit })
  expect(await costOf('openai', 'gpt-4o')).toBeCloseTo(1000 * 2.5 + 100 * 10, 6)

  const pricing = () => ({ inputPricePerMillion: 1, outputPricePerMillion: 2 })
  registerBatchAdapter('openai', { ...memoryAdapter, submit, pricing })
  expect(await costOf('openai', 'gpt-4o')).toBeCloseTo(1000 * 1 + 100 * 2, 6)
})

it('asks an adapter of your own for the price before it sends anything', async () => {
  const submit = vi.fn()
  const pricing = () => {
    throw new Error('No price')
  }
  registerBatchAdapter('openai', { ...memoryAdapter, submit, pricing })
  await withBudget({}, async () => {
    const batch = createBatch({ provider: 'openai', model: 'gpt-4o' })
    batch.add('Hi')
    await expect(batch.submit()).rejects.toThrow('No price')
    expect(batch.isSubmitted).toBe(false)
  })
  expect(submit).not.toHaveBeenCalled()
})

it('keeps every price of an adapter of your own', async () => {
  const cached = {
    cachedInputTokens: 1000,
    cacheWriteInputTokens: 3000,
    cacheWrite1hInputTokens: 1000,
  }
  const usage = { promptTokens: 5000, completionTokens: 1000, totalTokens: 6000, ...cached }
  const submit = async () => ({
    job: { id: 'b' } as never,
    completion: Promise.resolve([
      { id: 'item_1', status: 'completed' as const, result: 'Hi', usage },
    ]),
  })
  const prices = {
    inputPricePerMillion: 1,
    cachedInputPricePerMillion: 3,
    cacheWriteInputPricePerMillion: 5,
    cacheWrite1hInputPricePerMillion: 9,
    outputPricePerMillion: 11,
  }
  const cost = 1000 * 1 + 1000 * 3 + 2000 * 5 + 1000 * 9 + 1000 * 11
  const long = {
    ...prices,
    inputPricePerMillion: 100,
    longPrompts: [{ aboveTokens: 10, ...prices }],
  }
  for (const price of [prices, long]) {
    registerBatchAdapter('openai', { ...memoryAdapter, submit, pricing: () => price })
    expect(await costOf('openai', 'gpt-4o')).toBeCloseTo(cost, 6)
  }
})
