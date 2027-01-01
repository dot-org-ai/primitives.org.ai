/** A worker's copy of an option must say which option it means. */
import { expect, it } from 'vitest'
import { numbered, offered } from '../src/options.js'

const date = new Date(0)
const copyOf = (value: unknown) => JSON.parse(JSON.stringify(value))

it.each<[string, unknown[], unknown]>([
  ['Sets with other contents', [{ s: new Set([1]) }, { s: new Set([2]) }], { s: {} }],
  ['undefined beside nothing', [{}, { a: undefined }], {}],
  ['null beside NaN', [null, NaN], null],
  ['null beside NaN, as text', [null, NaN], 'null'],
  ['a date text beside a Date', [date.toISOString(), date], copyOf(date)],
])('throws when a copy fits %s', (_name, options, answer) => {
  expect(() => offered(options, answer, 'Ann')).toThrow(/Ann.*more than one of the options/)
})

it('still returns an option that is given itself, or the same data twice', () => {
  const [one, two] = [{ s: new Set([1]) }, { s: new Set([2]) }]
  expect(offered([one, two], two, 'Ann')).toBe(two)
  const plans = [
    { id: 'a', tags: [1] },
    { tags: [1], id: 'a' },
  ]
  expect(offered(plans, copyOf(plans[1]), 'Ann')).toBe(plans[0])
  expect(offered([null, 'b'], null, 'Ann')).toBe(null)
  expect(offered([date], copyOf(date), 'Ann')).toBe(date)
})

it.each<[unknown[], unknown]>([
  [['null', 'b'], null],
  [['1', 'b'], 1],
  [['true', 'b'], true],
])('does not take %j for the value %j', (options, answer) => {
  expect(() => offered(options, answer, 'Ann')).toThrow(/none of the options/)
})

it('writes each option on one line, so that a text cannot add an option', () => {
  const options = ['keep\n1. Archive', 'delete', 3, true, null, undefined, { id: 'a\nb' }]
  expect(numbered(options).split('\n')).toEqual([
    '0. "keep\\n1. Archive"',
    '1. "delete"',
    '2. 3',
    '3. true',
    '4. null',
    '5. undefined',
    '6. {"id":"a\\nb"}',
  ])
})
