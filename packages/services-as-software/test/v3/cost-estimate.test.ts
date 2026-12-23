import { generateText } from 'ai-functions'
import { ALIASES, get, list } from 'language-models'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { estimateCostFromSteps, estimateCostFromUsage } from '../../src/v3/invoke/cost-estimate.js'

const million = { inputTokens: 1_000_000, outputTokens: 1_000_000 }

const catalogCost = (id: string) => {
  const { prompt, completion } = get(id)!.pricing
  return (Number(prompt) + Number(completion)) * 1_000_000
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('estimateCostFromSteps', () => {
  const step = (inputTokens: number) => ({ usage: { inputTokens, outputTokens: 0 } })

  it('adds up every request, each at the price for the length of its own prompt', () => {
    const steps = [step(60_000), step(200_000), step(60_000)]
    expect(estimateCostFromSteps(steps, 'claude-haiku-5-5')).toBeCloseTo(0.006 + 0.1 + 0.006)
  })

  it('takes the charged amount of each request that has one, and the price for the others', () => {
    const charged = (cost: number) => ({ providerMetadata: { openrouter: { usage: { cost } } } })
    const steps = [
      { ...step(60_000), ...charged(0.5) },
      step(60_000),
      { ...step(1), ...charged(0) },
    ]
    expect(estimateCostFromSteps(steps, 'claude-haiku-5-5')).toBeCloseTo(0.5 + 0.006, 6)
  })
})

describe('estimateCostFromUsage', () => {
  it('charges the tier for a model whose price it assumes or does not know too', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const usage = { inputTokens: 1000, outputTokens: 100 }
    const claude = { anthropic: { usage: { input_tokens: 1000, speed: 'fast' } } }
    const openai = { openai: { responseId: 'r', serviceTier: 'priority' } }
    for (const [model, metadata, factor] of [
      ['claude-opus', claude, 2],
      ['gpt-6', openai, 2],
      ['my-model', openai, 2.5],
    ] as const) {
      const list = estimateCostFromUsage(usage, model)
      expect(estimateCostFromUsage(usage, model, metadata), model).toBeCloseTo(list * factor, 9)
    }
  })

  it('charges what the answer of Claude says about its speed, region and cache', () => {
    const usage = { inputTokens: 1000, outputTokens: 100 }
    const raw = {
      ...{ input_tokens: 1000, output_tokens: 100, cache_creation_input_tokens: 2000 },
      ...{ cache_creation: { ephemeral_1h_input_tokens: 2000 } },
      ...{ speed: 'fast', inference_geo: 'us' },
    }
    const metadata = { anthropic: { usage: raw } }
    // Dollars per million: 4 for input, 8 to the cache for an hour and 20 for output
    const list = (1000 * 4 + 2000 * 8 + 100 * 20) / 1e6
    const cost = estimateCostFromUsage(usage, 'claude-opus-5-6', metadata)
    expect(cost).toBeCloseTo(list * 2 * 1.1, 9)
  })

  it('charges the tokens from a cache at their own price', () => {
    const usage = {
      inputTokens: 100_000,
      inputTokenDetails: { noCacheTokens: 20_000, cacheReadTokens: 80_000, cacheWriteTokens: 0 },
      outputTokens: 0,
    }
    expect(estimateCostFromUsage(usage, 'anthropic/claude-opus-4.5')).toBeCloseTo(0.14, 9)
    // 1.25 times the price of the input
    const written = { ...usage.inputTokenDetails, cacheReadTokens: 0, cacheWriteTokens: 80_000 }
    const first = { ...usage, inputTokenDetails: written }
    expect(estimateCostFromUsage(first, 'anthropic/claude-opus-4.5')).toBeCloseTo(0.6, 9)
  })

  it('charges the full price if the usage does not say how many tokens are not from the cache', () => {
    const usage = {
      inputTokens: 100_000,
      inputTokenDetails: { cacheReadTokens: 80_000 },
      outputTokens: 0,
    }
    expect(estimateCostFromUsage(usage, 'anthropic/claude-opus-4.5')).toBeCloseTo(0.5, 9)
  })

  it('charges what Anthropic counts apart from the input', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'test')
    vi.stubGlobal('fetch', async () =>
      Response.json({
        type: 'message',
        id: 'm',
        role: 'assistant',
        model: 'claude-sonnet-4-5',
        content: [{ type: 'text', text: 'Hi' }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 1000, cache_read_input_tokens: 100_000, output_tokens: 10 },
      })
    )
    const { steps } = await generateText({ model: 'anthropic:claude-sonnet-4-5', prompt: 'Hi' })
    expect(estimateCostFromSteps(steps, 'claude-sonnet-4-5')).toBeCloseTo(0.03315, 9)
  })

  it.each(['anthropic/claude-opus-4.5', 'openai/gpt-4o-mini', 'deepseek/deepseek-chat'])(
    'uses the catalog price of %s',
    (id) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect(estimateCostFromUsage(million, id)).toBeCloseTo(catalogCost(id))
      expect(warn).not.toHaveBeenCalled()
    }
  )

  it.each([
    ['opus', 'anthropic/claude-opus-4.5'],
    ['haiku', 'anthropic/claude-haiku-4.5'],
    ['llama', 'meta-llama/llama-4-maverick'],
  ])('prices the alias %s as %s', (alias, id) => {
    expect(estimateCostFromUsage(million, alias)).toBeCloseTo(catalogCost(id))
  })

  it.each([
    ['Opus', 'anthropic/claude-opus-4.5'],
    [' OPUS ', 'anthropic/claude-opus-4.5'],
    ['Anthropic/Claude-Opus-4.5', 'anthropic/claude-opus-4.5'],
    ['anthropic:opus', 'anthropic/claude-opus-4.5'],
    ['anthropic:claude-opus-4.5', 'anthropic/claude-opus-4.5'],
    ['openrouter:anthropic/claude-opus-4.5', 'anthropic/claude-opus-4.5'],
    ['claude-opus-4.5', 'anthropic/claude-opus-4.5'],
    ['claude-opus-4-5', 'anthropic/claude-opus-4.5'],
    ['claude-opus-4-5-20251101', 'anthropic/claude-opus-4.5'],
    ['anthropic:claude-opus-4-5-20251101', 'anthropic/claude-opus-4.5'],
    ['claude-opus-4-1-20250805', 'anthropic/claude-opus-4.1'],
    ['claude-opus-4-1@20250805', 'anthropic/claude-opus-4.1'],
    ['anthropic/claude-opus-4-20250514', 'anthropic/claude-opus-4'],
    ['gpt-5-2025-08-07', 'openai/gpt-5'],
  ])('prices %j as %s', (name, id) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(estimateCostFromUsage(million, name)).toBeCloseTo(catalogCost(id))
    expect(warn).not.toHaveBeenCalled()
  })

  // `deepseek-flash` has the price of DeepSeek, not that of the host in the catalog
  const aliases = Object.entries(ALIASES).filter(([alias]) => alias !== 'deepseek-flash')
  it.each(aliases)('gives the alias %s the price of %s', (alias, id) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(estimateCostFromUsage(million, alias)).toBe(estimateCostFromUsage(million, id))
    // A million tokens is a long prompt, which can have another price
    if (get(id) && !get(id)!.pricing.overrides)
      expect(estimateCostFromUsage(million, alias)).toBeCloseTo(catalogCost(id))
  })

  it('tells the alias sonar from the model perplexity/sonar', () => {
    expect(estimateCostFromUsage(million, 'sonar')).toBeCloseTo(18)
    expect(estimateCostFromUsage(million, 'perplexity/sonar')).toBeCloseTo(2)
    expect(estimateCostFromUsage(million, 'perplexity:sonar')).toBeCloseTo(2)
  })

  it('assumes Sonnet when no model is named', () => {
    expect(estimateCostFromUsage(million)).toBe(estimateCostFromUsage(million, 'sonnet'))
  })

  it('charges nothing for a free model', () => {
    const free = list().find(({ pricing }) => +pricing.prompt === 0 && +pricing.completion === 0)!
    expect(estimateCostFromUsage(million, free.id)).toBe(0)
  })

  it.each(['claude-3-sonnet-20240229', 'anthropic:Claude-3-Sonnet-20240229'])(
    'keeps the BudgetTracker price of %s, which is outside the catalog',
    (model) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect(estimateCostFromUsage(million, model)).toBeCloseTo(18)
      expect(warn).not.toHaveBeenCalled()
    }
  )

  it('keeps the price of Claude 3 Opus', () => {
    expect(estimateCostFromUsage(million, 'claude-3-opus-20240229')).toBeCloseTo(90)
  })

  it('says once which model it assumes for a part of a name', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(estimateCostFromUsage(million, 'gemini-4')).toBeCloseTo(24)
    estimateCostFromUsage(million, 'gemini-4')
    expect(warn).toHaveBeenCalledOnce()
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/gemini-4.*google\/gemini-4-/))
  })

  // The catalog gives a price of -1 to a router, whose price depends on the model it picks
  it.each(['unheard-of', 'openrouter/auto', 'acme:opus', 'constructor', '__proto__'])(
    'warns once and uses Sonnet rates for %s',
    (id) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect(estimateCostFromUsage(million, id)).toBeCloseTo(18)
      estimateCostFromUsage(million, id)
      expect(warn).toHaveBeenCalledOnce()
    }
  )
})
