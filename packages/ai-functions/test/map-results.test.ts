/** What .map() gives: what the callback returned, with the answers in it */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ai, configure, decide, extract, is, list, lists, write } from '../src/index.js'
import { configureMemoryAdapter } from '../src/batch/memory.js'
import { registerFlexAdapter } from '../src/batch-queue.js'
import { generateObject, generateText } from '../src/generate.js'

vi.mock('../src/generate.js', () => ({ generateObject: vi.fn(), generateText: vi.fn() }))

type Request = { prompt: string; schema?: Record<string, unknown> }
let requests: Request[]
const answers: Record<string, unknown> = {
  text: 'T',
  answer: 'true',
  items: ['one', 'two'],
  result: 'R',
  summary: 'S',
  author: { name: 'Ann' },
  chosenIndex: 2,
  pros: ['P'],
}
/** Only what the schema asks for, as a model does */
const answerTo = ({ prompt, schema }: Request) => {
  if (/fail/.test(prompt)) throw new Error('overloaded')
  return Object.fromEntries(Object.keys(schema!).map((key) => [key, answers[key]]))
}
beforeEach(() => {
  requests = []
  configureMemoryAdapter({})
  configure({ provider: 'openai', model: 'm', batchMode: 'immediate' })
  vi.mocked(generateObject).mockImplementation(async (options) => {
    requests.push(options as Request)
    return { object: answerTo(options as Request) } as never
  })
  vi.mocked(generateText).mockImplementation(async (options) => {
    requests.push(options as Request)
    return { text: `Text for ${options.prompt}` } as never
  })
})
const numbers = () => list`numbers`

describe.each(['immediate', 'flex', 'deferred'] as const)('map(), %s', (batchMode) => {
  beforeEach(() => configure({ batchMode }))

  it('gives the object that the callback returns, as the README shows', async () => {
    const results = await numbers().map((idea) => ({
      idea,
      viable: is`${idea} is feasible`,
      market: write`market of ${idea}`,
      size: 5,
    }))
    expect(results).toEqual(
      ['one', 'two'].map((idea) => ({
        idea,
        viable: true,
        market: `Text for market of ${idea}`,
        size: 5,
      }))
    )
    expect(requests).toHaveLength(5)
  })

  it('gives an object also for one function', async () => {
    expect(await numbers().map((n) => ({ post: write`${n}` }))).toEqual([
      { post: 'Text for one' },
      { post: 'Text for two' },
    ])
  })

  it('gives the answer when the callback returns only that', async () => {
    expect(await numbers().map((n) => write`${n}`)).toEqual(['Text for one', 'Text for two'])
  })

  it('asks for the fields that the callback reads, once', async () => {
    const results = await numbers().map((n) => {
      const { summary, author } = ai`about ${n}` as unknown as {
        summary: string
        author: { name: string }
      }
      return { summary, by: [author.name], n }
    })
    expect(results[1]).toEqual({ summary: 'S', by: ['Ann'], n: 'two' })
    expect(requests).toHaveLength(3)
    expect(requests[1]!.schema).toEqual({ summary: 'The summary', author: { name: 'The name' } })
  })

  it('gives each kind of answer', async () => {
    const results = await numbers().map((n) => ({
      list: list`${n}`,
      first: list`${n}`[0],
      extract: extract`${n}`,
      pros: (lists`${n}` as unknown as { pros: string[] }).pros,
      choice: decide`${n}`('a', 'b'),
      object: ai`${n}`,
    }))
    expect(results[0]).toEqual({
      list: ['one', 'two'],
      first: 'one',
      extract: ['one', 'two'],
      pros: ['P'],
      choice: 'b',
      object: { result: 'R' },
    })
  })

  it('gives an answer that another function needs too, in any order', async () => {
    const results = await numbers().map((n) => {
      const { summary } = ai`about ${n}` as unknown as { summary: string }
      return [is`${summary} is good`, { summary }]
    })
    expect(results).toEqual([
      [true, { summary: 'S' }],
      [true, { summary: 'S' }],
    ])
    expect(requests).toHaveLength(5)
  })

  it('gives values without a function, and promises of others', async () => {
    const date = new Date(0)
    expect(
      await numbers().map((n, i) => (i ? { n, date, later: Promise.resolve([write`${n}`]) } : null))
    ).toEqual([null, { n: 'two', date, later: ['Text for two'] }])
    expect(await numbers().map((n) => n.length)).toEqual([3, 3])
  })

  it('gives the results of a map in a map', async () => {
    const results = await numbers().map((n) => ({
      n,
      inner: list`${n}`.map((m) => ({ m, good: is`${m}` })),
    }))
    expect(results[1]).toEqual({
      n: 'two',
      inner: [
        { m: 'one', good: true },
        { m: 'two', good: true },
      ],
    })
  })

  it('gives an object that contains itself', async () => {
    const [result] = (await numbers().map((n) => {
      const value: Record<string, unknown> = { good: is`${n}` }
      value['self'] = value
      return value
    })) as Array<Record<string, unknown>>
    expect(result!['good']).toBe(true)
    expect(result!['self']).toBe(result)
  })

  it('numbers the answers when the callback returns nothing', async () => {
    const results: unknown[] = await numbers().map((n) => {
      void is`${n}`
      void write`${n}`
    })
    expect(results[0]).toEqual({ op_0: true, op_1: 'Text for one' })
  })
})

it.each(['immediate', 'flex', 'deferred'] as const)(
  'a request that fails, %s',
  async (batchMode) => {
    configure({ batchMode })
    const map = numbers().map((n) => {
      const { summary } = ai`${n === 'two' ? 'fail' : 'about'} ${n}` as unknown as {
        summary: string
      }
      return { n, summary, good: is`${n}` }
    })
    const error = await map.resolve().catch((error) => error)
    expect(error.message).toMatch(/overloaded/)
    // The answers that there are, in the objects of the callback
    expect(error.results).toEqual([
      { n: 'one', summary: 'S', good: true },
      { n: 'two', summary: undefined, good: true },
    ])
    // Nobody asks again for the one that failed
    expect(requests.length).toBeLessThanOrEqual(5)
  }
)

it.each(['immediate', 'deferred'] as const)('another promise that fails, %s', async (batchMode) => {
  configure({ batchMode })
  const map = numbers().map((n) => ({
    good: is`${n}`,
    other: n === 'two' ? Promise.reject(new Error('gone')) : n,
  }))
  const error = await map.resolve().catch((error) => error)
  expect(error.message).toMatch(/gone/)
  expect(error.results[0]).toEqual({ good: true, other: 'one' })
})

it('does not send a batch again when a result cannot be used', async () => {
  const submitFlex = vi.fn(async (items: Array<{ id: string }>) =>
    items.map(({ id }) => ({ id, status: 'completed' as const, result: { chosenIndex: 9 } }))
  )
  registerFlexAdapter('openai', { submitFlex } as never)
  configure({ batchMode: 'flex' })
  await expect(
    numbers()
      .map((n) => decide`${n}`('a', 'b'))
      .resolve()
  ).rejects.toThrow(/chose none/)
  expect(submitFlex).toHaveBeenCalledOnce()
  expect(requests).toHaveLength(1)
})
