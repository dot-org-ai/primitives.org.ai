/**
 * Which budget the running code belongs to, and which call. `withBudget()` opens the budget, and the calls
 * of this package record in it.
 *
 * @packageDocumentation
 */

import { asyncLocal } from './async-local.js'
import type { BudgetTracker, TokenUsage } from './budget.js'

/** What can have several requests to models, such as a call with tools, a batch or a step of `AgenticLoop` */
export interface CallGroup {
  isRequest: false
  /** What it is a part of. A request has groups in it if its model or a middleware makes calls of its own. */
  parent?: BudgetCall | undefined
  /** The usage in it that each tracker has already, or that was free */
  covered: Map<BudgetTracker, TokenUsage>
  /** The usage of its requests, for the warning when `recordUsage()` gets it again */
  steps: TokenUsage[]
}

/** One request to a model that is recorded by itself */
export interface ModelRequest {
  isRequest: true
  parent: CallGroup
  /**
   * Who has recorded which answer with `budgetMiddleware()`. The key is the usage object of the answer,
   * because the model can also make requests of its own.
   */
  recorded: Map<unknown, Set<BudgetTracker>>
  /** What `budgetMiddleware()` recorded last */
  last?: { answer: unknown; usage: TokenUsage }
  /** The usage object of the answer */
  answer?: unknown
  /** What a tracker counts for a stream until its end */
  pending: Map<BudgetTracker, () => void>
  /** The answer came from `cacheMiddleware()` */
  isCached?: boolean
}

export type BudgetCall = CallGroup | ModelRequest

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

export const openGroup = (parent = currentCall()): CallGroup => ({
  isRequest: false,
  parent,
  covered: new Map(),
  steps: [],
})

export const openRequest = (parent: CallGroup): ModelRequest => ({
  isRequest: true,
  parent,
  recorded: new Map(),
  pending: new Map(),
})

export function runInCall<T>(call: BudgetCall, fn: () => T): T {
  return scopes.storage ? scopes.storage.run({ tracker: currentBudget(), call }, fn) : fn()
}

/** This group and those that it is a part of. Not beyond a request: that one has a usage of its own. */
export function* groupsOf(group: CallGroup): Generator<CallGroup> {
  for (let each: BudgetCall | undefined = group; each && !each.isRequest; each = each.parent) {
    yield each
  }
}

/** Notes that the tracker has this usage, or that it was free */
export function cover(group: CallGroup, tracker: BudgetTracker, usage: TokenUsage): void {
  for (const { covered } of groupsOf(group)) {
    const { inputTokens, outputTokens } = covered.get(tracker) ?? {
      inputTokens: 0,
      outputTokens: 0,
    }
    covered.set(tracker, {
      inputTokens: inputTokens + usage.inputTokens,
      outputTokens: outputTokens + usage.outputTokens,
    })
  }
}

/** The answer that `budgetMiddleware()` records with `recordUsage()` */
interface MiddlewareAnswer {
  /** The call around the middleware when the request started */
  around: BudgetCall | undefined
  /** The usage object of the answer */
  answer: unknown
}
let middlewareAnswer: MiddlewareAnswer | undefined

/** Runs `recordUsage()` for `budgetMiddleware()`, so that it knows which answer it gets */
export function recordAnswer(answer: MiddlewareAnswer, record: () => void): void {
  middlewareAnswer = answer
  try {
    record()
  } finally {
    middlewareAnswer = undefined
  }
}

/** For `recordUsage()`. Only once, because `onAlert` can call it again. */
export function takeAnswer(): MiddlewareAnswer | undefined {
  const answer = middlewareAnswer
  middlewareAnswer = undefined
  return answer
}
