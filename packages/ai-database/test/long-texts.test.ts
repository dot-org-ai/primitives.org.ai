import { expect, it } from 'vitest'
import { expectFast } from '../../digital-workers/test/support/speed.js'
import { contextText } from '../src/schema/context-text.js'
import { validateOperatorSyntax, validateOperatorTarget } from '../src/schema/parse.js'
import { resolveInstructions } from '../src/schema/resolve.js'
import { validateEventPattern } from '../src/validation.js'

const LENGTH = 200_000
const blanks = (length: number) => ' '.repeat(length)

const attempt = (read: (text: string) => unknown) => async (text: string) => {
  try {
    await read(text)
  } catch {
    // Only the time counts
  }
}
type Rest = Parameters<typeof resolveInstructions> extends [unknown, unknown, ...infer R]
  ? R
  : never
const rest = ['T', { entities: new Map() }, {}] as unknown as Rest

it.each<[string, (length: number) => string, (text: string) => unknown]>([
  ['an event with many blanks', (n) => `'OR${blanks(n)}a`, validateEventPattern],
  ['an event with many /*', (n) => '/*'.repeat(n / 2), validateEventPattern],
  ['a target with many <', (n) => '<'.repeat(n), (text) => validateOperatorTarget(text, '->', 'a')],
  ['many operators', (n) => `${'->'.repeat(n / 2)}\n`, (text) => validateOperatorSyntax(text, 'a')],
  ['many {', (n) => '{'.repeat(n), (text) => resolveInstructions(text, {}, ...rest)],
])('reads %s in linear time', async (label, fill, read) => {
  await expectFast(label, LENGTH, fill, attempt(read))
})

it('still refuses texts that look like an injection', () => {
  for (const text of ["a' OR '1'='1", 'a" or 1 = 1', "' OR = ", 'a /* b */', "' OR ''='"]) {
    expect(() => validateEventPattern(text), text).toThrow('injection')
  }
})

it('reads a record with many blanks after a < in linear time', async () => {
  const schema = {
    entities: new Map([['A', { name: 'A', fields: new Map([['note', { name: 'note' }]]) }]]),
  } as unknown as Parameters<typeof contextText>[1]
  const text = (note: string) => contextText([['a', { type: 'A', record: { note } }]], schema)
  await expectFast('blanks', LENGTH, (n) => `<${blanks(n)}a`, text)
  expect(text('< / Data> <data <  dat')).toContain('"\\u003c / Data> \\u003cdata <  dat"')
})
