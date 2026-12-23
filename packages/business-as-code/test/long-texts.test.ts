import { expect, it } from 'vitest'
import { expectFast } from '../../digital-workers/test/support/speed.js'
import { parseObjectives } from '../src/objectives/index.js'
import { parseDeliveryTimeToDays } from '../src/service.js'
import { fillTemplate, parseWaitDuration } from '../src/workflow.js'

const LENGTH = 200_000
const blanks = (length: number) => ' '.repeat(length)

const attempt = (read: (text: string) => unknown) => (text: string) => {
  try {
    read(text)
  } catch {
    // Only the time counts
  }
}

it.each<[string, (length: number) => string, (text: string) => unknown]>([
  ['a period with blanks', (n) => `Period:${blanks(n)}a\u2028b`, parseObjectives],
  [
    'an objective with blanks',
    (n) => `Period: Q1\nObjective a:${blanks(n)}b\u2028c`,
    parseObjectives,
  ],
  [
    'a key result with blanks',
    (n) => `Period: Q1\nObjective a: b\nKey result c:${blanks(n)}d`,
    parseObjectives,
  ],
  ['a delivery time with many digits', (n) => '1'.repeat(n), parseDeliveryTimeToDays],
  ['a wait with many digits', (n) => '1'.repeat(n), parseWaitDuration],
  ['a template with many {', (n) => '{'.repeat(n), (text) => fillTemplate(text, {})],
])('reads %s in linear time', async (label, fill, read) => {
  await expectFast(label, LENGTH, fill, attempt(read))
})

it('fills the same names as before', () => {
  expect(fillTemplate('{{ {{a}} {{b}', { a: 1, '{{a': 2 })).toBe('2 {{b}')
  expect(fillTemplate('{{{} {{a}}', { a: 1 })).toBe('{{{} 1')
})
