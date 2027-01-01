import { expect, it } from 'vitest'
import { parseApprovalReply } from '../src/transports/email.js'
import { linesNotIn } from '../src/utils/lines-in-text.js'
import { expectFast } from './support/speed.js'

it('finds the same lines as includes()', () => {
  let seed = 1
  const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below
  const word = (longest: number) =>
    Array.from({ length: random(longest + 1) }, () => 'ab\u{1f44d}'[random(4)]).join('')
  let missing = 0
  for (let round = 0; round < 20_000; round++) {
    const text = word(30)
    const lines = Array.from({ length: random(8) }, () => word(6))
    const expected = lines.filter((line) => !text.includes(line))
    expect(linesNotIn(text, lines), JSON.stringify([text, lines])).toEqual(expected)
    missing += expected.length
  }
  expect(missing).toBeGreaterThan(10_000)
})

it.each<[string, (length: number) => [text: string, lines: string[]]]>([
  ['many lines', (n) => ['a'.repeat(n), Array.from({ length: n / 6 }, (_, i) => `ab${i}`)]],
  ['the same line', (n) => ['a'.repeat(n), Array<string>(n / 2).fill('ab')]],
  ['one long line', (n) => ['a'.repeat(n), ['a'.repeat(n / 2) + 'b']]],
  [
    'lines of each length',
    (n) => ['a'.repeat(n), Array.from({ length: Math.sqrt(n) }, (_, i) => 'a'.repeat(i) + 'b')],
  ],
  [
    'lines that end alike',
    (n) => [
      'ab'.repeat(n / 2),
      Array.from({ length: Math.sqrt(n) }, (_, i) => 'ba'.repeat(i / 2) + 'c'),
    ],
  ],
])('takes linear time for %s', (_, fill) =>
  expectFast('lines', 200_000, fill, ([text, lines]) => linesNotIn(text, lines))
)

it.each<[string, (length: number) => { text: string; html: string }]>([
  [
    'many lines that the text nearly has',
    (n) => ({
      text: `Approved\n${'a'.repeat(n - 10)}`,
      html: `<p>Approved</p>${'<p>ab'.repeat(Math.floor(n / 11))}`,
    }),
  ],
  ...['\u2028', '\u2029', ' ', '\t', '\n', '\n '].map(
    (blank): [string, (n: number) => { text: string; html: string }] => [
      `a text with a run of ${JSON.stringify(blank)}`,
      (n) => ({
        text: `Approved\n${blank.repeat(Math.floor((n - 10) / blank.length))}`,
        html: '<p>Approved</p>',
      }),
    ]
  ),
])('reads an email with both versions in linear time: %s', async (_, fill) => {
  const from = { from: 'Ann <ann@example.com>', to: '', subject: '', verifiedDomain: 'example.com' }
  await expectFast('email', 200_000, fill, (reply) =>
    expect(parseApprovalReply({ ...from, ...reply }).approved).toBe(true)
  )
})
