import { ALIASES, get } from 'language-models'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OTHER_PRICING } from '../src/model-pricing.js'
import { BudgetTracker, configureLogger, findModelPricing, resetLogger } from '../src/index.js'

const catalog = (id: string) => {
  const { prompt, completion } = get(id)!.pricing
  return {
    inputPricePerMillion: expect.closeTo(Number(prompt) * 1_000_000) as number,
    outputPricePerMillion: expect.closeTo(Number(completion) * 1_000_000) as number,
  }
}

const cost = (model?: string, customPricing = {}) => {
  const tracker = new BudgetTracker({ customPricing })
  tracker.recordUsage({
    inputTokens: 1_000_000,
    outputTokens: 1_000_000,
    ...(model !== undefined && { model }),
  })
  return tracker.getTotalCost()
}

describe('findModelPricing', () => {
  it.each([
    ['deepseek/deepseek-chat', 'deepseek/deepseek-chat'],
    ['deepseek:deepseek-chat', 'deepseek/deepseek-chat'],
    ['opus', ALIASES['opus']!],
    ['claude-opus-4-5-20251101', 'anthropic/claude-opus-4.5'],
    ['Anthropic/Claude-Opus-4.5', 'anthropic/claude-opus-4.5'],
    ['gpt-5-2025-08-07', 'openai/gpt-5'],
    ['gpt-5-chat-latest', 'openai/gpt-5-chat'],
    ['openai/gpt-5-chat-latest', 'openai/gpt-5-chat'],
    ['gpt-4o:extended', 'openai/gpt-4o:extended'],
    ['openai:gpt-4o:extended', 'openai/gpt-4o:extended'],
    ['gpt-4-0613', 'openai/gpt-4'],
    ['claude-3-7-sonnet-latest', 'anthropic/claude-3.7-sonnet'],
    ['claude-3-5-haiku-latest', 'anthropic/claude-3.5-haiku'],
    ['claude-opus-4.5-2025-01-01', 'anthropic/claude-opus-4.5'],
    ['anthropic/claude-opus-4.5-2025-01-01', 'anthropic/claude-opus-4.5'],
    ['anthropic.claude-3-haiku-20240307-v1:0:48k', 'anthropic/claude-3-haiku'],
    ['us.anthropic.claude-opus-4-1-20250805-v1:0', 'anthropic/claude-opus-4.1'],
    [
      'arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-lite-v1:0:300k',
      'amazon/nova-lite-v1',
    ],
    [
      'arn:aws:bedrock:us-east-1:123456789012:inference-profile/global.anthropic.claude-opus-4-5-20251101-v1:0',
      'anthropic/claude-opus-4.5',
    ],
    ['bedrock/global.anthropic.claude-sonnet-4-5-20250929-v1:0', 'anthropic/claude-sonnet-4.5'],
    ['amazon.nova-pro-v1:0', 'amazon/nova-pro-v1'],
    ['bedrock:anthropic.claude-3-haiku-20240307-v1:0', 'anthropic/claude-3-haiku'],
  ])('gives %s the catalog price of %s', (name, id) => {
    expect(findModelPricing(name)).toEqual(catalog(id))
  })

  // https://platform.claude.com/docs/en/about-claude/pricing#cloud-platform-pricing
  it.each([
    'anthropic.claude-opus-4-5-20251101-v1:0',
    'us.anthropic.claude-opus-4-5-20251101-v1:0',
    'us.anthropic.claude-opus-4.5',
    'arn:aws:bedrock:eu-west-1:123456789012:inference-profile/eu.anthropic.claude-opus-4-5-20251101-v1:0',
  ])('adds the 10%% that Bedrock charges outside its global endpoint to %s', (name) => {
    const price = findModelPricing(name)!
    expect(price.inputPricePerMillion).toBeCloseTo(5.5)
    expect(price.outputPricePerMillion).toBeCloseTo(27.5)
  })

  // https://platform.claude.com/docs/en/build-with-claude/claude-models-on-google-cloud/google-managed
  it.each([
    ['locations/global', 'claude-opus-4-5@20251101', 1],
    ['locations/us', 'claude-opus-4-5@20251101', 1.1],
    ['locations/eu', 'claude-opus-4-5', 1.1],
    ['locations/us-east5', 'claude-opus-4-5@20251101:rawPredict', 1.1],
  ])('knows Claude on Google Cloud in %s: %s', (location, model, factor) => {
    const path = `projects/my-project/${location}/publishers/anthropic/models/${model}`
    for (const name of [path, `https://aiplatform.googleapis.com/v1/${path}`]) {
      const price = findModelPricing(name)!
      expect(price.inputPricePerMillion).toBeCloseTo(5 * factor)
      expect(price.outputPricePerMillion).toBeCloseTo(25 * factor)
    }
  })

  it('adds nothing on Google Cloud before Claude 4.5 or without a region', () => {
    const old = 'projects/p/locations/us-east5/publishers/anthropic/models/claude-opus-4-1@20250805'
    expect(findModelPricing(old)!.inputPricePerMillion).toBeCloseTo(15)
    expect(findModelPricing('claude-opus-4-5@20251101')!.inputPricePerMillion).toBeCloseTo(5)
  })

  it('has no price of its own that differs from the catalog', () => {
    for (const [name, price] of Object.entries(OTHER_PRICING)) {
      const found = findModelPricing(name)!
      expect(found.inputPricePerMillion, name).toBeCloseTo(price.inputPricePerMillion)
      expect(found.outputPricePerMillion, name).toBeCloseTo(price.outputPricePerMillion)
    }
  })

  it('knows older models that the catalog lacks', () => {
    expect(findModelPricing('anthropic:claude-3-opus-20240229')).toEqual({
      inputPricePerMillion: 15,
      outputPricePerMillion: 75,
    })
  })

  it.each([
    'unheard-of',
    'default',
    'openrouter/auto',
    'acme:opus',
    'gpt-4-32k-0613',
    'mistral-large-latest',
    'kimi-k2-0905-preview',
    'anthropic.claude-v2:1',
    'arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/abc123',
    'deepseek.r1-v1:0',
    'gpt-4o:unheard-of',
    'constructor',
    '__proto__',
    '',
  ])('does not know %j', (name) => {
    expect(findModelPricing(name)).toBeUndefined()
  })
})

describe('BudgetTracker', () => {
  it('counts the catalog price of a model', () => {
    const { prompt, completion } = get('deepseek/deepseek-chat')!.pricing
    const expected = (Number(prompt) + Number(completion)) * 1_000_000
    expect(cost('deepseek/deepseek-chat')).toBeCloseTo(expected)
    expect(expected).not.toBeCloseTo(cost('unheard-of'))
  })

  it('checks a budget against the catalog price', () => {
    const request = { estimatedTokens: 1_000_000, model: 'anthropic/claude-opus-4.5' }
    expect(() => new BudgetTracker({ maxCost: 4 }).checkBudget(request)).toThrow('Cost budget')
  })

  it('prefers custom pricing', () => {
    const price = { inputPricePerMillion: 7, outputPricePerMillion: 8 }
    expect(cost('deepseek/deepseek-chat', { 'deepseek/deepseek-chat': price })).toBeCloseTo(15)
  })

  describe('warnings', () => {
    const warn = vi.fn()
    const costOf = (model?: string, customPricing = {}) => {
      configureLogger({ warn })
      return cost(model, customPricing)
    }
    afterEach(() => {
      resetLogger()
      warn.mockClear()
    })

    it('says once for each unknown model that its price is the default', () => {
      for (const name of ['mystery-1', 'mystery-1', 'mystery-2']) costOf(name)
      new BudgetTracker({ maxCost: 1 }).checkBudget({ model: 'mystery-1', estimatedTokens: 1 })
      expect(warn.mock.calls.map(([message]) => message)).toEqual([
        expect.stringMatching(/"mystery-1".*\$1.*\$3.*customPricing/),
        expect.stringContaining('"mystery-2"'),
      ])
    })

    it('says nothing for a known price or no model', () => {
      costOf('gpt-4o')
      costOf('mystery-3', { 'mystery-3': { inputPricePerMillion: 1, outputPricePerMillion: 1 } })
      costOf()
      expect(warn).not.toHaveBeenCalled()
    })
  })

  it('counts its default for no model or an unknown one', () => {
    expect(cost()).toBeCloseTo(4)
    expect(cost('unheard-of')).toBeCloseTo(4)
  })
})
