import { get, list } from 'language-models'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { estimateCostFromUsage } from '../../src/v3/invoke/cost-estimate.js'

const million = { inputTokens: 1_000_000, outputTokens: 1_000_000 }

const catalogCost = (id: string) => {
  const { prompt, completion } = get(id)!.pricing
  return (Number(prompt) + Number(completion)) * 1_000_000
}

afterEach(() => vi.restoreAllMocks())

describe('estimateCostFromUsage', () => {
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

  it('assumes Sonnet when no model is named', () => {
    expect(estimateCostFromUsage(million)).toBe(estimateCostFromUsage(million, 'sonnet'))
  })

  it('charges nothing for a free model', () => {
    const free = list().find(({ pricing }) => +pricing.prompt === 0 && +pricing.completion === 0)!
    expect(estimateCostFromUsage(million, free.id)).toBe(0)
  })

  it('keeps the BudgetTracker price of a model outside the catalog', () => {
    expect(estimateCostFromUsage(million, 'claude-3-opus-20240229')).toBeCloseTo(90)
  })

  // The catalog gives a price of -1 to a router, whose price depends on the model it picks
  it.each(['unheard-of', 'openrouter/auto'])('warns once and uses Sonnet rates for %s', (id) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(estimateCostFromUsage(million, id)).toBeCloseTo(18)
    estimateCostFromUsage(million, id)
    expect(warn).toHaveBeenCalledOnce()
  })
})
