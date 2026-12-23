/** How the values in a template become text for the model */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AIPromise, ai, configure, decide, list, parseTemplate } from '../src/index.js'
import { generateObject } from '../src/generate.js'

vi.mock('../src/generate.js', () => ({
  generateObject: vi.fn(),
  generateText: vi.fn(),
  streamObject: vi.fn(),
  streamText: vi.fn(),
}))

type Request = { prompt: string; schema?: Record<string, unknown> }
let requests: Request[]
let items: unknown[]
beforeEach(() => {
  requests = []
  items = []
  configure({ batchMode: 'immediate' })
  vi.mocked(generateObject).mockImplementation(async (options) => {
    requests.push(options as Request)
    const answer = { title: 'Dune', author: 'Frank', text: 'T', result: 'R', chosenIndex: 1, items }
    return { object: answer } as never
  })
})
const prompts = () => requests.map(({ prompt }) => prompt)
const book = () => ai`a book` as unknown as { title: string; author: string }

describe('a value with a text of its own', () => {
  class Money {
    constructor(private cents: number) {}
    toString() {
      return '$' + this.cents / 100
    }
  }
  class Broken {
    size = 5
    toString(): string {
      throw new Error('no text')
    }
  }
  class BrokenError extends Error {
    override get message(): string {
      throw new Error('no message')
    }
  }
  class Point {
    #hidden = 1
    x = this.#hidden
    y = 2
  }
  /** Like the error of an HTTP client */
  const secret = 'Bearer s3cret'
  const requestError = Object.assign(new Error('bad thing', { cause: secret }), {
    config: { headers: { authorization: secret } },
    toString: () => secret,
    toJSON: () => ({ secret }),
  })
  const bare: unknown = Object.assign(Object.create(null), { a: 1 })

  type Case = [name: string, value: unknown, text: string]
  const inline: Case[] = [
    ['an Error', new TypeError('bad thing'), 'TypeError: bad thing'],
    ['an Error without a message', new RangeError(), 'RangeError'],
    ['an Error without a name', Object.assign(new Error('bad'), { name: '' }), 'bad'],
    ['an Error with secrets', requestError, 'Error: bad thing'],
    ['an Error whose message throws', new BrokenError(), 'Error'],
    ['a DOMException', new DOMException('stopped', 'AbortError'), 'AbortError: stopped'],
    ['a RegExp', /x/g, '/x/g'],
    ['a URL', new URL('https://a.test/b'), 'https://a.test/b'],
    ['URLSearchParams', new URLSearchParams({ a: '1', b: '2' }), 'a=1&b=2'],
    ['a Date', new Date(0), '1970-01-01T00:00:00.000Z'],
    ['an invalid Date', new Date('never'), 'Invalid Date'],
    ['a String object', new String('text'), 'text'],
    ['a class with toString()', new Money(500), '$5'],
    ['an object with toString()', { c: 5, toString: () => 'five' }, 'five'],
    ['a Buffer', Buffer.from('text'), 'text'],
  ]
  const blocks: Case[] = [
    ['a toString() that throws', new Broken(), 'size: 5'],
    ['an object without a prototype', bare, 'a: 1'],
    ['a Map', new Map([['a', new Money(500)]]), 'a: $5'],
    ['a Set', new Set(['a', new Money(500)]), '- a\n- $5'],
    ['a class without toString()', new Point(), 'x: 1\ny: 2'],
    ['an Error in an array', [new TypeError('bad thing')], '- "TypeError: bad thing"'],
    ['an Error with secrets in an array', [requestError], '- "Error: bad thing"'],
    ['an Error in an object', { a: { b: requestError } }, 'a:\n  b: "Error: bad thing"'],
    [
      'others in an object',
      { url: new URL('https://a.test/b'), at: new Date(0), cost: new Money(500), match: /x/g },
      'url: https://a.test/b\nat: 1970-01-01T00:00:00.000Z\ncost: $5\nmatch: /x/g',
    ],
  ]
  const cases: Case[] = [
    ...inline,
    ...blocks.map(([name, value, text]): Case => [name, value, '\n' + text]),
  ]

  it.each(cases)('%s in a template', async (_name, value, text) => {
    await ai`about ${value}.`
    expect(prompts()).toEqual([`about ${text}.`])
    expect(parseTemplate`about ${value}.`).toBe(`about ${text}.`)
  })

  it.each(cases)('%s next to a promise', async (_name, value, text) => {
    await ai`${book().title}: ${value}.`
    expect(prompts()).toEqual(['a book', `Dune: ${text}.`])
  })

  it.each(cases)('%s in map(), as item and as value', async (_name, value, text) => {
    items = [value]
    await list`a list`.map((item) => ai`${item} or ${value}.`)
    expect(prompts()).toEqual(['a list', `${text} or ${text}.`])
  })

  it.each(cases)('%s in the criteria of decide', async (_name, value, text) => {
    await decide`fits ${value}.`('a', 'b')
    expect(prompts()[0]!.split('based on: ')[1]).toBe(`fits ${text}.`)
  })

  it('is the same in an object with a promise', async () => {
    await ai`about ${{ title: book().title, error: requestError, cost: new Money(500) }}.`
    expect(prompts()[1]).toBe('about \ntitle: Dune\nerror: "Error: bad thing"\ncost: $5.')
  })
})

describe('an object that contains itself', () => {
  const cyclic = (extra: object) => {
    const value: Record<string, unknown> = { name: 'loop', ...extra }
    value['list'] = [value]
    return value
  }

  it('is an error when a promise is in it', async () => {
    const value = cyclic({ title: book().title })
    await expect(ai`about ${value}`.resolve()).rejects.toThrow(/contains itself/)
    await expect(decide`fits`(value, 'b').resolve()).rejects.toThrow(/contains itself/)
    expect(prompts().filter((prompt) => prompt !== 'a book')).toEqual([])
  })

  it('has a text without one', async () => {
    await ai`about ${cyclic({})}`
    expect(prompts()).toEqual(['about \n&a1\nname: loop\nlist:\n  - *a1'])
  })

  it('is not one that has the same object twice', async () => {
    const same = { title: book().title }
    await ai`about ${[same, same]}`
    expect(prompts().at(-1)).toBe('about \n- title: Dune\n- title: Dune')
  })
})

describe('what libraries read of every object', () => {
  it('does not change the schema', async () => {
    const b = book()
    JSON.stringify({ b, title: b.title, author: b.author })
    for (const value of [b, b.author]) {
      const fields = value as unknown as Record<string, unknown>
      for (const name of ['toJSON', 'nodeType', '$$typeof']) expect(fields[name]).toBeUndefined()
    }
    await b.title
    expect(requests[0]!.schema).toEqual({ title: 'The title', author: 'The author' })
  })

  it('is a field when the schema has it', async () => {
    const baseSchema = { nodeType: 'The type', nodes: [{ nodeType: 'The type' }] }
    const answer = { nodeType: 'page', nodes: [{ nodeType: 'link' }] }
    vi.mocked(generateObject).mockResolvedValue({ object: answer } as never)
    const page = new AIPromise('a page', { type: 'object', baseSchema }) as unknown as typeof answer
    expect(await page.nodeType).toBe('page')
    expect(await page.nodes[0]!.nodeType).toBe('link')
  })
})
