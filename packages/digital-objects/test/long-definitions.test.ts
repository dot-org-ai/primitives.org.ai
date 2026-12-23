/** Runs in Node, because time stands still in workerd while code runs. */
import { expect, it } from 'vitest'
import { expectFast } from '../../digital-workers/test/support/speed.js'
import { parseEnumValues, parseField, parseFieldType } from '../src/do.js'
import { parseFieldModifiers, parseProperty } from '../src/noun-parse.js'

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

const LENGTH = 200_000
const blanks = (length: number) => ' '.repeat(length)

it.each<[string, (length: number) => string]>([
  ['blanks before a value with a quote in it', (n) => `int =${blanks(n)}"a"b`],
  ['blanks before a value', (n) => `int =${blanks(n)}5`],
  ['many = before a value with a quote in it', (n) => `int ${'='.repeat(n)}"a"b`],
  ['blanks in a type', (n) => `a${blanks(n)}b`],
  ['many operators before a line break', (n) => `${'<-'.repeat(n / 2)}\n`],
])('reads a property with %s in linear time', async (label, fill) => {
  await expectFast(label, LENGTH, fill, (text) => parseProperty('name', text))
})

it.each<[string, (length: number) => string]>([
  ['blanks before a target and a line break', (n) => `a ->${blanks(n)}B\n`],
  ['blanks after a route parameter', (n) => `:a${blanks(n)}x\n`],
  ['many operators before a line break', (n) => `${'<-'.repeat(n / 2)}\n`],
  ['many brackets after the target', (n) => `->B${'['.repeat(n)}`],
  ['a filter that is one long word', (n) => `->B[${'a'.repeat(n)}]`],
])('reads a field with %s in linear time', async (label, fill) => {
  await expectFast(label, LENGTH, fill, (text) => parseField('name', text))
})

it('reads the same parts as before from unusual definitions', () => {
  expect(parseFieldModifiers('string = "a b"')).toMatchObject({ defaultValue: 'a b' })
  expect(parseFieldModifiers('string = a = b')).toMatchObject({ defaultValue: 'a = b' })
  expect(parseFieldModifiers('string = a = "b"')).toMatchObject({ defaultValue: 'b' })
  expect(parseProperty('a', 'Who signs\n->\nContact.deals[]')).toMatchObject({
    operator: '->',
    targetType: 'Contact',
    backref: 'deals',
    isArray: true,
  })
  expect(parseField('a', 'one <- two\n-> B[][x=1]')).toMatchObject({
    cascade: { operator: '->', description: 'one <- two', filters: [{ field: 'x', value: 1 }] },
  })
  expect(parseField('a', ':tenant \n ->Type')).toMatchObject({
    cascade: { targetType: 'Type', routeParam: 'tenant' },
  })
})
