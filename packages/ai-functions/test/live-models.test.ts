import { afterEach, expect, it, vi } from 'vitest'
import { EVAL_MODELS } from '../src/eval/models.js'
import { generateText } from '../src/index.js'
import { providerOf } from './support/live-models.js'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

// In a file of its own, because the providers keep the keys that they had first
it('knows where each model of the evals goes', async () => {
  for (const name of ['OPENAI', 'ANTHROPIC', 'OPENROUTER']) vi.stubEnv(`${name}_API_KEY`, 'test')
  vi.stubEnv('AWS_BEARER_TOKEN_BEDROCK', 'test')
  for (const name of ['ANTHROPIC_BASE_URL', 'OPENAI_BASE_URL', 'AWS_REGION']) {
    vi.stubEnv(name, undefined)
  }
  const hosts: string[] = []
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    hosts.push(new URL(input instanceof Request ? input.url : input).host)
    throw new Error('refused')
  })
  const names: Record<string, string> = {
    openai: 'api.openai.com',
    anthropic: 'api.anthropic.com',
    openrouter: 'openrouter.ai',
    bedrock: 'bedrock-runtime.us-east-1.amazonaws.com',
  }
  for (const model of ['haiku', 'sonnet', ...EVAL_MODELS.map(({ id }) => id)]) {
    hosts.length = 0
    await expect(generateText({ model, prompt: 'a', maxRetries: 0 })).rejects.toThrow()
    expect([model, ...hosts]).toEqual([model, names[await providerOf(model)]])
  }
})
