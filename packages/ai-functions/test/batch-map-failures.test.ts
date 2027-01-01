/** `.map()` in each tier: the limit of an answer, and what happens when a request fails. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBatchMap } from '../src/batch-map.js'
import { configureAWSBedrock } from '../src/batch/bedrock.js'
import { configureOpenAI } from '../src/batch/openai.js'
import { processConcurrently } from '../src/batch/provider.js'
import { configure, decide, list, OutputLimitError, resetContext, write } from '../src/index.js'
import { generateObject } from '../src/generate.js'
import type * as generateModule from '../src/generate.js'

vi.mock('../src/generate.js', async (original) => ({
  ...(await original<typeof generateModule>()),
  generateObject: vi.fn(async () => ({ object: { text: 'done', items: ['done'] } })),
}))

const names = ['a', 'b', 'c']
/** What the provider answers for each prompt that has this name in it */
type Reply = { text?: string; end?: string; status?: number }
let replies: Record<string, Reply>
const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
  const { messages } = JSON.parse(init!.body as string)
  const name = names.find((item) => messages.at(-1).content.includes(`<${item}>`))!
  const {
    text = '{"text":"done","items":["done"]}',
    end = 'stop',
    status = 200,
  } = replies[name] ?? {}
  if (status !== 200) return new Response('busy', { status })
  return Response.json({
    // For OpenAI, then for Claude on Bedrock
    choices: [{ message: { content: text }, finish_reason: end }],
    usage: {
      prompt_tokens: 1,
      completion_tokens: 1,
      total_tokens: 2,
      input_tokens: 1,
      output_tokens: 1,
    },
    content: [{ type: 'text', text }],
    stop_reason: end,
  })
})
const bodies = () => fetch.mock.calls.map(([, init]) => JSON.parse(init!.body as string))

beforeEach(() => {
  replies = {}
  fetch.mockClear()
  vi.mocked(generateObject).mockClear()
  vi.stubGlobal('fetch', fetch)
  configureOpenAI({ apiKey: 'test' })
  configureAWSBedrock({
    region: 'us-east-1',
    s3Bucket: 'b',
    accessKeyId: 'test',
    secretAccessKey: 'test',
  })
})
afterEach(() => {
  resetContext()
  vi.unstubAllGlobals()
})

const outcome = async (map: PromiseLike<unknown>) => {
  try {
    return { value: await map }
  } catch (error) {
    return { error: error as Error & { results?: unknown[]; text?: string } }
  }
}

describe.each([
  ['openai', 'flex', {}],
  ['bedrock', 'flex', {}],
  ['bedrock', 'batch', { deferred: true }],
] as const)('.map() with %s, %s', (provider, _tier, options) => {
  beforeEach(() => {
    configure({ provider, model: 'anthropic.claude', batchMode: 'flex' })
  })

  it.each([
    ['write', (name: string) => write(`About <${name}>`, { maxTokens: 9 }), 'Once upon a'],
    ['list', (name: string) => list(`About <${name}>`, { maxTokens: 9 }), '{"items":["Once'],
  ] as const)(
    'fails a cut-off answer of %s, and sends each request once',
    async (_f, ask, text) => {
      replies['b'] = { text, end: provider === 'openai' ? 'length' : 'max_tokens' }
      const { error } = await outcome(createBatchMap(names, ask as typeof write, options))
      expect(error).toBeInstanceOf(OutputLimitError)
      expect(error).toMatchObject({ text, message: expect.stringContaining('maxTokens: 9') })
      // The other answers are paid for
      expect(error!.results).toHaveLength(3)
      expect(error!.results![0]).toBeTruthy()
      expect(error!.results![1]).toBeUndefined()
      expect(bodies()).toHaveLength(3)
      for (const body of bodies()) expect(body.max_tokens).toBe(9)
    }
  )

  it('fails when a request fails, and sends each request once', async () => {
    replies['c'] = { status: 500 }
    const ask = (name: string) => write(`About <${name}>`)
    const { error } = await outcome(createBatchMap(names, ask, options))
    expect(error!.message).toMatch(/^1 of 3 requests failed: .*500/)
    expect(error!.results!.map(Boolean)).toEqual([true, true, false])
    expect(bodies()).toHaveLength(3)
  })

  it('takes an empty text as an answer, but not for a list', async () => {
    for (const name of names) replies[name] = { text: '' }
    const texts = createBatchMap(names, (name: string) => write(`About <${name}>`), options)
    expect(await texts).toEqual(['', '', ''])
    const lists = createBatchMap(names, (name: string) => list(`About <${name}>`), options)
    const { error } = await outcome(lists)
    expect(error!.message).toMatch(/^3 of 3 requests failed: The provider gave no answer/)
  })

  it('gives all answers when none fails', async () => {
    const ask = (name: string) => write(`About <${name}>`)
    const { value } = await outcome(createBatchMap(names, ask, options))
    expect(value).toHaveLength(3)
    expect(bodies()).toHaveLength(3)
  })
})

it.each([
  ['flex', {}],
  ['immediate', { immediate: true }],
])(
  'counts an answer that does not fit as failed, and keeps the others: %s',
  async (_tier, options) => {
    configure({ provider: 'openai', model: 'sonnet', batchMode: 'flex' })
    const choice = (chosenIndex: number) => ({ chosenIndex, reasoning: 'Better', confidence: 1 })
    for (const name of names)
      replies[name] = { text: JSON.stringify(choice(name === 'b' ? 77 : 1)) }
    for (const index of 'immediate' in options ? [1, 77] : []) {
      vi.mocked(generateObject).mockResolvedValueOnce({ object: choice(index) } as never)
    }
    const ask = (name: string) => decide`best for <${name}>?`('x', 'y')
    const { error } = await outcome(createBatchMap(names, ask, options))
    expect(error!.message).toContain('77')
    // The third is not asked for immediately, because the second failed
    expect(Array.from(error!.results!, Boolean)).toEqual([true, false, !('immediate' in options)])
  }
)

it('keeps the answers until a failure when each one is asked for immediately', async () => {
  const down = Object.assign(new Error('model is down'), { status: 500 })
  vi.mocked(generateObject)
    .mockResolvedValueOnce({ object: { items: ['done'] } } as never)
    .mockRejectedValueOnce(down)
  const ask = (name: string) => list(`About <${name}>`)
  const { error } = await outcome(createBatchMap(names, ask, { immediate: true }))
  // The error of the provider itself, with its status
  expect(error).toBe(down)
  expect(error!.results).toHaveLength(3)
  expect(Array.from(error!.results!, Boolean)).toEqual([true, false, false])
  expect(generateObject).toHaveBeenCalledTimes(2)
})

it('keeps an error that takes no new field', async () => {
  class Closed extends Error {
    get results() {
      return 'own'
    }
  }
  for (const down of [new Closed('down'), Object.freeze(new Error('down'))]) {
    vi.mocked(generateObject).mockRejectedValueOnce(down)
    const ask = (name: string) => list(`About <${name}>`)
    const { error } = await outcome(createBatchMap(names, ask, { immediate: true }))
    expect(error).toBe(down)
  }
})

it('passes the limit on when each one is asked for immediately', async () => {
  const ask = (name: string) => list(`About <${name}>`, { maxTokens: 9 })
  await createBatchMap(names, ask, { immediate: true })
  const calls = vi.mocked(generateObject).mock.calls
  expect(calls.map(([{ maxTokens }]) => maxTokens)).toEqual([9, 9, 9])
})

it.each<[string, unknown, string]>([
  ['an error', new Error('offline'), 'offline'],
  ['a text', 'offline', 'offline'],
  ['an object', { error: { message: 'busy' }, status: 503 }, 'busy (status 503)'],
  ['nothing', undefined, 'The request failed without a message'],
])('says what the request of an item threw for %s', async (_, thrown, error) => {
  const results = await processConcurrently([{ id: '1', prompt: 'p', status: 'pending' }], () =>
    Promise.reject(thrown)
  )
  expect(results).toEqual([{ id: '1', customId: '1', status: 'failed', error }])
})
