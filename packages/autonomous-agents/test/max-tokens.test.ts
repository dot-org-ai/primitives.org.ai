/** `maxTokens` of the options reached no model */
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('ai-functions/generate', async (importActual) => ({
  ...(await importActual<object>()),
  generateObject: vi
    .fn()
    .mockResolvedValue({ object: { answer: 'a', result: 'a', decision: 'a' } }),
}))

import { generateObject } from 'ai-functions/generate'
import { Agent, Role } from '../src/index.js'
import { decide, doAction, generate } from '../src/actions.js'
import { runAsk } from '../src/ask-dispatch.js'

beforeEach(() => vi.mocked(generateObject).mockClear())

const role = Role({ name: 'Writer', description: 'writes', skills: [] })
const agent = () => Agent({ name: 'A', role, mode: 'autonomous' })

it.each([
  ['ask', () => runAsk('q', {}, { maxTokens: 9 })],
  ['do', () => doAction('t', {}, { maxTokens: 9 })],
  ['decide', () => decide(['a', 'b'], 'c', { maxTokens: 9 })],
  ['generate', () => generate({ prompt: 'p', maxTokens: 9 })],
  ['generate of an agent', () => agent().generate({ prompt: 'p', maxTokens: 9 })],
])('%s gives the limit to the model', async (_name, call) => {
  await call()
  expect(vi.mocked(generateObject).mock.calls.at(-1)![0]).toMatchObject({ maxTokens: 9 })
})
