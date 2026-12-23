/** The request to the model stops when nobody reads its stream any more, so that it is not paid on */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MockLanguageModelV3 } from 'ai/test'
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider'
import type { BudgetTracker, StreamingAIPromise } from '../src/index.js'
import { ai, withBudget, write } from '../src/index.js'
import { createBatchMap } from '../src/batch-map.js'
import type * as aiProvidersModule from 'ai-providers'

const fixture = vi.hoisted(() => ({ model: undefined as unknown }))
vi.mock('ai-providers', async (importActual) => ({
  ...(await importActual<typeof aiProvidersModule>()),
  model: async () => fixture.model,
}))

const wait = (ms = 2) => new Promise((resolve) => setTimeout(resolve, ms))
const usage = {
  inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5000, text: 5000, reasoning: 0 },
}

/** How many parts the provider sent */
let sent = 0
/** Before the provider answers at all */
let thinks = 0

/** A provider that sends a long answer, and stops as `fetch` does when the request is aborted */
function answering(length = 100) {
  return new MockLanguageModelV3({
    doStream: async ({ abortSignal }) => {
      await wait(thinks)
      abortSignal?.throwIfAborted()
      const parts: LanguageModelV3StreamPart[] = [
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: '1' },
        { type: 'text-delta', id: '1', delta: '{"a":"' },
        ...Array.from({ length }, () => ({ type: 'text-delta' as const, id: '1', delta: 'word ' })),
        { type: 'text-delta', id: '1', delta: '"}' },
        { type: 'text-end', id: '1' },
        { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage },
      ]
      return {
        stream: new ReadableStream({
          start(controller) {
            abortSignal?.addEventListener('abort', () => controller.error(abortSignal.reason))
          },
          async pull(controller) {
            await wait(1)
            if (abortSignal?.aborted) return
            sent++
            const part = parts.shift()
            if (part) controller.enqueue(part)
            else controller.close()
          },
        }),
      }
    },
  })
}
const requests = () => (fixture.model as MockLanguageModelV3).doStreamCalls
const isStopped = () => requests()[0]!.abortSignal?.aborted ?? false

type Stream = StreamingAIPromise<unknown>
type Kind = 'text' | 'object'
type Body = (stream: Stream) => Promise<unknown>
function start(kind: Kind, prompt: unknown, options = {}): Stream {
  if (kind === 'text') return write`${prompt}`.stream(options) as Stream
  const promise = ai`${prompt}` as unknown as { a: unknown; stream(options: object): Stream }
  void promise.a // The model gets a schema with this field
  return promise.stream(options)
}
const places = {
  'outside a map': async (kind: Kind, body: Body, options = {}) =>
    void (await body(start(kind, 'Hi', options))),
  'in a map': async (kind: Kind, body: Body, options = {}) => {
    let failure: { error: unknown } | undefined
    const map = createBatchMap(['Hi'], async (each) => {
      await body(start(kind, each, options)).catch((error) => (failure = { error }))
      return 'done'
    })
    await map.resolve()
    if (failure) throw failure.error
  },
}
async function readSome(stream: AsyncIterable<unknown>, most: number) {
  let count = 0
  for await (const _ of stream) if (++count >= most) break
}

const unhandled = vi.fn()
beforeEach(() => {
  sent = 0
  thinks = 0
  fixture.model = answering()
  unhandled.mockClear()
  process.on('unhandledRejection', unhandled)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(async () => {
  await wait(10)
  process.off('unhandledRejection', unhandled)
  expect(console.error).not.toHaveBeenCalled()
  vi.restoreAllMocks()
  expect(unhandled).not.toHaveBeenCalled()
})

const cases = (Object.keys(places) as Array<keyof typeof places>).flatMap((place) =>
  (['text', 'object'] as const).map((kind) => [place, kind] as const)
)
describe.each(cases)('%s, %s', (place, kind) => {
  const run = (body: Body, options?: object) => places[place](kind, body, options)

  it('stops with the last reader', () =>
    run(async (stream) => {
      await Promise.all([readSome(stream, 1), readSome(stream, 4)])
      expect(isStopped()).toBe(true)
      const before = sent
      await wait(30)
      expect(sent).toBe(before)
      expect(sent).toBeLessThan(30)
      await expect(Promise.resolve(stream.result)).rejects.toThrow('stopped before the end')
      expect(requests()).toHaveLength(1)
    }))

  it('goes on for the result', () =>
    run(async (stream) => {
      const result = stream.result.then((value) => value)
      await readSome(stream, 1)
      await result
      expect(isStopped()).toBe(false)
    }))

  it('does not stop a request that is done', () =>
    run(async (stream) => {
      await readSome(stream, Infinity)
      await readSome(stream, 1)
      expect(isStopped()).toBe(false)
    }))

  it('stops when readers leave before the first part', () => {
    thinks = 20
    return run(async (stream) => {
      const iterator = stream[Symbol.asyncIterator]()
      const first = iterator.next().catch(() => {})
      await vi.waitFor(() => expect(requests()).toHaveLength(1))
      const other = stream[Symbol.asyncIterator]()
      void other.next().catch(() => {})
      await Promise.all([first, iterator.return!(), other.return!()])
      expect(isStopped()).toBe(true)
    })
  })

  it('still stops with the signal of the caller', () => {
    const controller = new AbortController()
    const body: Body = async (stream) => {
      let count = 0
      for await (const _ of stream) if (++count === 2) controller.abort()
    }
    const reading = run(body, { abortSignal: controller.signal })
    return reading
      .catch((error) => {
        // Only in a map, an aborted stream is an error
        expect(place).toBe('in a map')
        expect(error.message).toContain('aborted')
      })
      .then(() => {
        expect(isStopped()).toBe(true)
        expect(sent).toBeLessThan(30)
      })
  })

  it('counts an estimate in the budget, once and for good', async () => {
    let tracker!: BudgetTracker
    await withBudget({}, async (budget) => {
      tracker = budget
      await run((stream) => readSome(stream, 4))
    })
    const total = tracker.getTotalTokens()
    expect(total).toBeGreaterThan(3)
    expect(total).toBeLessThan(200)
    await wait(20)
    expect(tracker.getTotalTokens()).toBe(total)
    expect(tracker['pending'].size).toBe(0)
  })
})

it('counts the real usage if it was there when the reader stopped', async () => {
  fixture.model = answering(1)
  const total = await withBudget({}, async (tracker) => {
    const iterator = start('text', 'Hi').textStream[Symbol.asyncIterator]()
    for (let i = 0; i < 3; i++) await iterator.next()
    await wait(30) // The AI SDK reads ahead
    await iterator.return!()
    await wait()
    return tracker.getTotalTokens()
  })
  expect(total).toBe(6000)
})

it('does not stop the request of the other stream', async () => {
  const stream = start('object', 'Hi')
  const objects: unknown[] = []
  const reading = (async () => {
    for await (const part of stream.partialObjectStream) objects.push(part)
  })()
  await vi.waitFor(() => expect(objects.length).toBeGreaterThan(0))
  await readSome(stream.textStream, 1)
  await reading
  expect(objects.at(-1)).toEqual({ a: 'word '.repeat(100) })
  expect(requests().map(({ abortSignal }) => abortSignal!.aborted)).toEqual([false, true])
})
