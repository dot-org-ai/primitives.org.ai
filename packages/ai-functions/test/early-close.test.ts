/**
 * The packages of these providers say that the answer is done also when the connection closed too early.
 * What the provider sent tells whether it was. The packages are real, only the server is not.
 */
import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LanguageModel } from 'ai'
import { streamObject, streamText } from '../src/index.js'

const fromProviders = createRequire(new URL('../../ai-providers/package.json', import.meta.url))
const { createOpenAI } = fromProviders('@ai-sdk/openai')
const { createGoogleGenerativeAI } = fromProviders('@ai-sdk/google')
const { createAmazonBedrock } = fromProviders('@ai-sdk/amazon-bedrock')
const { EventStreamCodec } = createRequire(fromProviders.resolve('@ai-sdk/amazon-bedrock'))(
  '@smithy/eventstream-codec'
)

const TEXT = '{"a":"b'
const REST = 'c"}'
const encoder = new TextEncoder()
const sse = (chunk: unknown) => encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`)
const eventStream = (event: Record<string, unknown>) => {
  const [type, value] = Object.entries(event)[0]!
  const header = (text: string) => ({ type: 'string', value: text })
  return new EventStreamCodec(
    (bytes: Uint8Array) => new TextDecoder().decode(bytes),
    (text: string) => encoder.encode(text)
  ).encode({
    headers: { ':message-type': header('event'), ':event-type': header(type) },
    body: encoder.encode(JSON.stringify(value)),
  }) as Uint8Array
}

/** The answer of the server that the model of a provider gets */
type Provider = {
  model: (fetch: () => Promise<Response>) => LanguageModel
  encode: (chunk: never) => Uint8Array
  part: (text: string) => unknown
  first?: unknown[]
  ends: Record<string, unknown[]>
}
const chat = (delta: object, finish_reason: string | null = null) => ({
  id: '1',
  created: 1,
  model: 'm',
  choices: [{ index: 0, delta, finish_reason }],
})
const usageOfChat = { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 }
const google = (text: string, more = {}) => ({
  candidates: [{ content: { parts: [{ text }], role: 'model' }, ...more }],
  usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
})
const responseUsage = { input_tokens: 1, output_tokens: 1 }

const providers: Record<string, Provider> = {
  'OpenAI chat': {
    model: (fetch) => createOpenAI({ apiKey: 'x', fetch }).chat('gpt-4o'),
    encode: sse,
    part: (content) => chat({ content }),
    ends: {
      'a reason': [chat({}, 'stop')],
      'a reason that the package does not know': [chat({}, 'eos')],
      'only its usage': [{ ...chat({}), choices: [], usage: usageOfChat }],
    },
  },
  'OpenAI responses': {
    model: (fetch) => createOpenAI({ apiKey: 'x', fetch }).responses('gpt-4o'),
    encode: sse,
    first: [
      { type: 'response.created', response: { id: 'r', created_at: 1, model: 'm' } },
      { type: 'response.output_item.added', output_index: 0, item: { type: 'message', id: 'i' } },
    ],
    part: (delta) => ({ type: 'response.output_text.delta', item_id: 'i', delta }),
    ends: { completed: [{ type: 'response.completed', response: { usage: responseUsage } }] },
  },
  Google: {
    model: (fetch) => createGoogleGenerativeAI({ apiKey: 'x', fetch })('gemini-2.5-flash'),
    encode: sse,
    part: (text) => google(text),
    ends: {
      'a reason': [google('', { finishReason: 'STOP' })],
      'a reason that the package does not know': [google('', { finishReason: 'NEW' })],
    },
  },
  Bedrock: {
    model: (fetch) =>
      createAmazonBedrock({ region: 'us-east-1', apiKey: 'x', fetch })('amazon.nova-lite-v1:0'),
    encode: eventStream as Provider['encode'],
    first: [{ messageStart: { role: 'assistant' } }],
    part: (text) => ({ contentBlockDelta: { contentBlockIndex: 0, delta: { text } } }),
    ends: {
      'a reason': [
        { contentBlockStop: { contentBlockIndex: 0 } },
        { messageStop: { stopReason: 'end_turn' } },
      ],
      'a reason that the package does not know': [{ messageStop: { stopReason: 'new' } }],
    },
  },
}

const answering = ({ model, encode, first = [] }: Provider, chunks: unknown[]) =>
  model(
    async () =>
      new Response(
        ReadableStream.from([...first, ...chunks].map((chunk) => encode(chunk as never))),
        {
          headers: { 'content-type': 'text/event-stream' },
        }
      )
  )
async function read(stream: AsyncIterable<unknown>) {
  const chunks: unknown[] = []
  try {
    for await (const chunk of stream) chunks.push(chunk)
  } catch (error) {
    return { chunks, error }
  }
  return { chunks }
}

const warn = vi.fn()
beforeEach(() => {
  warn.mockClear()
  vi.spyOn(console, 'warn').mockImplementation(warn)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => void vi.restoreAllMocks())

describe.each(Object.entries(providers))('%s', (_, provider) => {
  const prompt = 'Hi'

  it('ends with an error when the connection closed too early', async () => {
    const broken = { name: 'BrokenStreamError', text: TEXT }
    const model = answering(provider, [provider.part(TEXT)])
    const { textStream } = await streamText({ model, prompt })
    expect(await read(textStream)).toMatchObject({ chunks: [TEXT], error: broken })
    const { partialObjectStream } = await streamObject({
      model: answering(provider, [provider.part(TEXT)]),
      prompt,
      schema: { a: 'A' },
    })
    expect(await read(partialObjectStream)).toMatchObject({ error: broken })
  })

  it.each(Object.entries(provider.ends))('takes an answer that ends with %s', async (_, end) => {
    const chunks = [provider.part(TEXT), provider.part(REST), ...end]
    const { textStream } = await streamText({ model: answering(provider, chunks), prompt })
    const result = await read(textStream)
    expect(result.error).toBeUndefined()
    expect(result.chunks.join('')).toBe(TEXT + REST)
  })

  it('shows what the provider sent only to who asks for it', async () => {
    const chunks = [provider.part(TEXT), ...Object.values(provider.ends)[0]!]
    const types = async (options: object) => {
      const model = answering(provider, chunks)
      const { fullStream } = await streamText({ model, prompt, ...options })
      return (await Array.fromAsync(fullStream)).map(({ type }) => type)
    }
    expect(await types({})).not.toContain('raw')
    expect(await types({ includeRawChunks: true })).toContain('raw')
  })
})

it('takes an empty answer of Google to a prompt that it blocked', async () => {
  const provider = providers['Google']!
  const model = answering(provider, [{ promptFeedback: { blockReason: 'SAFETY' } }])
  const { textStream } = await streamText({ model, prompt: 'Hi' })
  expect(await read(textStream)).toEqual({ chunks: [] })
})
