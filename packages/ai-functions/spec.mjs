import { ReadableStream, WritableStream } from 'node:stream/web'
import { BudgetExceededError, BudgetTracker } from './src/budget.ts'
import { budgetMiddleware } from './src/middleware/budget.ts'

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
  {
    id: 'metered-execution-recovery',
    given: 'a worker with an earlier charge runs a metered generation',
    when: 'a direct or streamed call finishes or fails before reporting usage',
    then: 'a fresh worker sees each reported charge once and enforces the remaining allowance',
    domains: {
      mode: ['generate', 'stream'],
      failed: [false, true],
      output: [1, 5],
      estimate: [1, 2, 6, 7],
    },
    model: ({ failed, output, estimate }) => {
      const tokens = 4 + (failed ? 0 : 2 + output)
      const micros = 8 + (failed ? 0 : 4 + 5 * output)
      return { failed, tokens, micros, allowed: tokens + estimate <= 12 }
    },
    observe: async ({ mode, failed, output, estimate }) => {
      const config = {
        maxTokens: 12,
        customPricing: { supplier: { inputPricePerMillion: 2, outputPricePerMillion: 5 } },
      }
      const tracker = new BudgetTracker(config)
      tracker.recordUsage({ model: 'supplier', inputTokens: 4, outputTokens: 0 })
      const middleware = budgetMiddleware({ tracker })
      const model = { modelId: 'supplier' }
      const usage = { inputTokens: { total: 2 }, outputTokens: { total: output } }
      const unavailable = Error('supplier unavailable')
      let rejected = false
      try {
        if (mode === 'generate') {
          await middleware.wrapGenerate({
            model,
            doGenerate: async () => {
              if (failed) throw unavailable
              return { usage }
            },
          })
        } else {
          const { stream } = await middleware.wrapStream({
            model,
            doStream: async () => ({
              stream: new ReadableStream({
                start(controller) {
                  if (failed) return controller.error(unavailable)
                  controller.enqueue({ type: 'text-delta', id: '1', delta: 'quote' })
                  controller.enqueue({ type: 'finish', usage })
                  controller.close()
                },
              }),
            }),
          })
          await stream.pipeTo(new WritableStream())
        }
      } catch (error) {
        if (error !== unavailable) throw error
        rejected = true
      }
      const restored = new BudgetTracker(config)
      restored.import(JSON.parse(JSON.stringify(tracker.export())))
      let allowed = true
      try {
        restored.checkBudget({ estimatedTokens: estimate })
      } catch (error) {
        if (!(error instanceof BudgetExceededError) || error.type !== 'tokens') throw error
        allowed = false
      }
      return {
        failed: rejected,
        tokens: restored.getTotalTokens(),
        micros: Math.round(restored.getTotalCost() * 1_000_000),
        allowed,
      }
    },
  },
]
