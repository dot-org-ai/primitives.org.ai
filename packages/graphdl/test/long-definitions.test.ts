import { expect, it } from 'vitest'
import { expectFast } from '../../digital-workers/test/support/speed.js'
import { Graph } from '../src/index.js'

const LENGTH = 200_000
const field = (definition: string) =>
  Graph({ User: { name: definition } })
    .entities.get('User')
    ?.fields.get('name')

it.each<[string, (length: number) => string]>([
  ['blanks in a type', (n) => `a${' '.repeat(n)}b`],
  ['blanks before a value on two lines', (n) => `string =${' '.repeat(n)}a\nb`],
  ['many = before a line break', (n) => `string ${'='.repeat(n)}\n`],
])('reads %s in linear time', async (label, fill) => {
  await expectFast(label, LENGTH, fill, field)
})

it('reads many # in linear time', async () => {
  await expectFast(
    'noun',
    LENGTH,
    (n) => `string${'#'.repeat(n)}a`,
    (text) => {
      try {
        Graph({ User: { name: `-> ${text}` } }, { profile: 'noun@1' })
      } catch {
        // Only the time counts
      }
    }
  )
})

it('reads a value on the line after its =', () => {
  expect(field('string\n=\n"a = b"')).toMatchObject({ type: 'string', default: 'a = b' })
  expect(field('string = a\nb')?.default).toBeUndefined()
})
