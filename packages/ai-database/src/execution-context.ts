/**
 * The settings of withContext(), kept apart for each call.
 *
 * With AsyncLocalStorage they follow a call through its `await`s. Without it (browsers, and Workers
 * without the flag "nodejs_compat" or "nodejs_als"), code after an `await` cannot tell which call it belongs to. So
 * this module knows which contexts are running, and throws when more than one could be meant.
 *
 * @packageDocumentation
 */

import { asyncLocal } from './async-local.js'
import type { ExecutionPriority } from './durable-promise.js'
import type { MemoryProvider } from './memory-provider.js'

export interface ExecutionContext {
  priority: ExecutionPriority
  provider?: MemoryProvider
  concurrencyKey?: string
  actor?: string
  batchWindow?: number
  onFlush?: () => Promise<void>
}

type Run = <T>(work: () => Promise<T>) => Promise<T>

const local = asyncLocal<{ context: ExecutionContext | undefined }>()
let defaultContext: ExecutionContext | undefined

// =============================================================================
// Without AsyncLocalStorage
// =============================================================================

interface Running {
  context: ExecutionContext
  /** Where it was started, which usually waits for it */
  parent: Running | undefined
}

const running = new Set<Running>()
/** Set only until the first `await`, where it is certain whose code runs */
let current: Running | undefined

function overlap(): Error {
  return new Error(
    'More than one withContext() is running, and this runtime has no AsyncLocalStorage to tell ' +
      'which one this code belongs to. On Cloudflare Workers, set the compatibility flag ' +
      '"nodejs_compat". Elsewhere, give `provider`, `actor` and `priority` to each ' +
      'DurablePromise, or start a withContext() only when the one before has ended. A nested one ' +
      'must start before the first `await` of the outer one.'
  )
}

/** The one context that this code can belong to */
function onlyRunning(): Running | undefined {
  if (current) return current
  const waiting = new Set([...running].map(({ parent }) => parent))
  const [first, ...others] = [...running].filter((entry) => !waiting.has(entry))
  if (others.some(({ context }) => context !== first?.context)) throw overlap()
  return first
}

async function runTracked<T>(entry: Running, work: () => Promise<T>): Promise<T> {
  const before = current
  running.add(entry)
  current = entry
  try {
    let result: Promise<T>
    try {
      result = work()
    } finally {
      current = before
    }
    return await result
  } finally {
    running.delete(entry)
  }
}

// =============================================================================
// Contexts
// =============================================================================

/**
 * Get the current execution context
 */
export function getCurrentContext(): ExecutionContext | undefined {
  const store = local.storage?.getStore()
  return store ? store.context : onlyRunning()?.context ?? defaultContext
}

/**
 * Run code within an execution context. Calls that overlap each have their own.
 *
 * In a runtime without AsyncLocalStorage (browsers, and Workers without the flag "nodejs_compat" or
 * "nodejs_als") this rejects while another context is running, unless it starts before the first
 * `await` inside that one. Two cases still get the wrong settings there, and no error: while exactly
 * one withContext() runs, code of another call outside every withContext() gets its store and
 * settings, and so does code that a call which has ended left running. To be safe there, give
 * `provider`, `actor` and `priority` to each DurablePromise.
 *
 * An async generator runs with the settings of the call that reads it, not of the one that made it.
 */
export async function withContext<T>(
  context: Partial<ExecutionContext>,
  fn: () => Promise<T>
): Promise<T> {
  // After an `await`, a nested context looks the same as one of another call
  if (!local.storage?.getStore() && !current && running.size > 0) throw overlap()

  const parent = getCurrentContext()
  const merged: ExecutionContext = {
    priority: context.priority ?? parent?.priority ?? 'standard',
  }
  const provider = context.provider ?? parent?.provider
  if (provider !== undefined) merged.provider = provider
  const concurrencyKey = context.concurrencyKey ?? parent?.concurrencyKey
  if (concurrencyKey !== undefined) merged.concurrencyKey = concurrencyKey
  const actor = context.actor ?? parent?.actor
  if (actor !== undefined) merged.actor = actor
  const batchWindow = context.batchWindow ?? parent?.batchWindow
  if (batchWindow !== undefined) merged.batchWindow = batchWindow
  const onFlush = context.onFlush ?? parent?.onFlush
  if (onFlush !== undefined) merged.onFlush = onFlush

  return local.storage
    ? local.storage.run({ context: merged }, fn)
    : runTracked({ context: merged, parent: current }, fn)
}

/**
 * Set the context of code that runs outside every withContext()
 *
 * There is one for the whole process, and the last call wins. Where one process serves several
 * customers, set nothing here that belongs to one of them: use withContext() for each call.
 */
export function setDefaultContext(context: Partial<ExecutionContext>): void {
  defaultContext = { priority: 'standard', ...defaultContext, ...context }
}

/**
 * The context of this moment, and a way to run work in it later, whoever starts that work.
 *
 * `optional`: the caller has all its settings, so take none where the context is not certain.
 */
export function captureContext(optional: boolean): {
  context: ExecutionContext | undefined
  run: Run
} {
  const { storage } = local
  if (storage) {
    const context = getCurrentContext()
    return { context, run: (work) => storage.run({ context }, work) }
  }

  let entry: Running | undefined
  try {
    entry = onlyRunning()
  } catch (error) {
    if (!optional) throw error
  }
  if (!entry) return { context: defaultContext, run: (work) => work() }
  const { context } = entry
  return { context, run: (work) => runTracked({ context, parent: entry }, work) }
}

/** Start something that outlives this call and serves others too, such as the timer of a batch */
export function outsideContext<T>(start: () => T): T {
  return local.storage ? local.storage.run({ context: defaultContext }, start) : start()
}
