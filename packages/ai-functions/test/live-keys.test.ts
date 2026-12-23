import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { embedText, generateText } from '../src/index.js'
import { evalModels, liveModelSkipReason } from './support/live-models.js'
import {
  liveProviderSkipReason,
  liveSonnetSkipReason,
  withoutModelVariables,
} from './support/model-environment.js'

const GATEWAY = ['AI_GATEWAY_URL', 'AI_GATEWAY_TOKEN']
const NEEDS_OPENROUTER = 'needs AI_GATEWAY_URL+AI_GATEWAY_TOKEN or OPENROUTER_API_KEY'

const give = (...names: string[]) => names.forEach((name) => vi.stubEnv(name, 'test'))

beforeEach(() => {
  withoutModelVariables((name) => vi.stubEnv(name, undefined))
  vi.stubEnv('AI_LIVE_TESTS', 'true')
  for (const name of ['MODEL', 'EVAL_TIERS']) vi.stubEnv(name, undefined)
})
afterEach(() => vi.unstubAllEnvs())

describe('a live suite runs only with a key that its model uses', () => {
  it('the default model does not use the key of Anthropic', async () => {
    give('ANTHROPIC_API_KEY')
    await expect(generateText({ model: 'sonnet', prompt: 'a', maxRetries: 0 })).rejects.toThrow(
      'OpenRouter API key is missing'
    )
    expect(liveSonnetSkipReason()).toBe(NEEDS_OPENROUTER)
    expect(await liveModelSkipReason('sonnet')).toBe(NEEDS_OPENROUTER)
    expect(await liveModelSkipReason('haiku')).toBe(false)
  })

  it.each([[['OPENROUTER_API_KEY']], [GATEWAY]])('the default model runs with %s', (names) => {
    give(...names)
    expect(liveSonnetSkipReason()).toBe(false)
  })

  it('no suite runs offline, whatever it calls', () => {
    vi.stubEnv('AI_LIVE_TESTS', undefined)
    expect(liveProviderSkipReason()).toBe('set AI_LIVE_TESTS=true to call a real model')
  })

  it('haiku does not use the key of OpenAI', async () => {
    give('OPENAI_API_KEY')
    expect(await liveModelSkipReason('haiku')).toBe(
      'needs AI_GATEWAY_URL+AI_GATEWAY_TOKEN or ANTHROPIC_API_KEY'
    )
  })

  it('embeddings need the token of Cloudflare, also with a gateway', async () => {
    give(...GATEWAY, 'ANTHROPIC_API_KEY')
    await expect(embedText('a')).rejects.toThrow('Cloudflare credentials required')
    const reason = 'needs CLOUDFLARE_ACCOUNT_ID+CLOUDFLARE_API_TOKEN'
    expect(liveProviderSkipReason('cloudflare', 'openrouter')).toBe(reason)
    vi.stubEnv('AI_GATEWAY_URL', undefined)
    expect(liveProviderSkipReason('cloudflare', 'openrouter')).toBe(
      `${reason}, and ${NEEDS_OPENROUTER}`
    )
  })
})

describe('the evals', () => {
  const ids = async () => (await evalModels()).models.map(({ id }) => id)

  it('run on the models that have a key', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    give('OPENAI_API_KEY')
    expect(await ids()).toEqual(['openai/gpt-5-mini'])
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining('No eval of Claude Sonnet 4.5: needs')
    )
    give('AWS_BEARER_TOKEN_BEDROCK')
    expect(await ids()).toEqual([expect.stringMatching(/^bedrock:/), 'openai/gpt-5-mini'])
    expect((await evalModels()).skipReason).toBe(false)
    vi.mocked(console.warn).mockRestore()
  })

  it.each(['standard', '', ' , '])('are skipped if EVAL_TIERS is "%s"', async (tiers) => {
    vi.stubEnv('EVAL_TIERS', tiers)
    give('OPENAI_API_KEY')
    const reason = 'EVAL_TIERS names no tier: best, fast, cheap'
    expect(await evalModels()).toEqual({ models: [], skipReason: reason })
    vi.stubEnv('AI_LIVE_TESTS', undefined)
    expect((await evalModels()).skipReason).toBe('set AI_LIVE_TESTS=true to call a real model')
  })

  it('take the tiers that EVAL_TIERS names, also with blanks', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubEnv('EVAL_TIERS', 'standard, fast , cheap')
    give('OPENAI_API_KEY')
    expect(await ids()).toEqual(['openai/gpt-5-mini', 'openai/gpt-5-nano'])
    vi.mocked(console.warn).mockRestore()
  })

  it('are skipped if none has one', async () => {
    give('ANTHROPIC_API_KEY')
    const { models, skipReason } = await evalModels()
    expect(skipReason).toContain('OPENROUTER_API_KEY')
    expect(models.length).toBeGreaterThan(1)
  })
})
