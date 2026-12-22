import { expect, it } from 'vitest'
import { BudgetTracker } from '../src/budget.js'

it.each(['constructor', 'toString', '__proto__'])(
  'counts the cost of a model named %s',
  (model) => {
    const usage = { inputTokens: 1_000_000, outputTokens: 1_000_000 }
    const unknown = new BudgetTracker()
    unknown.recordUsage({ ...usage, model: 'unheard-of' })

    const tracker = new BudgetTracker()
    tracker.recordUsage({ ...usage, model })
    expect(tracker.getTotalCost()).toBeGreaterThan(0)
    expect(tracker.getTotalCost()).toBe(unknown.getTotalCost())
    expect(Object).not.toHaveProperty('inputTokens')

    const restored = new BudgetTracker()
    restored.import(tracker.export())
    expect(restored.getTotalCost()).toBe(tracker.getTotalCost())

    tracker.reset()
    tracker.recordUsage({ ...usage, model })
    expect(tracker.getTotalCost()).toBe(unknown.getTotalCost())
  }
)
