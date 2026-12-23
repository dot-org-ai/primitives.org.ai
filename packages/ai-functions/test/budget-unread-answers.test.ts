/** A refusal that the package of OpenAI cannot read is an error there, but it is paid for */
import { createRequire } from 'node:module'
import { wrapLanguageModel } from 'ai'
import { expect, it, vi } from 'vitest'
import {
  BudgetTracker,
  budgetMiddleware,
  generateObject,
  generateText,
  withBudget,
} from '../src/index.js'

const fromProviders = createRequire(new URL('../../ai-providers/package.json', import.meta.url))
const { createOpenAI } = fromProviders('@ai-sdk/openai')
const { createGoogleGenerativeAI } = fromProviders('@ai-sdk/google')

const answering = (body: unknown, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }))
const refusal = {
  id: 'r',
  created_at: 1,
  model: 'gpt-4o',
  output: [
    { type: 'message', id: 'i', role: 'assistant', content: [{ type: 'refusal', refusal: 'No' }] },
  ],
  usage: { input_tokens: 1000, output_tokens: 20 },
}
const openai = (body: unknown = refusal, status?: number) =>
  createOpenAI({ apiKey: 'x', fetch: answering(body, status) }).responses('gpt-4o')

/** The tokens of a budget after a call that fails */
async function spent(call: () => Promise<unknown>) {
  let tracker!: BudgetTracker
  const error = await withBudget({ maxTokens: 100_000 }, async (budget) => {
    tracker = budget
    return call().catch((reason: unknown) => reason)
  })
  return { error, tokens: tracker.getTotalTokens(), cost: tracker.getTotalCost() }
}

it.each([
  ['generateText', () => generateText({ model: openai(), prompt: 'x' })],
  ['generateObject', () => generateObject({ model: openai(), prompt: 'x', schema: { a: 'a' } })],
])('counts a refusal in %s, and the error has the usage', async (_, call) => {
  const { error, tokens, cost } = await spent(call)
  expect(error).toMatchObject({
    name: 'BlockedAnswerError',
    reason: 'refusal',
    usage: { inputTokens: 1000, outputTokens: 20, totalTokens: 1020 },
  })
  expect(tokens).toBe(1020)
  expect(cost).toBeGreaterThan(0)
})

it('counts a prompt that Google blocked', async () => {
  const body = {
    promptFeedback: { blockReason: 'SAFETY' },
    usageMetadata: { promptTokenCount: 7, totalTokenCount: 7 },
  }
  const model = createGoogleGenerativeAI({ apiKey: 'x', fetch: answering(body) })('gemini-2.5-pro')
  expect((await spent(() => generateText({ model, prompt: 'x' }))).tokens).toBe(7)
})

it('counts once with budgetMiddleware(), which also counts it alone', async () => {
  const tracker = new BudgetTracker({})
  const own = wrapLanguageModel({ model: openai(), middleware: budgetMiddleware({ tracker }) })
  await generateText({ model: own, prompt: 'x' }).catch(() => {})
  expect(tracker.getTotalTokens()).toBe(1020)

  const both = await withBudget({ maxTokens: 100_000 }, async (budget) => {
    const model = wrapLanguageModel({
      model: openai(),
      middleware: budgetMiddleware({ tracker: budget }),
    })
    await generateText({ model, prompt: 'x' }).catch(() => {})
    return budget.getTotalTokens()
  })
  expect(both).toBe(1020)
})

it('counts it once when a middleware asked the model that refused', async () => {
  const model = wrapLanguageModel({
    model: openai({ unused: true }),
    middleware: {
      specificationVersion: 'v3',
      wrapGenerate: () => generateText({ model: openai(), prompt: 'guard' }) as never,
    },
  })
  expect((await spent(() => generateText({ model, prompt: 'x' }))).tokens).toBe(1020)
})

it('counts nothing for an error of the server', async () => {
  const body = { error: { message: 'bad' }, usage: { input_tokens: 5, output_tokens: 5 } }
  const call = () => generateText({ model: openai(body, 400), prompt: 'x' })
  expect((await spent(call)).tokens).toBe(0)
})
