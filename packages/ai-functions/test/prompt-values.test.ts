/** How the values in a template become text for the model */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AIPromise, ai, configure, decide, list, parseTemplate, write } from '../src/index.js'
import { generateObject, streamObject } from '../src/generate.js'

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
  vi.mocked(streamObject).mockImplementation(async (options) => {
    requests.push(options as Request)
    const partialObjectStream = (async function* () {
      yield { result: 'R' }
    })()
    return { partialObjectStream } as never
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
  class Tag {
    apiKey = 's3cret'
    constructor(private tag: unknown) {}
    toJSON() {
      return { tag: this.tag }
    }
  }
  const twice = { x: 1 }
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
    ['a toString() that throws', new Broken(), '[object Object]'],
    ['a class without toString()', new Point(), '[object Object]'],
  ]
  const blocks: Case[] = [
    ['an object without a prototype', bare, 'a: 1'],
    ['a Map', new Map([['a', new Money(500)]]), 'a: $5'],
    ['a Set', new Set(['a', new Money(500)]), '- a\n- $5'],
    ['a class with toJSON()', new Tag('new'), 'tag: new'],
    ['others in a class with toJSON()', new Tag(new Point()), 'tag: "[object Object]"'],
    ['a class in an array', [new Point(), new Tag('new')], '- "[object Object]"\n- tag: new'],
    [
      'the same object twice',
      { a: twice, b: twice, c: [twice] },
      'a:\n  x: 1\nb:\n  x: 1\nc:\n  - x: 1',
    ],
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

  it('is an error without one too', async () => {
    const map = new Map<unknown, unknown>()
    map.set('self', map)
    const item = { toJSON: () => item }
    for (const value of [cyclic({}), map, item]) {
      await expect(ai`about ${value}`.resolve()).rejects.toThrow(/contains itself/)
    }
    expect(prompts()).toEqual([])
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
      for (const name of ['toJSON', '$$typeof']) expect(fields[name]).toBeUndefined()
      for (const name of Object.getOwnPropertyNames(Object.prototype)) void fields[name]
      expect(typeof fields['hasOwnProperty']).toBe('function')
      expect(() => (value as { toString(): string }).toString()).toThrow(/await it first/)
    }
    await b.title
    expect(requests[0]!.schema).toEqual({ title: 'The title', author: 'The author' })
  })

  it('is a field when the schema has it', async () => {
    const baseSchema = { toJSON: 'The JSON', nodes: [{ constructor: 'The builder' }] }
    const answer = { toJSON: 'yes', nodes: [{ constructor: 'Ann' }] }
    vi.mocked(generateObject).mockResolvedValue({ object: answer } as never)
    const page = new AIPromise('a page', { type: 'object', baseSchema }) as unknown as typeof answer
    expect(await page.toJSON).toBe('yes')
    expect(await page.nodes[0]!.constructor).toBe('Ann')
  })

  it('leaves nodeType, which is a field of trees and graphs', async () => {
    const tree = () => ai`a tree` as unknown as { nodeType: string; root: { nodeType: string } }
    const nodeType = 'leaf'
    vi.mocked(generateObject).mockImplementation(async (options) => {
      requests.push(options as Request)
      return { object: { nodeType, root: { nodeType } } } as never
    })
    expect(await tree().nodeType).toBe('leaf')
    await ai`about ${tree().root.nodeType}`
    expect(requests.map(({ schema }) => schema).slice(0, 2)).toEqual([
      { nodeType: 'The nodeType' },
      { root: { nodeType: 'The nodeType' } },
    ])
    expect(prompts().at(-1)).toBe('about leaf')
  })
})

describe('an object that can hold a login', () => {
  const secret = 's3cret'
  const headers = { authorization: secret, cookie: secret }
  const form = new FormData()
  form.set('password', secret)
  class CookieJar {
    store = { session: secret }
  }
  class IncomingMessage {
    rawHeaders = ['authorization', secret]
  }
  class HttpResponse {
    config = secret
    get headers() {
      return headers
    }
  }
  const values: Array<[string, object]> = [
    ['Headers', new Headers(headers)],
    ['Request', new Request('https://a.test', { headers })],
    ['Response', new Response(secret, { headers: { 'x-key': secret } })],
    ['FormData', form],
    ['a jar of cookies', new CookieJar()],
    ['a request of Node', new IncomingMessage()],
    ['a response of a library', new HttpResponse()],
  ]

  it.each(values)('%s keeps its short text', async (_name, value) => {
    const text = String(value)
    expect(text).toMatch(/^\[object \w+\]$/)
    await ai`about ${value}`
    await decide`fits ${value}`('a', 'b')
    items = [value]
    await list`a list`.map((item) => ai`about ${item}`)
    expect(prompts()[0]).toBe('about ' + text)
    expect(prompts().at(-1)).toBe('about ' + text)

    const wrapped = [
      [value],
      { a: { b: value } },
      new Map([['a', value]]),
      new Map([[value, 'a']]),
      new Set([value]),
      { toJSON: () => value },
      { toJSON: () => ({ value }) },
    ]
    for (const outer of wrapped) {
      await ai`about ${outer}`
      expect(prompts().at(-1)).toContain(text)
      await ai`about ${{ title: book().title, outer }}`
      expect(prompts().at(-1)).toContain(text)
    }
    expect(JSON.stringify(requests)).not.toContain(secret)
  })

  it('with a text of its own is hidden inside others', async () => {
    /** Like the headers of axios */
    class AxiosHeaders {
      authorization = secret
      toString = () => 'authorization: ' + secret
      toJSON = () => ({ authorization: secret })
      get [Symbol.toStringTag]() {
        return 'AxiosHeaders'
      }
    }
    class Cookies extends Map<string, string> {}
    const value = new AxiosHeaders()
    await ai`about ${{ headers: value, list: [new Cookies([['session', secret]])] }}`
    expect(prompts()).toEqual([
      'about \nheaders: "[object AxiosHeaders]"\nlist:\n  - "[object Map]"',
    ])
  })
})

describe('an instance of a class with a secret', () => {
  const secret = 's3cret'
  class Client {
    apiKey = secret
  }
  class Session {
    constructor(public token: string) {}
  }
  class User {
    name = 'Ann'
    passwordHash = secret
  }
  class Database {
    options = { apiKey: secret, connectionString: secret }
  }
  class Context {
    env = { KEY: secret }
    clients = new Map([['one', new Client()]])
  }
  const instances = [new Client(), new Session(secret), new User(), new Database(), new Context()]

  it.each(instances.map((value) => [value.constructor.name, value]))(
    '%s is never in a request',
    async (_name, value) => {
      const text = '[object Object]'
      const values = [value, [value], { a: { value } }, new Map([[value, value]]), new Set([value])]
      for (const each of values) {
        await ai`about ${each}`
        await ai`about ${{ title: book().title, each }}`
        await ai`about ${each}`.stream()
        await decide`fits ${each}`('a', 'b')
        items = [each]
        await list`a list`.map((item) => ai`about ${item} and ${each}`)
        requests.push({ prompt: parseTemplate`about ${each}` })
      }
      const sent = prompts().filter((prompt) => !['a book', 'a list'].includes(prompt))
      expect(sent).toHaveLength(values.length * 6)
      for (const prompt of sent) expect(prompt).toContain(text)
      expect(JSON.stringify(requests)).not.toContain(secret)
    }
  )

  it('a copy of it is a plain object', async () => {
    const { name } = new User()
    await ai`about ${{ name }}`
    expect(prompts()).toEqual(['about \nname: Ann'])
  })
})

it('an error of an SDK with headers keeps its name and message inside others', async () => {
  class RateLimitError extends Error {
    override name = 'RateLimitError'
    headers = { authorization: 's3cret' }
    toJSON = () => ({ headers: this.headers })
  }
  const error = new RateLimitError('429 rate limited')
  const text = 'RateLimitError: 429 rate limited'
  for (const value of [
    error,
    [error],
    { a: { error } },
    new Map([[error, error]]),
    new Set([error]),
  ]) {
    await ai`about ${value}`
    expect(prompts().at(-1)).toContain(text)
    await ai`about ${{ title: book().title, value }}`
    expect(prompts().at(-1)).toContain(text)
  }
  expect(JSON.stringify(requests)).not.toMatch(/s3cret|\[object/)
})

describe('a large value', () => {
  const nested = (levels: number, inner: unknown = 'end') => {
    let value = inner
    for (let i = 0; i < levels; i++) value = i % 2 ? [value] : { a: value }
    return value
  }

  it('is searched once for a promise, however often it is used', async () => {
    let searches = 0
    const large = new Proxy({}, { ownKeys: () => (searches++, []) })
    class Client {
      state = large
    }
    const client = new Client()
    await ai`about ${Array.from({ length: 1000 }, () => ({ client, other: new Client() }))}`
    expect(searches).toBe(1)
  })

  it('is a clear error if a shared object with a promise is in too many places', async () => {
    // Copied at each place, 2 to the power of 24 values filled the memory before the limit
    let value: unknown = { title: book().title }
    for (let i = 0; i < 24; i++) value = [value, value]
    await expect(ai`about ${value}`).rejects.toThrow('values')
    expect(prompts()).toEqual(['a book'])
  })

  it('has the text of a shared object with a promise at each place', async () => {
    const shared = { title: book().title }
    await ai`about ${[shared, shared]}`
    expect(prompts()).toEqual(['a book', 'about \n- title: Dune\n- title: Dune'])
  })

  it('can have 500 levels', async () => {
    await ai`about ${nested(500)}`
    expect(prompts()[0]).toMatch(/^about \n[^]*end$/)
  })

  it.each([501, 100_000])('is a clear error with %d levels', async (levels) => {
    for (const inner of ['end', book().title]) {
      const promise = ai`about ${nested(levels, inner)}`
      await expect(promise.resolve()).rejects.toThrow(/more than 500 levels/)
    }
    expect(prompts()).toEqual([])
  })
})

it('a stream that fails has no second rejection that nobody can handle', async () => {
  const unhandled = vi.fn()
  process.on('unhandledRejection', unhandled)
  try {
    for (const promise of [ai`about ${[() => 1]}`, write`about ${[() => 1]}`]) {
      const read = async () => {
        for await (const part of promise.stream()) void part
      }
      await expect(read()).rejects.toThrow(/has a function in it/)
      await expect(promise.stream().result).rejects.toThrow(/has a function in it/)
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(unhandled).not.toHaveBeenCalled()
  } finally {
    process.off('unhandledRejection', unhandled)
  }
})

describe('a function in a value', () => {
  it.each([
    ['a plain object', { run: () => 1 }],
    ['an array', [() => 1]],
    ['a Map', new Map([['run', () => 1]])],
    [
      'a response of axios',
      { data: 1, config: { transform: [() => 1], headers: { key: 's3cret' } } },
    ],
  ])('is a clear error in %s', async (_name, value) => {
    await expect(ai`about ${value}`.resolve()).rejects.toThrow(/has a function in it/)
    await expect(ai`about ${{ title: book().title, value }}`.resolve()).rejects.toThrow(
      /has a function in it/
    )
    expect(prompts().filter((prompt) => prompt !== 'a book')).toEqual([])
  })
})

describe('a promise where it cannot be filled in', () => {
  class Post {
    constructor(public title: unknown) {}
  }
  const field = () =>
    ai('a book', { system: 'secret system' } as never) as unknown as { title: string }
  const wrap: Array<[string, (promise: unknown) => unknown]> = [
    ['a class instance', (promise) => new Post(promise)],
    ['a Map', (promise) => new Map([['title', promise]])],
    ['a key of a Map', (promise) => new Map([[promise, 1]])],
    ['a Set', (promise) => new Set([promise])],
    ['a class instance in an object', (promise) => ({ post: [new Post(promise)] })],
    ['an instance in an instance', (promise) => new Post(new Post([{ promise }]))],
    ['an object with a login', (promise) => Object.assign(new Post(promise), { headers: {} })],
    ['the answer of toJSON()', (promise) => ({ toJSON: () => ({ promise }) })],
  ]

  it.each(wrap)('is an error in %s', async (_name, make) => {
    const calls: Array<() => PromiseLike<unknown>> = [
      () => ai`about ${make(field().title)}`,
      () => ai`about ${make(Promise.resolve('x'))}`,
      () => ai`about ${{ title: book().title, value: make(field().title) }}`,
      () => decide`fits ${make(field().title)}`('a', 'b'),
      () => list`a list`.map(() => ai`about ${make(field().title)}`),
    ]
    items = ['one']
    // JSON has no fields of a Map or a Set
    if (!/Map|Set/.test(_name)) calls.push(() => decide`fits`(make(field().title), 'b'))
    for (const call of calls) {
      const promise = call()
      await expect(promise.then(() => 'sent')).rejects.toThrow(/await it first/)
    }
    expect(() => parseTemplate`about ${make(field().title)}`).toThrow(/await it first/)
    const others = prompts().filter((prompt) => !['a book', 'a list'].includes(prompt))
    expect(others).toEqual([])
  })
})

describe('the login in a URL', () => {
  const url = new URL('https://ann:hunter2@a.test/b?c=1')
  it.each([
    ['an object', { url }],
    ['an array', [url]],
    ['a Map', new Map([['url', url]])],
    ['a Set', new Set([url])],
  ])('stays out of a prompt when the URL is in %s', async (_name, value) => {
    await ai`about ${value}`
    await decide`fits`(value, 'b')
    expect(prompts()).toHaveLength(2)
    for (const prompt of prompts()) {
      expect(prompt).toContain('https://a.test/b?c=1')
      expect(prompt).not.toMatch(/ann|hunter2/)
    }
    expect(url.password).toBe('hunter2')
  })
})

describe('the same object in many places', () => {
  const shared = (levels: number) => {
    let value: unknown = 'end'
    for (let i = 0; i < levels; i++) value = [value, value]
    return value
  }

  it('is written each time', async () => {
    await ai`about ${shared(3)}`
    expect(prompts()[0]!.match(/end/g)).toHaveLength(8)
  })

  it('is an error if that fills the memory', async () => {
    await expect(ai`about ${shared(40)}`.resolve()).rejects.toThrow(/more than 1000000 values/)
    await expect(decide`fits`(shared(40), 'b').resolve()).rejects.toThrow(/more than 1000000/)
    expect(requests).toHaveLength(0)
  })
})
