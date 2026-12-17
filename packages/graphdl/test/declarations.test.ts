import { expect, it } from 'vitest'
import { parseDeclarations } from '../src/behavior/index.js'

const readers = {
  Policy: (source: string) => source,
  Objectives: (source: string) => source.split('\n'),
}
const source = [
  '  Policy:',
  '    Charge 99 cents.',
  '',
  '  Objectives:',
  '    Objective support: Help customers',
  '      Owner: team Support',
].join('\r\n')

it('reads typed sections from the feature description and retains nested indentation', () => {
  expect(parseDeclarations(source, readers)).toEqual({
    Policy: 'Charge 99 cents.',
    Objectives: ['Objective support: Help customers', '  Owner: team Support'],
  })
})

it('keeps a nested heading inside the vocabulary body', () => {
  expect(
    parseDeclarations('Policy:\n  Charge:\n    99 cents', { Policy: readers.Policy }).Policy
  ).toBe('Charge:\n  99 cents')
})

it.each([
  ['  Policy:\n    Charge 99 cents.', /Missing or empty section Objectives/],
  [source.replace('Charge 99 cents.', ''), /empty section Policy/],
  [source.replace('Policy:', 'Polciy:'), /unexpected declaration/],
  [source + '\n  Policy:', /duplicate section Policy/],
  [source + '\n  constructor:', /unexpected declaration/],
  [source + '\n  Missing indent', /unexpected declaration/],
  [source + '\n\tMisaligned', /use spaces/],
])('fails closed on invalid declarations %#', (input, expected) => {
  expect(() => parseDeclarations(input, readers)).toThrow(expected)
})
