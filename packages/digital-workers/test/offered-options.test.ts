/** A worker's copy of an option must say which option it means. */
import { expect, it } from 'vitest'
import { offered } from '../src/options.js'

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
