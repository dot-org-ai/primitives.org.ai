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
import { BudgetExceededError } from './budget.js'
import { countGroup } from './budget-calls.js'
import {
  createBatch,
  getBatchAdapter,
  getFlexAdapter,
  NO_ANSWER,
  type BatchItem,
  type BatchResult,
} from './batch-queue.js'
import { tryParseJson } from './batch/provider.js'
import { generateObject, generateText } from './generate.js'
import { BlockedAnswerError } from './blocked-answer.js'
import { completeText, OutputLimitError } from './output-limit.js'
import type { SimpleSchema } from './schema.js'
import { isZodSchema } from './type-guards.js'
import { assertFilled, createPlaceholder, promisesIn, promptText } from './prompt.js'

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
  /** The schema for the fields that the callback read */
  schema: () => SimpleSchema
  /** Whether the callback read fields of the answer, so that it is of no use without them */
  needsFields: () => boolean
  /** Takes what the model generated as the answer of the promise, and gives that */
  accept: (generated: unknown) => unknown
  /** Leaves the promise without a value, so that nobody asks the model again */
  acceptNothing: (error: unknown) => void
  /** Whether an earlier run has the answer */
  hasAnswer: () => boolean
  /** Whether the callback asked the model itself, such as with `await` or `.then()` */
  isAsked: () => boolean
  /** The map asks for it, unless the callback did. The callback did if it asks before this. */
  reserve: () => void
  /** From now on, who needs the answer waits for this map to accept one */
  claim: () => void
  /** The map is done. Who still waits gets the error, and a new run asks again. */
  release: (error: unknown) => void
}

/** An operation with its final prompt, or with its answer if another operation needed that */
interface PreparedOperation {
  id: string
  itemIndex: number
  opIndex: number
  op: CapturedOperation
  prompt: string
  /** None for a text */
  schema?: SimpleSchema
  system?: string
  answer?: { value: unknown }
  /** The callback asked for it, so it is not asked again */
  isAsked?: boolean
}

/** The schema of an operation without a source */
const DEFAULT_SCHEMAS: Record<CapturedOperation['type'], SimpleSchema | undefined> = {
  text: undefined,
  boolean: { answer: 'true | false' },
  list: { items: ['List items'] },
  object: { result: 'The result' },
}

/** The value for what a model generated */
function finishOperation({ type, source, finish }: CapturedOperation, generated: unknown): unknown {
  if (source) return source.accept(generated)
  const { answer, items } = (generated ?? {}) as { answer?: unknown; items?: unknown }
  if (type === 'boolean') return answer === 'true' || answer === true
  if (type === 'list') return items
  return finish ? finish(generated, true) : generated
}

/** The words that a model says for a boolean */
const BOOLEANS: Record<string, boolean> = { true: true, yes: true, false: false, no: false }

/**
 * What a model gave for an operation, in the form that its schema asks for. Some providers ignore the
 * schema, and give a text or another object. Throws if that does not say the answer.
 */
function checkedAnswer(
  { type, source }: CapturedOperation,
  generated: unknown,
  schema?: SimpleSchema
): unknown {
  if (type === 'text') return generated
  const checked = (answer: unknown): unknown => {
    const missing = schema && source?.needsFields() ? missingField(schema, answer) : undefined
    if (missing === undefined) return answer
    throw new Error(`The answer of the model has no "${missing}": ${describe(generated)}`)
  }
  if (type === 'object') {
    const isPlainList =
      Array.isArray(generated) && isObject(schema) && Object.keys(schema).join() === 'items'
    return checked(isPlainList ? { items: generated } : generated)
  }
  const field = type === 'boolean' ? 'answer' : 'items'
  let value = typeof generated === 'string' ? tryParseJson(generated, true) : generated
  if (isObject(value)) {
    const fields = Object.values(value)
    if (field in value) value = value[field]
    // The only field is the answer, whatever its name
    else value = fields.length === 1 ? fields[0] : undefined
  }
  if (type === 'boolean' && typeof value === 'string') {
    const word = value
      .replace(/^[\s"'`*]+/, '')
      .replace(/(?<![\s"'`*.!])[\s"'`*.!]+$/, '')
      .toLowerCase()
    value = Object.hasOwn(BOOLEANS, word) ? BOOLEANS[word] : undefined
  }
  if (type === 'list' ? Array.isArray(value) : typeof value === 'boolean') {
    return type === 'list' ? checked({ [field]: value }) : { [field]: value }
  }
  throw new Error(`The answer of the model is no ${type}: ${describe(generated)}`)
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The path of the first field of a schema that an answer does not have */
function missingField(schema: SimpleSchema, value: unknown, path = ''): string | undefined {
  // A Zod schema may have optional fields
  if (isZodSchema(schema)) return undefined
  const [item] = Array.isArray(schema) ? (schema as SimpleSchema[]) : []
  if (isObject(item)) {
    if (!Array.isArray(value)) return path
    for (const [i, each] of value.entries()) {
      const missing = missingField(item, each, `${path}[${i}]`)
      if (missing !== undefined) return missing
    }
    return undefined
  }
  if (!isObject(schema)) return value === undefined ? path : undefined
  for (const [key, inner] of Object.entries(schema)) {
    const field = path ? `${path}.${key}` : key
    const missing = missingField(inner, isObject(value) ? value[key] : undefined, field)
    if (missing !== undefined) return missing
  }
  return undefined
}

/** The start of what a model gave, for an error */
const describe = (generated: unknown): string =>
  String(typeof generated === 'string' ? generated : JSON.stringify(generated)).slice(0, 200)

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

/** The object that a callback returned, while the answers go into it */
interface Filling {
  /** What went wrong with promises in it. Their places are undefined. */
  failures: unknown[]
  /** Whether maps in it may ask the model. After a failure, no more. */
  startsMaps: boolean
  /** The copy of each object, also of one in itself */
  copies: Map<unknown, unknown>
  /** Gets the maps in it that failed */
  failedMaps: Set<BatchMapPromise<unknown>>
}

/**
 * A value with the values of its promises, in arrays and plain objects at any depth. A promise of an
 * operation has its answer by now. A map in it that fails gives the results that it has.
 */
async function withAnswers(value: unknown, filling: Filling): Promise<unknown> {
  const { copies, failures, startsMaps } = filling
  const promises = promisesIn(value)
  if (promises.length === 0) return value
  if (promises[0] === value) {
    const isMap = isBatchMapPromise(value)
    if (isMap && !startsMaps && !value.isStarted) return undefined
    let settled: unknown
    try {
      settled = await (value as PromiseLike<unknown>)
    } catch (error) {
      failures.push(error)
      if (isMap) filling.failedMaps.add(value)
      return isMap ? resultsOf(error) : undefined
    }
    return withAnswers(settled, filling)
  }
  if (copies.has(value)) return copies.get(value)
  const copy = (Array.isArray(value) ? [] : {}) as Record<string, unknown>
  copies.set(value, copy)
  await Promise.all(
    Object.entries(value as object).map(async ([key, child]) => {
      // Before the value is there, to keep the order of the keys
      copy[key] = undefined
      copy[key] = await withAnswers(child, filling)
    })
  )
  return copy
}

/** The results that the error of a map has */
function resultsOf(error: unknown): unknown[] | undefined {
  const results = error instanceof Error && (error as { results?: unknown }).results
  return Array.isArray(results) ? results : undefined
}

/**
 * What a callback of `.map()` returns, with the answers in it: each promise is its value, in arrays
 * and objects at any depth.
 */
export type Answers<T> = T extends PromiseLike<infer V>
  ? Answers<V>
  : T extends ((...args: never[]) => unknown) | Date | Map<unknown, unknown> | Set<unknown>
  ? T
  : T extends object
  ? { [K in keyof T]: Answers<T[K]> }
  : T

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

  /** What the callback returned for each item, with the promises of the operations in it */
  private _returned: unknown[]

  /** Cached resolver promise */
  private _resolver: Promise<T[]> | null = null

  /** The run that goes on now */
  private _run: Promise<T[]> | null = null

  /** The maps in this one that failed, and run again when this one does */
  private _failedMaps = new Set<BatchMapPromise<unknown>>()

  /** Whether it warned of an `await` in the callback */
  private _hasWarned = false

  constructor(
    items: unknown[],
    operations: CapturedOperation[][],
    options: BatchMapOptions = {},
    returned: unknown[] = []
  ) {
    this._items = items
    this._operations = operations
    this._options = options
    this._returned = returned
  }

  /**
   * Get the number of items in the batch
   */
  get size(): number {
    return this._items.length
  }

  /** Whether somebody waits for the results, so that the model is asked */
  get isStarted(): boolean {
    return this._resolver !== null
  }

  /**
   * Resolve the batch. After a failure, this asks again for what failed, and only for that. What the
   * callback itself waited for stays failed, because its own promise has the error for good.
   */
  async resolve(): Promise<T[]> {
    this._run ??= this._runOnce().finally(() => {
      this._run = null
    })
    return this._run
  }

  private async _runOnce(): Promise<T[]> {
    for (const map of this._failedMaps) map._resolver = null
    this._failedMaps.clear()
    let failure: unknown = new Error('The map ended without this answer')
    try {
      return await this._resolve()
    } catch (error) {
      failure = error
      throw error
    } finally {
      for (const { source } of this._operations.flat()) source?.release(failure)
    }
  }

  private async _resolve(): Promise<T[]> {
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
   * Execute via the flex adapter: one request for each item, faster than a batch and at the full price
   * Available for OpenAI and AWS Bedrock
   */
  private async _resolveViaFlex(): Promise<T[]> {
    const provider = getProvider()
    const model = getModel()
    const operations = await this._withResultsOnFailure(() => this._prepare())
    this._warnOfAsked(operations)
    const batchItems = this._toBatchItems(operations, model)
    if (batchItems.length === 0) return this._reconstructResults([], operations)

    // Throws if the budget has nothing left
    const budget = await this._withResultsOnFailure(async () => countGroup(model, provider))

    // Only what asks the provider: an error in the results must not send everything again
    let results: BatchResult[]
    try {
      const adapter = getFlexAdapter(provider)

      // Submit via flex adapter
      results = await budget.run(() => adapter.submitFlex(batchItems, { model }))
    } catch {
      // Flex adapter not available, fall back to batch or immediate
      getLogger().warn(`Flex adapter not available, falling back to batch API`)
      return this._resolveViaBatchAPI()
    }
    budget.record(results, new Map(batchItems.map((item) => [item.id, item])))
    return this._reconstructResults(results, operations)
  }

  /**
   * Execute via the batch adapter (deferred, half price at OpenAI and Anthropic)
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
    const operations = await this._withResultsOnFailure(() => this._prepare())
    this._warnOfAsked(operations)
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

    const results = await this._withResultsOnFailure(async () => (await batch.submit()).completion)

    // Reconstruct the results array
    return this._reconstructResults(results, operations)
  }

  /**
   * Runs a part of a run before it has the results of the batch. If that fails, the error has what is there:
   * answers that another prompt needed, those of an earlier run, and what the callback asked itself.
   */
  private async _withResultsOnFailure<R>(run: () => Promise<R>): Promise<R> {
    try {
      return await run()
    } catch (error) {
      // First for all, so that nobody asks for them or waits for them below
      for (const { source } of this._operations.flat()) {
        if (source && !source.hasAnswer() && !source.isAsked()) source.acceptNothing(error)
      }
      const results = await Promise.all(
        this._operations.map(async (operations, itemIndex) => {
          const isReturned = this._returned[itemIndex] !== undefined
          const answers = await Promise.all(
            operations.map(({ source }) =>
              isReturned ? undefined : source?.resolve().catch(() => undefined)
            )
          )
          return (await this._resultOf(itemIndex, answers, false)).result
        })
      )
      throw withResults(error, results)
    }
  }

  /** Every operation with its final prompt. Throws before anything is sent if a value is missing. */
  private async _prepare(
    items: Iterable<number> = this._items.keys()
  ): Promise<PreparedOperation[]> {
    const prepared: PreparedOperation[] = []
    const indexes = [...items]
    // Those before an answer that another prompt needs, which also asks for it
    for (const index of indexes) {
      for (const op of this._operations[index] ?? []) if (op.isNeeded) op.source?.reserve()
    }
    for (const itemIndex of indexes) {
      for (const [opIndex, op] of (this._operations[itemIndex] ?? []).entries()) {
        const id = `item_${itemIndex}_op_${opIndex}`
        prepared.push({ id, itemIndex, opIndex, op, ...(await this._prepareOne(op, itemIndex)) })
      }
    }
    // Only now, because a prompt above can wait for one of these. An `await` after this waits for us.
    for (const each of prepared) {
      if (each.answer) continue
      if (each.op.source?.isAsked()) each.isAsked = true
      else each.op.source?.claim()
    }
    return prepared
  }

  /** The batch cannot have what the callback awaits, because it goes out after all the callbacks */
  private _warnOfAsked(operations: PreparedOperation[]): void {
    const count = operations.filter(({ isAsked }) => isAsked).length
    if (count === 0 || this._hasWarned) return
    this._hasWarned = true
    getLogger().warn(
      `${count} of ${operations.length} requests of .map() were sent on their own, at the full price, ` +
        'because the callback uses await, .then(), Promise.all() or .stream(). Return the promises instead.'
    )
  }

  /**
   * The answer to what the callback asked itself. It is only needed if the callback returned nothing:
   * else the answer, or the error, is in what it returned, unless the callback handled that.
   */
  private async _askedAnswer({ op, itemIndex }: PreparedOperation): Promise<unknown> {
    return this._returned[itemIndex] === undefined ? op.source?.resolve() : undefined
  }

  private async _prepareOne(
    op: CapturedOperation,
    itemIndex: number
  ): Promise<Omit<PreparedOperation, 'id' | 'itemIndex' | 'opIndex' | 'op'>> {
    if (op.source && (op.isNeeded || op.source.hasAnswer())) {
      return { prompt: op.prompt, answer: { value: await op.source.resolve() } }
    }
    const text = op.source ? await op.source.fillPrompt() : op.prompt
    // Replaced by a function, because `$&` in a string has a meaning
    const prompt = text.replaceAll(op.itemPlaceholder, () => promptText(this._items[itemIndex]))
    const system = op.system ?? (op.type === 'boolean' ? 'Answer with true or false.' : undefined)
    assertFilled(prompt, system)
    // The fields are known only now, after the callback
    const schema =
      op.type === 'text' ? undefined : op.source?.schema() ?? op.schema ?? DEFAULT_SCHEMAS[op.type]
    return { prompt, ...(schema && { schema }), ...(system !== undefined && { system }) }
  }

  private _toBatchItems(operations: PreparedOperation[], model: string): BatchItem[] {
    return operations
      .filter(({ answer, isAsked }) => !answer && !isAsked)
      .map(({ id, op, prompt, schema, system }) => ({
        id,
        prompt,
        ...(schema !== undefined && { schema }),
        options: {
          model,
          ...(system !== undefined && { system }),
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
          operations.map((operation) => {
            if (operation.isAsked) return this._askedAnswer(operation)
            return operation.answer
              ? operation.answer.value
              : this._executeOperation(operation, model)
          })
        )
        const failure = settled.find((each) => each.status === 'rejected')
        const answers = settled.map((each, i) => {
          if (each.status === 'fulfilled') return each.value
          operations[i]!.op.source?.acceptNothing(each.reason)
          return undefined
        })
        const { result, failures } = await this._resultOf(itemIndex, answers, !failure)
        results[itemIndex] = result
        // The first failure counts, not one of the result without it
        if (failure) throw failure.reason
        if (failures.length > 0) throw failures[0]
      } catch (error) {
        throw withResults(error, results)
      }
    }

    return results
  }

  /**
   * Execute a single operation
   */
  private async _executeOperation(
    { op, prompt, schema, system }: PreparedOperation,
    model: string
  ): Promise<unknown> {
    const options = {
      model,
      prompt,
      ...(system !== undefined && { system }),
      ...(op.maxTokens !== undefined && { maxTokens: op.maxTokens }),
    }
    const generated =
      schema === undefined
        ? completeText(await generateText(options), op.maxTokens)
        : (await generateObject({ ...options, schema })).object
    return finishOperation(op, checkedAnswer(op, generated, schema))
  }

  /**
   * Reconstruct results from batch response. Throws if an item failed, as when each one is asked
   * for immediately. The error has the results of the others, which are paid for.
   */
  private async _reconstructResults(
    batchResults: BatchResult[],
    prepared: PreparedOperation[]
  ): Promise<T[]> {
    const byId = new Map(batchResults.map((result) => [result.id, result]))
    const answers: unknown[][] = this._items.map(() => [])
    const failed: Array<{
      op?: CapturedOperation
      error?: string
      cutOff?: string
      result?: unknown
      cause?: unknown
    }> = []
    // The callback can have waited for an answer that failed, and then fails with the same error
    const causes = new Set<unknown>()
    const failedWith = (cause: unknown, op?: CapturedOperation) => {
      if (causes.has(cause)) return
      causes.add(cause)
      failed.push({
        ...(op && { op }),
        error: cause instanceof Error ? cause.message : String(cause),
        cause,
      })
    }

    for (const { id, itemIndex, opIndex, op, schema, answer, isAsked } of prepared) {
      if (isAsked) continue
      let item = byId.get(id)
      // An empty text is an answer only where a text is wanted
      const isEmpty = item?.result === undefined || (op.type !== 'text' && item.result === '')
      if (item?.status === 'completed' && isEmpty) {
        item = { ...item, status: 'failed', error: NO_ANSWER }
      }
      let value: unknown
      if (answer) value = answer.value
      else {
        let error: unknown
        try {
          if (item?.status === 'completed')
            value = finishOperation(op, checkedAnswer(op, item.result, schema))
          else {
            failed.push({ ...item, op })
            error = new Error(item?.error ?? 'The provider returned no result')
            causes.add(error)
          }
        } catch (cause) {
          // The answer does not fit, such as an option that does not exist
          failedWith(cause, op)
          error = cause
        }
        if (value === undefined) op.source?.acceptNothing(error)
      }
      answers[itemIndex]![opIndex] = value
    }
    // After the others, which these can wait for
    for (const operation of prepared.filter(({ isAsked }) => isAsked)) {
      const { itemIndex, opIndex, op } = operation
      answers[itemIndex]![opIndex] = await this._askedAnswer(operation).catch((cause) => {
        failedWith(cause, op)
      })
    }

    const startsMaps = failed.length === 0
    const filled = await Promise.all(
      answers.map((own, itemIndex) => this._resultOf(itemIndex, own, startsMaps))
    )
    for (const { failures } of filled) for (const cause of failures) failedWith(cause)
    const results = filled.map(({ result }) => result)

    const cut = failed.find(({ cutOff }) => cutOff)
    if (cut) {
      const { op, cutOff: reason, result } = cut
      const text = typeof result === 'string' ? result : undefined
      throw new OutputLimitError({ text, maxTokens: op?.maxTokens, reason, results })
    }
    if (failed.length > 0) {
      // Nothing more can be sent, so this one matters most
      const first = failed.find(({ cause }) => cause instanceof BudgetExceededError) ?? failed[0]!
      const reason = first.error ?? 'The provider returned no result'
      // The other promises in the result are no requests of this map
      const count = `${failed.length} of ${prepared.length} requests failed`
      const message = `${prepared.length > 0 ? count : 'A promise in the result failed'}: ${reason}`
      throw errorAround(first.cause, message, results)
    }
    return results as T[]
  }

  /**
   * The result for an item: what the callback returned, with the answers in it. If it returned
   * nothing, the only answer, or an object with all of them by number. `failures` are those of other
   * promises in it.
   */
  private async _resultOf(
    itemIndex: number,
    answers: unknown[],
    startsMaps: boolean
  ): Promise<{ result: T; failures: unknown[] }> {
    const filling: Filling = {
      failures: [],
      startsMaps,
      copies: new Map(),
      failedMaps: this._failedMaps,
    }
    const returned = this._returned[itemIndex]
    let result: unknown
    if (returned !== undefined) result = await withAnswers(returned, filling)
    else if (answers.length <= 1) result = answers[0]
    else result = Object.fromEntries(answers.map((answer, i) => [`op_${i}`, answer]))
    return { result: result as T, failures: filling.failures }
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

/** An error of the same class as its cause, if that says what to do about it, with other results */
function errorAround(cause: unknown, message: string, results: unknown[]): Error {
  let outer = new Error(message, { cause })
  if (cause instanceof BudgetExceededError) {
    const { type, limit, current, requested } = cause
    outer = new BudgetExceededError(message, type, limit, current, requested)
  } else if (cause instanceof BlockedAnswerError) {
    outer = new BlockedAnswerError(message, cause)
  } else if (cause instanceof OutputLimitError) {
    const { text, reason, usage, providerMetadata } = cause
    outer = new OutputLimitError({ text, reason })
    Object.assign(outer, {
      ...(usage !== undefined && { usage }),
      ...(providerMetadata !== undefined && { providerMetadata }),
    })
  }
  return Object.assign(outer, { message, cause, results })
}

/** The error of a run, with the results of the other items in their places */
function withResults(error: unknown, results: unknown[]): unknown {
  try {
    if (resultsOf(error)) {
      // Of a map in this one, whose error keeps its own results
      return errorAround(error, (error as Error).message, results)
    }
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
): BatchMapPromise<Answers<U>> {
  const allOperations: CapturedOperation[][] = []
  const returned: unknown[] = []

  for (let i = 0; i < items.length; i++) {
    const item = items[i] as T

    // Enter recording mode. This map can be in the callback of another, which goes on after it.
    const outer = [isRecording, currentItemPlaceholder, capturedOperations] as const
    isRecording = true
    currentItemPlaceholder = createPlaceholder('item')
    capturedOperations = []

    try {
      // Execute the callback to capture operations
      const result = callback(item, i)
      returned.push(result)
      // A rejection is reported when the result needs the value
      for (const each of promisesIn(result)) if (each instanceof Promise) each.catch(() => {})

      // Operations should have been captured via captureOperation()
      allOperations.push([...capturedOperations])
    } finally {
      // Exit recording mode
      ;[isRecording, currentItemPlaceholder, capturedOperations] = outer
    }
  }

  const operations = allOperations.flat()
  const used = new Set(operations.flatMap(({ source }) => source?.uses ?? []))
  for (const operation of operations) {
    if (operation.source && used.has(operation.source.promise)) operation.isNeeded = true
  }

  return new BatchMapPromise<Answers<U>>(items, allOperations, options, returned)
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
