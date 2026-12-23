import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  LanguageModelV3GenerateResult,
  LanguageModelV3Middleware,
  LanguageModelV3StreamPart,
} from '@ai-sdk/provider'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cacheMiddleware } from '../src/index.js'

const timestamp = new Date('2026-01-02T03:04:05Z')
const usage = { inputTokens: { total: 1 }, outputTokens: { total: 1 } }
const file = {
  type: 'file',
  mediaType: 'image/png',
  data: new Uint8Array([0, 255, 128]),
} as const
const textFile = { ...file, data: 'aGk=' }
const result = {
  content: [{ type: 'text', text: '2026-01-02T03:04:05.000Z' }, file, textFile],
  finishReason: { unified: 'stop' },
  usage,
  response: { id: 'r', timestamp },
  warnings: [],
} as unknown as LanguageModelV3GenerateResult
const chunks = [
  { type: 'response-metadata', id: 'r', timestamp },
  { type: 'response-metadata', id: 'no time' },
  file,
  textFile,
  { type: 'finish', finishReason: { unified: 'stop' }, usage },
] as unknown as LanguageModelV3StreamPart[]

let folder: string
beforeEach(() => void (folder = mkdtempSync(join(tmpdir(), 'cache-'))))
afterEach(() => rmSync(folder, { recursive: true }))

const doGenerate = vi.fn(async () => result)
const doStream = vi.fn(async () => ({
  stream: new ReadableStream<LanguageModelV3StreamPart>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    },
  }),
}))

/** Calls the model as a new process does, which reads the cache from the disk */
function call<K extends 'wrapGenerate' | 'wrapStream'>(name: K) {
  const middleware = cacheMiddleware({
    enabled: true,
    store: 'disk',
    diskPath: join(folder, 'cache.json'),
  })
  const input = { doGenerate, doStream, params: { prompt: [] }, model: { modelId: 'm' } }
  return middleware[name]!(input as never) as ReturnType<NonNullable<LanguageModelV3Middleware[K]>>
}

it('gives back dates and bytes of a generated result', async () => {
  await call('wrapGenerate')
  expect(await call('wrapGenerate')).toEqual(result)
  expect(doGenerate).toHaveBeenCalledOnce()
})

it('gives back dates and bytes of a stream', async () => {
  const read = async () => Array.fromAsync((await call('wrapStream')).stream as never)
  await read()
  expect(await read()).toEqual(chunks)
  expect(doStream).toHaveBeenCalledOnce()
})
