/** Answers whose token counts are missing or have other names must not stop a budget from counting */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bedrockFlexAdapter, configureAWSBedrock } from '../src/batch/bedrock.js'
import { cloudflareAdapter, configureCloudflare } from '../src/batch/cloudflare.js'
import { configureOpenAI, openaiAdapter, openaiFlexAdapter } from '../src/batch/openai.js'
import { configureGoogleGenAI, googleAdapter, googleFlexAdapter } from '../src/batch/google.js'
import { BatchMapPromise } from '../src/batch-map.js'
import {
  AgenticLoop,
  BudgetExceededError,
  BudgetTracker,
  configure,
  createBatch,
  generateText,
  registerBatchAdapter,
  registerFlexAdapter,
  resetContext,
  withBudget,
  type BatchProvider,
  type BatchResult,
} from '../src/index.js'

const fetch = vi.fn<typeof globalThis.fetch>()
const text = 'x'.repeat(400) // About 100 tokens

beforeEach(() => {
  fetch.mockReset()
  vi.stubGlobal('fetch', fetch)
  configureGoogleGenAI({ apiKey: 'test' })
  configureCloudflare({ accountId: 'a', gatewayId: 'g', apiToken: 'test' })
  registerBatchAdapter('cloudflare', cloudflareAdapter)
  registerBatchAdapter('google', googleAdapter)
  registerFlexAdapter('google', googleFlexAdapter)
  resetContext()
})
afterEach(() => vi.unstubAllGlobals())

const answer = (body: unknown) =>
  fetch.mockImplementation(async () => new Response(JSON.stringify(body), { status: 200 }))

async function sendBatch(provider: BatchProvider, model: string, ...prompts: string[]) {
  const batch = createBatch({ provider, model })
  for (const prompt of prompts) batch.add(prompt)
  return (await batch.submit()).completion
}

/** The tokens in the budget after a batch with one item */
const countsOf = (provider: BatchProvider, model: string) =>
  withBudget({}, async (tracker) => {
    const [result] = await sendBatch(provider, model, 'Hi')
    expect(result).toMatchObject({ status: 'completed', result: text })
    return [tracker.getTotalInputTokens(), tracker.getTotalOutputTokens()]
  })

const gemini = (usageMetadata?: unknown) => ({
  candidates: [{ content: { parts: [{ text }], role: 'model' }, finishReason: 'STOP' }],
  usageMetadata,
})
const claude = (usage?: unknown) => ({
  content: [{ type: 'text', text }],
  stop_reason: 'end_turn',
  usage,
})

describe('a batch on Cloudflare', () => {
  it('reads the counts of Claude, and the limit stops the next batch', async () => {
    answer(claude({ input_tokens: 10, output_tokens: 50 }))
    const model = 'anthropic/claude-sonnet-4-5'
    expect(await countsOf('cloudflare', model)).toEqual([10, 50])
    const run = async () => {
      const [result] = await sendBatch('cloudflare', model, 'Hi')
      expect(result!.usage).toEqual({ promptTokens: 10, completionTokens: 50, totalTokens: 60 })
      await sendBatch('cloudflare', model, 'Hi')
    }
    await expect(withBudget({ maxTokens: 50 }, run)).rejects.toThrow(BudgetExceededError)
  })

  it('still reads the counts of OpenAI', async () => {
    const usage = { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 }
    answer({ choices: [{ message: { content: text }, finish_reason: 'stop' }], usage })
    expect(await countsOf('cloudflare', 'gpt-4o')).toEqual([3, 4])
  })

  it.each([[undefined], [{}], [{ tokens: 5 }]])(
    'estimates an answer with the usage %j',
    async (usage) => {
      answer(claude(usage))
      expect(await countsOf('cloudflare', 'claude-sonnet-4-5')).toEqual([1, 100])
    }
  )

  it('counts nothing for a request that failed', async () => {
    fetch.mockImplementation(async () => new Response('no', { status: 500 }))
    const tracker = await withBudget({}, async (own) => {
      await sendBatch('cloudflare', 'gpt-4o', 'Hi')
      return own
    })
    expect(tracker.getTotalTokens()).toBe(0)
  })
})

describe('Gemini', () => {
  const counts = {
    promptTokenCount: 10,
    candidatesTokenCount: 20,
    thoughtsTokenCount: 30,
    totalTokenCount: 60,
  }

  it('counts its thinking as output, in a batch and with flex', async () => {
    answer(gemini(counts))
    expect(await countsOf('google', 'gemini-2.5-flash')).toEqual([10, 50])
    const item = { id: '1', prompt: 'Hi', status: 'pending' as const }
    const [result] = await googleFlexAdapter.submitFlex([item], { model: 'gemini-2.5-flash' })
    expect(result!.usage).toEqual({ promptTokens: 10, completionTokens: 50, totalTokens: 60 })
  })

  it('counts what it reports when a number is missing', async () => {
    answer(gemini({ promptTokenCount: 10, totalTokenCount: 10 }))
    expect(await countsOf('google', 'gemini-2.5-flash')).toEqual([10, 0])
    answer(gemini({ promptTokenCount: 10, thoughtsTokenCount: 30, totalTokenCount: 40 }))
    expect(await countsOf('google', 'gemini-2.5-flash')).toEqual([10, 30])
  })

  it('estimates an answer without usage, also for map() with flex', async () => {
    answer(gemini())
    expect(await countsOf('google', 'gemini-2.5-flash')).toEqual([1, 100])
    configure({ provider: 'google', model: 'gemini-2.5-flash', batchMode: 'flex' })
    const total = await withBudget({}, async (tracker) => {
      const operation = { id: 'a', prompt: 'Hi', itemPlaceholder: '%', type: 'text' as const }
      await new BatchMapPromise(['a', 'b'], [[operation], [operation]] as never)
      return tracker.getTotalTokens()
    })
    expect(total).toBe(202)
  })
})

it('estimates an answer of OpenAI without usage, in a batch and with flex', async () => {
  configureOpenAI({ apiKey: 'test' })
  const reply = { choices: [{ message: { content: text }, finish_reason: 'stop' }] }
  const send = async (prompt: string) => {
    const item = { id: '1', prompt, status: 'pending' as const }
    return openaiFlexAdapter.submitFlex([item], { model: 'gpt-4o' })
  }
  registerFlexAdapter('openai', openaiFlexAdapter)
  answer(reply)
  const [result] = await send('Hi')
  expect(result).toMatchObject({ status: 'completed', result: text })
  expect(result).not.toHaveProperty('usage')
  configure({ provider: 'openai', model: 'gpt-4o', batchMode: 'flex' })
  const operation = { id: 'a', prompt: 'Hi', itemPlaceholder: '%', type: 'text' as const }
  await withBudget({}, async (tracker) => {
    await new BatchMapPromise(['a', 'b'], [[operation], [operation]] as never)
    expect([tracker.getTotalInputTokens(), tracker.getTotalOutputTokens()]).toEqual([2, 200])
  })

  // What the API answers to the upload, the start, the status and the download
  const status = { id: 'b', status: 'completed', output_file_id: 'f', request_counts: {} }
  const line = { custom_id: 'item_1', response: { status_code: 200, body: reply }, error: null }
  fetch.mockImplementation(
    async (url) =>
      new Response(JSON.stringify(String(url).endsWith('/content') ? line : status), {
        status: 200,
      })
  )
  registerBatchAdapter('openai', openaiAdapter)
  await withBudget({}, async (tracker) => {
    await sendBatch('openai', 'gpt-4o', 'Hi')
    expect([tracker.getTotalInputTokens(), tracker.getTotalOutputTokens()]).toEqual([1, 100])
  })
})

it('a map whose answers are all there sends nothing, so an empty budget does not stop it', async () => {
  configure({ provider: 'google', model: 'gemini-2.5-flash', batchMode: 'flex' })
  await withBudget({ maxTokens: 1 }, async (tracker) => {
    tracker.addCall({ inputTokens: 5, outputTokens: 5 })
    const maps = new BatchMapPromise([1, 2], [[], []] as never, {}, ['a', 'b'])
    expect(await maps).toEqual(['a', 'b'])
  })
})

it('a provider of your own can give counts that are no numbers', async () => {
  const results: BatchResult[] = [
    { id: 'item_1', status: 'completed', result: 'a', usage: { promptTokens: 7 } as never },
    {
      id: 'item_2',
      status: 'completed',
      result: 'b',
      usage: { promptTokens: 10, completionTokens: -5, totalTokens: 5 },
    },
  ]
  const submit = async () => ({ job: { id: 'b' } as never, completion: Promise.resolve(results) })
  registerBatchAdapter('openai', { ...cloudflareAdapter, submit })
  await withBudget({}, async (tracker) => {
    await sendBatch('openai', 'gpt-4o', 'One', 'Two')
    expect(tracker.getTotalTokens()).toBe(17)
  })
})

/** A model that says that it used this */
const answering = (usage: { inputTokens: number; outputTokens: number }) =>
  ({
    specificationVersion: 'v3',
    provider: 'test',
    modelId: 'gpt-4o',
    supportedUrls: {},
    doGenerate: async () => ({
      content: [{ type: 'text', text: 'Yes' }],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: {
        inputTokens: { total: usage.inputTokens },
        outputTokens: { total: usage.outputTokens },
      },
      warnings: [],
    }),
  } as never)

it.each([
  [1, 5, 2, 200],
  [50, 500, 50, 500],
])('a batch adds the rest of the estimate to calls inside that used %i + %i', async (...counts) => {
  const [inputTokens, outputTokens, input, output] = counts
  const submit = async () => {
    await generateText({ model: answering({ inputTokens, outputTokens }), prompt: 'Hi' })
    const results = ['item_1', 'item_2'].map(
      (id): BatchResult => ({ id, status: 'completed', result: text })
    )
    return { job: { id: 'b' } as never, completion: Promise.resolve(results) }
  }
  registerBatchAdapter('openai', { ...cloudflareAdapter, submit })
  await withBudget({}, async (tracker) => {
    await sendBatch('openai', 'gpt-4o', 'Hi', 'Hi')
    expect([tracker.getTotalInputTokens(), tracker.getTotalOutputTokens()]).toEqual([input, output])
  })
})

it('Bedrock with an empty usage of Claude has no usage, not a NaN', async () => {
  configureAWSBedrock({
    region: 'us-east-1',
    s3Bucket: 'b',
    accessKeyId: 'test',
    secretAccessKey: 'test',
  })
  const item = { id: '1', prompt: 'Hi', status: 'pending' as const }
  const send = async (usage: unknown) => {
    answer(claude(usage))
    const [result] = await bedrockFlexAdapter.submitFlex([item], { model: 'anthropic.claude' })
    expect(result).toMatchObject({ status: 'completed', result: text })
    return result!.usage
  }
  expect(await send({})).toBeUndefined()
  answer({ output: { message: { content: [{ text }] } }, stopReason: 'end_turn', usage: {} })
  const [nova] = await bedrockFlexAdapter.submitFlex([item], { model: 'amazon.nova-lite-v1:0' })
  expect(nova).toMatchObject({ status: 'completed', result: text })
  expect(nova!.usage).toBeUndefined()
  expect(await send({ output_tokens: 3 })).toEqual({
    promptTokens: 0,
    completionTokens: 3,
    totalTokens: 3,
  })
})

describe('AgenticLoop', () => {
  const run = (usage: unknown) =>
    withBudget({}, async (tracker) => {
      const generate = async () => ({ text, finishReason: 'stop' as const, usage } as never)
      await new AgenticLoop({ tools: [], maxSteps: 2 } as never).run({
        model: { generate },
        prompt: 'Hi',
      })
      return [tracker.getTotalInputTokens(), tracker.getTotalOutputTokens()]
    })

  it('counts a number that is there', async () => {
    expect(await run({ promptTokens: 12 })).toEqual([12, 0])
    expect(await run({ promptTokens: NaN, completionTokens: 5 })).toEqual([0, 5])
  })

  it.each([
    [10, 5, 100],
    [10_000, 500, 500],
  ])(
    'adds the rest of the estimate to a call inside that used %i + %i',
    async (input, output, sum) => {
      await withBudget({}, async (tracker) => {
        const helper = answering({ inputTokens: input, outputTokens: output })
        const generate = async () => {
          await generateText({ model: helper, prompt: 'Is this allowed?' })
          return { text, finishReason: 'stop' as const } as never
        }
        const prompt = 'x'.repeat(4000)
        await new AgenticLoop({ tools: [], maxSteps: 2 } as never).run({
          model: { generate },
          prompt,
        })
        expect(tracker.getTotalOutputTokens()).toBe(sum)
        if (input === 10) expect(tracker.getTotalInputTokens()).toBeGreaterThan(1000)
        else expect(tracker.getTotalInputTokens()).toBe(input)
      })
    }
  )

  it('estimates an answer without usage', async () => {
    for (const usage of [undefined, {}]) {
      const [input, output] = await run(usage)
      expect(input).toBeGreaterThan(0)
      expect(output).toBe(100)
    }
  })
})

describe('BudgetTracker takes no amount that is not a number or negative', () => {
  const bad = [NaN, Infinity, -1, undefined, null] as number[]

  it('in recordUsage() and recordRequest()', () => {
    const tracker = new BudgetTracker({ maxTokens: 50 })
    for (const each of bad) {
      tracker.recordUsage({ inputTokens: each, outputTokens: 1, reportedCost: each })
      tracker.recordRequest({
        requestId: 'r',
        model: 'gpt-4o',
        startTime: 0,
        endTime: 1,
        inputTokens: 1,
        outputTokens: each,
      })
    }
    expect(tracker.getTotalTokens()).toBe(10)
    expect(tracker.getTotalCost()).toBeCloseTo(5 * 3e-6 + 5 * 2.5e-6, 12)
    expect(() => tracker.recordUsage({ inputTokens: 41, outputTokens: 0 })).toThrow(
      BudgetExceededError
    )
  })

  it('in customPricing, whose place the known price takes', () => {
    for (const each of bad) {
      const price = { inputPricePerMillion: each, outputPricePerMillion: 1 }
      const tracker = new BudgetTracker({ customPricing: { 'gpt-4o': price } })
      tracker.recordUsage({ inputTokens: 1_000_000, outputTokens: 0, model: 'gpt-4o' })
      expect(tracker.getTotalCost()).toBe(2.5)
    }
  })

  it('in import()', () => {
    const tracker = new BudgetTracker({ maxTokens: 50 })
    const usage = { inputTokens: NaN, outputTokens: 5, cost: NaN }
    tracker.import({
      totalInputTokens: NaN,
      totalOutputTokens: 5,
      totalCost: NaN,
      usageByModel: { 'gpt-4o': usage },
      triggeredThresholds: [],
    })
    expect([tracker.getTotalTokens(), tracker.getTotalCost()]).toEqual([5, 0])
  })
})
