import { priceFor } from './src/pricing/lookup.ts'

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
]
