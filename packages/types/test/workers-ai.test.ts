import { expect, it, vi } from 'vitest'
import {
  answerText,
  isCutOff,
  outputLimit,
  requestFailed,
  WORKERS_AI_MODEL,
  workersAIModel,
} from '../src/workers-ai.js'

it.each([
  ['Say hello', 2048],
  // About 8,000 tokens, more than the model before had room for
  ['word '.repeat(8_000), 2048],
  // About 15,000 tokens as hex
  ['c0de'.repeat(11_500), 24_000 - 23_000],
  // The same after a normal text of about 3,000 tokens
  ['word '.repeat(3_000) + 'c0de'.repeat(9_000), 24_000 - 5_000 - 18_000],
  // About 14,000 tokens, which are counted as 18,000
  ['word '.repeat(10_800), 2048],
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
  expect(isCutOff(response, 2048, 24_000)).toBe(expected)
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

const SCOUT = '@cf/meta/llama-4-scout-17b-16e-instruct'
const standard = { model: WORKERS_AI_MODEL, contextWindow: 24_000 }
it.each([
  [{}, standard],
  [{ WORKERS_AI_MODEL: '' }, standard],
  [{ WORKERS_AI_MODEL: ' \n' }, standard],
  [{ WORKERS_AI_MODEL: ` ${SCOUT} ` }, { model: SCOUT, contextWindow: 131_000 }],
  [{ WORKERS_AI_MODEL: '@cf/own/model' }, { model: '@cf/own/model' }],
  [
    { WORKERS_AI_MODEL: '@cf/own/model', WORKERS_AI_CONTEXT_WINDOW: '64000' },
    { model: '@cf/own/model', contextWindow: 64_000 },
  ],
  [{ WORKERS_AI_CONTEXT_WINDOW: 8_000 }, { model: WORKERS_AI_MODEL, contextWindow: 8_000 }],
  ...['', ' ', 'large', '-1', '0', '1.5', 'Infinity'].map(
    (size) => [{ WORKERS_AI_CONTEXT_WINDOW: size }, standard] as const
  ),
])('reads the model from the variables %j', (variables, expected) => {
  expect(workersAIModel(variables)).toEqual(expected)
})

it('gives a long prompt the room that the model has', () => {
  const prompt = 'word '.repeat(32_000)
  expect(outputLimit(prompt, 131_000)).toBe(2048)
  // Safe for a model that nobody knows
  expect(outputLimit(prompt)).toBe(256)
})

it('counts a full context window only for the size that the model has', () => {
  const answer = { response: 'Yes.', usage: { completion_tokens: 100, total_tokens: 40_100 } }
  expect(isCutOff(answer, 2048, 131_000)).toBe(false)
  expect(isCutOff(answer, 2048)).toBe(false)
  expect(isCutOff(answer, 2048, 40_100)).toBe(true)
  expect(isCutOff(answer, 100)).toBe(true)
})

it('warns once about a context window that is not a number', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  for (let i = 0; i < 2; i++) workersAIModel({ WORKERS_AI_CONTEXT_WINDOW: '64,000' })
  for (const size of ['', ' ', undefined, 64_000]) {
    workersAIModel({ ...(size !== undefined && { WORKERS_AI_CONTEXT_WINDOW: size }) })
  }
  expect(warn.mock.calls).toEqual([[expect.stringMatching(/WORKERS_AI_CONTEXT_WINDOW.*'64,000'/)]])
  warn.mockRestore()
})

it('does not say that the variable chose the default model', () => {
  expect(requestFailed(WORKERS_AI_MODEL, 'overloaded')).toMatch(
    /the default model\. The variable WORKERS_AI_MODEL chooses another one: overloaded$/
  )
})

it('names the model and the variable when a request failed', () => {
  expect(requestFailed(SCOUT)).toContain(SCOUT)
  expect(requestFailed(SCOUT)).toMatch(/WORKERS_AI_MODEL chooses$/)
  expect(requestFailed(SCOUT, new Error('overloaded'))).toMatch(/WORKERS_AI_MODEL.*: overloaded$/)
  expect(requestFailed(SCOUT, 'overloaded')).toMatch(/: overloaded$/)
})
