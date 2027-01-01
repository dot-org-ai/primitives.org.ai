/**
 * BatchQueue - Deferred execution queue for batch processing
 *
 * Collects AI operations and submits them to the batch APIs of OpenAI and Anthropic (50% discount, 24hr
 * turnaround). The adapters of the other providers send one ordinary request for each item, at the full price.
 *
 * @example
 * ```ts
 * // Create a batch queue
 * const batch = createBatch({ provider: 'openai' })
 *
 * // Add items to the batch (these are deferred, not executed)
 * const titles = await list`10 blog post titles about startups`
 * const posts = titles.map(title => batch.add(write`blog post about ${title}`))
 *
 * // Submit the batch - returns job info
 * const job = await batch.submit()
 * console.log(job.id) // batch_abc123
 *
 * // Poll for results or use webhook
 * const results = await batch.wait()
 * ```
 *
 * @packageDocumentation
 */

import type { FunctionOptions } from './template.js'
import type { SimpleSchema } from './schema.js'
import { assertFilled } from './prompt.js'
import type { ModelPricing } from './budget.js'
import { countGroup } from './budget-calls.js'
import { getLogger } from './logger.js'
import { WORKERS_AI_MODEL } from '@org.ai/types/workers-ai'
import { thrownError, thrownMessage } from '@org.ai/types'
import { policyFor, type BatchTier } from 'language-models'

// ============================================================================
// Types
// ============================================================================

/**
 * Batch processing mode
 *
 * - `sync`: Process synchronously (blocking)
 * - `async`: Process asynchronously (non-blocking)
 * - `background`: Process in background (fire and forget)
 */
export type BatchMode = 'sync' | 'async' | 'background'

/**
 * Supported batch providers
 *
 * - `openai`: OpenAI Batch API with 50% discount, up to 24hr turnaround
 * - `anthropic`: Anthropic Message Batches API with 50% discount, up to 24hr turnaround
 * - `google`, `bedrock`, `cloudflare`: one ordinary request for each item, at the full price
 */
export type BatchProvider = 'openai' | 'anthropic' | 'google' | 'bedrock' | 'cloudflare'

/**
 * Status of a batch job
 *
 * Lifecycle: pending -> validating -> in_progress -> finalizing -> completed
 * Error states: failed, expired, cancelled
 * Cancel states: cancelling -> cancelled
 */
export type BatchStatus =
  | 'pending'
  | 'validating'
  | 'in_progress'
  | 'finalizing'
  | 'completed'
  | 'failed'
  | 'expired'
  | 'cancelling'
  | 'cancelled'

/**
 * Individual item in a batch
 *
 * Represents a single prompt/request within a batch job. Each item has its own
 * ID, prompt, optional schema, and tracks its own completion status and result.
 *
 * @typeParam T - The expected result type for this item
 */
export interface BatchItem<T = unknown> {
  /** Unique ID for this item */
  id: string
  /** The prompt to process */
  prompt: string
  /** Schema for structured output */
  schema?: SimpleSchema
  /** Generation options */
  options?: FunctionOptions
  /** Custom metadata */
  metadata?: Record<string, unknown>
  /** Resolved value (after completion) */
  result?: T
  /** Error if failed */
  error?: string
  /** Status of this item */
  status: 'pending' | 'completed' | 'failed'
}

/**
 * Batch job information
 *
 * Contains metadata about a submitted batch job including its status,
 * progress, and timing information. Used to track and manage batch jobs.
 */
export interface BatchJob {
  /** Unique batch ID */
  id: string
  /** Provider this batch was submitted to */
  provider: BatchProvider
  /** Current status */
  status: BatchStatus
  /** Number of items in the batch */
  totalItems: number
  /** Number of completed items */
  completedItems: number
  /** Number of failed items */
  failedItems: number
  /** When the batch was created */
  createdAt: Date
  /** When the batch started processing */
  startedAt?: Date
  /** When the batch completed */
  completedAt?: Date
  /** Expected completion time */
  expiresAt?: Date
  /** Webhook URL for completion notification */
  webhookUrl?: string
  /** Input file ID (for OpenAI) */
  inputFileId?: string
  /** Output file ID (for OpenAI) */
  outputFileId?: string
  /** Error file ID (for OpenAI) */
  errorFileId?: string
}

/**
 * Result of a batch submission
 *
 * Returned when a batch is submitted to the provider. Contains the job
 * information and a promise that resolves when the batch completes.
 */
export interface BatchSubmitResult {
  job: BatchJob
  /** Promise that resolves when batch is complete */
  completion: Promise<BatchResult[]>
}

/**
 * Result of a single item in the batch
 *
 * Contains the outcome of processing a single item including success/failure
 * status, result data, and token usage information.
 *
 * @typeParam T - The type of the result data
 */
export interface BatchResult<T = unknown> {
  /** Item ID */
  id: string
  /** Custom ID if provided */
  customId?: string
  /** Status */
  status: 'completed' | 'failed'
  /** The result, or the part that there is if the answer was cut off (then `status` is `failed`) */
  result?: T
  /** Error message (if failed) */
  error?: string
  /** The original error, where the adapter has one, such as the `BudgetExceededError` of a call that it made */
  cause?: unknown
  /** Why the model stopped before the end of the answer, if it did */
  cutOff?: string
  /** Token usage */
  usage?: {
    /** All tokens of the prompt, those of a cache too */
    promptTokens: number
    completionTokens: number
    totalTokens: number
    /** Those of `promptTokens` that the provider read from its cache, if there are any */
    cachedInputTokens?: number
    /** Those of `promptTokens` that the provider wrote to its cache, if there are any */
    cacheWriteInputTokens?: number
    /** Those of `cacheWriteInputTokens` that stay in the cache for an hour, if there are any */
    cacheWrite1hInputTokens?: number
    /** A faster tier for which the provider charges more, such as `priority` */
    serviceTier?: string | undefined
    /** Whether it charges more because it did the work in one region */
    isRegional?: boolean | undefined
  }
}

/**
 * Options for creating a batch queue
 *
 * Configure the batch queue behavior including provider selection,
 * model, webhook notifications, and auto-submission thresholds.
 */
export interface BatchQueueOptions {
  /** Provider to use for batch processing */
  provider?: BatchProvider
  /** Model to use */
  model?: string
  /** Webhook URL for completion notification */
  webhookUrl?: string
  /** Custom metadata for the batch */
  metadata?: Record<string, unknown>
  /** Maximum items per batch (provider-specific limits) */
  maxItems?: number
  /** Auto-submit when queue reaches maxItems */
  autoSubmit?: boolean
}

// ============================================================================
// BatchQueue Implementation
// ============================================================================

/** The model of a batch that names none */
export const DEFAULT_BATCH_MODELS: Record<BatchProvider, string> = {
  openai: 'gpt-4o',
  anthropic: 'claude-sonnet-4-20250514',
  google: 'gemini-2.0-flash',
  bedrock: 'anthropic.claude-3-sonnet-20240229-v1:0',
  cloudflare: WORKERS_AI_MODEL,
}

/**
 * The items by an ID that is unique within the batch, because a provider can answer in any order. It is
 * their own ID. The later ones of several items with the same ID get one of ours, and so does an item
 * whose ID the provider refuses. Every provider accepts ours.
 */
function byUniqueId(items: BatchItem[], accepted?: RegExp): Map<string, BatchItem> {
  const own = new Set(items.map(({ id }) => id))
  const counts = new Map<string, number>()
  const unique = new Map<string, BatchItem>()
  for (const item of items) {
    let id = item.id
    if (unique.has(id) || (accepted && !accepted.test(id))) {
      const base = id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50)
      let count = counts.get(base) ?? 1
      do id = `${base}_${++count}`
      while (unique.has(id) || own.has(id))
      counts.set(base, count)
    }
    unique.set(id, item)
  }
  return unique
}

/**
 * Event handler type for BatchQueue events
 */
export type BatchEventHandler<T = unknown> = (data: T) => void

/**
 * BatchQueue collects AI operations for deferred batch execution
 */
export class BatchQueue {
  private items: BatchItem[] = []
  private options: BatchQueueOptions
  private idCounter = 0
  private submitted = false
  private job: BatchJob | null = null
  /** The items by the ID that the provider has for them */
  private sent: Map<string, BatchItem> = new Map()
  /** The budget that it counts in */
  private budget: ReturnType<typeof countGroup> | undefined
  /** The completion that the caller of submit() got */
  private returned: Promise<BatchResult[]> | undefined

  // Error handling properties
  private _autoSubmitPromise: Promise<void> | null = null
  private _submissionError: Error | null = null
  private _eventHandlers: Map<string, Set<BatchEventHandler>> = new Map()

  constructor(options: BatchQueueOptions = {}) {
    this.options = {
      provider: 'openai',
      maxItems: 50000, // OpenAI's limit
      autoSubmit: false,
      ...options,
    }
  }

  /**
   * Subscribe to batch events
   * @param event - Event name ('error', 'partial-failure', 'complete')
   * @param handler - Event handler function
   */
  on<T = unknown>(event: string, handler: BatchEventHandler<T>): void {
    if (!this._eventHandlers.has(event)) {
      this._eventHandlers.set(event, new Set())
    }
    this._eventHandlers.get(event)!.add(handler as BatchEventHandler)
  }

  /**
   * Unsubscribe from batch events
   */
  off(event: string, handler: BatchEventHandler): void {
    this._eventHandlers.get(event)?.delete(handler)
  }

  /**
   * Emit an event to all subscribed handlers. The error of one, also of an async one, is logged: it is
   * no error of the batch, and the other handlers still get the event. An error of the batch is logged
   * too then, because the handler that failed may not have told anybody.
   */
  private emit<T>(event: string, data: T): void {
    let reported = false
    const report = (error: unknown) => {
      getLogger().error(
        `A handler of the batch event '${event}' failed:`,
        thrownError(error, 'The handler')
      )
      if (event === 'error' && !reported) {
        getLogger().error('It got this error of the batch:', thrownError(data, 'The batch'))
      }
      reported = true
    }
    for (const handler of [...(this._eventHandlers.get(event) ?? [])]) {
      try {
        const returned = handler(data) as unknown
        // Not of any thenable: an `AIPromise` asks the model once somebody calls its then() or catch()
        if (returned instanceof Promise) returned.catch(report)
      } catch (error) {
        report(error)
      }
    }
  }

  /**
   * Get the auto-submit promise (if auto-submit was triggered)
   */
  get autoSubmitPromise(): Promise<void> | undefined {
    return this._autoSubmitPromise ?? undefined
  }

  /**
   * Get the last submission error (if any)
   */
  get submissionError(): Error | undefined {
    return this._submissionError ?? undefined
  }

  /**
   * Check if there was a submission error
   */
  get hasSubmissionError(): boolean {
    return this._submissionError !== null
  }

  /**
   * Await auto-submit completion or failure
   * Returns a promise that resolves when auto-submit completes or rejects on error
   */
  awaitAutoSubmit(): Promise<void> {
    if (!this._autoSubmitPromise) {
      return Promise.resolve()
    }
    return this._autoSubmitPromise
  }

  /**
   * Get items that failed during batch processing
   */
  getFailedItems(): BatchItem[] {
    return this.items.filter((item) => item.status === 'failed')
  }

  /**
   * Retry a failed submission
   * Only available after a failed auto-submit
   */
  async retry(): Promise<BatchSubmitResult> {
    if (!this._submissionError) {
      throw new Error('No failed submission to retry')
    }

    // Reset error state and submitted flag
    this._submissionError = null
    this.submitted = false

    // Reset item statuses
    for (const item of this.items) {
      if (item.status === 'failed') {
        item.status = 'pending'
        delete item.error
      }
    }

    return this.submit()
  }

  /**
   * Add an item to the batch queue
   * Returns a placeholder that will be resolved after batch completion
   */
  add<T = unknown>(
    prompt: string,
    options?: {
      schema?: SimpleSchema
      options?: FunctionOptions
      customId?: string
      metadata?: Record<string, unknown>
    }
  ): BatchItem<T> {
    if (this.submitted) {
      throw new Error('Cannot add items to a submitted batch')
    }
    assertFilled(prompt, options?.options?.system)

    const item: BatchItem<T> = {
      id: options?.customId || `item_${++this.idCounter}`,
      prompt,
      ...(options?.schema !== undefined && { schema: options.schema }),
      ...(options?.options !== undefined && { options: options.options }),
      ...(options?.metadata !== undefined && { metadata: options.metadata }),
      status: 'pending',
    }

    this.items.push(item as BatchItem)

    // Auto-submit if we hit the limit
    if (this.options.autoSubmit && this.items.length >= (this.options.maxItems || 50000)) {
      // Create a trackable promise for auto-submit
      this._autoSubmitPromise = this.submit()
        .then(({ completion }) => {
          // The batch was sent. Nobody else has its completion, so a failure is logged here.
          completion.catch((error) =>
            getLogger().error('Batch failed after auto-submit:', thrownError(error, 'The batch'))
          )
        })
        .catch((error: Error) => {
          // Store error and update item statuses
          this._submissionError = error
          this.submitted = false // Reset to allow retry

          // Update all items to failed status
          for (const item of this.items) {
            if (item.status === 'pending') {
              item.status = 'failed'
              item.error = thrownMessage(error, 'The batch')
            }
          }

          // Create a synthetic failed job to store error info
          const errorWithMeta = error as Error & {
            status?: number
            headers?: Record<string, string>
          }
          this.job = {
            id: `failed_${Date.now()}`,
            provider: this.options.provider || 'openai',
            status: 'failed',
            totalItems: this.items.length,
            completedItems: 0,
            failedItems: this.items.length,
            createdAt: new Date(),
            // Add rate limit retry info if available
            ...(errorWithMeta.headers?.['retry-after'] && {
              retryAfter: parseInt(errorWithMeta.headers['retry-after'], 10),
            }),
          } as BatchJob & { retryAfter?: number }

          // Emit error event
          this.emit('error', error)

          // Log error and re-throw
          getLogger().error('Batch auto-submit failed:', thrownError(error, 'The batch'))
          throw error
        })
      // Callers may read the failure from the error event or submissionError
      // instead, so nobody awaiting this promise must not crash the process.
      this._autoSubmitPromise.catch(() => {})
    }

    return item
  }

  /**
   * Get all items in the queue
   */
  getItems(): BatchItem[] {
    return [...this.items]
  }

  /**
   * Get the number of items in the queue
   */
  get size(): number {
    return this.items.length
  }

  /**
   * Check if the batch has been submitted
   */
  get isSubmitted(): boolean {
    return this.submitted
  }

  /**
   * Get the batch job info (after submission)
   */
  getJob(): BatchJob | null {
    return this.job
  }

  /**
   * Submit the batch to the provider
   */
  async submit(): Promise<BatchSubmitResult> {
    if (this.submitted) {
      throw new Error('Batch has already been submitted')
    }

    if (this.items.length === 0) {
      throw new Error('Cannot submit empty batch')
    }

    // Throws if the budget has nothing left
    const { provider = 'openai', model = DEFAULT_BATCH_MODELS[provider] } = this.options
    const budget = countGroup(model, provider, () => getBatchAdapter(provider).pricing?.(model))
    this.budget = budget
    this.submitted = true

    // Get the appropriate batch adapter
    const adapter = getBatchAdapter(this.options.provider || 'openai')

    // Submit the batch
    this.sent = byUniqueId(this.items, adapter.acceptedId)
    const items = Array.from(this.sent, ([id, item]) => (id === item.id ? item : { ...item, id }))
    const result = await budget.run(() => adapter.submit(items, this.options))
    this.job = result.job
    const completion = result.completion.then((results) => this.settle(results))

    // When completion resolves, check for partial failures
    completion.then(
      (results) => {
        const failedResults = results.filter(({ status }) => status === 'failed')

        // Emit partial-failure event if some items failed
        if (failedResults.length > 0 && failedResults.length < results.length) {
          this.emit('partial-failure', failedResults)
        }

        // Emit error event if there were any failures
        if (failedResults.length > 0) {
          this.emit('error', new Error(`${failedResults.length} items failed in batch`))
        }

        // Emit complete event
        this.emit('complete', results)
      },
      (error) => {
        for (const item of this.items) {
          if (item.status !== 'pending') continue
          item.status = 'failed'
          item.error = thrownMessage(error, 'The batch')
        }
        // Somebody hears of it, so it does not matter if nobody uses the completion
        if (this._eventHandlers.get('error')?.size) returned.catch(() => {})
        this.emit('error', error)
      }
    )

    // A promise of its own, because the handler above would hide a failure from who ignores this one
    const returned = completion.then((results) => results)
    this.returned = returned
    return { ...result, completion: returned }
  }

  /**
   * Updates the items with what the provider returned. Returns the result of each item in the order of
   * the items, with their own IDs, and then any result that belongs to no item.
   */
  private settle(results: BatchResult[]): BatchResult[] {
    this.budget?.record(results, this.sent)
    const byItem = new Map<BatchItem, BatchResult>()
    const others: BatchResult[] = []
    for (const result of results) {
      const item = this.sent.get(result.id) ?? this.sent.get(result.customId ?? '')
      if (!item) others.push(result)
      else if (!byItem.has(item)) {
        const { id } = item
        byItem.set(item, { ...result, id, ...(result.customId !== undefined && { customId: id }) })
      }
    }
    const own = this.items.map((item): BatchResult => {
      let result: BatchResult = byItem.get(item) ?? {
        id: item.id,
        customId: item.id,
        status: 'failed',
        error: 'The batch returned no result',
      }
      // The adapters of real batches do not know the schema when they read the results
      if (item.schema && result.status === 'completed' && result.result === '') {
        result = { ...result, status: 'failed', error: NO_ANSWER }
      }
      item.status = result.status
      if (result.result !== undefined) item.result = result.result
      if (result.error !== undefined) item.error = result.error
      // Of a completion that failed, before wait() got the results
      else delete item.error
      return result
    })
    return [...own, ...others]
  }

  /**
   * Cancel the batch (if supported by provider)
   */
  async cancel(): Promise<void> {
    if (!this.job) {
      throw new Error('Batch has not been submitted')
    }

    const adapter = getBatchAdapter(this.options.provider || 'openai')
    await adapter.cancel(this.job.id)
    this.job.status = 'cancelling'
  }

  /**
   * Get the current status of the batch
   */
  async getStatus(): Promise<BatchJob> {
    if (!this.job) {
      throw new Error('Batch has not been submitted')
    }

    const adapter = getBatchAdapter(this.options.provider || 'openai')
    this.job = await adapter.getStatus(this.job.id)
    return this.job
  }

  /**
   * Wait for the batch to complete and return results
   */
  async wait(pollInterval = 5000): Promise<BatchResult[]> {
    if (!this.job) {
      throw new Error('Batch has not been submitted')
    }

    const adapter = getBatchAdapter(this.options.provider || 'openai')
    // Who waits here hears of a failure, and needs no completion
    this.returned?.catch(() => {})
    return this.settle(await adapter.waitForCompletion(this.job.id, pollInterval))
  }
}

/** The error of a result without an answer */
export const NO_ANSWER = 'The provider gave no answer'

// ============================================================================
// Batch Adapters
// ============================================================================

/**
 * Interface for provider-specific batch implementations
 *
 * Implement this interface to add support for a new batch processing provider.
 * Each provider (OpenAI, Anthropic, etc.) has its own adapter implementation.
 */
export interface BatchAdapter {
  /**
   * The IDs of items that the provider accepts. The queue sends an ID of its own for any other. Without
   * the flag `g` or `y`, with which a regular expression gives changing answers for the same text.
   */
  acceptedId?: RegExp
  /**
   * The price of a model in a batch of this provider, for the budget. Without it, or if it gives nothing, the
   * list price counts, so leave it out if there is no discount. It is asked before the batch is sent.
   *
   * A copy of an adapter, such as `{ ...openaiAdapter, submit }`, has the discount of that adapter too. Set
   * `pricing: undefined` if your `submit` sends ordinary requests.
   */
  pricing?: ((model: string) => ModelPricing | undefined) | undefined
  /** Submit a batch to the provider */
  submit(items: BatchItem[], options: BatchQueueOptions): Promise<BatchSubmitResult>
  /** Get the status of a batch */
  getStatus(batchId: string): Promise<BatchJob>
  /** Cancel a batch */
  cancel(batchId: string): Promise<void>
  /** Get results of a completed batch */
  getResults(batchId: string): Promise<BatchResult[]>
  /** Wait for batch completion */
  waitForCompletion(batchId: string, pollInterval?: number): Promise<BatchResult[]>
}

/**
 * Interface for flex processing: minutes instead of the hours of a batch
 *
 * The adapters here send one ordinary request for each item, at the full price. They do not ask for the flex
 * tier of the provider, which OpenAI and Bedrock have at half the price.
 */
export interface FlexAdapter {
  /**
   * Submit items for flex processing
   * Flex is faster than batch (minutes vs hours), without its discount
   *
   * @param items - Items to process
   * @param options - Processing options
   * @returns Results (resolves when all items complete)
   */
  submitFlex(items: BatchItem[], options: { model?: string }): Promise<BatchResult[]>
}

// Adapter registry
const adapters: Record<BatchProvider, BatchAdapter | null> = {
  openai: null,
  anthropic: null,
  google: null,
  bedrock: null,
  cloudflare: null,
}

// Flex adapter registry (only OpenAI and Bedrock support flex)
const flexAdapters: Record<BatchProvider, FlexAdapter | null> = {
  openai: null,
  anthropic: null,
  google: null,
  bedrock: null,
  cloudflare: null,
}

/**
 * Register a batch adapter for a provider
 *
 * Call this to register a custom batch adapter for a provider.
 * This is typically done by provider-specific packages.
 *
 * @param provider - The provider to register the adapter for
 * @param adapter - The batch adapter implementation
 *
 * @example
 * ```ts
 * import { registerBatchAdapter } from 'ai-functions'
 * import { OpenAIBatchAdapter } from './openai-adapter'
 *
 * registerBatchAdapter('openai', new OpenAIBatchAdapter())
 * ```
 */
export function registerBatchAdapter(provider: BatchProvider, adapter: BatchAdapter): void {
  adapters[provider] = adapter
}

/**
 * Register a flex adapter for a provider
 *
 * Flex adapters provide faster-than-batch processing. Those of this package have no discount.
 * Only OpenAI and AWS Bedrock currently support flex processing.
 *
 * @param provider - The provider to register the adapter for
 * @param adapter - The flex adapter implementation
 */
export function registerFlexAdapter(provider: BatchProvider, adapter: FlexAdapter): void {
  flexAdapters[provider] = adapter
}

/**
 * Get the batch adapter for a provider
 *
 * @param provider - The provider to get the adapter for
 * @returns The registered batch adapter
 * @throws Error if no adapter is registered for the provider
 */
export function getBatchAdapter(provider: BatchProvider): BatchAdapter {
  const adapter = adapters[provider]
  if (!adapter) {
    throw new Error(
      `No batch adapter registered for provider: ${provider}. ` +
        `Import the adapter: import 'ai-functions/batch/${provider}'`
    )
  }
  return adapter
}

/**
 * Get the flex adapter for a provider
 *
 * @param provider - The provider to get the adapter for
 * @returns The registered flex adapter
 * @throws Error if no flex adapter is registered (flex not supported by provider)
 */
export function getFlexAdapter(provider: BatchProvider): FlexAdapter {
  const adapter = flexAdapters[provider]
  if (!adapter) {
    throw new Error(
      `No flex adapter registered for provider: ${provider}. ` +
        `Flex processing is only available for OpenAI and AWS Bedrock.`
    )
  }
  return adapter
}

/**
 * Check if flex processing is available for a provider
 *
 * @param provider - The provider to check
 * @returns true if flex adapter is registered, false otherwise
 */
export function hasFlexAdapter(provider: BatchProvider): boolean {
  return flexAdapters[provider] !== null
}

// ============================================================================
// Tier eligibility (per-model policy)
// ============================================================================

/**
 * List the batch tiers a model is eligible for.
 *
 * Reads `ModelPolicy.batchTier` from `language-models` — this is the per-model
 * policy data, distinct from the runtime adapter registration above.
 *
 * @example
 * ```ts
 * tiersForModel('sonnet')   // ['immediate', 'batch']
 * tiersForModel('gpt-4o')   // ['immediate', 'flex', 'batch']
 * ```
 */
export function tiersForModel(alias: string): BatchTier[] {
  return policyFor(alias).batchTier
}

/**
 * Check whether a model is eligible for a given tier.
 */
export function modelSupportsTier(alias: string, tier: BatchTier): boolean {
  return tiersForModel(alias).includes(tier)
}

// ============================================================================
// Factory Functions
// ============================================================================

/**
 * Create a new batch queue
 *
 * @example
 * ```ts
 * const batch = createBatch({ provider: 'openai' })
 * batch.add('Write a poem about cats')
 * batch.add('Write a poem about dogs')
 * const { job } = await batch.submit()
 * const results = await batch.wait()
 * ```
 */
export function createBatch(options?: BatchQueueOptions): BatchQueue {
  return new BatchQueue(options)
}

/**
 * Execute operations in batch mode. The package exports this as `withBatchQueue`.
 *
 * Returns the results of the items that `fn` returns, in that order. If `fn` returns no items, it
 * returns the result of every item in the batch. All added items are submitted in both cases.
 *
 * @example
 * ```ts
 * const results = await withBatchQueue((batch) => {
 *   const titles = ['TypeScript', 'React', 'Next.js']
 *   return titles.map(title => batch.add<string>(`Write a blog post about ${title}`))
 * })
 * ```
 */
export async function withBatch<T>(
  fn: (batch: BatchQueue) => BatchItem<T>[] | Promise<BatchItem<T>[]>,
  options?: BatchQueueOptions
): Promise<BatchResult<T>[]>
export async function withBatch<T>(
  fn: (batch: BatchQueue) => T[] | Promise<T[]>,
  options?: BatchQueueOptions
): Promise<BatchResult<T>[]>
export async function withBatch(
  fn: (batch: BatchQueue) => unknown,
  options?: BatchQueueOptions
): Promise<BatchResult[]> {
  const batch = createBatch(options)
  const returned = await fn(batch)
  const items = batch.getItems()
  if (items.length === 0) {
    return []
  }
  const { completion } = await batch.submit()
  const results = await completion

  const selected = Array.isArray(returned) ? (returned as BatchItem[]) : []
  if (selected.length === 0 || !selected.every((item) => items.includes(item))) return results
  // The results start with those of the items, in the same order
  const byItem = new Map(items.map((item, i) => [item, results[i]!]))
  return selected.map((item) => byItem.get(item)!)
}

// ============================================================================
// Deferred Execution Support
// ============================================================================

/**
 * Symbol to mark an AIPromise as batched/deferred
 *
 * Used internally to identify promises that should be processed via batch API.
 */
export const BATCH_MODE_SYMBOL = Symbol.for('ai-batch-mode')

/**
 * Options for deferred execution
 *
 * Extends FunctionOptions with batch-specific settings.
 */
export interface DeferredOptions extends FunctionOptions {
  /** Batch queue to add to */
  batch?: BatchQueue
  /** Custom ID for this item in the batch */
  customId?: string
}

/**
 * Check if we're in batch mode
 *
 * @param options - Options that may contain a batch queue
 * @returns true if a batch queue is present in options
 */
export function isBatchMode(options?: DeferredOptions): boolean {
  return !!options?.batch
}

/**
 * Add an operation to the batch queue instead of executing immediately
 *
 * @typeParam T - The expected result type
 * @param batch - The batch queue to add to
 * @param prompt - The prompt to process
 * @param schema - Optional schema for structured output
 * @param options - Additional options including custom ID
 * @returns A BatchItem that will be resolved when the batch completes
 */
export function deferToBatch<T>(
  batch: BatchQueue,
  prompt: string,
  schema: SimpleSchema | undefined,
  options?: FunctionOptions & { customId?: string }
): BatchItem<T> {
  return batch.add<T>(prompt, {
    ...(schema !== undefined && { schema }),
    ...(options !== undefined && { options }),
    ...(options?.customId !== undefined && { customId: options.customId }),
  })
}
