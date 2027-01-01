/** `await` and `.then()` in the callback of `.map()` */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBatchMap } from '../src/batch-map.js'
import { configureMemoryAdapter } from '../src/batch/memory.js'
import { registerFlexAdapter } from '../src/batch-queue.js'
import { ai, configure, is, list, write } from '../src/index.js'
import { generateObject, generateText, streamObject, streamText } from '../src/generate.js'
import { configureLogger, resetLogger } from '../src/logger.js'

vi.mock('../src/generate.js', () => ({
  generateObject: vi.fn(),
  generateText: vi.fn(),
  streamObject: vi.fn(),
  streamText: vi.fn(),
}))

let asked: string[]
const warn = vi.fn()
const answers: Record<string, string> = { answer: 'true', summary: 'S', text: 'T', result: 'R' }
const later = () => new Promise((resolve) => setTimeout(resolve, 2))
const answer = async (prompt: string, schema?: object) => {
  asked.push(prompt)
  await later()
  if (prompt.includes('fail') || (isDown && prompt.includes('down'))) throw new Error('overloaded')
  return schema ? Object.fromEntries(Object.keys(schema).map((key) => [key, answers[key]])) : 'T'
}
beforeEach(() => {
  asked = []
  warn.mockClear()
  configureLogger({ debug() {}, info() {}, error() {}, warn } as never)
  configureMemoryAdapter({ handler: ({ prompt, schema }) => answer(prompt, schema as object) })
  registerFlexAdapter('openai', {
    submitFlex: (items: Array<{ id: string; prompt: string; schema?: object }>) =>
      Promise.all(
        items.map(({ id, prompt, schema }) =>
          answer(prompt, schema).then(
            (result) => ({ id, status: 'completed', result }),
            ({ message }) => ({ id, status: 'failed', error: message })
          )
        )
      ),
  } as never)
  configure({ provider: 'openai', model: 'm' })
  vi.mocked(generateText).mockImplementation(
    async ({ prompt }) => ({ text: await answer(prompt!), finishReason: 'stop' } as never)
  )
  vi.mocked(generateObject).mockImplementation(
    async ({ prompt, schema }) => ({ object: await answer(prompt!, schema as object) } as never)
  )
})

/** What the map gets while the provider is down, and then */
let isDown = false
beforeEach(() => {
  isDown = false
  vi.mocked(streamText).mockImplementation(async ({ prompt }) => {
    const text = (await answer(prompt!)) as string
    return {
      textStream: (async function* () {
        yield text
        await later()
        yield '!'
      })(),
    } as never
  })
  vi.mocked(streamObject).mockImplementation(async ({ prompt, schema }) => {
    const object = await answer(prompt!, schema as object)
    return {
      partialObjectStream: (async function* () {
        yield {}
        yield object
      })(),
    } as never
  })
})
afterEach(() => resetLogger())

describe.each(['immediate', 'flex', 'deferred'] as const)('%s', (batchMode) => {
  beforeEach(() => configure({ batchMode }))
  const names = ['one', 'two']
  const once = () => {
    expect(asked.length).toBeGreaterThan(0)
    expect(asked).toHaveLength(new Set(asked).size)
  }

  it.each<[string, (n: string) => unknown, unknown]>([
    ['await', async (n) => ({ n, good: await is`${n}` }), { good: true }],
    ['a returned promise', async (n) => is`${n}`, true],
    ['then()', (n) => ({ good: is`${n}`.then((good) => !good) }), { good: false }],
    ['Promise.all', (n) => Promise.all([is`${n}`, write`w ${n}`]), [true, 'T']],
    ['resolve()', (n) => ({ good: is`${n}`.resolve() }), { good: true }],
    [
      'await of a field',
      async (n) => ({ s: await (ai`${n}` as unknown as { summary: string }).summary }),
      { s: 'S' },
    ],
    [
      'the promise and its value',
      (n) => {
        const good = is`${n}`
        return { good, bad: good.then((value) => !value) }
      },
      { good: true, bad: false },
    ],
    [
      'an await much later',
      async (n) => {
        const good = is`${n}`
        await later()
        return { good: await good }
      },
      { good: true },
    ],
    [
      'an await for the next prompt',
      async (n) => ({ text: await write`${await is`${n}`} for ${n}` }),
      { text: 'T' },
    ],
  ])('asks once with %s', async (_name, callback, result) => {
    // At once, without a turn between the callbacks and the run
    const results = await createBatchMap(names, callback).resolve()
    if (typeof result === 'object' && !Array.isArray(result))
      expect(results[1]).toMatchObject(result!)
    else expect(results[1]).toEqual(result)
    once()
  })

  it('does not wait for itself', async () => {
    const results = await createBatchMap(names, (n) => {
      const good = is`${n}`
      const text = (async () => {
        await later()
        return (await good) ? 'yes' : 'no'
      })()
      return { good, text, more: write`${n} is ${text}`.then((more) => more) }
    })
    expect(results[0]).toEqual({ good: true, text: 'yes', more: 'T' })
    once()
  })

  it('gives the numbered answers of a callback that returns nothing', async () => {
    const results: unknown[] = await createBatchMap(names, (n) => {
      void is`${n}`.then(() => {})
      void write`w ${n}`
    })
    expect(results[0]).toEqual({ op_0: true, op_1: 'T' })
    once()
  })

  it('leaves an error to the callback that catches it', async () => {
    const results = await createBatchMap(names, async (n) => ({
      n,
      good: await is`fail ${n}`.catch(() => 'unknown'),
    }))
    expect(results[1]).toEqual({ n: 'two', good: 'unknown' })
    once()
  })

  it.each([0, 1])('fails once, and does not ask again, with a late await: %s', async (isLate) => {
    const run = createBatchMap(['one'], (n) => {
      const answer = ai`fail ${n}` as unknown as { summary: Promise<string>; result: string }
      const text = (async () => {
        if (isLate) await later()
        return answer.summary
      })()
      return { n, text, other: write`w ${n}`, result: answer.result }
    })
    const error = (await run.resolve().catch((error) => error)) as Error & { results: unknown }
    expect(error.message).toMatch(
      batchMode === 'immediate' ? /^overloaded/ : /^1 of 2 .*overloaded/
    )
    expect(error.results).toEqual([{ n: 'one', text: undefined, other: 'T', result: undefined }])
    once()
  })

  describe('a second run', () => {
    const start = <T>(callback: (n: string) => T) => {
      isDown = true
      return createBatchMap(['one'], callback)
    }
    /** Runs until the provider is up again */
    const runAgain = async (run: { resolve(): Promise<unknown> }) => {
      await expect(run.resolve()).rejects.toThrow('overloaded')
      await expect(run.resolve()).rejects.toThrow('overloaded')
      isDown = false
      asked = []
      return run.resolve()
    }

    it('has the new answers, and asks only for what failed', async () => {
      const run = start((n) => {
        const { summary } = ai`down ${n}` as unknown as { summary: string }
        return { n, good: is`${n}`, summary, all: [summary], text: write`w ${n}` }
      })
      expect(await runAgain(run)).toEqual([
        { n: 'one', good: true, summary: 'S', all: ['S'], text: 'T' },
      ])
      expect(asked).toEqual(['down one'])
      expect(await run.resolve()).toMatchObject([{ summary: 'S' }])
      expect(asked).toHaveLength(1)
    })

    it('has the new answer that another prompt needs', async () => {
      const run = start((n) => {
        const good = is`down ${n}`
        return { good, text: write`w ${good}` }
      })
      expect(await runAgain(run)).toEqual([{ good: true, text: 'T' }])
      expect(asked).toEqual(['down one', 'w true'])
    })

    it('runs the map in it again', async () => {
      const run = start((n) => ({ n, inner: createBatchMap(['a', 'down'], (m) => write`w ${m}`) }))
      expect(await runAgain(run)).toEqual([{ n: 'one', inner: ['T', 'T'] }])
      expect(asked).toEqual(['w down'])
    })

    it('has the numbered answers', async () => {
      const run = start((n): unknown => {
        void is`down ${n}`
        void write`w ${n}`
        return undefined
      })
      expect(await runAgain(run)).toEqual([{ op_0: true, op_1: 'T' }])
    })

    it.each([0, 1])(
      'fails without a request when the callback awaited it, late: %s',
      async (late) => {
        const run = start(async (n) => {
          const good = is`down ${n}`
          if (late) await new Promise((resolve) => setTimeout(resolve, 1))
          return { good: await good }
        })
        await expect(run.resolve()).rejects.toThrow('overloaded')
        isDown = false
        asked = []
        // The promise of the callback has failed for good
        await expect(run.resolve()).rejects.toThrow('overloaded')
        expect(asked).toEqual([])
      }
    )

    it('goes on after the list and what it has', async () => {
      isDown = true
      vi.mocked(generateObject).mockImplementation(async ({ prompt, schema }) => {
        const object = await answer(prompt!, schema as object)
        return { object: prompt === 'names' ? { items: ['one', 'down'] } : object } as never
      })
      const run = list`names`.map((n) => ({ n, text: write`w ${n}` }))
      expect(await runAgain(run)).toEqual([
        { n: 'one', text: 'T' },
        { n: 'down', text: 'T' },
      ])
      expect(asked).toEqual(['w down'])
    })

    it('is the same run when two ask at once', async () => {
      const run = createBatchMap(names, (n) => write`w ${n}`)
      expect(await Promise.all([run.resolve(), run.resolve()])).toEqual([
        ['T', 'T'],
        ['T', 'T'],
      ])
      once()
    })
  })

  it.each<[string, (n: string) => unknown, unknown]>([
    ['a stream', (n) => ({ text: write`${n}`.stream() }), { text: 'T!' }],
    [
      'a stream that the callback reads',
      async (n) => {
        const chunks: string[] = []
        for await (const chunk of write`${n}`.stream()) chunks.push(chunk)
        return { chunks }
      },
      { chunks: ['T', '!'] },
    ],
    [
      'a stream and its promise',
      (n) => {
        const text = write`${n}`
        return { text, stream: text.stream() }
      },
      { text: 'T!', stream: 'T!' },
    ],
    [
      'the stream of a field',
      (n) => {
        const { summary, count } = ai`${n}` as unknown as Record<string, ReturnType<typeof ai>>
        void count
        return { summary, stream: summary!.stream() }
      },
      { summary: 'S', stream: 'S' },
    ],
  ])('asks once with %s', async (_name, callback, result) => {
    const results = await createBatchMap(names, callback).resolve()
    expect(results[1]).toEqual(result)
    once()
  })

  it('fails when the callback stops a stream whose text the result needs', async () => {
    const run = createBatchMap(['one'], (n) => {
      const text = write`${n}`
      const first = (async () => {
        for await (const chunk of text.stream()) return chunk
        return undefined
      })()
      return { text, first }
    })
    const error = await run.resolve().catch((error) => error)
    expect(error.message).toMatch(/stopped/)
    expect(error.results).toEqual([{ text: undefined, first: 'T' }])
  })

  it.each(['the result', 'another prompt', 'a field'])(
    'reads a stream to its end that the callback leaves open, for %s',
    async (reader) => {
      const run = createBatchMap(names, (n) => {
        if (reader === 'a field') {
          const { summary } = ai`${n}` as unknown as { summary: ReturnType<typeof ai> }
          void summary.stream()[Symbol.asyncIterator]().next()
          return { summary }
        }
        const text = write`${n}`
        void text.stream()[Symbol.asyncIterator]().next()
        return reader === 'the result' ? { text } : { good: is`${text} is good for ${n}` }
      })
      const expected = { 'the result': { text: 'T!' }, 'another prompt': { good: true } }[reader]
      expect((await run.resolve())[1]).toEqual(expected ?? { summary: 'S' })
      once()
    }
  )

  it('gives the callback every part of a stream, also when it is slow', async () => {
    const [result] = await createBatchMap(['one'], async (n) => {
      const text = write`${n}`
      const chunks: string[] = []
      for await (const chunk of text.stream()) {
        await new Promise((resolve) => setTimeout(resolve, 8))
        chunks.push(chunk)
      }
      return { chunks, text }
    })
    expect(result).toEqual({ chunks: ['T', '!'], text: 'T!' })
    once()
  })

  it('takes no rejection of the provider when the callback stops a stream', async () => {
    const onUnhandled = vi.fn()
    process.on('unhandledRejection', onUnhandled)
    const cancel = vi.fn(async () => {
      throw new Error('cannot cancel')
    })
    const pull = async (controller: ReadableStreamDefaultController) => {
      await later()
      controller.enqueue('T')
    }
    vi.mocked(streamText).mockResolvedValue({
      textStream: new ReadableStream({ pull, cancel }, { highWaterMark: 0 }),
    } as never)
    try {
      const run = createBatchMap(['one'], async (n) => {
        for await (const chunk of write`${n}`.stream()) return chunk
        return undefined
      })
      expect(await run.resolve()).toEqual(['T'])
      await vi.waitFor(() => expect(cancel).toHaveBeenCalled(), 10_000)
      await new Promise((resolve) => setTimeout(resolve, 5))
      expect(onUnhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  it.each(['text', 'object'])('fails for a stream of a %s that was aborted', async (kind) => {
    /** Ends without an error when it is aborted, as those of generate.ts do */
    const untilAbort = async function* (signal: AbortSignal, part: unknown) {
      yield part
      if (!signal.aborted) await new Promise((resolve) => signal.addEventListener('abort', resolve))
    }
    vi.mocked(streamText).mockImplementation(
      async ({ abortSignal }) => ({ textStream: untilAbort(abortSignal!, 'Once') } as never)
    )
    vi.mocked(streamObject).mockImplementation(
      async ({ abortSignal }) =>
        ({ partialObjectStream: untilAbort(abortSignal!, { summary: 'On' }) } as never)
    )
    const start = (n: unknown) => {
      const promise = kind === 'text' ? write`${n}` : ai`${n}`
      const field = kind === 'text' ? promise : (promise as unknown as { summary: never }).summary
      const abort = new AbortController()
      const { signal: abortSignal } = abort
      const stream = (field as typeof promise).stream({ abortSignal })
      return { field, stream, abort }
    }
    const read = async ({ stream, abort }: ReturnType<typeof start>) => {
      for await (const _ of stream) abort.abort()
    }
    const run = createBatchMap(['one'], (n) => {
      const started = start(n)
      read(started).catch(() => {})
      return { n, answer: started.field }
    })
    const error = await run.resolve().catch((each) => each)
    expect(error).toBeInstanceOf(Error)
    expect(error.message).toContain('aborted')
    expect(error.results).toEqual([{ n: 'one', answer: undefined }])

    // Outside a map it gives what there is
    const alone = start('one')
    await read(alone)
    expect(await alone.stream.result).toBe(kind === 'text' ? 'Once' : 'On')
  })

  it('gives the callback the error of a stream', async () => {
    const run = createBatchMap(['one'], async (n) => {
      try {
        for await (const _ of write`fail ${n}`.stream());
      } catch (error) {
        return (error as Error).message
      }
      return 'no error'
    })
    expect(await run.resolve()).toEqual(['overloaded'])
  })

  it('warns once that this is not in the batch', async () => {
    await createBatchMap(names, async (n) => ({ good: await is`${n}` }))
    const warnings = warn.mock.calls.filter(([text]) => /await/.test(text))
    expect(warnings).toHaveLength(batchMode === 'immediate' ? 0 : 1)
    warn.mockClear()
    await createBatchMap(names, (n) => ({ good: is`${n}` }))
    expect(warn).not.toHaveBeenCalled()
  })
})
