/**
 * Batch Map - Automatic batch detection for .map() operations
 *
 * When you call .map() on a list result, the individual operations
 * are captured and automatically batched when resolved.
 *
 * @example
 * ```ts
 * // This automatically batches the write operations
 * const titles = await list`10 blog post titles`
 * const posts = titles.map(title => write`blog post: # ${title}`)
 *
 * // When awaited, posts are generated via batch API
 * console.log(await posts) // 10 blog posts
 * ```
 *
 * @packageDocumentation
 */

// Note: We avoid importing AIPromise here to prevent circular dependencies
// The AI promise module imports from this file for recording mode
import {
  getContext,
  getExecutionTier,
  getProvider,
  getModel,
  isFlexAvailable,
  type ExecutionTier,
} from './context.js'
import { getLogger } from './logger.js'
import {
  createBatch,
  getBatchAdapter,
  NO_ANSWER,
  type BatchItem,
  type BatchResult,
} from './batch-queue.js'
import { generateObject, generateText } from './generate.js'
import { completeText, OutputLimitError } from './output-limit.js'
import type { SimpleSchema } from './schema.js'
import { assertFilled, createPlaceholder, promptText } from './prompt.js'

// ============================================================================
// Types
// ============================================================================

/**
 * Symbol to identify BatchMapPromise instances
 *
 * Used internally to detect BatchMapPromise objects for proper handling.
 */
export const BATCH_MAP_SYMBOL = Symbol.for('ai-batch-map')

/**
 * A captured operation from the map callback
 *
 * When recording mode is active, AI operations are captured instead of executed.
 * This allows batch processing of multiple operations in a single API call.
 */
export interface CapturedOperation {
  /** Unique ID for this operation */
  id: string
  /** The prompt template */
  prompt: string
  /** The item value that will be substituted */
  itemPlaceholder: string
  /** Schema for structured output */
  schema?: SimpleSchema
  /** Generation type */
  type: 'text' | 'object' | 'boolean' | 'list'
  /** System prompt */
  system?: string
  /** The limit of output tokens */
  maxTokens?: number
  /** Makes the result from what the model generated */
  finish?: (generated: unknown, done: boolean) => unknown
  /** The promise of this operation */
  source?: OperationSource
  /** Whether another operation has the answer in its prompt, so that it needs the answer first */
  isNeeded?: boolean
}

/** The AIPromise that a captured operation belongs to. Importing its type would be circular. */
export interface OperationSource {
  /** The promise, to compare with `uses` of other operations */
  promise: object
  /** The promises that its prompt has values of */
  uses: object[]
  /** The prompt with those values */
  fillPrompt: () => Promise<string>
  /** Asks the model, once for all who need the answer */
  resolve: () => Promise<unknown>
}

/** An operation with its final prompt, or with its answer if another operation needed that */
interface PreparedOperation {
  id: string
  itemIndex: number
  opIndex: number
  op: CapturedOperation
  prompt: string
  answer?: { value: unknown }
}

/**
 * Options for batch map
 *
 * Control how batch map operations are executed.
 */
export interface BatchMapOptions {
  /** Force immediate execution (no batching) */
  immediate?: boolean
  /** Force batch API (even for small batches) */
  deferred?: boolean
}

// ============================================================================
// BatchMapPromise
// ============================================================================

/**
 * A promise that represents a batch of mapped operations.
 * Resolves by either:
 * - Executing via batch API (for large batches or when deferred)
 * - Executing concurrently (for small batches or when immediate)
 */
export class BatchMapPromise<T> implements PromiseLike<T[]> {
  readonly [BATCH_MAP_SYMBOL] = true

  /** The source list items */
  private _items: unknown[]

  /** The captured operations (one per item) */
  private _operations: CapturedOperation[][]

  /** Options for batch execution */
  private _options: BatchMapOptions

  /** Cached resolver promise */
  private _resolver: Promise<T[]> | null = null

  constructor(items: unknown[], operations: CapturedOperation[][], options: BatchMapOptions = {}) {
    this._items = items
    this._operations = operations
    this._options = options
  }

  /**
   * Get the number of items in the batch
   */
  get size(): number {
    return this._items.length
  }

  /**
   * Resolve the batch
   */
  async resolve(): Promise<T[]> {
    const totalOperations = this._operations.reduce((sum, ops) => sum + ops.length, 0)

    // Determine execution tier
    let tier: ExecutionTier

    if (this._options.deferred) {
      tier = 'batch'
    } else if (this._options.immediate) {
      tier = 'immediate'
    } else {
      tier = getExecutionTier(totalOperations)
    }

    // Execute based on tier
    switch (tier) {
      case 'immediate':
        return this._resolveImmediately()

      case 'flex':
        // Use flex processing if available, otherwise fall back to immediate
        if (isFlexAvailable()) {
          return this._resolveViaFlex()
        }
        getLogger().warn(
          `Flex processing not available for ${getProvider()}, using immediate execution`
        )
        return this._resolveImmediately()

      case 'batch':
        return this._resolveViaBatchAPI()

      default:
        return this._resolveImmediately()
    }
  }

  /**
   * Execute via flex processing (faster than batch, ~50% discount)
   * Available for OpenAI and AWS Bedrock
   */
  private async _resolveViaFlex(): Promise<T[]> {
    const provider = getProvider()
    const model = getModel()
    const operations = await this._prepare()
    const batchItems = this._toBatchItems(operations, model)

    // Only what asks the provider: an error in the results must not send everything again
    let results: BatchResult[]
    try {
      const { getFlexAdapter } = await import('./batch-queue.js')
      const adapter = getFlexAdapter(provider)

      // Submit via flex adapter
      results = batchItems.length > 0 ? await adapter.submitFlex(batchItems, { model }) : []
    } catch {
      // Flex adapter not available, fall back to batch or immediate
      getLogger().warn(`Flex adapter not available, falling back to batch API`)
      return this._resolveViaBatchAPI()
    }
    return this._reconstructResults(results, operations)
  }

  /**
   * Execute via provider batch API (deferred, 50% discount)
   */
  private async _resolveViaBatchAPI(): Promise<T[]> {
    const ctx = getContext()
    const provider = getProvider()
    const model = getModel()

    // Check that the batch adapter is registered. createBatch() below looks it up again.
    try {
      getBatchAdapter(provider)
    } catch {
      // Adapter not registered, fall back to immediate execution
      getLogger().warn(
        `Batch adapter for ${provider} not available, falling back to immediate execution`
      )
      return this._resolveImmediately()
    }

    // Flatten all operations into a single batch
    const operations = await this._prepare()
    const batchItems = this._toBatchItems(operations, model)
    if (batchItems.length === 0) return this._reconstructResults([], operations)

    // Submit batch
    const batch = createBatch({
      provider,
      model,
      ...(ctx.webhookUrl !== undefined && { webhookUrl: ctx.webhookUrl }),
      ...(ctx.metadata !== undefined && { metadata: ctx.metadata }),
    })

    for (const item of batchItems) {
      batch.add(item.prompt, {
        ...(item.schema !== undefined && { schema: item.schema }),
        ...(item.options !== undefined && { options: item.options }),
        ...(item.id !== undefined && { customId: item.id }),
      })
    }

    const { completion } = await batch.submit()
    const results = await completion

    // Reconstruct the results array
    return this._reconstructResults(results, operations)
  }

  /** Every operation with its final prompt. Throws before anything is sent if a value is missing. */
  private async _prepare(
    items: Iterable<number> = this._items.keys()
  ): Promise<PreparedOperation[]> {
    const prepared: PreparedOperation[] = []
    for (const itemIndex of items) {
      for (const [opIndex, op] of (this._operations[itemIndex] ?? []).entries()) {
        const id = `item_${itemIndex}_op_${opIndex}`
        prepared.push({ id, itemIndex, opIndex, op, ...(await this._prepareOne(op, itemIndex)) })
      }
    }
    return prepared
  }

  private async _prepareOne(
    op: CapturedOperation,
    itemIndex: number
  ): Promise<Pick<PreparedOperation, 'prompt' | 'answer'>> {
    if (op.isNeeded && op.source) {
      return { prompt: op.prompt, answer: { value: await op.source.resolve() } }
    }
    const text = op.source ? await op.source.fillPrompt() : op.prompt
    // Replaced by a function, because `$&` in a string has a meaning
    const prompt = text.replaceAll(op.itemPlaceholder, () => promptText(this._items[itemIndex]))
    assertFilled(prompt, op.system)
    return { prompt }
  }

  private _toBatchItems(operations: PreparedOperation[], model: string): BatchItem[] {
    return operations
      .filter(({ answer }) => !answer)
      .map(({ id, op, prompt }) => ({
        id,
        prompt,
        ...(op.schema !== undefined && { schema: op.schema }),
        options: {
          model,
          ...(op.system !== undefined && { system: op.system }),
          ...(op.maxTokens !== undefined && { maxTokens: op.maxTokens }),
        },
        status: 'pending',
      }))
  }

  /**
   * Execute immediately (concurrent requests for each item). If one fails, no other item is asked
   * for, and the error has the results until then, which are paid for.
   */
  private async _resolveImmediately(): Promise<T[]> {
    const model = getModel()
    const results: T[] = new Array(this._items.length)

    for (let itemIndex = 0; itemIndex < this._items.length; itemIndex++) {
      try {
        const operations = await this._prepare([itemIndex])
        // Also after a failure, wait for the answers that are already on their way
        const settled = await Promise.allSettled(
          operations.map(({ op, prompt, answer }) =>
            answer ? answer.value : this._executeOperation(op, prompt, model)
          )
        )
        const answers = settled.map((each) =>
          each.status === 'fulfilled' ? each.value : undefined
        )

        // If there's only one operation per item, its answer is the result. Otherwise it is an object.
        if (answers.length === 1) results[itemIndex] = answers[0] as T
        else if (answers.length > 1) {
          results[itemIndex] = Object.fromEntries(
            answers.map((answer, i) => [`op_${i}`, answer])
          ) as T
        }
        const failure = settled.find((each) => each.status === 'rejected')
        if (failure) throw failure.reason
      } catch (error) {
        throw withResults(error, results)
      }
    }

    // Without the items that asked for nothing
    return results.filter((_, itemIndex) => this._operations[itemIndex]?.length)
  }

  /**
   * Execute a single operation
   */
  private async _executeOperation(
    op: CapturedOperation,
    prompt: string,
    model: string
  ): Promise<unknown> {
    const limit = op.maxTokens === undefined ? {} : { maxTokens: op.maxTokens }
    switch (op.type) {
      case 'text': {
        const textResult = await generateText({
          model,
          prompt,
          ...(op.system !== undefined && { system: op.system }),
          ...limit,
        })
        return completeText(textResult, op.maxTokens)
      }

      case 'boolean': {
        const boolResult = await generateObject({
          model,
          schema: { answer: 'true | false' },
          prompt,
          system: op.system || 'Answer with true or false.',
          ...limit,
        })
        return (boolResult.object as { answer: string }).answer === 'true'
      }

      case 'list': {
        const listResult = await generateObject({
          model,
          schema: { items: ['List items'] },
          prompt,
          ...(op.system !== undefined && { system: op.system }),
          ...limit,
        })
        return (listResult.object as { items: string[] }).items
      }

      case 'object':
      default: {
        const objResult = await generateObject({
          model,
          schema: op.schema || { result: 'The result' },
          prompt,
          ...(op.system !== undefined && { system: op.system }),
          ...limit,
        })
        return op.finish ? op.finish(objResult.object, true) : objResult.object
      }
    }
  }

  /**
   * Reconstruct results from batch response. Throws if an item failed, as when each one is asked
   * for immediately. The error has the results of the others, which are paid for.
   */
  private async _reconstructResults(
    batchResults: BatchResult[],
    prepared: PreparedOperation[]
  ): Promise<T[]> {
    const results: (T | Record<string, unknown>)[] = new Array(this._items.length)

    // Initialize results array
    for (let i = 0; i < this._items.length; i++) {
      const operations = this._operations[i] || []
      if (operations.length === 1) {
        results[i] = undefined as T
      } else {
        results[i] = {}
      }
    }

    // Fill in results
    const byId = new Map(batchResults.map((result) => [result.id, result]))
    const failed: Array<{
      op: CapturedOperation
      error?: string
      cutOff?: string
      result?: unknown
      cause?: unknown
    }> = []
    for (const { id, itemIndex, opIndex, op, answer } of prepared) {
      let item = byId.get(id)
      // Nothing is an answer only where a text is wanted
      if (op.type !== 'text' && item?.status === 'completed' && item.result === '') {
        item = { ...item, status: 'failed', error: NO_ANSWER }
      }
      if (!answer && item?.status !== 'completed') failed.push({ ...item, op })
      const generated = item?.status === 'completed' ? item.result : undefined
      // A failed request has no result to finish
      const finish = generated === undefined ? undefined : op.finish
      let result: unknown
      try {
        result = answer ? answer.value : finish ? await finish(generated, true) : generated
      } catch (cause) {
        // The answer does not fit, such as an option that does not exist
        failed.push({ op, error: cause instanceof Error ? cause.message : String(cause), cause })
      }
      if (this._operations[itemIndex]?.length === 1) {
        results[itemIndex] = result as T
      } else {
        ;(results[itemIndex] as Record<string, unknown>)[`op_${opIndex}`] = result
      }
    }

    const cut = failed.find(({ cutOff }) => cutOff)
    if (cut) {
      const { op, cutOff: reason, result } = cut
      const text = typeof result === 'string' ? result : undefined
      throw new OutputLimitError({ text, maxTokens: op.maxTokens, reason, results })
    }
    if (failed.length > 0) {
      const reason = failed[0]!.error ?? 'The provider returned no result'
      const message = `${failed.length} of ${prepared.length} requests failed: ${reason}`
      throw withResults(new Error(message, { cause: failed[0]!.cause }), results)
    }
    return results as T[]
  }

  /**
   * Promise interface - then()
   */
  then<TResult1 = T[], TResult2 = never>(
    onfulfilled?: ((value: T[]) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    if (!this._resolver) {
      this._resolver = this.resolve()
    }
    return this._resolver.then(onfulfilled, onrejected)
  }

  /**
   * Promise interface - catch()
   */
  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null
  ): Promise<T[] | TResult> {
    return this.then(null, onrejected)
  }

  /**
   * Promise interface - finally()
   */
  finally(onfinally?: (() => void) | null): Promise<T[]> {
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
}

/** The error of a run, with the results of the other items in their places */
function withResults(error: unknown, results: unknown[]): unknown {
  try {
    return error instanceof Error ? Object.assign(error, { results }) : error
  } catch {
    // It takes no new field. What went wrong matters more than the results.
    return error
  }
}

// ============================================================================
// Recording Context
// ============================================================================

/** Current item placeholder string */
let currentItemPlaceholder: string = ''

/** Captured operations during recording */
let capturedOperations: CapturedOperation[] = []

/** Recording mode flag */
let isRecording = false

/** Operation counter for unique IDs */
let operationCounter = 0

/**
 * Check if we're in recording mode
 *
 * Recording mode is active during batch map callback execution.
 * When true, AI operations are captured instead of executed.
 *
 * @returns true if currently recording operations for batch processing
 */
export function isInRecordingMode(): boolean {
  return isRecording
}

/**
 * Get the current item placeholder for template substitution
 *
 * During recording mode, this returns a placeholder string that will be
 * replaced with the actual item value when the batch is executed.
 *
 * @returns The placeholder string if in recording mode, null otherwise
 */
export function getCurrentItemPlaceholder(): string | null {
  return isRecording ? currentItemPlaceholder : null
}

/**
 * Capture an operation during recording
 *
 * Called by AI template functions when in recording mode to capture
 * operations for later batch execution.
 *
 * @param operation - What to ask the model, and the promise that asks it otherwise
 */
export function captureOperation({
  prompt,
  type,
  schema,
  system,
  maxTokens,
  finish,
  source,
}: {
  prompt: string
  type: CapturedOperation['type']
  schema?: SimpleSchema | undefined
  system?: string | undefined
  maxTokens?: number | undefined
  finish?: CapturedOperation['finish'] | undefined
  source?: OperationSource
}): void {
  if (!isRecording) return

  capturedOperations.push({
    id: `op_${++operationCounter}`,
    prompt,
    itemPlaceholder: currentItemPlaceholder,
    ...(schema !== undefined && { schema }),
    type,
    ...(system !== undefined && { system }),
    ...(maxTokens !== undefined && { maxTokens }),
    ...(finish !== undefined && { finish }),
    ...(source !== undefined && { source }),
  })
}

// ============================================================================
// Batch Map Factory
// ============================================================================

/**
 * Create a batch map from an array and a callback
 *
 * This is called internally by AIPromise.map() to enable automatic
 * batch processing of mapped operations.
 *
 * @typeParam T - The type of items in the source array
 * @typeParam U - The return type of the callback
 * @param items - Array of items to map over
 * @param callback - Function called for each item (operations are captured, not executed)
 * @param options - Batch map options
 * @returns A BatchMapPromise that resolves to an array of results
 */
export function createBatchMap<T, U>(
  items: T[],
  callback: (item: T, index: number) => U,
  options: BatchMapOptions = {}
): BatchMapPromise<U> {
  const allOperations: CapturedOperation[][] = []

  for (let i = 0; i < items.length; i++) {
    const item = items[i] as T

    // Enter recording mode
    isRecording = true
    currentItemPlaceholder = createPlaceholder('item')
    capturedOperations = []

    try {
      // Execute the callback to capture operations
      callback(item, i)

      // Operations should have been captured via captureOperation()
      allOperations.push([...capturedOperations])
    } finally {
      // Exit recording mode
      isRecording = false
      currentItemPlaceholder = ''
      capturedOperations = []
    }
  }

  const operations = allOperations.flat()
  const used = new Set(operations.flatMap(({ source }) => source?.uses ?? []))
  for (const operation of operations) {
    if (operation.source && used.has(operation.source.promise)) operation.isNeeded = true
  }

  return new BatchMapPromise<U>(items, allOperations, options)
}

// ============================================================================
// Helpers
// ============================================================================

/**
 * Check if a value is a BatchMapPromise
 *
 * @param value - Value to check
 * @returns true if value is a BatchMapPromise instance
 */
export function isBatchMapPromise(value: unknown): value is BatchMapPromise<unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    BATCH_MAP_SYMBOL in value &&
    (value as Record<symbol, unknown>)[BATCH_MAP_SYMBOL] === true
  )
}
