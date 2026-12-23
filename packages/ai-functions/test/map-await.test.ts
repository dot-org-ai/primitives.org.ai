/** `await` and `.then()` in the callback of `.map()` */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBatchMap } from '../src/batch-map.js'
import { configureMemoryAdapter } from '../src/batch/memory.js'
import { registerFlexAdapter } from '../src/batch-queue.js'
import { ai, configure, is, write } from '../src/index.js'
import { generateObject, generateText } from '../src/generate.js'
import { configureLogger, resetLogger } from '../src/logger.js'

vi.mock('../src/generate.js', () => ({ generateObject: vi.fn(), generateText: vi.fn() }))

let asked: string[]
const warn = vi.fn()
const answers: Record<string, string> = { answer: 'true', summary: 'S', text: 'T', result: 'R' }
const later = () => new Promise((resolve) => setTimeout(resolve, 2))
const answer = async (prompt: string, schema?: object) => {
  asked.push(prompt)
  await later()
  if (prompt.includes('fail')) throw new Error('overloaded')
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

  it('warns once that this is not in the batch', async () => {
    await createBatchMap(names, async (n) => ({ good: await is`${n}` }))
    const warnings = warn.mock.calls.filter(([text]) => /await/.test(text))
    expect(warnings).toHaveLength(batchMode === 'immediate' ? 0 : 1)
    warn.mockClear()
    await createBatchMap(names, (n) => ({ good: is`${n}` }))
    expect(warn).not.toHaveBeenCalled()
  })
})
