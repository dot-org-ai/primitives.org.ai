/** A stream that breaks off ends with an error, which has the text until then. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonSchema } from 'ai'
import { MockLanguageModelV3, convertArrayToReadableStream } from 'ai/test'
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider'
import { AIPromise, BrokenStreamError, streamObject, streamText } from '../src/index.js'
import type * as aiProvidersModule from 'ai-providers'

const fixture = vi.hoisted(() => ({ model: undefined as unknown }))
vi.mock('ai-providers', async (importActual) => ({
  ...(await importActual<typeof aiProvidersModule>()),
  model: async () => fixture.model,
}))

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
}
const lost = Object.assign(new Error('connection lost'), { statusCode: 503 })
const overloaded = { type: 'overloaded_error', message: 'Overloaded' }
const text = '{"a":"b'

type Failure =
  | 'early end'
  | 'no finish'
  | 'abort without an error'
  | 'plain error'
  | 'refused'
  | 'error part'
  | 'error part and finish'
  | 'lost connection'
  | 'silence'

/** A model that starts to answer, and then fails in this way */
function failing(failure: Failure) {
  return new MockLanguageModelV3({
    doStream: async ({ abortSignal }) => {
      if (failure === 'refused') throw lost
      const parts: LanguageModelV3StreamPart[] = [
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: '1' },
        { type: 'text-delta', id: '1', delta: text },
      ]
      if (failure.startsWith('error part')) parts.push({ type: 'error', error: lost })
      if (failure === 'plain error') parts.push({ type: 'error', error: overloaded })
      if (failure === 'early end') {
        // As the packages of providers do when no reason came
        parts.push({ type: 'finish', finishReason: { unified: 'other', raw: undefined }, usage })
      }
      if (failure === 'error part and finish') {
        parts.push({ type: 'finish', finishReason: { unified: 'error', raw: 'error' }, usage })
      }
      return {
        stream: new ReadableStream({
          start(controller) {
            abortSignal?.addEventListener('abort', () =>
              failure === 'abort without an error'
                ? controller.close()
                : controller.error(abortSignal.reason)
            )
          },
          pull(controller) {
            const part = parts.shift()
            if (part) controller.enqueue(part)
            else if (failure === 'lost connection') controller.error(lost)
            else if (failure !== 'silence' && failure !== 'abort without an error')
              controller.close()
          },
        }),
      }
    },
  })
}

/** In an object, because a stream of `.stream()` is a promise too */
const streams = {
  'textStream of streamText()': async (options: object) => {
    const result = await streamText({ model: fixture.model as never, prompt: 'Hi', ...options })
    return { stream: result.textStream as AsyncIterable<unknown> }
  },
  'partialObjectStream of streamObject()': async (options: object) => {
    const model = fixture.model as never
    const result = await streamObject({ model, prompt: 'Hi', schema: { a: 'A' }, ...options })
    return { stream: result.partialObjectStream as AsyncIterable<unknown> }
  },
  '.stream() of a text': async (options: object) => ({
    stream: new AIPromise('Hi', { type: 'text' }).stream(options) as AsyncIterable<unknown>,
  }),
  '.stream() of an object': async (options: object) => ({
    stream: new AIPromise('Hi', { type: 'object', baseSchema: { a: 'A' } }).stream(
      options
    ) as AsyncIterable<unknown>,
  }),
}
const names = Object.keys(streams) as Array<keyof typeof streams>

/** Read a stream to its end */
async function read(stream: AsyncIterable<unknown>, onChunk?: () => void) {
  const chunks: unknown[] = []
  try {
    for await (const chunk of stream) {
      chunks.push(chunk)
      onChunk?.()
      // A slow reader gets every chunk too
      await new Promise((resolve) => setTimeout(resolve, 2))
    }
  } catch (error) {
    return { chunks, error }
  }
  return { chunks }
}

const unhandled = vi.fn()
beforeEach(() => {
  unhandled.mockClear()
  process.on('unhandledRejection', unhandled)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 5))
  process.off('unhandledRejection', unhandled)
  vi.restoreAllMocks()
  expect(unhandled).not.toHaveBeenCalled()
})

describe.each(names)('%s', (name) => {
  const isText = name.includes('ext')
  const start = isText ? text : { a: 'b' }

  it.each(['error part', 'error part and finish', 'lost connection'] as const)(
    'ends with an error after: %s',
    async (failure) => {
      fixture.model = failing(failure)
      const { chunks, error } = await read((await streams[name]({})).stream)
      expect(chunks).toEqual([start])
      expect(error).toBeInstanceOf(BrokenStreamError)
      expect(error).toMatchObject({ text, cause: lost, status: 503 })
      expect((error as Error).message).toContain('connection lost')
    }
  )

  it('ends with an error when there is no answer at all', async () => {
    fixture.model = failing('refused')
    const options = name.startsWith('.') ? {} : { maxRetries: 0 }
    const { chunks, error } = await read((await streams[name](options)).stream)
    expect(chunks).toEqual([])
    expect(error).toMatchObject({ name: 'BrokenStreamError', text: '', cause: lost })
  })

  it('has the message of an error that is a plain object', async () => {
    fixture.model = failing('plain error')
    const { error } = await read((await streams[name]({})).stream)
    expect(error).toMatchObject({ message: 'The stream broke off: Overloaded', cause: overloaded })
  })

  it('ends with an error when the model never said that it is done', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    fixture.model = failing('no finish')
    const { chunks, error } = await read((await streams[name]({})).stream)
    expect(chunks).toEqual([start])
    expect(error).toMatchObject({
      name: 'BrokenStreamError',
      text,
      message: expect.stringContaining('closed before the end of the answer'),
    })
    expect(warn).not.toHaveBeenCalled()
  })

  it('takes an answer of an older package that knows no reason', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const v2 = {
      type: 'finish',
      finishReason: 'unknown',
      usage: { inputTokens: 1, outputTokens: 1 },
    }
    fixture.model = {
      specificationVersion: 'v2',
      provider: 'p',
      modelId: 'm',
      supportedUrls: {},
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: 'stream-start', warnings: [] },
          { type: 'text-start', id: '1' },
          { type: 'text-delta', id: '1', delta: text },
          v2,
        ] as never[]),
      }),
    }
    expect(await read((await streams[name]({})).stream)).toEqual({ chunks: [start] })
  })

  it('ends without an error when the provider only closes an aborted stream', async () => {
    fixture.model = failing('abort without an error')
    const controller = new AbortController()
    const { stream } = await streams[name]({ abortSignal: controller.signal })
    expect(await read(stream, () => controller.abort())).toEqual({ chunks: [start] })
  })

  it('warns once when nobody said why it ended', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    fixture.model = failing('early end')
    const result = await read((await streams[name]({})).stream)
    expect(result).toEqual({ chunks: [start] })
    expect(warn.mock.calls).toEqual([[expect.stringContaining('may not be complete')]])
  })

  it('ends without an error when the caller aborts it', async () => {
    fixture.model = failing('silence')
    const controller = new AbortController()
    const { stream } = await streams[name]({ abortSignal: controller.signal })
    expect(await read(stream, () => controller.abort())).toEqual({ chunks: [start] })
  })

  it('stops the model when the reader stops', async () => {
    fixture.model = failing('silence')
    for await (const chunk of (await streams[name]({})).stream) {
      expect(chunk).toEqual(start)
      break
    }
  })
})

it.each(names.slice(0, 2))('%s ends with an error at a time limit', async (name) => {
  fixture.model = failing('silence')
  const { chunks, error } = await read((await streams[name]({ timeout: 20 })).stream)
  expect(chunks).toHaveLength(1)
  expect(error).toMatchObject({ name: 'BrokenStreamError', text })
})

it.each(
  names
    .slice(2)
    .flatMap((name) =>
      (['lost connection', 'no finish'] as const).map((failure) => [name, failure] as const)
    )
)('%s rejects its result with the same error: %s', async (name, failure) => {
  fixture.model = failing(failure)
  const { stream } = (await streams[name]({})) as {
    stream: ReturnType<AIPromise<string>['stream']>
  }
  const { error } = await read(stream)
  await expect(Promise.resolve(stream.result)).rejects.toBe(error)
})

it.each([
  [{ type: 'error', error: { message: 'Server error' } }, 'Server error'],
  [{ type: 'overloaded_error' }, 'overloaded_error'],
  [{ type: 'error', error: 'plain text' }, 'plain text'],
  [{ code: 7 }, 'unknown reason'],
  [
    {
      get message() {
        throw new Error('no message')
      },
      get status() {
        throw new Error('no status')
      },
    },
    'unknown reason',
  ],
  ['a text', 'a text'],
  [undefined, 'unknown reason'],
])('finds the message in an error of any form: %#', (cause, message) => {
  const error = new BrokenStreamError(cause, 'Once')
  expect(error.message).toBe(`The stream broke off: ${message}`)
  expect(error.cause).toBe(cause)
  expect(error.status).toBeUndefined()
})

it('fails the body of toTextStreamResponse(), and leaves the other parts of the result', async () => {
  fixture.model = failing('error part and finish')
  const options = { model: fixture.model as never, prompt: 'Hi' }
  const result = await streamText(options)
  await expect(result.toTextStreamResponse().text()).rejects.toBeInstanceOf(BrokenStreamError)
  expect(await result.finishReason).toBe('error')
  expect(await result.text).toBe(text)
  const parts: string[] = []
  for await (const { type } of (await streamText(options)).fullStream) parts.push(type)
  expect(parts).toContain('error')
})

it('sees a missing end in a later step too', async () => {
  let calls = 0
  fixture.model = new MockLanguageModelV3({
    doStream: async () => ({
      stream: convertArrayToReadableStream<LanguageModelV3StreamPart>(
        ++calls === 1
          ? [
              { type: 'tool-call', toolCallId: '1', toolName: 'look', input: '{}' },
              { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool' }, usage },
            ]
          : [
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'It is' },
            ]
      ),
    }),
  })
  const { textStream } = await streamText({
    model: 'm',
    prompt: 'Hi',
    maxSteps: 3,
    tools: { look: { inputSchema: jsonSchema({ type: 'object' }), execute: async () => 1 } },
  })
  const { chunks, error } = await read(textStream)
  expect(chunks).toEqual(['It is'])
  expect(error).toMatchObject({ name: 'BrokenStreamError', text: 'It is' })
  expect(calls).toBe(2)
})
