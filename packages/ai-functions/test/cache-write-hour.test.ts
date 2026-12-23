/**
 * Anthropic charges twice the price of the input for tokens that it keeps in its cache for an hour, and 1.25
 * times that price for 5 minutes. https://platform.claude.com/docs/en/build-with-claude/prompt-caching#pricing
 */
import { configureRegistry } from 'ai-providers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BudgetTracker, cacheTokens, generateText, streamText, withBudget } from '../src/index.js'
import { requestErrorOf } from '../src/output-limit.js'
import { unreadUsage } from '../src/unread-answer.js'

const usage = {
  input_tokens: 1000,
  cache_read_input_tokens: 10_000,
  cache_creation_input_tokens: 3000,
  cache_creation: { ephemeral_5m_input_tokens: 1000, ephemeral_1h_input_tokens: 2000 },
  output_tokens: 100,
}
const message = {
  type: 'message',
  id: 'm',
  role: 'assistant',
  model: 'claude-sonnet-4-5',
  content: [{ type: 'text', text: 'Hi' }],
  stop_reason: 'end_turn',
  stop_sequence: null,
  usage,
}
const events = [
  { type: 'message_start', message: { ...message, content: [], stop_reason: null } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hi' } },
  { type: 'content_block_stop', index: 0 },
  {
    type: 'message_delta',
    delta: { stop_reason: 'end_turn', stop_sequence: null },
    usage: { output_tokens: 100 },
  },
  { type: 'message_stop' },
]
// Dollars per million: 3 for input, 0.30 from the cache, 3.75 and 6 to it, 15 for output
const COST = (1000 * 3 + 10_000 * 0.3 + 1000 * 3.75 + 2000 * 6 + 100 * 15) / 1e6
const model = 'anthropic:claude-sonnet-4-5'

const fetchMock = vi.fn<typeof fetch>()
beforeEach(async () => {
  vi.stubGlobal('fetch', fetchMock)
  await configureRegistry({ anthropicApiKey: 'test' })
  fetchMock.mockImplementation(async () => Response.json(message))
})
afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

describe('the price of an hour', () => {
  it('counts in withBudget() and in a step', async () => {
    const own = new BudgetTracker()
    await withBudget({}, async (tracker) => {
      const { steps } = await generateText({ model, prompt: 'Hi' })
      expect(tracker.getTotalCost()).toBeCloseTo(COST, 9)
      const { inputTokens = 0, outputTokens = 0 } = steps[0]!.usage
      own.recordRequest({
        requestId: 'r',
        startTime: 0,
        endTime: 1,
        inputTokens,
        outputTokens,
        model,
        ...cacheTokens(steps[0]!),
      })
    })
    expect(own.getTotalCost()).toBeCloseTo(COST, 9)
  })

  it('counts in a stream', async () => {
    const body = events.map((each) => `event: ${each.type}\ndata: ${JSON.stringify(each)}\n\n`)
    const headers = { 'content-type': 'text/event-stream' }
    fetchMock.mockImplementation(async () => new Response(body.join(''), { headers }))
    await withBudget({}, async (tracker) => {
      const { textStream } = await streamText({ model, prompt: 'Hi' })
      for await (const _ of textStream);
      expect(tracker.getTotalCost()).toBeCloseTo(COST, 9)
    })
  })

  it('counts in an answer that the package cannot read', async () => {
    const { content: _, ...unreadable } = message
    fetchMock.mockImplementation(async () => Response.json(unreadable))
    await withBudget({}, async (tracker) => {
      await generateText({ model, prompt: 'Hi' }).catch(() => {})
      expect(tracker.getTotalCost()).toBeCloseTo(COST, 9)
    })
  })

  it('is in the error about a refusal', () => {
    const responseBody = JSON.stringify({ ...message, content: [], stop_reason: 'refusal' })
    const error = { name: 'AI_APICallError', statusCode: 200, responseBody }
    const { cacheWrite1hInputTokens } = unreadUsage(error)!
    expect(cacheWrite1hInputTokens).toBe(2000)
    expect(cacheTokens(requestErrorOf(error) as object)).toEqual({
      cachedInputTokens: 10_000,
      cacheWriteInputTokens: 3000,
      cacheWrite1hInputTokens: 2000,
    })
  })
})

describe('recordUsage()', () => {
  const used = { inputTokens: 3000, outputTokens: 0, model: 'm' }
  const costWith = (price: object, given: object) => {
    const pricing = { inputPricePerMillion: 4, outputPricePerMillion: 8, ...price }
    const tracker = new BudgetTracker({ customPricing: { m: pricing } })
    tracker.recordUsage({ ...used, ...given })
    return tracker.getTotalCost() * 1e6
  }

  it('takes a price of your own, else twice that of the input', () => {
    const given = { cacheWriteInputTokens: 3000, cacheWrite1hInputTokens: 1000 }
    const cacheWriteInputPricePerMillion = 5
    expect(costWith({ cacheWriteInputPricePerMillion }, given)).toBeCloseTo(2000 * 5 + 1000 * 8, 6)
    expect(costWith({}, given)).toBeCloseTo(2000 * 4 + 1000 * 8, 6)
    const cacheWrite1hInputPricePerMillion = 7
    expect(costWith({ cacheWrite1hInputPricePerMillion }, given)).toBeCloseTo(15_000, 6)
  })

  it('counts them also if they are missing in the sum, and never more than the prompt', () => {
    expect(costWith({}, { cacheWrite1hInputTokens: 1000 })).toBeCloseTo(2000 * 4 + 1000 * 8, 6)
    expect(costWith({}, { cacheWrite1hInputTokens: 9000 })).toBeCloseTo(3000 * 8, 6)
  })
})
