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
} from '../src/index.js'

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
