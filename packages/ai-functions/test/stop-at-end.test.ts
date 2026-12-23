/** The reader stops after the last chunk, while the AI SDK still says why the answer ended */
import { expect, it, vi } from 'vitest'
import { MockLanguageModelV3, convertArrayToReadableStream } from 'ai/test'
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider'
import { write } from '../src/index.js'
import { createBatchMap } from '../src/batch-map.js'
import type * as aiProvidersModule from 'ai-providers'
import type * as outputLimitModule from '../src/output-limit.js'

const fixture = vi.hoisted(() => ({ model: undefined as unknown }))
vi.mock('ai-providers', async (importActual) => ({
  ...(await importActual<typeof aiProvidersModule>()),
  model: async () => fixture.model,
}))

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const isAborted = () =>
  (fixture.model as MockLanguageModelV3).doStreamCalls[0]!.abortSignal?.aborted ?? false
const isWaiting = vi.hoisted(() => vi.fn())
/** As with a slow end: an abort until then hides the reason */
vi.mock('../src/output-limit.js', async (importActual) => {
  const actual = await importActual<typeof outputLimitModule>()
  return {
    ...actual,
    streamEnd: async (result: Parameters<typeof actual.streamEnd>[0]) => {
      isWaiting()
      await wait(60)
      return isAborted() ? {} : actual.streamEnd(result)
    },
  }
})

it.each(['length', 'stop'] as const)('is no answer when the reason is %s', async (reason) => {
  isWaiting.mockClear()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  fixture.model = new MockLanguageModelV3({
    doStream: async () => ({
      stream: convertArrayToReadableStream<LanguageModelV3StreamPart>([
        { type: 'text-start', id: '1' },
        { type: 'text-delta', id: '1', delta: 'Once ' },
        { type: 'text-delta', id: '1', delta: 'upon' },
        { type: 'text-end', id: '1' },
        {
          type: 'finish',
          finishReason: { unified: reason, raw: reason },
          usage: {
            inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 1, text: 1, reasoning: 0 },
          },
        },
      ]),
    }),
  })
  const outcome = await createBatchMap(['Hi'], async (each) => {
    const promise = write`${each}`
    for await (const _ of promise.stream()) {
      await vi.waitFor(() => expect(isWaiting).toHaveBeenCalled(), 10_000)
      break
    }
    expect(isAborted()).toBe(true)
    await wait(80) // Until the stream could have become the answer
    return await promise.then(
      (value) => `answer: ${value}`,
      (error: Error) => error.message
    )
  }).resolve()
  expect(outcome).toEqual([expect.stringContaining('stopped before the end')])
})
