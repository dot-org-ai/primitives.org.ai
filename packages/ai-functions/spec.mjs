import { BudgetExceededError, BudgetTracker } from './src/budget.ts'

export default [
  {
    id: 'token-preflight',
    given: 'a ten token budget and a completed request',
    when: 'the next request is checked against the balance',
    then: 'the check allows an exact fit and never consumes tokens',
    domains: { input: [0, 4, 8], estimate: [0, 1, 4, 8, 9] },
    model: ({ input, estimate }) => ({ allowed: input + 2 + estimate <= 10, remaining: 8 - input }),
    observe: async ({ input, estimate }) => {
      const budget = new BudgetTracker({ maxTokens: 10 })
      budget.recordUsage({ inputTokens: input, outputTokens: 2 })
      let allowed = true
      try {
        budget.checkBudget({ estimatedTokens: estimate })
      } catch (error) {
        if (!(error instanceof BudgetExceededError) || error.type !== 'tokens') throw error
        allowed = false
      }
      return { allowed, remaining: budget.getRemainingBudget().tokens }
    },
  },
]
