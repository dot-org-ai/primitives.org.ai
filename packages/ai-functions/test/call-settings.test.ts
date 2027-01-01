/** The settings of a call reach the model, and an answer that was cut off does not look complete. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NoObjectGeneratedError, simulateReadableStream, stepCountIs } from 'ai'
import { MockLanguageModelV3 } from 'ai/test'
import { z } from 'zod'
import {
  generateObject,
  generateText,
  is,
  list,
  OutputLimitError,
  streamObject,
  streamText,
  withRetry,
  write,
} from '../src/index.js'
import { limitErrorOf } from '../src/output-limit.js'
import { generate } from '../src/primitives.js'
import { AIPromise, createTextPromise } from '../src/ai-promise.js'
import { createBatchMap } from '../src/batch-map.js'
import { configureMemoryAdapter, memoryAdapter } from '../src/batch/memory.js'
import type * as aiProvidersModule from 'ai-providers'

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
}
type End = 'stop' | 'length' | 'tool-calls'

/** A model that always gives this answer */
function answering(text: string, end: End = 'stop') {
  const finishReason = { unified: end, raw: end }
  const call = { type: 'tool-call' as const, toolCallId: '1', toolName: 'look', input: '{}' }
  const isCall = end === 'tool-calls'
  return new MockLanguageModelV3({
    doGenerate: async () => ({
      content: [isCall ? call : { type: 'text', text }],
      finishReason,
      usage,
      warnings: [],
    }),
    doStream: async () => ({
      stream: simulateReadableStream({
        initialDelayInMs: null,
        chunkDelayInMs: null,
        chunks: [
          { type: 'stream-start' as const, warnings: [] },
          ...(isCall
            ? [call]
            : [
                { type: 'text-start' as const, id: '1' },
                { type: 'text-delta' as const, id: '1', delta: text },
                { type: 'text-end' as const, id: '1' },
              ]),
          { type: 'finish' as const, finishReason, usage },
        ],
      }),
    }),
  })
}

const named = vi.hoisted(() => ({ model: undefined as unknown }))
vi.mock('ai-providers', async (importActual) => ({
  ...(await importActual<typeof aiProvidersModule>()),
  model: async () => named.model,
}))

const all = async <T>(items: AsyncIterable<T>) => {
  const found: T[] = []
  for await (const item of items) found.push(item)
  return found
}

const schema = z.object({ a: z.string() })
const functions = {
  generateText: (options: object) => generateText(options as never),
  streamText: async (options: object) => all((await streamText(options as never)).textStream),
  generateObject: (options: object) => generateObject({ schema, ...options } as never),
  streamObject: async (options: object) =>
    all((await streamObject({ schema, ...options } as never)).partialObjectStream),
}
const names = Object.keys(functions) as Array<keyof typeof functions>
const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

beforeEach(() => warn.mockClear())
afterEach(() => configureMemoryAdapter({}))

describe.each(names)('the settings of %s()', (name) => {
  const send = async (options: object) => {
    const model = answering('{"a":"b"}')
    await functions[name]({ model, prompt: 'Hi', ...options })
    return (name.startsWith('stream') ? model.doStreamCalls : model.doGenerateCalls)[0]!
  }

  it('sends each one to the model', async () => {
    const settings = {
      temperature: 0.1,
      topP: 0.2,
      topK: 3,
      presencePenalty: 0.4,
      frequencyPenalty: 0.5,
      seed: 6,
      stopSequences: ['END'],
      providerOptions: { anthropic: { effort: 'low' } },
    }
    const { signal } = new AbortController()
    const sent = await send({
      ...settings,
      maxTokens: 700,
      headers: { 'x-test': 'yes' },
      abortSignal: signal,
    })
    expect(sent).toMatchObject({ ...settings, maxOutputTokens: 700, headers: { 'x-test': 'yes' } })
    expect(sent.abortSignal).toBe(signal)
  })

  it('takes the name of the AI SDK for the token limit too, and sets none itself', async () => {
    expect((await send({ maxOutputTokens: 800, maxTokens: 700 })).maxOutputTokens).toBe(800)
    expect((await send({})).maxOutputTokens).toBeUndefined()
  })
})

it.each(names)('%s() tries as often as maxRetries says', async (name) => {
  const fail = vi.fn(async () => {
    throw Object.assign(new Error('busy'), { isRetryable: true })
  })
  const model = new MockLanguageModelV3({ doGenerate: fail, doStream: fail })
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  await functions[name]({ model, prompt: 'Hi', maxRetries: 0 }).catch(() => {})
  log.mockRestore()
  expect(fail).toHaveBeenCalledTimes(1)
})

describe.each(['generateText', 'streamText'] as const)('the tool loop of %s()', (name) => {
  const calls = async (options: object) => {
    const model = answering('', 'tool-calls')
    const tools = { look: { inputSchema: z.object({}), execute: async () => 'seen' } }
    await functions[name]({ model, prompt: 'Hi', tools, ...options })
    return model.doGenerateCalls.length + model.doStreamCalls.length
  }

  it('ends after maxSteps calls of the model', async () => {
    expect(await calls({ maxSteps: 3 })).toBe(3)
    expect(await calls({})).toBe(1)
    // Never without an end
    expect(await calls({ maxSteps: 0 })).toBe(1)
    expect(await calls({ maxSteps: 1.5 })).toBe(2)
  })

  it('follows stopWhen, also with maxSteps', async () => {
    expect(await calls({ stopWhen: stepCountIs(2) })).toBe(2)
    expect(await calls({ stopWhen: stepCountIs(2), maxSteps: 4 })).toBe(2)
  })
})

describe('an answer that was cut off', () => {
  const cut = (text = 'Once upon') => ({ model: answering(text, 'length'), prompt: 'Hi' })

  it('comes with a warning from generateText() and streamText()', async () => {
    const result = await generateText({ ...cut(), maxTokens: 5 })
    expect(result).toMatchObject({ text: 'Once upon', finishReason: 'length' })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toContain('maxTokens: 5')

    const onFinish = vi.fn()
    expect(await functions.streamText({ ...cut(), onFinish })).toEqual(['Once upon'])
    expect(warn).toHaveBeenCalledTimes(2)
    expect(onFinish).toHaveBeenCalledTimes(1)
  })

  it('is an error for an object, even if what there is fits the schema', async () => {
    for (const text of ['{"a":"b', '{"a":"b"}']) {
      const options = { ...cut(text), schema, maxTokens: 5 }
      const error = {
        name: 'OutputLimitError',
        retryable: false,
        text,
        usage: { inputTokens: 1, outputTokens: 1 },
        message: expect.stringContaining('maxTokens: 5'),
      }
      await expect(generateObject(options)).rejects.toMatchObject(error)
      const { partialObjectStream } = await streamObject(options)
      const seen: unknown[] = []
      await expect(
        (async () => {
          for await (const part of partialObjectStream) seen.push(part)
        })()
      ).rejects.toMatchObject(error)
      expect(seen).toEqual([{ a: 'b' }])
    }
  })

  it('also ends at a full context window, which only the raw reason tells', async () => {
    const full = { unified: 'other' as const, raw: 'model_context_window_exceeded' }
    const model = answering('Once upon')
    const { doGenerate } = model
    model.doGenerate = async (options) => ({ ...(await doGenerate(options)), finishReason: full })
    await generateText({ model, prompt: 'Hi' })
    expect(warn.mock.calls[0]![0]).toContain('context window')
    const onFinish = vi.fn()
    const object = generateObject({ model, prompt: 'Hi', schema, onFinish } as never)
    await expect(object).rejects.toMatchObject({ name: 'OutputLimitError', reason: full.raw })
    expect(onFinish).toHaveBeenCalledOnce()
    // Older packages give only the answer of the provider
    model.doGenerate = async (options) => ({
      ...(await doGenerate(options)),
      finishReason: { unified: 'other', raw: undefined },
      response: { body: { stop_reason: full.raw } },
    })
    named.model = model
    await expect(generateObject({ model, prompt: 'Hi', schema })).rejects.toMatchObject({
      name: 'OutputLimitError',
      reason: full.raw,
      text: 'Once upon',
    })
    await expect(generate('text', 'Hi')).rejects.toMatchObject({
      name: 'OutputLimitError',
      reason: full.raw,
    })
  })

  it('tells the tokens of all steps', async () => {
    const [call, end] = [answering('', 'tool-calls'), answering('{"a":"b', 'length')]
    const answers = [call, end]
    const model = answering('')
    model.doGenerate = async (options) => answers.shift()!.doGenerate(options)
    const tools = { look: { inputSchema: z.object({}), execute: async () => 'seen' } }
    const object = generateObject({ model, prompt: 'Hi', schema, tools, maxSteps: 3 } as never)
    await expect(object).rejects.toMatchObject({
      name: 'OutputLimitError',
      usage: { inputTokens: 2, outputTokens: 2 },
    })
  })

  // Only newer versions of the AI SDK throw this error for a cut-off object, and the lockfile can
  // have an older one
  describe('in an error of the AI SDK', () => {
    const failed = (finishReason: End, body?: object) =>
      new NoObjectGeneratedError({
        text: '{"a":"b',
        finishReason,
        usage: { inputTokens: 1 } as never,
        response: { id: '1', modelId: 'm', timestamp: new Date(), body } as never,
      })

    it('becomes an OutputLimitError', () => {
      const error = failed('length')
      const found = limitErrorOf(error, undefined, 5)
      expect(found).toBeInstanceOf(OutputLimitError)
      expect(found).toMatchObject({
        text: '{"a":"b',
        reason: 'length',
        usage: { inputTokens: 1 },
        cause: error,
        retryable: false,
        message: expect.stringContaining('maxTokens: 5'),
      })
      const end = { finishReason: 'length', totalUsage: { inputTokens: 3 } }
      expect(limitErrorOf(error, end)).toMatchObject({ usage: { inputTokens: 3 } })
    })

    it('finds a full context window in what the provider said', () => {
      const reason = 'model_context_window_exceeded'
      const error = failed('stop')
      expect(limitErrorOf(error, { rawFinishReason: reason })).toMatchObject({ reason })
      expect(limitErrorOf(failed('stop', { stop_reason: reason }), undefined)).toMatchObject({
        reason,
      })
    })

    it('stays as it is if the answer was not cut off, or if it is another error', () => {
      const [complete, other] = [failed('stop'), new Error('busy')]
      expect(limitErrorOf(complete, { finishReason: 'stop' })).toBe(complete)
      expect(limitErrorOf(other, { finishReason: 'length' })).toBe(other)
      expect(limitErrorOf('busy', { finishReason: 'length' })).toBe('busy')
    })
  })

  it('is no OutputLimitError when the answer ended, but does not fit', async () => {
    const error = await generateObject({ model: answering('{"b":1}'), prompt: 'Hi', schema }).catch(
      (error) => error
    )
    expect(error.name).toBe('AI_NoObjectGeneratedError')
  })

  it('is the same error for every function that asks for an object, and is not tried again', async () => {
    const model = answering('{"answer":"tr', 'length')
    named.model = model
    const error = { name: 'OutputLimitError', text: '{"answer":"tr' }
    await expect(is`true`).rejects.toMatchObject(error)
    await expect(list`names`).rejects.toMatchObject(error)
    const answers = createBatchMap(['a'], (name) => is`${name}`, { immediate: true })
    await expect(answers.resolve()).rejects.toMatchObject(error)
    expect(model.doGenerateCalls).toHaveLength(3)
    await expect(
      withRetry(() => generateObject({ model, prompt: 'Hi', schema }), { baseDelay: 1 })
    ).rejects.toMatchObject(error)
    expect(model.doGenerateCalls).toHaveLength(4)
  })

  it('is an error where the caller gets only the text', async () => {
    named.model = answering('Once upon', 'length')
    const usage = { inputTokens: 1, outputTokens: 1 }
    const error = { name: 'OutputLimitError', text: 'Once upon', usage, retryable: false }
    await expect(generate('text', 'Hi', { maxTokens: 5 })).rejects.toMatchObject(error)
    const stream = createTextPromise('Hi', { maxTokens: 5 }).stream()
    const result = Promise.resolve(stream.result).catch((reason: unknown) => reason)
    await expect(all(stream)).rejects.toMatchObject(error)
    expect(await result).toMatchObject(error)
    await expect(write`a story`).rejects.toThrow(OutputLimitError)
    const stories = createBatchMap(['a'], (name) => write`about ${name}`, { immediate: true })
    await expect(Promise.resolve(stories)).rejects.toMatchObject(error)
  })

  it.each(['text', 'object'] as const)(
    'fails a stream of %s each time that it is read, and leaves no rejection unhandled',
    async (type) => {
      named.model = answering('{"a":"b"}', 'length')
      const unhandled = vi.fn()
      process.on('unhandledRejection', unhandled)
      const stream = new AIPromise('Hi', { type, baseSchema: { a: 'A' } }).stream()
      await expect(all(stream)).rejects.toThrow(OutputLimitError)
      await expect(all(stream)).rejects.toThrow(OutputLimitError)
      await new Promise((resolve) => setTimeout(resolve, 5))
      process.off('unhandledRejection', unhandled)
      expect(unhandled).not.toHaveBeenCalled()
    }
  )

  it('fails in a batch in memory', async () => {
    named.model = answering('Once upon', 'length')
    const items = [{ id: '1', prompt: 'Hi', status: 'pending' as const }]
    const { completion } = await memoryAdapter.submit(items, { provider: 'openai' })
    expect(await completion).toMatchObject([
      { status: 'failed', result: 'Once upon', error: expect.stringContaining('cut off') },
    ])
  })
})

it('reports no usage for a batch in memory, which does not count it', async () => {
  configureMemoryAdapter({ handler: async () => 'done' })
  const items = [{ id: '1', prompt: 'Hi', status: 'pending' as const }]
  const { completion } = await memoryAdapter.submit(items, { provider: 'openai' })
  expect(await completion).toEqual([
    { id: '1', customId: '1', status: 'completed', result: 'done' },
  ])
})
