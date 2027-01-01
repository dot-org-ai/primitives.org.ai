/**
 * Durable Promise - Promise-like wrapper around database Actions
 *
 * Time is an implementation detail. Whether an operation takes 10ms or 10 hours,
 * the same code works. The DurablePromise persists its state as an Action,
 * allowing crash recovery, observability, and time-agnostic execution.
 *
 * @packageDocumentation
 */

import { captureContext } from './execution-context.js'
import type { Action } from './memory-provider.js'

export { getCurrentContext, setDefaultContext, withContext } from './execution-context.js'

// =============================================================================
// Types
// =============================================================================

/**
 * Execution priority tiers
 *
 * They say how much can run at once. None of them changes what a provider charges.
 *
 * - priority: For work that cannot wait
 * - standard: The default
 * - flex: For work that can wait
 * - batch: Wait for the batch of the scheduler, and then do the work. The discount of a provider for
 *   batches is not supported yet.
 */
export type ExecutionPriority = 'priority' | 'standard' | 'flex' | 'batch'

/** What a DurablePromise tells its store about its action */
export interface DurableActionData {
  actor: string
  /** The verb, such as `generate` */
  action: string
  /** The method, such as `ai.generate` */
  object: string
  objectData: {
    method: string
    args: unknown[] | undefined
    priority: ExecutionPriority
    concurrencyKey: string | undefined
    deferUntil: string | undefined
    dependsOn: string[]
  }
  meta?: Record<string, unknown>
}

type StoredAction = { id: string; status: Action['status'] }

/** What a DurablePromise needs of a store. MemoryProvider and ClickHouseDurableProvider have it. */
export interface DurableActionStore {
  /** Saves the action under `id`, which the promise has shown already as its `actionId` */
  createAction(data: DurableActionData, id: string): Promise<StoredAction>
  updateAction(
    id: string,
    updates: { status: Action['status']; result?: Record<string, unknown>; error?: string }
  ): Promise<unknown>
  getAction(id: string): Promise<StoredAction | null>
  listActions(options: { status: 'pending' | 'active' }): Promise<StoredAction[]>
  retryAction(id: string): Promise<unknown>
  cancelAction(id: string): Promise<void>
}

/**
 * Options for creating a DurablePromise
 */
export interface DurablePromiseOptions<T = unknown> {
  /** Method identifier (e.g., 'ai.generate', 'db.get', 'api.fetch') */
  method: string

  /** Arguments passed to the method */
  args?: unknown[]

  /** The executor function that performs the actual work */
  executor: () => Promise<T>

  /** Execution priority tier (defaults to context or 'standard') */
  priority?: ExecutionPriority

  /** Concurrency key for queue grouping */
  concurrencyKey?: string

  /**
   * Do not start the work before this time. With the priority `batch` and a scheduler, the promise joins
   * the batch at this time.
   *
   * The wait is a timer in memory. If the process ends before, the work is not done, and the action stays
   * `pending`. In Workers the timer ends with the request or the Durable Object, so it is only for short
   * waits there. For a long one, use an alarm of a Durable Object or a Workflow.
   */
  deferUntil?: Date

  /** Action IDs this promise depends on (must complete first) */
  dependsOn?: string[]

  /** Actor identifier (who initiated this operation) */
  actor?: string

  /** Additional metadata */
  meta?: Record<string, unknown>

  /** Provider instance (if not using context) */
  provider?: DurableActionStore
}

/**
 * Result of DurablePromise resolution
 */
export interface DurablePromiseResult<T> {
  /** The resolved value */
  value: T
  /** The underlying Action record */
  action: Action
  /** Total execution time in ms */
  duration: number
}

/**
 * Internal state for promise resolution
 */
interface PromiseState<T> {
  status: 'pending' | 'resolved' | 'rejected'
  value?: T
  error?: Error
  resolvers: Array<{
    resolve: (value: T | PromiseLike<T>) => void
    reject: (reason?: unknown) => void
  }>
}

/** setTimeout() fires at once for more than this */
const LONGEST_TIMER = 2 ** 31 - 1

// =============================================================================
// DurablePromise Class
// =============================================================================

/** Symbol to identify DurablePromise instances */
export const DURABLE_PROMISE_SYMBOL = Symbol.for('ai-database.DurablePromise')

/**
 * A Promise-like class that persists its state as an Action
 *
 * @example
 * ```ts
 * const promise = new DurablePromise({
 *   method: 'ai.generate',
 *   args: [{ prompt: 'Hello' }],
 *   executor: async () => await ai.generate({ prompt: 'Hello' }),
 *   priority: 'batch',
 * })
 *
 * // Access the underlying action
 * console.log(promise.actionId)
 *
 * // Await like a normal promise
 * const result = await promise
 * ```
 */
export class DurablePromise<T> implements PromiseLike<T> {
  readonly [DURABLE_PROMISE_SYMBOL] = true

  /** The Action ID backing this promise */
  readonly actionId: string

  /** The method being executed */
  readonly method: string

  /** The execution priority */
  readonly priority: ExecutionPriority

  /** Dependencies that must complete first */
  readonly dependsOn: string[]

  private readonly state: PromiseState<T> = {
    status: 'pending',
    resolvers: [],
  }

  private action: Action | null = null
  private provider: DurableActionStore | null = null
  private executor: (() => Promise<T>) | null = null
  private startTime: number = Date.now()
  /** Set when cancel() succeeded */
  private cancelled = false
  /** Ends the wait for `deferUntil` */
  private stopWaiting: (() => void) | undefined
  /** The cancel() that waits for the store. Overlapping calls share it, and the work waits for it. */
  private cancelling: Promise<void> | undefined
  private retrying: Promise<void> | undefined
  private running: Promise<void> | undefined
  /** The last update of the action. cancel() waits for it, so that it does not overwrite the cancel */
  private recording: Promise<unknown> | undefined
  private creating: Promise<StoredAction> | undefined

  constructor(options: DurablePromiseOptions<T>) {
    const { deferUntil } = options
    if (deferUntil && Number.isNaN(deferUntil.getTime())) {
      throw new Error('deferUntil is not a valid date')
    }

    // The context of this moment counts, not the one in which the work runs later
    const { context, run } = captureContext(
      Boolean(options.provider && options.actor && options.priority)
    )

    this.method = options.method
    this.priority = options.priority ?? context?.priority ?? 'standard'
    this.dependsOn = options.dependsOn ?? []
    this.provider = options.provider ?? context?.provider ?? null
    const { executor } = options
    this.executor = executor && (() => run(executor))
    this.actionId = crypto.randomUUID()

    // Create the action immediately if we have a provider
    if (this.provider) {
      this.initializeAction(options, options.actor ?? context?.actor ?? 'system')
    } else {
      // Defer action creation but start execution
      this.executeDirectly(deferUntil)
    }
  }

  private async initializeAction(options: DurablePromiseOptions<T>, actor: string): Promise<void> {
    if (!this.provider) return
    // A store that schedules batches itself takes its own, not the one that was made last
    const scheduler =
      this.priority !== 'batch'
        ? null
        : isScheduler(this.provider)
        ? this.provider
        : getBatchScheduler()

    try {
      // Create the action record
      const actionOptions: DurableActionData = {
        actor,
        action: this.parseActionVerb(this.method),
        object: this.method,
        objectData: {
          method: this.method,
          args: options.args,
          priority: this.priority,
          concurrencyKey: options.concurrencyKey,
          deferUntil: options.deferUntil?.toISOString(),
          dependsOn: this.dependsOn,
        },
      }
      if (options.meta !== undefined) {
        actionOptions.meta = options.meta
      }
      // The store saves it under the ID that `actionId` has shown since the constructor. One that
      // gives its own ID gets that ID back below.
      this.creating = this.provider.createAction(actionOptions, this.actionId)
      const { creating } = this
      const save = async () => {
        this.action = (await creating) as Action
      }

      if (options.deferUntil) {
        await save()
        await this.waitUntil(options.deferUntil)
        if (this.state.status !== 'pending') return
      }

      if (scheduler) {
        const joining = (async () => {
          await save()
          // It calls run() when the batch is due
          scheduler.enqueue(this as DurablePromise<unknown>)
        })()
        scheduler.willEnqueue?.(joining)
        await joining
        return
      }

      await save()
      await this.run()
    } catch (error) {
      this.reject(error as Error)
    }
  }

  /**
   * Does the work, for a scheduler that got this promise in `enqueue()`. It returns when the work has
   * ended, and does not throw: the promise itself has the result or the error. Another call waits for
   * the same work.
   *
   * `limit` runs the work, and not the time before it in which the promise waits for its dependencies.
   */
  run(limit: (work: () => Promise<void>) => Promise<void> = (work) => work()): Promise<void> {
    this.running ??= (async () => {
      try {
        if (this.dependsOn.length > 0) await this.waitForDependencies()
        await limit(() => this.execute())
      } catch (error) {
        this.reject(error as Error)
      }
    })()
    return this.running
  }

  private async waitUntil(time: Date): Promise<void> {
    while (this.state.status === 'pending') {
      const left = time.getTime() - Date.now()
      if (left <= 0) return
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.min(left, LONGEST_TIMER))
        this.stopWaiting = () => {
          clearTimeout(timer)
          resolve()
        }
      })
    }
  }

  private parseActionVerb(method: string): string {
    // Extract verb from method like 'ai.generate' -> 'generate'
    const parts = method.split('.')
    return parts[parts.length - 1] || 'process'
  }

  private async waitForDependencies(): Promise<void> {
    if (!this.provider || this.dependsOn.length === 0) return

    // Poll for dependency completion
    const checkInterval = 100 // ms
    const maxWait = 24 * 60 * 60 * 1000 // 24 hours

    const startWait = Date.now()

    while (Date.now() - startWait < maxWait) {
      const pending = await this.provider.listActions({
        status: 'pending',
      })

      const active = await this.provider.listActions({
        status: 'active',
      })

      const blockedBy = [...pending, ...active]
        .filter((a) => this.dependsOn.includes(a.id))
        .map((a) => a.id)

      if (blockedBy.length === 0) {
        // All dependencies resolved
        return
      }

      // Wait before checking again
      await new Promise((resolve) => setTimeout(resolve, checkInterval))
    }

    throw new Error(`Timeout waiting for dependencies: ${this.dependsOn.join(', ')}`)
  }

  private async record(updates: Parameters<DurableActionStore['updateAction']>[1]): Promise<void> {
    if (!this.provider || !this.action) return
    this.recording = this.provider.updateAction(this.action.id, updates)
    await this.recording
    // A store that gave a copy does not change that
    Object.assign(this.action, updates)
  }

  /** Whether cancel() came first. One that still waits for the store can fail, so this waits for it. */
  private async isCancelled(): Promise<boolean> {
    while (this.cancelling) await this.cancelling.catch(() => {})
    return this.cancelled
  }

  /** Starts the work once. Only run(), which calls it once, and retry() may call it. */
  private async execute(): Promise<void> {
    if (!this.executor) {
      throw new Error('No executor provided')
    }
    if (await this.isCancelled()) return

    try {
      // Mark as active
      if (this.action) {
        await this.record({ status: 'active' })
        if (await this.isCancelled()) return
      }

      // Execute the actual work
      const result = await this.executor()

      if (await this.isCancelled()) return
      if (this.action) {
        await this.record({
          status: 'completed',
          result: { value: result as unknown as Record<string, unknown> },
        })
      }

      this.resolve(result)
    } catch (error) {
      if (await this.isCancelled()) return
      if (this.action) {
        await this.record({
          status: 'failed',
          error: (error as Error).message,
        })
      }

      this.reject(error as Error)
    }
  }

  private async executeDirectly(deferUntil: Date | undefined): Promise<void> {
    if (!this.executor) {
      throw new Error('No executor provided')
    }

    try {
      if (deferUntil) {
        await this.waitUntil(deferUntil)
        if (this.state.status !== 'pending') return
      }
      const result = await this.executor()
      this.resolve(result)
    } catch (error) {
      this.reject(error as Error)
    }
  }

  private resolve(value: T): void {
    if (this.state.status !== 'pending') return

    this.state.status = 'resolved'
    this.state.value = value

    for (const { resolve } of this.state.resolvers) {
      resolve(value)
    }
    this.state.resolvers = []
  }

  private reject(error: Error): void {
    if (this.state.status !== 'pending') return

    this.state.status = 'rejected'
    this.state.error = error

    for (const { reject } of this.state.resolvers) {
      reject(error)
    }
    this.state.resolvers = []
  }

  /**
   * Implement PromiseLike interface
   */
  then<TResult1 = T, TResult2 = never>(
    onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return new Promise<TResult1 | TResult2>((resolve, reject) => {
      const handleResolve = (value: T) => {
        if (onfulfilled) {
          try {
            resolve(onfulfilled(value))
          } catch (e) {
            reject(e)
          }
        } else {
          resolve(value as unknown as TResult1)
        }
      }

      const handleReject = (error: unknown) => {
        if (onrejected) {
          try {
            resolve(onrejected(error))
          } catch (e) {
            reject(e)
          }
        } else {
          reject(error)
        }
      }

      if (this.state.status === 'resolved') {
        handleResolve(this.state.value!)
      } else if (this.state.status === 'rejected') {
        handleReject(this.state.error)
      } else {
        this.state.resolvers.push({
          resolve: handleResolve as (value: T | PromiseLike<T>) => void,
          reject: handleReject,
        })
      }
    })
  }

  /**
   * Catch handler
   */
  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null
  ): Promise<T | TResult> {
    return this.then(null, onrejected)
  }

  /**
   * Finally handler
   */
  finally(onfinally?: (() => void) | null): Promise<T> {
    return this.then(
      (value) => {
        onfinally?.()
        return value
      },
      (reason) => {
        onfinally?.()
        throw reason
      }
    )
  }

  /**
   * Get the current status
   */
  get status(): Action['status'] {
    if (this.action) return this.action.status
    if (this.state.status === 'resolved') return 'completed'
    if (this.state.status === 'rejected') return 'failed'
    return 'pending'
  }

  /**
   * Get the underlying Action (if available)
   */
  async getAction(): Promise<Action | null> {
    if (this.action) return this.action
    if (!this.provider) return null
    return (await this.provider.getAction(this.actionId)) as Action | null
  }

  /**
   * Get the result with full metadata
   */
  async getResult(): Promise<DurablePromiseResult<T>> {
    const value = await this
    const action = await this.getAction()

    return {
      value,
      action: action!,
      duration: Date.now() - this.startTime,
    }
  }

  /**
   * Cancel the promise if still pending. Work that runs already is not stopped, but its result is not
   * used. If the store cannot record it, this throws, and the promise goes on as if it was not called.
   * Calls that overlap have the same outcome.
   *
   * There is no time limit. If the store never answers, this does not return, and neither does a
   * `flush()` with this promise in its batch. A result that arrives meanwhile waits too. If your store
   * can hang, give its `cancelAction()` a time limit.
   */
  async cancel(): Promise<void> {
    if (this.cancelling) return this.cancelling
    if (this.state.status !== 'pending') {
      throw new Error('Cannot cancel a resolved or rejected promise')
    }

    const cancelling = this.recordCancel()
    this.cancelling = cancelling
    try {
      await cancelling
    } finally {
      this.cancelling = undefined
    }
  }

  private async recordCancel(): Promise<void> {
    if (this.provider) {
      const action = await this.creating
      await this.recording?.catch(() => {})
      await this.provider.cancelAction(action?.id ?? this.actionId)
    }

    this.cancelled = true
    if (this.action) this.action.status = 'cancelled'
    this.reject(new Error('Promise cancelled'))
    this.stopWaiting?.()
  }

  /**
   * Retry a failed promise. Calls that overlap share one retry.
   */
  async retry(): Promise<this> {
    if (!this.retrying) {
      const retrying = this.executeAgain()
      this.retrying = retrying
      // Not with finally(), whose promise would reject too
      const end = () => (this.retrying = undefined)
      retrying.then(end, end)
    }
    await this.retrying
    return this
  }

  private async executeAgain(): Promise<void> {
    if (this.state.status !== 'rejected') {
      throw new Error('Can only retry failed promises')
    }

    if (this.provider) {
      if (this.cancelled) {
        throw new Error('Cannot retry a cancelled promise that has a store. Make a new one.')
      }
      await this.provider.retryAction(this.action?.id ?? this.actionId)
    }

    this.cancelled = false
    this.state.status = 'pending'
    await this.execute()
  }
}

/**
 * Check if a value is a DurablePromise
 */
export function isDurablePromise(value: unknown): value is DurablePromise<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    DURABLE_PROMISE_SYMBOL in value &&
    (value as Record<symbol, unknown>)[DURABLE_PROMISE_SYMBOL] === true
  )
}

/**
 * Create a durable promise from an executor function
 */
export function durable<T>(
  method: string,
  executor: () => Promise<T>,
  options?: Omit<DurablePromiseOptions<T>, 'method' | 'executor'>
): DurablePromise<T> {
  return new DurablePromise({
    method,
    executor,
    ...options,
  })
}

// =============================================================================
// Batch Scheduler Singleton
// =============================================================================

let batchScheduler: BatchScheduler | null = null

/**
 * Get the global batch scheduler
 */
export function getBatchScheduler(): BatchScheduler | null {
  return batchScheduler
}

/**
 * Set the global batch scheduler
 */
export function setBatchScheduler(scheduler: BatchScheduler | null): void {
  batchScheduler = scheduler
}

// =============================================================================
// BatchScheduler Interface (implemented in execution-queue.ts)
// =============================================================================

/** Whether a store schedules its own batches, as ClickHouseDurableProvider does */
function isScheduler(store: object): store is BatchScheduler {
  return 'enqueue' in store && typeof store.enqueue === 'function'
}

/**
 * Interface for batch scheduling
 * Full implementation is in execution-queue.ts
 */
export interface BatchScheduler {
  /** Add a promise to the batch queue. The scheduler must call `promise.run()` when it is due. */
  enqueue(promise: DurablePromise<unknown>): void

  /**
   * A promise was made, and calls `enqueue()` when its store has saved it. `joining` ends then, or
   * rejects if the store fails. A `flush()` that waits for it includes the promise.
   */
  willEnqueue?(joining: Promise<void>): void

  /** Flush all pending batches */
  flush(): Promise<void>

  /** Get count of pending promises */
  readonly pending: number
}
