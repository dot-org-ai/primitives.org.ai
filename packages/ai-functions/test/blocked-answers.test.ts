/**
 * An answer that a filter blocked or that the model refused passed as an answer. The packages of the
 * providers are real, only the server is not.
 */
import { createRequire } from 'node:module'
import { generateText as sdkGenerateText, wrapLanguageModel, type LanguageModel } from 'ai'
import { MockLanguageModelV3 } from 'ai/test'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BlockedAnswerError,
  cacheMiddleware,
  generateObject,
  generateText,
  list,
  streamObject,
  streamText,
  withBudget,
  write,
} from '../src/index.js'
import { createBatchMap } from '../src/batch-map.js'
import type * as aiProvidersModule from 'ai-providers'

const fixture = vi.hoisted(() => ({ model: undefined as unknown }))
vi.mock('ai-providers', async (importActual) => ({
  ...(await importActual<typeof aiProvidersModule>()),
  model: async () => fixture.model,
}))

const fromProviders = createRequire(new URL('../../ai-providers/package.json', import.meta.url))
const { createOpenAI } = fromProviders('@ai-sdk/openai')
const { createAnthropic } = fromProviders('@ai-sdk/anthropic')
const { createGoogleGenerativeAI } = fromProviders('@ai-sdk/google')
const { createAmazonBedrock } = fromProviders('@ai-sdk/amazon-bedrock')
const { EventStreamCodec } = createRequire(fromProviders.resolve('@ai-sdk/amazon-bedrock'))(
  '@smithy/eventstream-codec'
)

/** Also the start of an object */
const TEXT = '{"a":"b'
const encoder = new TextEncoder()
const sse = (chunk: { type?: string }) =>
  encoder.encode(`${chunk.type ? `event: ${chunk.type}\n` : ''}data: ${JSON.stringify(chunk)}\n\n`)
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

/** Answers with the body, or with the events if the request is for a stream */
const server = (body: unknown, events: unknown[], encode: (event: never) => Uint8Array = sse) =>
  vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const isStream = /stream/i.test(String(url)) || /"stream":true/.test(String(init?.body))
    return isStream
      ? new Response(ReadableStream.from(events.map((event) => encode(event as never))), {
          headers: { 'content-type': 'text/event-stream' },
        })
      : Response.json(body)
  })
type Server = ReturnType<typeof server>

const openaiUsage = { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 }
const chat = (finish_reason: string, refusal?: string) => {
  const base = { id: '1', created: 1, model: 'm', usage: openaiUsage }
  const message = { role: 'assistant', content: refusal ? null : TEXT, refusal }
  const pieces = refusal
    ? [{ refusal: refusal.slice(0, 3) }, { refusal: refusal.slice(3) }]
    : [{ content: TEXT }]
  return server({ ...base, choices: [{ index: 0, message, finish_reason }] }, [
    ...pieces.map((delta) => ({ ...base, usage: null, choices: [{ index: 0, delta }] })),
    { ...base, choices: [{ index: 0, delta: {}, finish_reason }] },
  ])
}
const responses = (part: object, more: object) => {
  const item = { type: 'message', id: 'i', role: 'assistant', content: [part] }
  const usage = { input_tokens: 1, output_tokens: 2 }
  const response = { id: 'r', created_at: 1, model: 'm', output: [item], usage, ...more }
  const text = (part as { text?: string }).text
  return server(response, [
    { type: 'response.created', response: { id: 'r', created_at: 1, model: 'm' } },
    { type: 'response.output_item.added', output_index: 0, item: { type: 'message', id: 'i' } },
    ...(text ? [{ type: 'response.output_text.delta', item_id: 'i', delta: text }] : []),
    { type: 'incomplete_details' in more ? 'response.incomplete' : 'response.completed', response },
  ])
}
const claude = (stop_reason: string) => {
  const usage = { input_tokens: 1, output_tokens: 2 }
  const message = { type: 'message', id: 'm', model: 'm', role: 'assistant', usage }
  return server({ ...message, content: [{ type: 'text', text: TEXT }], stop_reason }, [
    { type: 'message_start', message: { ...message, content: [], stop_reason: null } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: TEXT } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason }, usage: { output_tokens: 2 } },
    { type: 'message_stop' },
  ])
}
const google = (finishReason: string) => {
  const body = {
    candidates: [{ content: { parts: [{ text: TEXT }], role: 'model' }, finishReason }],
    usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 2, totalTokenCount: 3 },
  }
  return server(body, [body])
}
const converse = (stopReason: string, trace?: object) => {
  const usage = { inputTokens: 1, outputTokens: 2, totalTokens: 3 }
  return server(
    {
      output: { message: { role: 'assistant', content: [{ text: TEXT }] } },
      stopReason,
      usage,
      trace,
    },
    [
      { messageStart: { role: 'assistant' } },
      { contentBlockDelta: { contentBlockIndex: 0, delta: { text: TEXT } } },
      { contentBlockStop: { contentBlockIndex: 0 } },
      { messageStop: { stopReason } },
      { metadata: { usage, trace } },
    ],
    eventStream
  )
}
const models = {
  chat: (fetch: Server) => createOpenAI({ apiKey: 'x', fetch }).chat('gpt-4o'),
  responses: (fetch: Server) => createOpenAI({ apiKey: 'x', fetch }).responses('gpt-4o'),
  claude: (fetch: Server) => createAnthropic({ apiKey: 'x', fetch })('claude-sonnet-4-5'),
  google: (fetch: Server) => createGoogleGenerativeAI({ apiKey: 'x', fetch })('gemini-2.5-flash'),
  bedrock: (fetch: Server) =>
    createAmazonBedrock({ region: 'us-east-1', apiKey: 'x', fetch })('amazon.nova-lite-v1:0'),
} satisfies Record<string, (fetch: Server) => LanguageModel>

async function read(stream: AsyncIterable<unknown>) {
  const chunks: unknown[] = []
  try {
    for await (const chunk of stream) chunks.push(chunk)
  } catch (error) {
    return { chunks, error }
  }
  return { chunks }
}
const failure = (promise: PromiseLike<unknown>): Promise<Error & Record<string, unknown>> =>
  Promise.resolve(promise).then(
    (value) => expect.fail(`no error, but ${JSON.stringify(value)}`),
    (error) => error
  )

const warn = vi.fn()
beforeEach(() => {
  warn.mockClear()
  vi.spyOn(console, 'warn').mockImplementation(warn)
})
const prompt = 'Hi'
const schema = { a: 'A' }

const cases: Array<[string, LanguageModel, string, string, string]> = [
  ['OpenAI chat', models.chat(chat('content_filter')), 'content_filter', TEXT, 'blocked'],
  [
    'OpenAI chat, refused',
    models.chat(chat('stop', 'I cannot')),
    'refusal',
    '',
    'refused: I cannot',
  ],
  [
    'OpenAI responses',
    models.responses(
      responses(
        { type: 'output_text', text: TEXT, annotations: [] },
        { incomplete_details: { reason: 'content_filter' } }
      )
    ),
    'content_filter',
    TEXT,
    'blocked',
  ],
  [
    'OpenAI responses, refused',
    models.responses(responses({ type: 'refusal', refusal: 'I cannot' }, {})),
    'refusal',
    '',
    'refused: I cannot',
  ],
  ['Claude', models.claude(claude('refusal')), 'refusal', TEXT, 'blocked'],
  ['Google', models.google(google('SAFETY')), 'SAFETY', TEXT, 'blocked'],
  // Its package tells the reason only in a stream
  [
    'Bedrock',
    models.bedrock(converse('guardrail_intervened')),
    expect.stringMatching(/^(guardrail_intervened|content-filter)$/),
    TEXT,
    'blocked or changed by a guardrail',
  ],
]
// The object of Claude is not in its text, but in a tool call
const objectOf = (name: string, text: string) => (name === 'Claude' ? '' : text)
describe.each(cases)('%s', (name, model, reason, text, message) => {
  const blocked = {
    name: 'BlockedAnswerError',
    retryable: false,
    reason,
    text,
    message: expect.stringContaining(message),
  }
  const blockedObject = { ...blocked, text: objectOf(name, text) }

  it('fails, and the error has the text until then', async () => {
    expect(await failure(generateText({ model, prompt }))).toMatchObject(blocked)
    expect(await failure(generateObject({ model, prompt, schema }))).toMatchObject(blockedObject)
  })

  it('ends a stream with an error after the parts', async () => {
    const result = await streamText({ model, prompt })
    expect(await read(result.textStream)).toMatchObject({
      chunks: text ? [text] : [],
      error: blocked,
    })
    expect(await failure(result.text)).toMatchObject(blocked)
    const { partialObjectStream } = await streamObject({ model, prompt, schema })
    expect(await read(partialObjectStream)).toMatchObject({
      chunks: blockedObject.text ? [{ a: 'b' }] : [],
      error: blockedObject,
    })
  })
})

const masked = (action: string) => ({
  guardrail: {
    outputAssessments: {
      g: [
        {
          sensitiveInformationPolicy: {
            piiEntities: [
              { match: 'Ann', type: 'NAME', action: 'ANONYMIZED' },
              { match: '1', type: 'PIN', action },
            ],
          },
        },
      ],
    },
  },
})
it('takes an answer in which a guardrail only masked values, if its trace says so', async () => {
  const model = models.bedrock(converse('guardrail_intervened', masked('ANONYMIZED')))
  expect((await generateText({ model, prompt })).text).toBe(TEXT)
  const { textStream } = await streamText({ model, prompt })
  expect(await read(textStream)).toEqual({ chunks: [TEXT] })

  const other = models.bedrock(converse('guardrail_intervened', masked('BLOCKED')))
  expect(await failure(generateText({ model: other, prompt }))).toBeInstanceOf(BlockedAnswerError)
  expect(await read((await streamText({ model: other, prompt })).textStream)).toMatchObject({
    error: { name: 'BlockedAnswerError' },
  })
})

it('fails a malformed answer with an error that is worth a new try', async () => {
  const model = models.bedrock(converse('malformed_model_output'))
  const malformed = { retryable: true, reason: 'malformed_model_output', text: TEXT }
  expect(await read((await streamText({ model, prompt })).textStream)).toMatchObject({
    chunks: [TEXT],
    error: malformed,
  })
})

it('tells why Google blocked the prompt, which its package cannot read', async () => {
  const body = { promptFeedback: { blockReason: 'SAFETY' } }
  const model = models.google(server(body, [body]))
  const blocked = { name: 'BlockedAnswerError', reason: 'SAFETY', text: '' }
  expect(await failure(generateText({ model, prompt }))).toMatchObject(blocked)
  expect(await failure(generateObject({ model, prompt, schema }))).toMatchObject(blocked)
  expect(await read((await streamText({ model, prompt })).textStream)).toMatchObject({
    chunks: [],
    error: blocked,
  })
})

it('cannot leave a refusal to the AI SDK, which takes it as an empty answer', async () => {
  const model = models.chat(chat('stop', 'No'))
  expect((await sdkGenerateText({ model, prompt })).text).toBe('')
})

const mock = (raw: string, { text = TEXT, unified = 'content-filter' } = {}) => {
  const end = {
    finishReason: { unified: unified as 'stop', raw },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 2, text: 2, reasoning: 0 },
    },
  }
  return new MockLanguageModelV3({
    doGenerate: async () => ({ content: [{ type: 'text', text }], ...end, warnings: [] }),
    doStream: async () => ({
      stream: ReadableStream.from([
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: '1' },
        { type: 'text-delta', id: '1', delta: text },
        { type: 'text-end', id: '1' },
        { type: 'finish', ...end },
      ]) as never,
    }),
  })
}

describe('a template', () => {
  const blocked = { name: 'BlockedAnswerError', reason: 'SAFETY', text: TEXT }
  beforeEach(() => void (fixture.model = mock('SAFETY')))

  it('fails', async () => {
    expect(await failure(write`Hi`)).toMatchObject(blocked)
    expect(await failure(list`Hi`)).toMatchObject(blocked)
  })

  it('streams the parts, then fails', async () => {
    const stream = write`Hi`.stream()
    expect(await read(stream)).toMatchObject({ chunks: [TEXT], error: blocked })
    expect(await failure(stream.result)).toMatchObject(blocked)
    expect(await failure(list`Hi`.stream().result)).toMatchObject(blocked)
  })

  it.each([{ immediate: true }, { deferred: true }])(
    'fails its item in a map with %j, and the error has the others',
    async (options) => {
      const good = mock('stop', { text: 'fine', unified: 'stop' })
      const bad = mock('SAFETY')
      fixture.model = new MockLanguageModelV3({
        doGenerate: async (call) =>
          JSON.stringify(call.prompt).includes('bad')
            ? bad.doGenerate(call)
            : good.doGenerate(call),
      })
      const map = createBatchMap(['good', 'bad'], (x) => write`${x}`, options)
      expect(await failure(map.resolve())).toMatchObject({
        ...blocked,
        results: ['fine', undefined],
      })
    }
  )
})

it('counts a blocked answer in the budget', async () => {
  const model = mock('SAFETY')
  const tracker = await withBudget({}, async (tracker) => {
    const { usage } = await failure(generateText({ model, prompt }))
    expect(usage).toMatchObject({ inputTokens: 1, outputTokens: 2 })
    await failure(generateObject({ model, prompt, schema }))
    await read((await streamText({ model, prompt })).textStream)
    await read((await streamObject({ model, prompt, schema })).partialObjectStream)
    return tracker
  })
  expect(tracker.getTotalTokens()).toBe(12)
})

it.each([
  ['blocked', () => mock('SAFETY')],
  ['refused in a way that only the server tells', () => models.chat(chat('stop', 'I cannot'))],
])('does not cache an answer that was %s', async (_, make) => {
  const inner = make() as MockLanguageModelV3
  const doGenerate = vi.spyOn(inner, 'doGenerate')
  const doStream = vi.spyOn(inner, 'doStream')
  const model = wrapLanguageModel({ model: inner, middleware: cacheMiddleware({ enabled: true }) })
  for (let i = 0; i < 2; i++) {
    await failure(generateText({ model, prompt }))
    await read((await streamText({ model, prompt })).textStream)
  }
  expect([doGenerate.mock.calls.length, doStream.mock.calls.length]).toEqual([2, 2])
})

it('fails the body of toTextStreamResponse() after the text that there is', async () => {
  const init = { status: 201, headers: { 'x-a': 'b' } }
  const blocked = (await streamText({ model: mock('SAFETY'), prompt })).toTextStreamResponse(init)
  expect([blocked.status, blocked.headers.get('x-a')]).toEqual([201, 'b'])
  expect(blocked.headers.get('content-type')).toBe('text/plain; charset=utf-8')
  const { chunks, error } = await read(blocked.body!)
  expect(chunks.map((chunk) => new TextDecoder().decode(chunk as Uint8Array))).toEqual([TEXT])
  expect(error).toMatchObject({ name: 'BlockedAnswerError', reason: 'SAFETY' })

  const complete = await streamText({ model: mock('stop', { unified: 'stop' }), prompt })
  expect(await complete.toTextStreamResponse().text()).toBe(TEXT)
})
