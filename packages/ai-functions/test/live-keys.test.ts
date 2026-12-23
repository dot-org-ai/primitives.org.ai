import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { generateText } from '../src/index.js'
import { liveSonnetSkipReason } from './support/model-environment.js'

const NAMES = ['OPENROUTER_API_KEY', 'AI_GATEWAY_URL', 'AI_GATEWAY_TOKEN', 'OPENAI_API_KEY']

beforeEach(() => {
  vi.stubEnv('AI_LIVE_TESTS', 'true')
  for (const name of NAMES) vi.stubEnv(name, undefined)
  vi.stubEnv('ANTHROPIC_API_KEY', 'test')
})
afterEach(() => vi.unstubAllEnvs())

it('a suite with the default model does not run with the key of Anthropic alone', async () => {
  // Because that model goes to OpenRouter
  await expect(generateText({ model: 'sonnet', prompt: 'a', maxRetries: 0 })).rejects.toThrow(
    'OpenRouter API key is missing'
  )
  expect(liveSonnetSkipReason()).toBe('needs AI_GATEWAY_URL+AI_GATEWAY_TOKEN or OPENROUTER_API_KEY')
})

it.each([['OPENROUTER_API_KEY'], ['AI_GATEWAY_URL', 'AI_GATEWAY_TOKEN']])(
  'it runs with %s',
  (...names) => {
    for (const name of names) vi.stubEnv(name, 'test')
    expect(liveSonnetSkipReason()).toBe(false)
  }
)
