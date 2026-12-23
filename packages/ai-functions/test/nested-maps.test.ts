/** A map in the callback of another map, when something fails */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createBatchMap } from '../src/batch-map.js'
import { configureMemoryAdapter } from '../src/batch/memory.js'
import { configure, is, OutputLimitError, write } from '../src/index.js'
import { generateObject, generateText } from '../src/generate.js'

vi.mock('../src/generate.js', () => ({ generateObject: vi.fn(), generateText: vi.fn() }))

let asked: string[]
beforeEach(() => {
  asked = []
  configureMemoryAdapter({})
  configure({ provider: 'openai', model: 'm' })
  vi.mocked(generateText).mockImplementation(async ({ prompt }) => {
    asked.push(prompt!)
    if (prompt!.includes('fail')) throw new Error('overloaded')
    return {
      text: `T ${prompt}`,
      finishReason: prompt!.includes('cut') ? 'length' : 'stop',
    } as never
  })
  vi.mocked(generateObject).mockImplementation(async ({ prompt }) => {
    asked.push(prompt!)
    return { object: { answer: 'true' } } as never
  })
})
const errorOf = (run: { resolve(): Promise<unknown> }) =>
  run.resolve().then(
    () => undefined,
    (error) => error
  )

describe.each(['immediate', 'flex', 'deferred'] as const)('%s', (batchMode) => {
  beforeEach(() => configure({ batchMode }))
  const outer = (word: string) =>
    createBatchMap(['one'], (n) => ({
      n,
      good: is`${n}`,
      inner: createBatchMap(['a', word], (m) => ({ m, text: write`${m}` })),
    }))

  it('keeps the other answers of the item, and those of the inner map', async () => {
    const error = await errorOf(outer('fail'))
    expect(error.message).toMatch(/overloaded/)
    const inner = [
      { m: 'a', text: 'T a' },
      { m: 'fail', text: undefined },
    ]
    expect(error.results).toEqual([{ n: 'one', good: true, inner }])
    // The error of the inner map still has its own
    expect(error.cause.results).toEqual(inner)
  })

  it('does not count requests that it did not send', async () => {
    const run = createBatchMap(['one'], () => createBatchMap(['fail'], (m) => write`${m}`))
    expect((await errorOf(run)).message).not.toMatch(/of 0/)
  })

  it('asks for the functions before and after the inner map in the batch of the outer one', async () => {
    const results = await createBatchMap(['one'], (n) => ({
      before: write`before ${n}`,
      inner: createBatchMap(['a'], (m) => write`${m}`),
      after: write`after ${n}`,
    }))
    expect(results).toEqual([{ before: 'T before one', inner: ['T a'], after: 'T after one' }])
    expect(asked).toEqual(['before one', 'after one', 'a'])
  })

  it('starts no inner map after a failure', async () => {
    const error = await errorOf(
      createBatchMap(['one'], (n) => ({
        n,
        text: write`fail ${n}`,
        inner: createBatchMap(['a'], (m) => write`${m}`),
      }))
    )
    expect(error.results).toEqual([{ n: 'one', text: undefined, inner: undefined }])
    expect(asked).toEqual(['fail one'])
  })
})

it('is still an OutputLimitError when an answer of the inner map is cut off', async () => {
  configure({ batchMode: 'immediate' })
  const error = await errorOf(
    createBatchMap(['one'], (n) => ({ n, inner: createBatchMap(['cut'], (m) => write`${m}`) }))
  )
  expect(error).toBeInstanceOf(OutputLimitError)
  expect(error).toMatchObject({ text: 'T cut', results: [{ n: 'one', inner: [undefined] }] })
})
