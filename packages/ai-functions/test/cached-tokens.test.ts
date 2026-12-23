/**
 * Tokens that a provider reads from its cache or writes to it, from its answer to the budget and to the
 * cost. Anthropic and Bedrock count them apart from `input_tokens`, OpenAI and Google inside.
 */
import { configureRegistry, model as modelOf } from 'ai-providers'
import { generateText as generateWithSdk, wrapLanguageModel } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BudgetTracker,
  budgetMiddleware,
  cacheTokens,
  generateText,
  streamText,
  withBudget,
  createBatch,
  registerBatchAdapter,
} from '../src/index.js'
import { anthropicAdapter, configureAnthropic } from '../src/batch/anthropic.js'
import { bedrockFlexAdapter, configureAWSBedrock } from '../src/batch/bedrock.js'
import { cloudflareAdapter, configureCloudflare } from '../src/batch/cloudflare.js'
import { configureGoogleGenAI, googleAdapter, googleFlexAdapter } from '../src/batch/google.js'
import { configureOpenAI, openaiAdapter, openaiFlexAdapter } from '../src/batch/openai.js'
import { unreadUsage } from '../src/unread-answer.js'

const fetchMock = vi.fn<typeof fetch>()
beforeEach(async () => {
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('AWS_BEARER_TOKEN_BEDROCK', 'test')
  await configureRegistry({ anthropicApiKey: 'test', openaiApiKey: 'test' })
})
afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const events = (all: Array<{ type: string }>) =>
  new Response(
    all.map((each) => `event: ${each.type}\ndata: ${JSON.stringify(each)}\n\n`).join(''),
    {
      headers: { 'content-type': 'text/event-stream' },
    }
  )

const claudeUsage = {
  input_tokens: 1000,
  cache_read_input_tokens: 100_000,
  cache_creation_input_tokens: 2000,
  output_tokens: 10,
}
const claude = (usage: unknown) => ({
  type: 'message',
  id: 'm',
  role: 'assistant',
  model: 'claude-sonnet-4-5',
  content: [{ type: 'text', text: 'Hi' }],
  stop_reason: 'end_turn',
  stop_sequence: null,
  usage,
})
const claudeStream = (usage: { output_tokens: number }) => [
  { type: 'message_start', message: { ...claude(usage), content: [], stop_reason: null } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hi' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage },
  { type: 'message_stop' },
]
const converse = {
  output: { message: { role: 'assistant', content: [{ text: 'Hi' }] } },
  stopReason: 'end_turn',
  usage: {
    inputTokens: 1000,
    outputTokens: 10,
    totalTokens: 103_010,
    cacheReadInputTokens: 100_000,
    cacheWriteInputTokens: 2000,
  },
}
const openai = {
  id: 'r',
  object: 'response',
  created_at: 1_766_448_000,
  model: 'gpt-5.4',
  output: [
    {
      type: 'message',
      role: 'assistant',
      id: 'msg',
      content: [{ type: 'output_text', text: 'Hi', annotations: [] }],
    },
  ],
  incomplete_details: null,
  usage: {
    input_tokens: 101_000,
    input_tokens_details: { cached_tokens: 100_000 },
    output_tokens: 10,
    output_tokens_details: { reasoning_tokens: 0 },
    total_tokens: 101_010,
  },
}

// Dollars per million: 3 for input, 0.30 from the cache, 3.75 to the cache, 15 for output
const SONNET = (1000 * 3 + 100_000 * 0.3 + 2000 * 3.75 + 10 * 15) / 1e6

describe.each([
  ['anthropic:claude-sonnet-4-5', () => Response.json(claude(claudeUsage)), 103_000, SONNET],
  [
    'bedrock:global.anthropic.claude-sonnet-4-5-20250929-v1:0',
    () => Response.json(converse),
    103_000,
    SONNET,
  ],
  [
    'openai:gpt-5.4',
    () => Response.json(openai),
    101_000,
    (1000 * 2.5 + 100_000 * 0.25 + 10 * 15) / 1e6,
  ],
])('the cost of %s', (name, answer, input, cost) => {
  beforeEach(() => void fetchMock.mockImplementation(async () => answer()))

  it('is right in withBudget()', async () => {
    await withBudget({}, async (tracker) => {
      const { usage } = await generateText({ model: name, prompt: 'Hi' })
      expect(usage.inputTokens).toBe(input)
      expect(tracker.getTotalInputTokens()).toBe(input)
      expect(tracker.getTotalCost()).toBeCloseTo(cost, 9)
    })
  })

  it('is right in budgetMiddleware()', async () => {
    const tracker = new BudgetTracker()
    const model = wrapLanguageModel({
      model: (await modelOf(name)) as never,
      middleware: budgetMiddleware({ tracker }),
    })
    await generateWithSdk({ model, prompt: 'Hi' })
    expect(tracker.getTotalInputTokens()).toBe(input)
    expect(tracker.getTotalCost()).toBeCloseTo(cost, 9)
  })

  it('can be recorded from a step', async () => {
    const tracker = new BudgetTracker()
    const { steps } = await generateText({ model: name, prompt: 'Hi' })
    for (const step of steps) {
      const { inputTokens = 0, outputTokens = 0 } = step.usage
      tracker.recordUsage({ inputTokens, outputTokens, model: name, ...cacheTokens(step) })
    }
    expect(tracker.getTotalCost()).toBeCloseTo(cost, 9)
  })
})

it('counts a stream of Anthropic', async () => {
  fetchMock.mockImplementation(async () => events(claudeStream(claudeUsage)))
  const own = new BudgetTracker()
  await withBudget({}, async (tracker) => {
    const model = wrapLanguageModel({
      model: (await modelOf('anthropic:claude-sonnet-4-5')) as never,
      middleware: budgetMiddleware({ tracker: own }),
    })
    const { textStream } = await streamText({ model, prompt: 'Hi' })
    for await (const _ of textStream);
    expect(tracker.getTotalCost()).toBeCloseTo(SONNET, 9)
    expect(own.getTotalCost()).toBeCloseTo(SONNET, 9)
  })
  const { usage } = await streamText({ model: 'anthropic:claude-sonnet-4-5', prompt: 'Hi' })
  expect((await usage).inputTokens).toBe(103_000)
})

it('counts the cache of an answer that the package cannot read', async () => {
  const { content: _, ...unreadable } = claude(claudeUsage)
  fetchMock.mockImplementation(async () => Response.json(unreadable))
  await withBudget({}, async (tracker) => {
    await generateText({ model: 'anthropic:claude-sonnet-4-5', prompt: 'Hi' }).catch(() => {})
    expect(tracker.getTotalInputTokens()).toBe(103_000)
    expect(tracker.getTotalCost()).toBeCloseTo(SONNET, 9)
  })
})

it('gives the parts of the cache with an error about an answer that the package cannot read', async () => {
  const refusal = {
    type: 'message',
    id: 'i',
    role: 'assistant',
    content: [{ type: 'refusal', refusal: 'No' }],
  }
  fetchMock.mockImplementation(async () => Response.json({ ...openai, output: [refusal] }))
  const cost = (1000 * 2.5 + 100_000 * 0.25 + 10 * 15) / 1e6
  const own = new BudgetTracker()
  await withBudget({}, async (tracker) => {
    const model = wrapLanguageModel({
      model: (await modelOf('openai:gpt-5.4')) as never,
      middleware: budgetMiddleware({ tracker: own }),
    })
    const error = await generateText({ model, prompt: 'Hi' }).catch((reason) => reason)
    expect(error).toMatchObject({ name: 'BlockedAnswerError', usage: { inputTokens: 101_000 } })
    expect(cacheTokens(error)).toEqual({ cachedInputTokens: 100_000, cacheWriteInputTokens: 0 })
    expect(tracker.getTotalCost()).toBeCloseTo(cost, 9)
    expect(own.getTotalCost()).toBeCloseTo(cost, 9)
  })
})

describe('a batch', () => {
  const item = { id: '1', prompt: 'Hi', status: 'pending' as const }
  const usage = {
    promptTokens: 103_000,
    completionTokens: 10,
    totalTokens: 103_010,
    cachedInputTokens: 100_000,
    cacheWriteInputTokens: 2000,
  }
  beforeEach(() => {
    configureAnthropic({ apiKey: 'test' })
    configureCloudflare({ accountId: 'a', gatewayId: 'g', apiToken: 'test' })
    const keys = { accessKeyId: 'test', secretAccessKey: 'test' }
    configureAWSBedrock({ region: 'us-east-1', s3Bucket: 'b', ...keys })
    registerBatchAdapter('anthropic', anthropicAdapter)
    registerBatchAdapter('cloudflare', cloudflareAdapter)
  })

  it.each([
    ['Claude', claude(claudeUsage)],
    ['Converse', converse],
  ])('on Bedrock has the whole prompt of %s and the parts of the cache', async (_, body) => {
    fetchMock.mockImplementation(async () => Response.json(body))
    const model =
      body === converse ? 'amazon.nova-lite-v1:0' : 'anthropic.claude-sonnet-4-5-20250929-v1:0'
    const [result] = await bedrockFlexAdapter.submitFlex([item], { model })
    expect(result!.usage).toEqual(usage)
  })

  describe('with the cache inside the count of the prompt', () => {
    const inside = {
      promptTokens: 101_000,
      completionTokens: 10,
      totalTokens: 101_010,
      cachedInputTokens: 100_000,
      cacheWriteInputTokens: 0,
    }
    const reply = {
      choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }],
      usage: {
        prompt_tokens: 101_000,
        completion_tokens: 10,
        total_tokens: 101_010,
        prompt_tokens_details: { cached_tokens: 100_000 },
      },
    }
    const gemini = {
      candidates: [{ content: { parts: [{ text: 'Hi' }], role: 'model' }, finishReason: 'STOP' }],
      usageMetadata: {
        promptTokenCount: 101_000,
        candidatesTokenCount: 4,
        thoughtsTokenCount: 6,
        cachedContentTokenCount: 100_000,
        totalTokenCount: 101_010,
      },
    }
    const status = { id: 'b', status: 'completed', output_file_id: 'f', request_counts: {} }
    const line = { custom_id: 'item_1', response: { status_code: 200, body: reply }, error: null }
    // Dollars per million, half in a batch: 2.50, 0.25 from the cache and 15, and for Gemini 0.30, 0.03 and 2.50
    const cases = [
      ['openai', 'gpt-5.4', (1000 * 2.5 + 100_000 * 0.25 + 10 * 15) / 1e6 / 2],
      ['google', 'gemini-2.5-flash', (1000 * 0.3 + 100_000 * 0.03 + 10 * 2.5) / 1e6],
    ] as const
    beforeEach(() => {
      configureOpenAI({ apiKey: 'test' })
      configureGoogleGenAI({ apiKey: 'test' })
      registerBatchAdapter('openai', openaiAdapter)
      registerBatchAdapter('google', googleAdapter)
      fetchMock.mockImplementation(async (url) => {
        const to = String(url)
        if (to.includes('google')) return Response.json(gemini)
        if (to.includes('/chat/completions')) return Response.json(reply)
        return Response.json(to.endsWith('/content') ? line : status)
      })
    })

    it.each(cases)('costs the right amount on %s', async (provider, model, cost) => {
      await withBudget({}, async (tracker) => {
        const requests = createBatch({ provider, model })
        requests.add('Hi')
        const [result] = await (await requests.submit()).completion
        expect(result!.usage).toEqual(inside)
        expect(tracker.getTotalCost()).toBeCloseTo(cost, 9)
      })
    })

    it.each(cases)('has the parts of the cache with flex on %s', async (provider, model) => {
      const adapter = provider === 'openai' ? openaiFlexAdapter : googleFlexAdapter
      const [result] = await adapter.submitFlex([item], { model })
      expect(result!.usage).toEqual(inside)
    })
  })

  // LiteLLM sends this for Claude: `prompt_tokens` is the whole prompt, unlike `input_tokens`
  describe.each([
    [
      'both fields of the cache',
      { cache_read_input_tokens: 100_000, cache_creation_input_tokens: 2000 },
    ],
    ['only the field for writing', { cache_creation_input_tokens: 2000 }],
    [
      'the count of Anthropic too',
      { input_tokens: 1000, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 2000 },
    ],
  ])('with prompt_tokens and %s', (_, cache) => {
    const read = 'cache_read_input_tokens' in cache ? 100_000 : 0
    const parts = { cachedInputTokens: read, cacheWriteInputTokens: 2000 }
    const cost = ((101_000 - read) * 3 + read * 0.3 + 2000 * 3.75 + 10 * 15) / 1e6
    const body = {
      choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 103_000, completion_tokens: 10, total_tokens: 103_010, ...cache },
    }

    it('counts the cache once in a batch', async () => {
      const line = { custom_id: 'item_1', response: { status_code: 200, body }, error: null }
      const status = { id: 'b', status: 'completed', output_file_id: 'f', request_counts: {} }
      configureOpenAI({ apiKey: 'test' })
      registerBatchAdapter('openai', openaiAdapter)
      fetchMock.mockImplementation(async (url) =>
        Response.json(String(url).endsWith('/content') ? line : status)
      )
      await withBudget({}, async (tracker) => {
        const requests = createBatch({ provider: 'openai', model: 'claude-sonnet-4-5' })
        requests.add('Hi')
        const [result] = await (await requests.submit()).completion
        expect(result!.usage).toEqual({ ...usage, ...parts })
        expect(tracker.getTotalCost()).toBeCloseTo(cost, 9)
      })
    })

    it('counts the cache once with flex', async () => {
      configureOpenAI({ apiKey: 'test' })
      fetchMock.mockImplementation(async () => Response.json(body))
      const [result] = await openaiFlexAdapter.submitFlex([item], { model: 'claude-sonnet-4-5' })
      expect(result!.usage).toEqual({ ...usage, ...parts })
    })

    it('counts the cache once in an answer that the package cannot read', () => {
      const error = { name: 'AI_APICallError', statusCode: 200, responseBody: JSON.stringify(body) }
      expect(unreadUsage(error)).toEqual({ inputTokens: 103_000, outputTokens: 10, ...parts })
    })
  })

  it.each([
    ['anthropic', 'half of a call', SONNET / 2],
    ['cloudflare', 'as much as a call', SONNET],
  ] as const)('on %s costs %s', async (provider, _, cost) => {
    const batch = {
      id: 'b',
      type: 'message_batch',
      processing_status: 'ended',
      request_counts: {},
    }
    const line = {
      custom_id: 'item_1',
      result: { type: 'succeeded', message: claude(claudeUsage) },
    }
    fetchMock.mockImplementation(async (url) =>
      Response.json(
        provider === 'cloudflare'
          ? claude(claudeUsage)
          : /results/.test(String(url))
          ? line
          : { ...batch, results_url: 'https://api.anthropic.com/results' }
      )
    )
    await withBudget({}, async (tracker) => {
      const requests = createBatch({ provider, model: 'claude-sonnet-4-5' })
      requests.add('Hi')
      const [result] = await (await requests.submit()).completion
      expect(result!.usage).toEqual(usage)
      expect(tracker.getTotalInputTokens()).toBe(103_000)
      expect(tracker.getTotalCost()).toBeCloseTo(cost, 9)
    })
  })
})

it.each(['prompt_tokens', 'promptTokenCount'])('takes no 0 in %s for a free prompt', (name) => {
  const read = (sent: object) =>
    unreadUsage({
      name: 'AI_APICallError',
      statusCode: 200,
      responseBody: JSON.stringify({ usage: { [name]: 0, output_tokens: 10, ...sent } }),
    })
  expect(read({ input_tokens: 1000 })).toEqual({ inputTokens: 1000, outputTokens: 10 })
  expect(read(claudeUsage)).toEqual({
    inputTokens: 103_000,
    cachedInputTokens: 100_000,
    cacheWriteInputTokens: 2000,
    outputTokens: 10,
  })
  expect(read({})).toEqual({ inputTokens: 0, outputTokens: 10 })
})

it('charges the highest price for the rest of a batch that has counted in part', async () => {
  fetchMock.mockImplementation(async () => Response.json(claude(claudeUsage)))
  const model = 'anthropic:claude-sonnet-4-5'
  // The call inside can be the one with the cache
  const submit = async () => {
    await generateText({ model, prompt: 'Hi' })
    const usage = { promptTokens: 104_000, completionTokens: 10, totalTokens: 104_010 }
    const cache = { cachedInputTokens: 100_000, cacheWriteInputTokens: 2000 }
    const result = { id: 'item_1', status: 'completed' as const, result: 'Hi' }
    const completion = Promise.resolve([{ ...result, usage: { ...usage, ...cache } }])
    return { job: { id: 'b' } as never, completion }
  }
  registerBatchAdapter('openai', { ...cloudflareAdapter, submit })
  await withBudget({}, async (tracker) => {
    const batch = createBatch({ provider: 'openai', model })
    batch.add('Hi')
    await (
      await batch.submit()
    ).completion
    expect(tracker.getTotalInputTokens()).toBe(104_000)
    expect(tracker.getTotalCost()).toBeCloseTo(SONNET + (1000 * 3.75) / 1e6, 9)
  })
})

it('takes the price for long prompts by the whole prompt', async () => {
  fetchMock.mockImplementation(async () =>
    Response.json(claude({ ...claudeUsage, cache_creation_input_tokens: 0 }))
  )
  await withBudget({}, async (tracker) => {
    // Above 100,000 tokens: 0.50, 0.05 from the cache, 2.50
    await generateText({ model: 'anthropic:claude-haiku-5-5', prompt: 'Hi' })
    expect(tracker.getTotalCost()).toBeCloseTo((1000 * 0.5 + 100_000 * 0.05 + 10 * 2.5) / 1e6, 9)
  })
})

describe('cacheTokens', () => {
  it('knows the usage of AI SDK 6 and of a model', () => {
    const inputTokenDetails = { noCacheTokens: 1, cacheReadTokens: 2, cacheWriteTokens: 3 }
    const found = { cachedInputTokens: 2, cacheWriteInputTokens: 3 }
    expect(cacheTokens({ usage: { inputTokens: 6, inputTokenDetails } })).toEqual(found)
    const inputTokens = { total: 6, noCache: 1, cacheRead: 2, cacheWrite: 3 }
    expect(cacheTokens({ usage: { inputTokens } })).toEqual(found)
  })

  it('says nothing if the other tokens can be missing in inputTokens', () => {
    const inputTokenDetails = { cacheReadTokens: 100_000 }
    expect(cacheTokens({ usage: { inputTokens: 1000, inputTokenDetails } })).toEqual({})
    expect(cacheTokens({ usage: { inputTokens: 1000, cachedInputTokens: 100_000 } })).toEqual({})
    expect(cacheTokens({ usage: undefined })).toEqual({})
  })
})
