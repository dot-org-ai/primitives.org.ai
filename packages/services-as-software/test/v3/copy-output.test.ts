import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'
import { copyOutput } from '../../src/v3/invoke/copy-output.js'

it.each<[string, unknown]>([
  ['primitive values', ['a', 1, 1n, true, null, undefined, NaN]],
  ['nested data', { a: [{ b: { c: 1 } }], d: undefined }],
  ['a date', new Date(0)],
  ['an invalid date', new Date(NaN)],
  ['a map', new Map<unknown, unknown>([['a', { b: 1 }]])],
  ['a set', new Set([{ a: 1 }])],
  ['bytes', new Uint8Array([1, 2]).buffer],
  ['a typed array', new Float32Array([1, 2])],
  ['a buffer', Buffer.from('text')],
  ['an object without a prototype', Object.assign(Object.create(null), { a: 1 })],
  ['an object of a sandbox', runInNewContext('({ a: { b: 1 } })')],
  ['a typed array of a sandbox', runInNewContext('new Uint8Array([1, 2])')],
  ['a key __proto__', JSON.parse('{"__proto__":{"a":1}}')],
  // eslint-disable-next-line no-sparse-arrays
  ['an array with a hole', [1, , 3]],
])('copies %s', (_, value) => {
  const copy = copyOutput(value)
  expect(copy).toStrictEqual(value)
  if (typeof value === 'object') expect(copy).not.toBe(value)
})

it('shares nothing with the original', () => {
  const original = {
    list: [{ a: 1 }],
    map: new Map([['a', { b: 1 }]]),
    bytes: Buffer.from('text'),
    date: new Date(0),
  }
  const copy = copyOutput(original)
  original.list[0]!.a = 2
  original.map.get('a')!.b = 2
  original.bytes[0] = 0
  original.date.setTime(1)
  expect(copy).toEqual({
    list: [{ a: 1 }],
    map: new Map([['a', { b: 1 }]]),
    bytes: Buffer.from('text'),
    date: new Date(0),
  })
})

it('copies a circle, and an object that is there twice', () => {
  const shared = {}
  const value: Record<string, unknown> = { a: shared, b: shared }
  value['self'] = value
  const copy = copyOutput(value)
  expect(copy['self']).toBe(copy)
  expect(copy['a']).toBe(copy['b'])
  expect(copy['a']).not.toBe(shared)
})

class Rows extends Array<unknown> {}

class Invoice {
  #total = 1
  total = () => this.#total
}

it.each<[string, unknown, string]>([
  ['a function', { a: [() => 1] }, 'output.a[0] is a function'],
  ['a symbol', Symbol('a'), 'output is a symbol'],
  [
    'an instance of a class',
    { invoice: new Invoice() },
    'output.invoice is an instance of Invoice',
  ],
  ['an error', new Error('a'), 'instance of Error'],
  ['a URL', new URL('https://example.com'), 'instance of URL'],
  ['a promise', Promise.resolve(), 'instance of Promise'],
  ['data behind a prototype', Object.create({ total: 1 }), 'an instance of'],
  [
    'a subclass of Array',
    { rows: Object.assign(new Rows(), { count: 7 }) },
    'output.rows is an instance of Rows',
  ],
  ['an array without a prototype', Object.setPrototypeOf([1], null), 'output is an instance of'],
  ['a subclass of a typed array', new (class Bytes extends Uint8Array {})(2), 'instance of Bytes'],
  ['the result of match()', ['abc'.match(/b/)], 'output[0] has other fields than its items'],
  ['a map with a field', Object.assign(new Map(), { a: 1 }), 'output has fields of its own'],
  [
    'a typed array with a field',
    { file: Object.assign(new Uint8Array(2), { note: 'n' }) },
    'output.file has other fields than its items',
  ],
  ['a Buffer with a field', Object.assign(Buffer.from('ab'), { note: 'n' }), 'has other fields'],
  ['a long array with a field', Object.assign(Array(200_000).fill(0), { a: 1 }), 'other fields'],
  ['a key that is a symbol', { a: { [Symbol('s')]: 1 } }, 'output.a has a symbol as a key'],
  [
    'a hidden field',
    Object.defineProperty({ a: 1 }, 'b', { value: 2 }),
    'output has a field that is not enumerable',
  ],
  ['a subclass of Map', [new (class Sub extends Map {})()], 'instance of Sub'],
])('refuses %s', (_, value, message) => {
  expect(() => copyOutput(value)).toThrow(message)
})

it('copies an array of a sandbox', () => {
  expect(copyOutput({ list: runInNewContext('[1, [2]]') })).toEqual({ list: [1, [2]] })
})

it('copies long arrays with holes and long typed arrays', () => {
  const list = Array.from({ length: 200_000 }, (_, i) => i)
  delete list[199_999]
  expect(copyOutput({ list, bytes: new Uint8Array(200_000) })).toStrictEqual({
    list,
    bytes: new Uint8Array(200_000),
  })
})

it('refuses very deep data with a clear error', () => {
  const nest = (levels: number) => {
    let value: unknown = 1
    for (let i = 0; i < levels; i++) value = i % 2 ? [value] : { a: value }
    return value
  }
  expect(copyOutput(nest(1_000))).toEqual(nest(1_000))
  for (const levels of [1_001, 100_000]) {
    expect(() => copyOutput(nest(levels))).toThrow(/^the output is nested too deeply$/)
  }
})
