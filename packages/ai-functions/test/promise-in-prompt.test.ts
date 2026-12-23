/** An AIPromise, or a field of one, in the prompt of another function */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as functions from '../src/index.js'
import {
  AIPromise,
  ai,
  configure,
  createTemplateFunction,
  decide,
  is,
  list,
  parseTemplate,
  withTemplate,
  write,
} from '../src/index.js'
import '../src/batch/memory.js'
import { BatchQueue } from '../src/batch-queue.js'
import { generateObject, generateText, streamObject, streamText } from '../src/generate.js'

vi.mock('../src/generate.js', () => ({
  generateObject: vi.fn(),
  generateText: vi.fn(),
  streamObject: vi.fn(),
  streamText: vi.fn(),
}))

const BOOK = {
  title: 'Dune',
  author: { name: 'Frank', born: { year: 1920 } },
  tags: ['sand', 'spice'],
  none: null,
}
type Request = { prompt: string; schema?: Record<string, unknown> }
let requests: Request[]

/** Answers `a book` with BOOK, `a list` with items, and any other prompt with something that fits */
const answerTo = ({ prompt }: Request): unknown => {
  if (prompt === 'a book') return BOOK
  if (prompt === 'a list') return { items: ['one', 'two'] }
  if (prompt === 'a failure') throw new Error('overloaded')
  return {
    ...{ result: 'R', text: 'T', answer: 'true', items: ['I'], chosenIndex: 1, summary: 'S' },
    ...{ categories: ['pros'], data: '{"pros":["P"]}' },
  }
}
const stream = async function* (...parts: unknown[]) {
  yield* parts
}
beforeEach(() => {
  requests = []
  configure({ batchMode: 'immediate' })
  const record = (options: unknown) => (requests.push(options as Request), options as Request)
  vi.mocked(generateObject).mockImplementation(
    async (options) => ({ object: answerTo(record(options)) } as never)
  )
  vi.mocked(generateText).mockImplementation(
    async (options) => (record(options), { text: 'T' } as never)
  )
  vi.mocked(streamObject).mockImplementation(
    async (options) => ({ partialObjectStream: stream({}, answerTo(record(options))) } as never)
  )
  vi.mocked(streamText).mockImplementation(
    async (options) => (record(options), { textStream: stream('T') } as never)
  )
})
const prompts = () => requests.map(({ prompt }) => prompt)
const book = () => ai`a book` as unknown as typeof BOOK & { missing: { deep: string } }

describe('a value of a promise in a template', () => {
  it.each<[string, (b: ReturnType<typeof book>) => unknown, string]>([
    ['a field', (b) => b.title, 'about Dune.'],
    ['a field of a field', (b) => b.author.name, 'about Frank.'],
    ['a field three levels down', (b) => b.author.born.year, 'about 1920.'],
    ['an item of a list', (b) => b.tags[1], 'about spice.'],
    ['a list', (b) => b.tags, 'about \n- sand\n- spice.'],
    ['an object', (b) => b.author, 'about \nname: Frank\nborn:\n  year: 1920.'],
    ['a field in an object', (b) => ({ by: b.author.name }), 'about \nby: Frank.'],
    ['a field in an array', (b) => ['x', b.title], 'about \n- x\n- Dune.'],
    ['a field that is null', (b) => b.none, 'about null.'],
  ])('is %s', async (_name, value, expected) => {
    await ai`about ${value(book())}.`
    expect(prompts()).toEqual(['a book', expected])
  })

  it('is an item of list()', async () => {
    const ideas = list`a list` as unknown as string[]
    await ai`about ${ideas[1]}`
    expect(prompts()).toEqual(['a list', 'about two'])
    expect(requests[0]!.schema).toEqual({ items: ['List items'] })
  })

  it('asks for the fields of a field, and for a list', async () => {
    const b = book()
    await ai`${b.author.name} ${b.author.born.year} ${b.tags[0]} ${b.title}`
    expect(requests[0]!.schema).toEqual({
      author: { name: 'The name', born: { year: 'The year' } },
      tags: ['List of tags'],
      title: 'The title',
    })
  })

  it('asks once for two fields of the same promise, also in two prompts', async () => {
    const b = book()
    await Promise.all([ai`${b.title} by ${b.author.name}`, ai`why ${b.title}`])
    expect(prompts().sort()).toEqual(['Dune by Frank', 'a book', 'why Dune'])
  })

  it('is another thenable, such as fetched text', async () => {
    await ai`about ${Promise.resolve('sand')}`
    expect(prompts()).toEqual(['about sand'])
  })

  it.each<[string, (b: ReturnType<typeof book>) => unknown, RegExp]>([
    ['a field', (b) => b.missing, /no "missing"/],
    ['a field of it', (b) => b.missing.deep, /no "missing\.deep"/],
    ['an item', (b) => b.tags[7], /no "tags\.7"/],
    ['a field in an object', (b) => ({ x: b.missing }), /no "missing"/],
  ])('throws for %s that does not exist, and sends nothing', async (_name, value, reason) => {
    await expect(ai`about ${value(book())}`.resolve()).rejects.toThrow(reason)
    await expect(Promise.resolve(ai`about ${value(book())}`.stream())).rejects.toThrow(reason)
    expect(prompts()).toEqual(['a book', 'a book'])
  })

  it('passes on the failure of the other promise, and can be tried again', async () => {
    const failing = ai`a failure` as unknown as { title: string }
    const about = ai`about ${failing.title}`
    await expect(about.resolve()).rejects.toThrow('overloaded')
    await expect(about.resolve()).rejects.toThrow('overloaded')
    await expect(Promise.resolve(about.stream())).rejects.toThrow('overloaded')
    expect(prompts()).toEqual(['a failure', 'a failure', 'a failure'])
  })
})

describe('text that looks like a placeholder', () => {
  const TEXT = 'keep ${dep_0}, ${dep_1}, ${title}, $& and __BATCH_ITEM_0__'

  it('stays as it is, in the template and in a value', async () => {
    const b = ai`a book` as unknown as typeof BOOK
    vi.mocked(generateObject).mockImplementationOnce(
      async () => ({ object: { title: TEXT } } as never)
    )
    await ai`keep \${dep_0} ${TEXT} ${b.title} ${'x'}`
    expect(prompts()).toEqual(['keep ${dep_0} ' + TEXT + ' ' + TEXT + ' x'])
  })

  it.each(['immediate', 'deferred'] as const)('stays as it is in map, %s', async (batchMode) => {
    configure({ batchMode })
    await list`a list`.map((item) => write`${TEXT} ${item}`)
    expect(prompts().slice(1)).toEqual([`${TEXT} one`, `${TEXT} two`])
  })
})

const templates = [
  'ai',
  'write',
  'code',
  'list',
  'lists',
  'extract',
  'summarize',
  'is',
  'diagram',
  'slides',
  'image',
  'video',
  'do',
  'research',
  'ask',
  'approve',
  'review',
] as const
type Template = (strings: TemplateStringsArray, ...values: unknown[]) => AIPromise<unknown>

describe.each([...templates, 'decide', 'decide options'])('%s', (name) => {
  const call = (value: unknown): AIPromise<unknown> => {
    if (name === 'decide') return decide`about ${value}`('a', 'b')
    if (name === 'decide options') return decide`best`(value, 'b')
    return (functions as unknown as Record<string, Template>)[name]!`about ${value}`
  }
  const expected = name === 'decide options' ? /Option 1: "Dune"/ : /about Dune/

  it('takes a field of a promise', async () => {
    await call(book().title)
    expect(prompts()).toEqual(['a book', expect.stringMatching(expected)])
  })

  it('takes it with streaming', async () => {
    await call(book().title).stream()
    expect(prompts()).toEqual(['a book', expect.stringMatching(expected)])
  })

  it.each(['immediate', 'deferred'] as const)('takes it in map, %s', async (batchMode) => {
    configure({ batchMode })
    const { title } = book()
    const results = await list`a list`.map(() => call(title))
    expect(results).toHaveLength(2)
    expect(prompts().filter((prompt) => prompt === 'a book')).toHaveLength(1)
    expect(prompts().filter((prompt) => expected.test(prompt))).toHaveLength(2)
    expect(requests).toHaveLength(4)
  })
})

describe('in map', () => {
  it.each(['immediate', 'deferred'] as const)(
    'uses the answer of another function of the callback, asked once, %s',
    async (batchMode) => {
      configure({ batchMode })
      const results = await list`a list`.map((item) => {
        const { summary } = ai`about ${item}` as unknown as { summary: string }
        return { summary, good: is`${summary} is good` }
      })
      expect(prompts().sort()).toEqual([
        'S is good',
        'S is good',
        'a list',
        'about one',
        'about two',
      ])
      expect(results).toHaveLength(2)
      expect(results[0]).toMatchObject({ summary: 'S' })
    }
  )

  it.each(['immediate', 'deferred'] as const)(
    'sends nothing without the field, %s',
    async (batchMode) => {
      configure({ batchMode })
      const { missing } = book()
      const map = list`a list`.map((item) => write`${item} ${missing}`)
      await expect(map.resolve()).rejects.toThrow(/no "missing"/)
      expect(prompts().sort()).toEqual(['a book', 'a list'])
    }
  )
})

it('streams a field of a promise whose prompt has a field of another', async () => {
  const next = ai`about ${book().title}` as unknown as { summary: AIPromise<string> }
  expect(await next.summary.stream()).toBe('S')
  expect(requests[1]).toMatchObject({ prompt: 'about Dune', schema: { summary: 'The summary' } })
})

describe('functions that make a text at once', () => {
  it('createTemplateFunction waits for the value', async () => {
    const echo = createTemplateFunction(async (prompt) => prompt)
    expect(await echo`about ${book().title}`).toBe('about Dune')
  })

  it.each([
    ['parseTemplate', () => parseTemplate`about ${book().title}`],
    ['withTemplate', () => withTemplate((prompt) => prompt)`about ${book().title}`],
    ['a template without a function', () => `about ${book().title}`],
  ])('%s says that it cannot wait', (_name, call) => {
    expect(call).toThrow(/await it first/)
  })
})

describe('the guard', () => {
  const { prompt } = ai`about ${book().title}`

  it('never sends the unfilled prompt of another promise', async () => {
    await expect(ai(prompt).resolve()).rejects.toThrow(/placeholder/)
    await expect(ai`${prompt} ${book().title}`.resolve()).rejects.toThrow(/placeholder/)
    expect(prompts().filter((sent) => sent !== 'a book')).toEqual([])
    expect(() => new BatchQueue().add(prompt)).toThrow(/placeholder/)
  })

  it.each(['generateObject', 'generateText', 'streamObject', 'streamText'] as const)(
    'is in %s',
    async (name) => {
      const actual = await vi.importActual<Record<string, (options: unknown) => Promise<unknown>>>(
        '../src/generate.js'
      )
      const messages = [{ role: 'user', content: prompt }]
      const parts = [{ role: 'user', content: [{ type: 'text', text: prompt }] }]
      const inputs = [
        { prompt },
        { messages },
        { messages: parts },
        { prompt: 'x', system: prompt },
      ]
      for (const input of inputs) {
        await expect(actual[name]!({ model: 'sonnet', schema: {}, ...input })).rejects.toThrow(
          /placeholder/
        )
      }
    }
  )
})

it('still fills ${dep_0} and ${name} of addDependency()', async () => {
  const text = new AIPromise('${dep_0}, ${title}, ${dep_2}')
  text.addDependency(ai`a list`)
  text.addDependency(book().title as unknown as AIPromise<unknown>, ['title'])
  await text
  expect(prompts().at(-1)).toBe('\nitems:\n  - one\n  - two, Dune, ${dep_2}')
})
