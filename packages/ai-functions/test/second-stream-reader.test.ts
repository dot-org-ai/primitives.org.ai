/** Several readers of one `.stream()`: each gets the whole stream, or an error. Never a silent end. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MockLanguageModelV3 } from 'ai/test'
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider'
import type { StreamingAIPromise } from '../src/ai-promise.js'
import { createBatchMap } from '../src/batch-map.js'
import { ai, write } from '../src/index.js'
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
const lost = new Error('connection lost')
const wait = (ms = 2) => new Promise((resolve) => setTimeout(resolve, ms))

/** A model that sends a part every few milliseconds */
function answering(deltas: string[], end: 'finish' | 'lost' = 'finish') {
  return new MockLanguageModelV3({
    doStream: async () => {
      const parts: LanguageModelV3StreamPart[] = [
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: '1' },
        ...deltas.map((delta) => ({ type: 'text-delta' as const, id: '1', delta })),
      ]
      if (end === 'finish') {
        const finishReason = { unified: 'stop' as const, raw: 'stop' }
        parts.push({ type: 'text-end', id: '1' }, { type: 'finish', finishReason, usage })
      }
      return {
        stream: new ReadableStream({
          async pull(controller) {
            await wait()
            const part = parts.shift()
            if (part) controller.enqueue(part)
            else if (end === 'lost') controller.error(lost)
            else controller.close()
          },
        }),
      }
    },
  })
}
const requests = () => (fixture.model as MockLanguageModelV3).doStreamCalls.length

type Stream = StreamingAIPromise<unknown>
type Kind = 'text' | 'object'
const DELTAS = { text: ['a', 'b', 'c', 'd'], object: ['{"a":"', 'b', 'c', 'd"}'] }
const WHOLE = { text: 'abcd', object: { a: 'bcd' } }
const start = (kind: Kind, prompt: unknown): Stream => {
  if (kind === 'text') return write`${prompt}`.stream() as Stream
  const promise = ai`${prompt}` as unknown as { a: unknown; stream(): Stream }
  void promise.a // The model gets a schema with this field
  return promise.stream()
}
const readerOf = (stream: Stream, kind: Kind): AsyncIterable<unknown> =>
  kind === 'text' ? stream.textStream : stream.partialObjectStream

/** What a reader gets: all of it, or what there was before the error. It can stop after some chunks. */
async function read(stream: AsyncIterable<unknown>, { most = Infinity, slow = 0 } = {}) {
  const chunks: unknown[] = []
  try {
    for await (const chunk of stream) {
      chunks.push(chunk)
      if (chunks.length >= most) break
      if (slow) await wait(slow)
    }
  } catch (error) {
    return { chunks, error }
  }
  return { chunks }
}
const whole = (kind: Kind, { chunks }: { chunks: unknown[] }) =>
  kind === 'text' ? chunks.join('') : chunks.at(-1)

const places = {
  'outside a map': async (kind: Kind, body: (stream: Stream) => Promise<unknown>) => {
    await body(start(kind, 'Hi'))
  },
  'in a map': async (kind: Kind, body: (stream: Stream) => Promise<unknown>) => {
    let failure: { error: unknown } | undefined
    const map = createBatchMap(['Hi'], async (each) => {
      await body(start(kind, each)).catch((error) => (failure = { error }))
      return 'done'
    })
    // The map can fail for a stream that was stopped
    await map.resolve().catch(() => {})
    if (failure) throw failure.error
  },
}

const unhandled = vi.fn()
beforeEach(() => {
  unhandled.mockClear()
  process.on('unhandledRejection', unhandled)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(async () => {
  await wait(10)
  process.off('unhandledRejection', unhandled)
  vi.restoreAllMocks()
  expect(unhandled).not.toHaveBeenCalled()
})

const cases = (Object.keys(places) as Array<keyof typeof places>).flatMap((place) =>
  (['text', 'object'] as const).map((kind) => [place, kind] as const)
)
describe.each(cases)('%s, %s', (place, kind) => {
  const run = (body: (stream: Stream) => Promise<unknown>) => places[place](kind, body)
  beforeEach(() => void (fixture.model = answering(DELTAS[kind])))

  it.each([0, 5])('a reader gets all of it after %d ms of the result', (ms) =>
    run(async (stream) => {
      const result = stream.result.then((value) => value)
      await wait(ms)
      const got = await read(readerOf(stream, kind))
      expect(got).not.toHaveProperty('error')
      expect(whole(kind, got)).toEqual(WHOLE[kind])
      expect(await result).toEqual(WHOLE[kind])
      expect(requests()).toBe(1)
    })
  )

  it('readers at once, a slow one, a later one and the stream itself all get the same', () =>
    run(async (stream) => {
      const reader = readerOf(stream, kind)
      const all = [read(reader), read(reader, { slow: 5 }), read(stream)]
      await wait(8)
      all.push(read(reader))
      const got = await Promise.all(all)
      got.push(await read(reader))
      for (const each of got) expect(each).toEqual(got[0])
      expect(whole(kind, got[0]!)).toEqual(WHOLE[kind])
      expect(requests()).toBe(1)
    }))

  it.each(['the first', 'the second'])('goes on for the other when %s one stops', (who) =>
    run(async (stream) => {
      const reader = readerOf(stream, kind)
      const limits = who === 'the first' ? [1, Infinity] : [Infinity, 1]
      const both = await Promise.all(limits.map((most) => read(reader, { most })))
      const [stopping, other] = who === 'the first' ? both : both.reverse()
      expect(stopping!.chunks).toHaveLength(1)
      expect(other).not.toHaveProperty('error')
      expect(whole(kind, other!)).toEqual(WHOLE[kind])
      expect(await stream.result).toEqual(WHOLE[kind])
    })
  )

  it('goes on for the result, whenever that was asked for', () =>
    run(async (stream) => {
      const reader = readerOf(stream, kind)
      const iterator = reader[Symbol.asyncIterator]()
      await iterator.next()
      const result = stream.result.then((value) => value)
      await iterator.return!()
      expect(await result).toEqual(WHOLE[kind])
    }))

  it('gives the result although a reader stays where it is', () =>
    run(async (stream) => {
      await readerOf(stream, kind)[Symbol.asyncIterator]().next()
      expect(await stream.result).toEqual(WHOLE[kind])
    }))

  it('stops when the last reader stops, and tells later ones', () =>
    run(async (stream) => {
      const reader = readerOf(stream, kind)
      await Promise.all([read(reader, { most: 1 }), read(reader, { most: 2 })])
      await wait(10)
      const { chunks, error } = await read(reader)
      expect(chunks.length).toBeGreaterThanOrEqual(2)
      expect(error).toMatchObject({ message: expect.stringContaining('stopped before the end') })
      await expect(Promise.resolve(stream.result)).rejects.toBe(error)
      expect(requests()).toBe(1)
    }))

  it('every reader gets an error of the source, after what there was', () =>
    run(async (stream) => {
      fixture.model = answering(DELTAS[kind].slice(0, 2), 'lost')
      const reader = readerOf(stream, kind)
      const got = await Promise.all([read(reader), read(reader, { slow: 5 })])
      got.push(await read(reader))
      for (const { chunks, error } of got) {
        expect(chunks).toEqual(got[0]!.chunks)
        expect(chunks.length).toBeGreaterThan(0)
        expect(error).toMatchObject({ name: 'BrokenStreamError', cause: lost })
        expect(error).toBe(got[0]!.error)
      }
    }))
})

/** The result is that of the stream that somebody read first. The other one is a request of its own. */
describe.each(Object.keys(places) as Array<keyof typeof places>)(
  'the other stream, %s',
  (place) => {
    const objectsFirst = (body: (stream: Stream, reading: Promise<unknown>) => Promise<unknown>) =>
      places[place]('object', async (stream) => {
        const reading = read(stream.partialObjectStream)
        await vi.waitFor(() => expect(requests()).toBe(1), { interval: 1, timeout: 10_000 })
        await body(stream, reading)
      })
    // Long enough to be still open when the other one ends
    const LONG = ['{"a":"', ...Array.from({ length: 30 }, () => 'x'), '"}']
    const LONG_WHOLE = { a: 'x'.repeat(30) }
    beforeEach(() => void (fixture.model = answering(LONG)))

    it('can stop without an effect on the result', () =>
      objectsFirst(async (stream, reading) => {
        await read(stream.textStream, { most: 1 })
        expect(whole('object', (await reading) as never)).toEqual(LONG_WHOLE)
        expect(await stream.result).toEqual(LONG_WHOLE)
      }))

    it('can fail without an effect on the result', () =>
      objectsFirst(async (stream, reading) => {
        fixture.model = answering(['x'], 'lost')
        const { error } = await read(stream.textStream)
        expect(error).toMatchObject({ name: 'BrokenStreamError' })
        await reading
        expect(await stream.result).toEqual(LONG_WHOLE)
      }))

    it('does not give the result when it ends first', () =>
      objectsFirst(async (stream) => {
        fixture.model = answering(['{}'])
        expect((await read(stream.textStream)).chunks).toEqual(['{}'])
        expect(await stream.result).toEqual(LONG_WHOLE)
      }))

    it('does not save the result when the first one stops', () =>
      places[place]('object', async (stream) => {
        await read(stream.partialObjectStream, { most: 1 })
        expect((await read(stream.textStream)).chunks.join('')).toBe(LONG.join(''))
        await expect(Promise.resolve(stream.result)).rejects.toThrow('stopped before the end')
      }))
  }
)

it('is not the answer of a promise in a map, whenever it ends', async () => {
  fixture.model = answering(DELTAS.object)
  const answers = await createBatchMap(['Hi'], async (each) => {
    const promise = ai`${each}` as unknown as PromiseLike<unknown> & {
      a: unknown
      stream(): Stream
    }
    void promise.a
    const stream = promise.stream()
    const reading = read(stream.partialObjectStream)
    await vi.waitFor(() => expect(requests()).toBe(1), { interval: 1, timeout: 10_000 })
    const other = read(stream.textStream)
    await Promise.all([reading, other])
    return JSON.stringify(await promise)
  }).resolve()
  expect(answers).toEqual([JSON.stringify(WHOLE.object)])
})

/** In a map, `await promise` gives what the promise gives without a stream, whatever was read before */
describe('a promise in a map, after its streams', () => {
  const inMap = async (
    kind: Kind,
    body: (stream: Stream, answer: () => Promise<unknown>) => Promise<unknown>
  ) => {
    fixture.model = answering(DELTAS[kind])
    const [answer] = (await createBatchMap(['Hi'], async (each) => {
      const promise = (kind === 'text' ? write`${each}` : ai`${each}`) as unknown as {
        a: unknown
        stream(): Stream
      }
      if (kind === 'object') void promise.a
      return body(promise.stream(), async () => await (promise as unknown as Promise<unknown>))
    }).resolve()) as unknown[]
    return answer
  }
  const all = Infinity

  it.each([
    ['textStream', all, 'partialObjectStream', 2],
    ['textStream', 1, 'partialObjectStream', 2],
    ['partialObjectStream', all, 'textStream', 2],
    // The promise asks for itself, because the text is no object
    ['textStream', all, undefined, 2],
    ['textStream', 1, undefined, 2],
    ['partialObjectStream', all, undefined, 1],
    [undefined, all, undefined, 1],
  ] as const)('is the object after %s (%d) and %s', async (first, most, second, count) => {
    const answer = await inMap('object', async (stream, answer) => {
      if (first) await read(stream[first], { most })
      if (second) await read(stream[second])
      return answer()
    })
    expect(answer).toEqual(WHOLE.object)
    expect(requests()).toBe(count)
  })

  it('waits for the objects that are on their way, also when the text stops meanwhile', async () => {
    const answer = await inMap('object', async (stream, answer) => {
      const text = read(stream.textStream, { most: 3 })
      await vi.waitFor(() => expect(requests()).toBe(1), { interval: 1, timeout: 10_000 })
      const objects = read(stream.partialObjectStream)
      const value = await answer()
      await Promise.all([text, objects])
      return value
    })
    expect(answer).toEqual(WHOLE.object)
    expect(requests()).toBe(2)
  })

  it('makes no request of its own when nobody waits for it', async () => {
    await inMap('object', async (stream) => (await read(stream.textStream)).chunks.length)
    expect(requests()).toBe(1)
  })

  it.each([all, 1])('is the text of the other stream too, after %d chunks', async (most) => {
    fixture.model = answering(DELTAS.text)
    const answer = await inMap('text', async (stream, answer) => {
      await read(stream.textStream, { most })
      fixture.model = answering(['{"text":"', 'other', '"}'])
      await read(stream.partialObjectStream)
      return answer()
    })
    expect(answer).toBe(most === all ? 'abcd' : 'other')
  })

  it.each(['partialObjectStream', undefined] as const)(
    'fails with the error of the text that was read first, then %s',
    async (second) => {
      const failing = inMap('object', async (stream, answer) => {
        fixture.model = answering(['x'], 'lost')
        await read(stream.textStream)
        if (second) await read(stream[second])
        return answer()
      })
      await expect(failing).rejects.toThrow('connection lost')
    }
  )

  it('is the object when the text fails while the objects are on their way', async () => {
    const answer = await inMap('object', async (stream, answer) => {
      const textModel = answering(['x', 'y'], 'lost')
      const objectModel = fixture.model
      fixture.model = textModel
      const text = read(stream.textStream)
      await vi.waitFor(() => expect(textModel.doStreamCalls).toHaveLength(1), {
        interval: 1,
        timeout: 10_000,
      })
      fixture.model = objectModel
      const objects = read(stream.partialObjectStream)
      expect((await text).error).toMatchObject({ name: 'BrokenStreamError' })
      const value = await answer()
      await objects
      return value
    })
    expect(answer).toEqual(WHOLE.object)
  })

  it('fails when its objects were stopped, whatever the text is', async () => {
    const failing = inMap('object', async (stream, answer) => {
      await read(stream.partialObjectStream, { most: 1 })
      await read(stream.textStream)
      return answer()
    })
    await expect(failing).rejects.toThrow('stopped before the end')
  })
})
