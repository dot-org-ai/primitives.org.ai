import { hasPricing, priceFor } from './src/pricing/lookup.ts'

export default [
  {
    id: 'context-tier-cost',
    given: 'one Gemini 3.1 Pro request with a thousand output tokens',
    when: 'the local price table quotes the standard or batch tier',
    then: 'both rates change at 200000 input tokens and negative counts are rejected',
    domains: { tier: ['standard', 'batch'], inputTokens: [-1, 0, 199999, 200000, 200001] },
    model: ({ tier, inputTokens }) => {
      if (inputTokens < 0) return 'rejected'
      // Pinned schedule in millionths of a dollar. Batch costs half the standard rate.
      const standard = inputTokens < 200000 ? 2 * inputTokens + 12000 : 4 * inputTokens + 18000
      return tier === 'standard' ? standard : standard / 2
    },
    observe: async ({ tier, inputTokens }) => {
      try {
        const quote = priceFor({
          slug: 'vertex/gemini-3.1-pro',
          tier,
          inputTokens,
          outputTokens: 1000,
        })
        return Math.round(quote.totalUsd * 1_000_000)
      } catch (error) {
        if (!(error instanceof RangeError)) throw error
        return 'rejected'
      }
    },
  },
  {
    id: 'explicit-provider-pricing',
    given: 'one million input tokens including any cache hits and one thousand output tokens',
    when: 'a business requests pricing for a specific provider model and service tier',
    then: 'unsupported combinations are rejected and cached inputs are counted only once',
    domains: {
      slug: ['vertex/gemini-2.5-pro', 'bedrock/claude-sonnet-4-7', 'unknown/model'],
      tier: ['standard', 'batch', 'provisioned'],
      cachedInputTokens: [0, 500000, 1000000],
    },
    model: ({ slug, tier }) => {
      // Fixed reference quotes in millionths of a dollar for models with no cache discount.
      const prices = {
        'vertex/gemini-2.5-pro': { standard: 1260000, batch: 630000 },
        'bedrock/claude-sonnet-4-7': { standard: 3015000 },
      }
      const micros = prices[slug]?.[tier] ?? null
      return { available: micros !== null, micros }
    },
    observe: async ({ slug, tier, cachedInputTokens }) => {
      const available = hasPricing({ slug, tier })
      try {
        const quote = priceFor({
          slug,
          tier,
          inputTokens: 1000000,
          outputTokens: 1000,
          cachedInputTokens,
        })
        return { available, micros: Math.round(quote.totalUsd * 1_000_000) }
      } catch (error) {
        if (!/Unknown model slug|pricing for slug/.test(error.message)) throw error
        return { available, micros: null }
      }
    },
  },
]
