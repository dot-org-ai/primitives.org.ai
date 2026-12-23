/** Runs in Node, because time stands still in workerd while code runs. */
import { expect, it } from 'vitest'
import { parseEnumValues, parseField, parseFieldType } from '../src/do.js'

const time = (run: () => unknown): number => {
  const start = performance.now()
  run()
  return performance.now() - start
}

it('reads a description with many signs of a list of values', () => {
  // Each further value took almost four times as long
  const description = `One of a${' |   a'.repeat(13)}, or none`
  expect(time(() => expect(parseFieldType(description)).toBe('string'))).toBeLessThan(10_000)
  expect(parseEnumValues('new | in  progress|done ')).toEqual(['new', 'in  progress', 'done'])
})

it('reads a description with many blanks', () => {
  const description = `a${' '.repeat(200_000)}b`
  expect(time(() => parseField('name', `${description}  (number)`))).toBeLessThan(10_000)
  expect(parseField('age', 'The age  (number) ')).toMatchObject({
    description: 'The age',
    type: 'number',
  })
})
