import { expect, it } from 'vitest'
import { isCutOff, outputLimit } from '../src/workers-ai.js'

it.each([
  ['Say hello', 2048],
  // About 4,000 tokens as hex
  ['c0de'.repeat(3_000), 7968 - 6_000],
  // About 7,700 tokens: no more than Workers AI allows by itself
  ['word '.repeat(6_160), 256],
  ['日本語'.repeat(1_500), 7968 - 6_750],
])('leaves room for the prompt %#', (prompt, limit) => {
  expect(outputLimit(prompt)).toBe(limit)
})

const long = 'word '.repeat(2_000)
it.each([
  ['usage at the limit', { response: 'Hi.', usage: { completion_tokens: 2048 } }, true],
  ['usage below the limit', { response: long, usage: { completion_tokens: 2047 } }, false],
  [
    'a full context window',
    { response: 'Hi', usage: { completion_tokens: 9, total_tokens: 7968 } },
    true,
  ],
  ['a long text without an end', { response: long }, true],
  ['a long text that is the whole response', long, true],
  ['a long text with an end', { response: `${long}end.\n` }, false],
  ['a long JSON', { response: `{"a":"${long}"}` }, false],
  ['a long table', { response: `| ${long} |\n` }, false],
  ['a short text', { response: 'Hello' }, false],
  ['nothing', undefined, false],
])('sees whether an answer was cut off: %s', (_what, response, expected) => {
  expect(isCutOff(response, 2048)).toBe(expected)
})
