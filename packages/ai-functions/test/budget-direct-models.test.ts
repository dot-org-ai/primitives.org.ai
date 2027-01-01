/**
 * `o1` is an alias of a newer model, but whoever asks a vendor for `o1` itself still pays its old price.
 */
import { createRequire } from 'node:module'
import { generateText, streamText, wrapLanguageModel, type LanguageModel } from 'ai'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as ours from '../src/index.js'
import { BudgetTracker, budgetMiddleware, catalogName, withBudget } from '../src/index.js'

const fromProviders = createRequire(new URL('../../ai-providers/package.json', import.meta.url))
const { createOpenAI } = fromProviders('@ai-sdk/openai')

const usage = { input_tokens: 1000, output_tokens: 100 }
const response = {
  id: 'r',
  created_at: 1,
  model: 'o1',
  output: [
    {
      type: 'message',
      id: 'i',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'Hi', annotations: [] }],
    },
  ],
  usage,
}
const events = [
  { type: 'response.created', response: { id: 'r', created_at: 1, model: 'o1' } },
  { type: 'response.completed', response: { usage } },
]
const answer = vi.fn(async (_: unknown, init: RequestInit) =>
  JSON.parse(String(init.body)).stream
    ? new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), {
        headers: { 'content-type': 'text/event-stream' },
      })
    : Response.json(response)
)
const direct = (id = 'o1', settings = {}): LanguageModel =>
  createOpenAI({ apiKey: 'x', fetch: answer, ...settings }).responses(id)

const OLD = 1000 * 15 + 100 * 60
const NEW = 1000 * 2 + 100 * 10

/** In millionths of a dollar */
async function costOf(call: () => Promise<unknown>, config: ours.BudgetConfig = {}) {
  let tracker!: BudgetTracker
  await withBudget(config, async (budget) => {
    tracker = budget
    await call()
  })
  return tracker.getTotalCost() * 1e6
}

afterEach(() => vi.unstubAllEnvs())

describe('a model that is called directly at its vendor', () => {
  it.each([
    ['the package of OpenAI', {}],
    ['a provider with a name of its own', { name: 'acme' }],
  ])('has its own price, with %s', async (_, settings) => {
    const model = direct('o1', settings)
    expect(await costOf(() => ours.generateText({ model, prompt: 'x' }))).toBeCloseTo(OLD, 6)
  })

  it('has it in a stream too, also while it runs', async () => {
    const running: number[] = []
    const cost = await costOf(async () => {
      const { textStream } = await ours.streamText({ model: direct(), prompt: 'x' })
      for await (const _ of textStream) running.push(1)
    })
    expect(cost).toBeCloseTo(OLD, 6)

    const tracker = new BudgetTracker()
    const tokens = { inputTokens: 1000, outputTokens: 100, model: 'o1', provider: 'openai.chat' }
    tracker.addPending(() => tokens)
    expect(tracker.getTotalCost() * 1e6).toBeCloseTo(OLD, 6)
  })

  it('has it for `openai:o1`', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'test')
    vi.stubGlobal('fetch', answer)
    try {
      const cost = await costOf(() => ours.generateText({ model: 'openai:o1', prompt: 'x' }))
      expect(cost).toBeCloseTo(OLD, 6)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it.each([
    [{}, OLD],
    [{ modelIdOverride: 'o1' }, NEW],
    [{ pricing: { o1: { inputPricePerMillion: 1, outputPricePerMillion: 1 } } }, 1100],
  ])('has it in budgetMiddleware() with %j', async (options, cost) => {
    for (const run of [generateText, streamText]) {
      const tracker = new BudgetTracker()
      const model = wrapLanguageModel({
        model: direct() as never,
        middleware: budgetMiddleware({ tracker, ...options }),
      })
      await (
        await run({ model, prompt: 'x' })
      ).text
      expect(tracker.getTotalCost() * 1e6).toBeCloseTo(cost, 6)
    }
  })

  it('stops a budget in time', async () => {
    const model = direct()
    // One call costs $0.021, and $0.003 at the price of the alias
    const calls = withBudget({ maxCost: 0.02 }, async () => {
      await ours.generateText({ model, prompt: 'x' })
      await ours.generateText({ model, prompt: 'x' })
    })
    await expect(calls).rejects.toThrow('Cost budget exceeded')
  })

  it('leaves the price to customPricing', async () => {
    const customPricing = { o1: { inputPricePerMillion: 1, outputPricePerMillion: 1 } }
    const call = () => ours.generateText({ model: direct(), prompt: 'x' })
    expect(await costOf(call, { customPricing })).toBeCloseTo(1100, 6)
  })

  it('has no 10% for a region, unlike the model of the alias', () => {
    const cost = (provider?: string) => {
      const tracker = new BudgetTracker()
      const tokens = { inputTokens: 1000, outputTokens: 100, isRegional: true }
      tracker.recordUsage({ ...tokens, model: 'o1', provider })
      return tracker.getTotalCost() * 1e6
    }
    expect(cost('openai')).toBeCloseTo(OLD, 6)
    expect(cost()).toBeCloseTo(NEW * 1.1, 6)
  })
})

it('counts the alias at the price of the model that it gives', async () => {
  vi.stubEnv('OPENAI_API_KEY', 'test')
  vi.stubGlobal('fetch', answer)
  try {
    const cost = await costOf(() => ours.generateText({ model: 'o1', prompt: 'x' }))
    expect(JSON.parse(String(answer.mock.lastCall![1].body)).model).toBe('gpt-6.2-sol')
    expect(cost).toBeCloseTo(NEW, 6)
  } finally {
    vi.unstubAllGlobals()
  }
})

it.each([
  ['o1', 'openai.responses', 'openai/o1'],
  ['o1', 'azure.chat', 'openai/o1'],
  ['sonar', 'perplexity', 'perplexity/sonar'],
  ['opus', 'openai.chat', 'opus'],
  ['o1', 'google.generative-ai', 'o1'],
  ['o1', undefined, 'o1'],
  ['openai/o1', 'openrouter.chat', 'openai/o1'],
])('gives %s of %s the name %s', (model, provider, name) => {
  expect(catalogName(model, provider)).toBe(name)
})
