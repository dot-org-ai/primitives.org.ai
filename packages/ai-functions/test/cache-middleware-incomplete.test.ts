/** An answer that is not complete is not kept, so that a new try asks the model again */
import type { LanguageModelV3GenerateResult, LanguageModelV3StreamPart } from '@ai-sdk/provider'
import { expect, it, vi } from 'vitest'
import { cacheMiddleware, type CacheMiddlewareStore } from '../src/index.js'

const usage = { inputTokens: { total: 1 }, outputTokens: { total: 1 } }
const text = { type: 'text-delta', id: '1', delta: 'Hi' }
const finish = (finishReason: unknown) => ({ type: 'finish', finishReason, usage })
const reason = (unified: string, raw?: string) => ({ unified, raw })

/** How often two readings in a row ask the model */
async function requests(kind: 'stream' | 'generate', parts: unknown[], most = Infinity) {
  const middleware = cacheMiddleware({ enabled: true })
  const doStream = vi.fn(async () => ({
    stream: new ReadableStream<LanguageModelV3StreamPart>({
      start(controller) {
        for (const part of parts) controller.enqueue(part as LanguageModelV3StreamPart)
        controller.close()
      },
    }),
  }))
  const doGenerate = vi.fn(async () => parts[0] as LanguageModelV3GenerateResult)
  const input = { doGenerate, doStream, params: { prompt: [] }, model: { modelId: 'm' } } as never
  for (let i = 0; i < 2; i++) {
    if (kind === 'generate') {
      expect(await middleware.wrapGenerate!(input)).toEqual(parts[0])
      continue
    }
    const read: unknown[] = []
    for await (const part of (await middleware.wrapStream!(input)).stream) {
      if (read.push(part) >= most) break
    }
    expect(read).toEqual(parts.slice(0, most))
  }
  return (kind === 'stream' ? doStream : doGenerate).mock.calls.length
}

it.each([
  ['closed before its end', [text]],
  ['had an error', [text, { type: 'error', error: 'lost' }, finish(reason('stop', 'stop'))]],
  ['ended with an error', [text, finish(reason('error', 'x'))]],
  ['ended without a reason', [text, finish(reason('other'))]],
  ['ended without a reason, of an older package', [text, finish('unknown')]],
  ['was cut off', [text, finish(reason('length', 'max_tokens'))]],
  ['was cut off, of an older package', [text, finish('length')]],
  ['had no more room', [text, finish(reason('other', 'model_context_window_exceeded'))]],
])('does not keep a stream that %s', async (_, parts) => {
  expect(await requests('stream', parts)).toBe(2)
})

it('does not keep a stream that the reader stopped', async () => {
  expect(await requests('stream', [text, finish(reason('stop', 'stop'))], 1)).toBe(2)
})

it.each([reason('stop', 'stop'), reason('tool-calls'), reason('other', 'pause'), 'stop'])(
  'keeps an answer with the reason %j',
  async (finishReason) => {
    expect(await requests('stream', [text, finish(finishReason)])).toBe(1)
    expect(await requests('generate', [{ content: [], finishReason, usage }])).toBe(1)
  }
)

it.each([
  { finishReason: reason('length', 'max_tokens') },
  { finishReason: reason('error') },
  { finishReason: 'length' },
  {
    finishReason: reason('other'),
    response: { body: { stop_reason: 'model_context_window_exceeded' } },
  },
])('does not keep an answer that ended with %j', async (end) => {
  expect(await requests('generate', [{ content: [], usage, ...end }])).toBe(2)
})

it('does not keep what the provider sent beside the parts', async () => {
  const kept: Array<{ streamChunks: unknown[] }> = []
  const store = { get: () => undefined, set: (_: string, entry: never) => void kept.push(entry) }
  const parts = [{ type: 'raw', rawValue: { a: 1 } }, text, finish(reason('stop', 'stop'))]
  const { stream } = await cacheMiddleware({ enabled: true, store: store as never }).wrapStream!({
    doStream: async () => ({ stream: ReadableStream.from(parts) }),
    params: { prompt: [] },
    model: { modelId: 'm' },
  } as never)
  expect(await Array.fromAsync(stream as never)).toEqual(parts)
  expect(kept.map(({ streamChunks }) => streamChunks)).toEqual([parts.slice(1)])
})

it('asks again for a part that an older version kept', async () => {
  const entries = new Map<string, unknown>()
  const store = {
    get: () => ({ streamChunks: [text], createdAt: Date.now() }),
    set: (key: string, value: unknown) => void entries.set(key, value),
    delete: () => {},
  } as unknown as CacheMiddlewareStore
  const parts = [text, finish(reason('stop', 'stop'))]
  const doStream = async () => ({ stream: ReadableStream.from(parts) })
  const { stream } = await cacheMiddleware({ enabled: true, store }).wrapStream!({
    doStream,
    params: { prompt: [] },
    model: { modelId: 'm' },
  } as never)
  expect(await Array.fromAsync(stream as never)).toEqual(parts)
  expect(entries.size).toBe(1)
})

it('keeps the answers of calls that alternate between a stream and none', async () => {
  const middleware = cacheMiddleware({ enabled: true, keyHash: () => 'k' })
  const parts = [text, finish(reason('stop', 'stop'))]
  const doStream = vi.fn(async () => ({ stream: ReadableStream.from(parts) }))
  const result = { content: [], finishReason: reason('stop', 'stop'), usage }
  const doGenerate = vi.fn(async () => result)
  const input = { doGenerate, doStream, params: { prompt: [] }, model: { modelId: 'm' } } as never
  for (let i = 0; i < 3; i++) {
    const { stream } = await middleware.wrapStream!(input)
    expect(await Array.fromAsync(stream as never)).toEqual(parts)
    expect(await middleware.wrapGenerate!(input)).toEqual(result)
  }
  expect(doStream).toHaveBeenCalledOnce()
  expect(doGenerate).toHaveBeenCalledOnce()
})
