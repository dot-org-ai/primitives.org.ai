/**
 * Which budget the running code belongs to, and which call. `withBudget()` opens the budget, and the calls
 * of this package record in it.
 *
 * @packageDocumentation
 */

import { asyncLocal } from './async-local.js'
import type { BudgetTracker, TokenUsage } from './budget.js'

/** One answer of a model that was recorded by itself */
export interface CountedStep extends TokenUsage {
  /** `recordUsage()` was called for it too, which counted nothing */
  claimed?: boolean
}

/**
 * A call that records by itself: one request to a model, or what has several of them, such as a call with
 * tools. All that runs inside it can see it.
 */
export interface BudgetCall {
  parent?: BudgetCall | undefined
  /** A request to a model. What `budgetMiddleware()` records in it is this request. */
  isRequest: boolean
  /** The trackers that have it already */
  counted: Set<BudgetTracker>
  /** What a tracker counts for a stream until its end */
  pending: Map<BudgetTracker, () => void>
  /** What `budgetMiddleware()` recorded */
  usage?: TokenUsage
  /** The answer came from `cacheMiddleware()` */
  isCached?: boolean
  /** The answers in it. Their usage, or its sum, can come again in `recordUsage()`. */
  steps: CountedStep[]
}

interface BudgetScope {
  tracker?: BudgetTracker | undefined
  call?: BudgetCall | undefined
}

const scopes = asyncLocal<BudgetScope>()

/** The budget of the innermost `withBudget()` around the running code */
export const currentBudget = (): BudgetTracker | undefined => scopes.storage?.getStore()?.tracker

export const currentCall = (): BudgetCall | undefined => scopes.storage?.getStore()?.call

/** Whether calls find the budget around them */
export const canFindBudgets = (): boolean => scopes.storage !== null

export function runInBudget<T>(tracker: BudgetTracker, fn: () => T): T {
  const scope = { tracker, call: currentCall() }
  return scopes.storage ? scopes.storage.run(scope, fn) : fn()
}

export function openCall(isRequest: boolean, parent = currentCall()): BudgetCall {
  return { parent, isRequest, counted: new Set(), pending: new Map(), steps: [] }
}

export function runInCall<T>(call: BudgetCall, fn: () => T): T {
  return scopes.storage ? scopes.storage.run({ tracker: currentBudget(), call }, fn) : fn()
}

/** Notes that the tracker has this call, and so all calls that it is a part of */
export function markCounted(call: BudgetCall | undefined, tracker: BudgetTracker): void {
  for (let each = call; each; each = each.parent) {
    each.pending.get(tracker)?.()
    each.pending.delete(tracker)
    each.counted.add(tracker)
  }
}
