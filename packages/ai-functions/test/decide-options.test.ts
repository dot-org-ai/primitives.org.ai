/** The options of decide() follow the same rule as the values in a template */
import { beforeEach, expect, it, vi } from 'vitest'
import { decide, list } from '../src/index.js'
import { generateObject } from '../src/generate.js'

vi.mock('../src/generate.js', () => ({ generateObject: vi.fn(), generateText: vi.fn() }))

let prompts: string[]
beforeEach(() => {
  prompts = []
  vi.mocked(generateObject).mockImplementation(async ({ prompt }) => {
    prompts.push(prompt!)
    return { object: { chosenIndex: 1, items: ['one', 'two'] } } as never
  })
})

const secret = 's3cret'
class Client {
  apiKey = secret
}
class Money {
  apiKey = secret
  toString() {
    return '$5'
  }
}
class Tag {
  apiKey = secret
  toJSON() {
    return { tag: 'new' }
  }
}
const requestError = Object.assign(new TypeError('bad thing'), { config: { token: secret } })
const loop: Record<string, unknown> = {}
loop['self'] = loop

it.each<[string, unknown, string]>([
  ['a text', 'a "b"\n', '"a \\"b\\"\\n"'],
  ['a number', 5, '5'],
  ['null', null, 'null'],
  ['undefined', undefined, 'undefined'],
  ['a plain object', { a: 1, b: [true], c: undefined }, '{"a":1,"b":[true]}'],
  ['an Error', requestError, '"TypeError: bad thing"'],
  ['an Error in an object', { error: requestError }, '{"error":"TypeError: bad thing"}'],
  ['a Date', new Date(0), '"1970-01-01T00:00:00.000Z"'],
  ['a URL', new URL('https://a.test/b'), '"https://a.test/b"'],
  ['an instance of a class', new Client(), '"[object Object]"'],
  ['an instance in an object', { a: [new Client()] }, '{"a":["[object Object]"]}'],
  ['a class with toString()', new Money(), '"$5"'],
  ['a class with toJSON()', new Tag(), '{"tag":"new"}'],
  [
    'a Map',
    new Map<unknown, unknown>([
      ['a', new Client()],
      [true, 2],
    ]),
    '{"a":"[object Object]","true":2}',
  ],
  ['a Set', new Set(['a', 1]), '["a",1]'],
  ['a bigint', 5n, '"5"'],
  ['Headers', new Headers({ authorization: secret }), '"[object Headers]"'],
])('%s', async (_name, option, text) => {
  await expect(decide`fits`(option, 'b')).resolves.toBe(option)
  await decide`fits`({ option, name: list`names`[0] }, 'b')
  expect(prompts[0]).toBe(
    `Given these options:\nOption 1: ${text}\nOption 2: "b"\n\nChoose the best option based on: fits`
  )
  if (option !== undefined)
    expect(prompts[2]).toContain(`Option 1: {"option":${text},"name":"one"}`)
  expect(JSON.stringify(prompts)).not.toContain(secret)
})

it.each<[string, unknown, RegExp]>([
  ['a function', () => 1, /has a function in it/],
  ['an object with a function', { run: () => 1 }, /has a function in it/],
  ['an object that contains itself', loop, /contains itself/],
])('%s is a clear error', async (_name, option, error) => {
  await expect(decide`fits`(option, 'b').resolve()).rejects.toThrow(error)
  expect(prompts).toEqual([])
})
