import { expect, it } from 'vitest'
import { answerText, isCutOff, outputLimit } from '../src/workers-ai.js'

it.each([
  ['Say hello', 2048],
  // About 8,000 tokens, more than the model before had room for
  ['word '.repeat(8_000), 2048],
  // About 15,000 tokens as hex
  ['c0de'.repeat(11_500), 24_000 - 23_000],
  // About 23,000 tokens: no more than Workers AI allows by itself
  ['word '.repeat(18_400), 256],
  ['日本語'.repeat(5_000), 24_000 - 22_500],
])('leaves room for the prompt %#', (prompt, limit) => {
  expect(outputLimit(prompt)).toBe(limit)
})

const long = 'word '.repeat(2_000)
it.each([
  ['usage at the limit', { response: 'Hi.', usage: { completion_tokens: 2048 } }, true],
  ['usage below the limit', { response: long, usage: { completion_tokens: 2047 } }, false],
  [
    'a full context window',
    { response: 'Hi', usage: { completion_tokens: 9, total_tokens: 24_000 } },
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

it.each([
  ['a text', { response: 'Hi' }, 'Hi'],
  ['the whole response', 'Hi', 'Hi'],
  // Workers AI gives a JSON answer as a value in its JSON mode
  ['a value', { response: { steps: [1] } }, '{"steps":[1]}'],
  ['no response', {}, ''],
  ['null', { response: null }, ''],
  ['nothing', undefined, ''],
])('reads the answer from %s', (_what, response, expected) => {
  expect(answerText(response)).toBe(expected)
})
