import { ALIASES, get } from 'language-models'
import { describe, expect, it } from 'vitest'
import { BudgetTracker, findModelPricing } from '../src/index.js'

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
  ])('gives %s the catalog price of %s', (name, id) => {
    expect(findModelPricing(name)).toEqual(catalog(id))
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

  it('counts its default for no model or an unknown one', () => {
    expect(cost()).toBeCloseTo(4)
    expect(cost('unheard-of')).toBeCloseTo(4)
  })
})
