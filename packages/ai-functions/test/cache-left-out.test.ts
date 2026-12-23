/**
 * Version 2 of `@ai-sdk/anthropic` and version 3 of `@ai-sdk/amazon-bedrock` leave the tokens of the cache out
 * of `inputTokens`. A model that a user makes with them, without ai-providers, says so in `providerMetadata`.
 */
import { generateText as generateWithSdk, wrapLanguageModel } from 'ai'
import { describe, expect, it } from 'vitest'
import {
  BudgetTracker,
  budgetMiddleware,
  cacheTokens,
  generateText,
  streamText,
  withBudget,
} from '../src/index.js'

const usage = { inputTokens: 1000, outputTokens: 100, totalTokens: 1100, cachedInputTokens: 10_000 }
const raw = {
  input_tokens: 1000,
  cache_read_input_tokens: 10_000,
  cache_creation_input_tokens: 3000,
  cache_creation: { ephemeral_5m_input_tokens: 1000, ephemeral_1h_input_tokens: 2000 },
  output_tokens: 100,
}
const ofAnthropic = { anthropic: { usage: raw, cacheCreationInputTokens: 3000 } }
const ofBedrock = { bedrock: { usage: { cacheWriteInputTokens: 3000 } } }

/** A model of AI SDK 5 */
const modelWith = (modelId: string, providerMetadata: object) =>
  ({
    specificationVersion: 'v2',
    provider: 'mine',
    modelId,
    supportedUrls: {},
    doGenerate: async () => ({
      content: [{ type: 'text', text: 'Hi' }],
      finishReason: 'stop',
      usage,
      warnings: [],
      providerMetadata,
    }),
    doStream: async () => ({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue({ type: 'stream-start', warnings: [] })
          controller.enqueue({ type: 'text-start', id: '1' })
          controller.enqueue({ type: 'text-delta', id: '1', delta: 'Hi' })
          controller.enqueue({ type: 'text-end', id: '1' })
          controller.enqueue({ type: 'finish', finishReason: 'stop', usage, providerMetadata })
          controller.close()
        },
      }),
    }),
  } as never)

// Dollars per million: 3 for input, 0.30 from the cache, 3.75 to it and 6 for an hour, 15 for output
const PARTS = 1000 * 3 + 10_000 * 0.3 + 100 * 15
describe.each([
  ['Anthropic', 'claude-sonnet-4-5', ofAnthropic, PARTS + 1000 * 3.75 + 2000 * 6],
  ['Bedrock', 'global.anthropic.claude-sonnet-4-5-20250929-v1:0', ofBedrock, PARTS + 3000 * 3.75],
])('the package for %s', (_, id, metadata, millionths) => {
  const model = modelWith(id, metadata)
  const cost = millionths / 1e6
  const expectCost = (tracker: BudgetTracker) => {
    expect(tracker.getTotalInputTokens()).toBe(14_000)
    expect(tracker.getTotalCost()).toBeCloseTo(cost, 9)
  }

  it('counts whole in withBudget(), also in a stream', async () => {
    await withBudget({}, async (tracker) => {
      await generateText({ model, prompt: 'Hi' })
      expectCost(tracker)
    })
    await withBudget({}, async (tracker) => {
      const { textStream } = await streamText({ model, prompt: 'Hi' })
      for await (const _ of textStream);
      expectCost(tracker)
    })
  })

  it('counts whole in budgetMiddleware() and from a step', async () => {
    const [ofMiddleware, ofStep] = [new BudgetTracker(), new BudgetTracker()]
    const middleware = budgetMiddleware({ tracker: ofMiddleware })
    await generateWithSdk({ model: wrapLanguageModel({ model, middleware }), prompt: 'Hi' })
    expectCost(ofMiddleware)
    const { steps } = await generateWithSdk({ model, prompt: 'Hi' })
    const { inputTokens = 0, outputTokens = 0 } = steps[0]!.usage
    ofStep.recordUsage({ inputTokens, outputTokens, model: id, ...cacheTokens(steps[0]!) })
    expectCost(ofStep)
  })
})

describe('cacheTokens()', () => {
  it('adds nothing to a count that has the cache already, but tells its parts', () => {
    const whole = { ...usage, inputTokens: 14_000 }
    expect(cacheTokens({ usage: whole, providerMetadata: ofAnthropic })).toEqual({
      cachedInputTokens: 10_000,
      cacheWriteInputTokens: 3000,
      cacheWrite1hInputTokens: 2000,
    })
    const inputTokenDetails = {
      noCacheTokens: 1000,
      cacheReadTokens: 10_000,
      cacheWriteTokens: 3000,
    }
    const parts = { cachedInputTokens: 10_000, cacheWriteInputTokens: 3000 }
    for (const providerMetadata of [
      { ...ofBedrock, 'ai-providers': { inputTokenDetails } },
      { ...ofAnthropic, 'ai-providers': { inputTokenDetails } },
    ]) {
      expect(cacheTokens({ usage: whole, providerMetadata })).toMatchObject(parts)
      expect(cacheTokens({ usage: whole, providerMetadata })).not.toHaveProperty('inputTokens')
    }
    expect(
      cacheTokens({ usage: { ...whole, inputTokenDetails }, providerMetadata: ofBedrock })
    ).toEqual(parts)
  })

  it('says nothing without a cache', () => {
    const plain = { inputTokens: 1000, outputTokens: 100 }
    const { input_tokens, output_tokens } = raw
    const anthropic = { usage: { input_tokens, output_tokens }, cacheCreationInputTokens: null }
    expect(cacheTokens({ usage: plain, providerMetadata: { anthropic } })).toEqual({})
    expect(cacheTokens({ usage: plain, providerMetadata: { bedrock: {} } })).toEqual({})
  })

  it('adds the tokens of a cache that are more than the whole prompt', () => {
    // Bedrock can leave out how many were written
    for (const providerMetadata of [undefined, { bedrock: {} }]) {
      expect(cacheTokens({ usage, providerMetadata })).toEqual({
        inputTokens: 11_000,
        cachedInputTokens: 10_000,
        cacheWriteInputTokens: 0,
      })
      const inside = { ...usage, cachedInputTokens: 900 }
      expect(cacheTokens({ usage: inside, providerMetadata })).toEqual({})
    }
  })

  it('takes the numbers of Anthropic if the package leaves out more', () => {
    // Version 2.0.54 in a stream
    const { cachedInputTokens: _, ...rest } = usage
    for (const given of [rest, { ...rest, inputTokens: 1 }, { ...usage, inputTokens: 1 }]) {
      expect(cacheTokens({ usage: given, providerMetadata: ofAnthropic })).toEqual({
        inputTokens: 14_000,
        cachedInputTokens: 10_000,
        cacheWriteInputTokens: 3000,
        cacheWrite1hInputTokens: 2000,
      })
    }
  })
})
