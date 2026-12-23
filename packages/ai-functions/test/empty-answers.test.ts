/** An empty answer in `.map()`: '' where a text is wanted, else a failure, in every mode */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBatchMap } from '../src/batch-map.js'
import { configureAWSBedrock } from '../src/batch/bedrock.js'
import { configureOpenAI } from '../src/batch/openai.js'
import { ai, configure, decide, is, list, resetContext, write } from '../src/index.js'
import { generateObject, generateText } from '../src/generate.js'

vi.mock('../src/generate.js', () => ({ generateObject: vi.fn(), generateText: vi.fn() }))

/** What the model says about "two" */
let said: string
const textFor = (prompt: string) => {
  if (prompt.includes('two')) return said
  if (prompt.startsWith('write')) return 'T'
  return '{"answer":"true","items":["a"],"result":"R","chosenIndex":1}'
}
beforeEach(() => {
  said = ''
  vi.mocked(generateText).mockImplementation(
    async ({ prompt }) => ({ text: textFor(prompt!), finishReason: 'stop' } as never)
  )
  // Throws for a text that is no JSON, as the AI SDK does
  vi.mocked(generateObject).mockImplementation(
    async ({ prompt }) => ({ object: JSON.parse(textFor(prompt!)) } as never)
  )
  vi.stubGlobal('fetch', async (_url: unknown, init: RequestInit) => {
    const text = textFor(JSON.parse(init.body as string).messages.at(-1).content)
    return Response.json({
      choices: [{ message: { content: text }, finish_reason: 'stop' }],
      content: [{ type: 'text', text }],
      stop_reason: 'end_turn',
    })
  })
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

describe.each([
  ['openai', 'immediate'],
  ['openai', 'flex'],
  ['bedrock', 'flex'],
  ['bedrock', 'deferred'],
] as const)('%s, %s', (provider, batchMode) => {
  // The answers from Bedrock below have the form of Claude
  const model = provider === 'bedrock' ? 'anthropic.m' : 'm'
  beforeEach(() => configure({ provider, model, batchMode }))
  const map = <T>(callback: (item: string) => T) =>
    createBatchMap(['one', 'two'], callback, { deferred: batchMode === 'deferred' })

  it('is the text of write', async () => {
    expect(await map((n) => write`write ${n}`)).toEqual(['T', ''])
    expect(await map((n) => ({ n, text: write`write ${n}` }))).toEqual([
      { n: 'one', text: 'T' },
      { n: 'two', text: '' },
    ])
  })

  it.each([
    ['is', (n: string) => is`ask ${n}`, true, ['', '{}', '{"answer":"perhaps"}']],
    ['list', (n: string) => list`ask ${n}`, ['a'], ['', '{}', '{"items":"a"}']],
    ['ai', (n: string) => ai`ask ${n}`, { result: 'R' }, ['']],
    ['decide', (n: string) => decide`ask ${n}`('x', 'y'), 'x', ['', '{}']],
  ])('is a failure of %s, and the error has the others', async (_name, call, value, texts) => {
    for (said of texts) {
      const run = map((n) => ({
        n,
        text: write`write about ${n === 'two' ? 'it' : n}`,
        value: call(n),
      }))
      const error = await run.resolve().then(
        () => undefined,
        (error) => error
      )
      expect(error, said).toBeInstanceOf(Error)
      expect(error.results).toMatchObject([
        { n: 'one', text: 'T', value },
        { n: 'two', text: 'T', value: undefined },
      ])
    }
  })
})
