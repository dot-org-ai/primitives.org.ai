/**
 * AIPromise Database Layer
 *
 * Brings promise pipelining, destructuring schema inference, and batch
 * processing to database operations—just like ai-functions.
 *
 * @example
 * ```ts
 * // Chain without await
 * const leads = db.Lead.list()
 * const enriched = await leads.map(lead => ({
 *   lead,
 *   customer: lead.customer,        // Batch loaded
 *   orders: lead.customer.orders,   // Batch loaded
 * }))
 *
 * // Destructure for projections
 * const { name, email } = await db.Lead.first()
 * ```
 *
 * @packageDocumentation
 */

import { Semaphore } from './memory-provider.js'
import { makeCacheKey } from './dataloader.js'
import type { DBProvider } from './schema.js'
import {
  extractEntityId,
  extractMarkerType,
  isEntityArray,
  isPlainObject,
  asCallback,
  asPredicate,
  asComparator,
  getSymbolProperty,
  asItem,
} from './type-guards.js'
import { EntityNotFoundError } from './errors.js'

// Provider resolver - will be set by schema.ts
let providerResolver: (() => Promise<DBProvider>) | null = null

/**
 * Set the provider resolver function (called from schema.ts)
 */
export function setProviderResolver(resolver: () => Promise<DBProvider>): void {
  providerResolver = resolver
}

// Schema info for batch loading - stores relation field info for entity types
// Maps entityType -> fieldName -> relatedType
let schemaRelationInfo: Map<string, Map<string, string>> | null = null

/**
 * Set schema relation info for batch loading nested relations
 * Called from schema.ts when DB() is initialized
 */
export function setSchemaRelationInfo(info: Map<string, Map<string, string>>): void {
  schemaRelationInfo = info
}

// =============================================================================
// Types
// =============================================================================

/** Symbol to identify DBPromise instances */
export const DB_PROMISE_SYMBOL = Symbol.for('db-promise')

/** Symbol to get raw promise */
export const RAW_DB_PROMISE_SYMBOL = Symbol.for('db-promise-raw')

interface ReadContext {
  getProvider(): Promise<DBProvider>
  relationInfo: Map<string, Map<string, string>>
}

/** Options for DBPromise creation */
export interface DBPromiseOptions<T> {
  readContext?: ReadContext | undefined
  /** The entity type */
  type?: string
  /** Parent promise (for relationship chains) */
  parent?: DBPromise<unknown>
  /** Property path from parent */
  propertyPath?: string[]
  /** Executor function */
  executor: () => Promise<T>
  /** @deprecated Batch recording is scoped to each map call. */
  batchContext?: BatchContext
  /** Actions API for persistence (injected by wrapEntityOperations) */
  actionsAPI?: ForEachActionsAPI
}

/** Batch context for recording map operations */
interface BatchContext {
  items: unknown[]
  recordings: Map<string, PropertyRecording>
}

/** Recording of property accesses */
interface PropertyRecording {
  paths: Set<string>
  relations: Map<string, RelationRecording>
}

/** Recording of relation accesses */
interface RelationRecording {
  type: string
  isArray: boolean
  nestedPaths: Set<string>
  /** Nested relations accessed on this relation (e.g., customer.address where address is a relation) */
  nestedRelations: Map<string, RelationRecording>
}

// =============================================================================
// ForEach Types - For large-scale, slow operations
// =============================================================================

/**
 * Progress info for forEach operations
 */
export interface ForEachProgress {
  /** Current item index (0-based) */
  index: number
  /** Total items (if known) */
  total?: number
  /** Number of items completed */
  completed: number
  /** Number of items failed */
  failed: number
  /** Number of items skipped */
  skipped: number
  /** Current item being processed */
  current?: unknown
  /** Elapsed time in ms */
  elapsed: number
  /** Estimated time remaining in ms (if total known) */
  remaining?: number
  /** Items per second */
  rate: number
}

/**
 * Error handling result
 */
export type ForEachErrorAction = 'continue' | 'retry' | 'skip' | 'stop'

/**
 * Actions API interface for persistence (internal)
 */
export interface ForEachActionsAPI {
  create(data: { type: string; data: unknown; total?: number }): Promise<{ id: string }>
  get(id: string): Promise<ForEachActionState | null>
  update(id: string, updates: Partial<ForEachActionState>): Promise<unknown>
}

/**
 * Action state for forEach persistence
 */
export interface ForEachActionState {
  id: string
  type: string
  status: 'pending' | 'active' | 'completed' | 'failed' | 'cancelled'
  progress?: number
  total?: number
  data: {
    /** IDs of items that have been processed */
    processedIds?: string[]
    [key: string]: unknown
  }
  result?: ForEachResult
  error?: string
}

/**
 * Options for forEach operations
 *
 * @example
 * ```ts
 * // Simple
 * await db.Lead.forEach(lead => console.log(lead.name))
 *
 * // With concurrency
 * await db.Lead.forEach(async lead => {
 *   await processLead(lead)
 * }, { concurrency: 10 })
 *
 * // Persist progress (survives crashes)
 * await db.Lead.forEach(processLead, { persist: true })
 *
 * // Resume from where we left off
 * await db.Lead.forEach(processLead, { resume: 'action-123' })
 * ```
 */
export interface ForEachOptions<T = unknown> {
  /**
   * Maximum concurrent operations (default: 1)
   */
  concurrency?: number

  /**
   * @deprecated Kept for compatibility. DBPromise resolves the full list before iteration.
   */
  batchSize?: number

  /**
   * Maximum retries per item (default: 0)
   */
  maxRetries?: number

  /**
   * Delay between retries in ms, or function for backoff (default: 1000)
   */
  retryDelay?: number | ((attempt: number) => number)

  /**
   * Progress callback
   */
  onProgress?: (progress: ForEachProgress) => void

  /**
   * Error handling: 'continue' | 'retry' | 'skip' | 'stop' (default: 'continue')
   */
  onError?:
    | ForEachErrorAction
    | ((error: Error, item: T, attempt: number) => ForEachErrorAction | Promise<ForEachErrorAction>)

  /**
   * Called when an item completes
   */
  onComplete?: (item: T, result: unknown, index: number) => void | Promise<void>

  /**
   * AbortController signal
   */
  signal?: AbortSignal

  /**
   * Timeout per item in ms
   */
  timeout?: number

  /**
   * Persist progress to actions (survives crashes)
   * - `true`: Auto-name action as "{Entity}.forEach"
   * - `string`: Custom action name
   */
  persist?: boolean | string

  /**
   * Resume from existing action ID (skips already-processed items)
   */
  resume?: string

  /**
   * Filter entities before processing
   */
  where?: Record<string, unknown>
}

/**
 * Result of forEach operation
 */
export interface ForEachResult {
  /** Total items processed */
  total: number
  /** Items completed successfully */
  completed: number
  /** Items that failed */
  failed: number
  /** Items skipped */
  skipped: number
  /** Total elapsed time in ms */
  elapsed: number
  /** Errors encountered (if any) */
  errors: Array<{ item: unknown; error: Error; index: number }>
  /** Was the operation cancelled? */
  cancelled: boolean
  /** Action ID if persistence was enabled */
  actionId?: string
}

// =============================================================================
// DBPromise Implementation
// =============================================================================

/**
 * DBPromise - Promise pipelining for database operations
 *
 * Like AIPromise but for database queries. Enables:
 * - Property access tracking for projections
 * - Batch relationship loading
 * - .map() for processing arrays efficiently
 */
export class DBPromise<T> implements PromiseLike<T> {
  readonly [DB_PROMISE_SYMBOL] = true

  private _options: DBPromiseOptions<T>
  private _accessedProps = new Set<string>()
  private _propertyPath: string[]
  private _resolver: Promise<T> | null = null
  private _isResolved = false

  constructor(options: DBPromiseOptions<T>) {
    this._options = options
    this._propertyPath = options.propertyPath || []

    // Return proxy for property tracking
    return new Proxy(this, DB_PROXY_HANDLERS) as DBPromise<T>
  }

  /** Get accessed properties */
  get accessedProps(): Set<string> {
    return this._accessedProps
  }

  /** Get property path */
  get path(): string[] {
    return this._propertyPath
  }

  /** Check if resolved */
  get isResolved(): boolean {
    return this._isResolved
  }

  /** Share a single read across all projections, including concurrent ones. */
  resolve(): Promise<T> {
    this._resolver ??= Promise.resolve().then(async () => {
      const { parent, executor, readContext } = this._options
      const result =
        parent && this.path.length
          ? await getNestedValue(await parent.resolve(), this.path)
          : await executor()
      const value = Array.isArray(result) ? createBatchLoadingArray(result, readContext) : result
      this._isResolved = true
      return value as T
    })
    return this._resolver
  }

  private derive<U>(transform: (value: T) => U): DBPromise<U> {
    const { type, readContext, actionsAPI } = this._options
    return new DBPromise<U>({
      ...(type !== undefined && { type }),
      ...(actionsAPI !== undefined && { actionsAPI }),
      readContext,
      executor: async () => transform(await this.resolve()),
    })
  }

  /**
   * Map over array results with batch optimization
   *
   * @example
   * ```ts
   * const customers = db.Customer.list()
   * const withOrders = await customers.map(customer => ({
   *   name: customer.name,
   *   orders: customer.orders,      // Batch loaded!
   *   total: customer.orders.length,
   * }))
   * ```
   */
  map<U>(callback: (item: T extends (infer I)[] ? I : T, index: number) => U): DBPromise<U[]> {
    return this.derive((items) => {
      if (!Array.isArray(items)) throw new Error('Cannot map over non-array result')
      // resolve() already equipped the array with the same batched map as an awaited list.
      return items.map(asCallback(callback))
    })
  }

  filter(predicate: (item: T extends (infer I)[] ? I : T, index: number) => boolean): DBPromise<T> {
    return this.derive((items) =>
      Array.isArray(items) ? (items.filter(asPredicate(predicate)) as T) : items
    )
  }

  sort(
    compareFn?: (a: T extends (infer I)[] ? I : T, b: T extends (infer I)[] ? I : T) => number
  ): DBPromise<T> {
    return this.derive((items) =>
      Array.isArray(items) ? ([...items].sort(asComparator(compareFn)) as T) : items
    )
  }

  limit(n: number): DBPromise<T> {
    return this.derive((items) => (Array.isArray(items) ? (items.slice(0, n) as T) : items))
  }

  first(): DBPromise<T extends (infer I)[] ? I | null : T> {
    return this.derive((items) => (Array.isArray(items) ? items[0] ?? null : items))
  }

  /**
   * Process each item with concurrency control, progress tracking, and error handling
   *
   * Designed for large-scale operations like AI generations or workflows.
   *
   * @example
   * ```ts
   * // Simple - process sequentially
   * await db.Lead.list().forEach(async lead => {
   *   await processLead(lead)
   * })
   *
   * // With concurrency and progress
   * await db.Lead.list().forEach(async lead => {
   *   const analysis = await ai`analyze ${lead}`
   *   await db.Lead.update(lead.$id, { analysis })
   * }, {
   *   concurrency: 10,
   *   onProgress: p => console.log(`${p.completed}/${p.total} (${p.rate}/s)`),
   * })
   *
   * // With error handling and retries
   * const result = await db.Order.list().forEach(async order => {
   *   await sendInvoice(order)
   * }, {
   *   concurrency: 5,
   *   maxRetries: 3,
   *   retryDelay: attempt => 1000 * Math.pow(2, attempt),
   *   onError: (err, order) => err.code === 'RATE_LIMIT' ? 'retry' : 'continue',
   * })
   *
   * console.log(`Sent ${result.completed}, failed ${result.failed}`)
   * ```
   */
  async forEach<U>(
    callback: (item: T extends (infer I)[] ? I : T, index: number) => U | Promise<U>,
    options: ForEachOptions<T extends (infer I)[] ? I : T> = {}
  ): Promise<ForEachResult> {
    const {
      concurrency = 1,
      maxRetries = 0,
      retryDelay = 1000,
      onProgress,
      onError = 'continue',
      onComplete,
      signal,
      timeout,
      persist,
      resume,
    } = options

    const startTime = Date.now()
    const errors: ForEachResult['errors'] = []
    let completed = 0
    let failed = 0
    let skipped = 0
    let cancelled = false
    let actionId: string | undefined

    // Persistence state
    let processedIds = new Set<string>()
    let persistCounter = 0
    const getItemId = (item: unknown): string => extractEntityId(item) ?? String(item)

    // Get actions API from options (injected by wrapEntityOperations)
    const actionsAPI = this._options.actionsAPI

    // Initialize persistence if enabled
    if (persist || resume) {
      if (!actionsAPI) {
        throw new Error(
          'Persistence requires actions API - use db.Entity.forEach instead of db.Entity.list().forEach'
        )
      }

      // Auto-generate action type from entity name
      const actionType =
        typeof persist === 'string' ? persist : `${this._options.type ?? 'unknown'}.forEach`

      if (resume) {
        // Resume from existing action
        const existingAction = await actionsAPI.get(resume)
        if (existingAction) {
          actionId = existingAction.id
          processedIds = new Set(existingAction.data?.processedIds ?? [])
          await actionsAPI.update(actionId, { status: 'active' })
        } else {
          throw new EntityNotFoundError('Action', resume, 'resume')
        }
      } else {
        // Create new action
        const action = await actionsAPI.create({
          type: actionType,
          data: { processedIds: [] },
        })
        actionId = action.id
      }
    }

    // Resolve the items
    const items = await this.resolve()
    if (!Array.isArray(items)) {
      throw new Error('forEach can only be called on array results')
    }

    const total = items.length

    // Update action with total if persistence is enabled
    if ((persist || resume) && actionId && actionsAPI) {
      await actionsAPI.update(actionId, { total, status: 'active' })
    }

    // Helper to calculate progress
    const getProgress = (index: number, current?: unknown): ForEachProgress => {
      const elapsed = Date.now() - startTime
      const processed = completed + failed + skipped
      const rate = processed > 0 ? (processed / elapsed) * 1000 : 0
      const remaining = rate > 0 && total ? ((total - processed) / rate) * 1000 : undefined

      return {
        index,
        total,
        completed,
        failed,
        skipped,
        current,
        elapsed,
        ...(remaining !== undefined && { remaining }),
        rate,
      }
    }

    // Helper to persist progress
    const persistProgress = async (itemId: string): Promise<void> => {
      if ((!persist && !resume) || !actionId || !actionsAPI) return

      processedIds.add(itemId)
      persistCounter++

      // Persist every 10 items to reduce overhead
      if (persistCounter % 10 === 0) {
        await actionsAPI.update(actionId, {
          progress: completed + failed + skipped,
          data: { processedIds: Array.from(processedIds) },
        })
      }
    }

    // Helper to get retry delay
    const getRetryDelay = (attempt: number): number => {
      return typeof retryDelay === 'function' ? retryDelay(attempt) : retryDelay
    }

    // Helper to handle error - use asItem for type conversion
    const handleError = async (
      error: Error,
      item: unknown,
      attempt: number
    ): Promise<ForEachErrorAction> => {
      if (typeof onError === 'function') {
        return onError(error, asItem(item), attempt)
      }
      return onError
    }

    // Process a single item with retries
    const processItem = async (item: unknown, index: number): Promise<void> => {
      if (cancelled || signal?.aborted) {
        cancelled = true
        return
      }

      // Check if already processed (for resume)
      const itemId = getItemId(item)
      if (processedIds.has(itemId)) {
        skipped++
        return
      }

      let attempt = 0
      while (true) {
        try {
          // Create timeout wrapper if needed - use asCallback for type conversion
          let result: U
          const typedCallback = asCallback(callback)
          if (timeout) {
            const timeoutPromise = new Promise<never>((_, reject) => {
              setTimeout(() => reject(new Error(`Timeout after ${timeout}ms`)), timeout)
            })
            result = await Promise.race([
              Promise.resolve(typedCallback(item, index)),
              timeoutPromise,
            ])
          } else {
            result = await typedCallback(item, index)
          }

          // Success
          completed++
          await persistProgress(itemId)
          await onComplete?.(asItem(item), result, index)
          onProgress?.(getProgress(index, item))
          return
        } catch (error) {
          attempt++
          const action = await handleError(error as Error, item, attempt)

          switch (action) {
            case 'retry':
              if (attempt <= maxRetries) {
                await sleep(getRetryDelay(attempt))
                continue // Retry
              }
              // Fall through to continue if max retries exceeded
              failed++
              await persistProgress(itemId) // Still mark as processed
              errors.push({ item, error: error as Error, index })
              onProgress?.(getProgress(index, item))
              return

            case 'skip':
              skipped++
              onProgress?.(getProgress(index, item))
              return

            case 'stop':
              failed++
              await persistProgress(itemId)
              errors.push({ item, error: error as Error, index })
              cancelled = true
              return

            case 'continue':
            default:
              failed++
              await persistProgress(itemId)
              errors.push({ item, error: error as Error, index })
              onProgress?.(getProgress(index, item))
              return
          }
        }
      }
    }

    // Process items with concurrency
    try {
      if (concurrency === 1) {
        // Sequential processing
        for (let i = 0; i < items.length; i++) {
          if (cancelled || signal?.aborted) {
            cancelled = true
            break
          }
          await processItem(items[i], i)
        }
      } else {
        // Concurrent processing with semaphore
        const semaphore = new Semaphore(concurrency)
        const promises: Promise<void>[] = []

        for (let i = 0; i < items.length; i++) {
          if (cancelled || signal?.aborted) {
            cancelled = true
            break
          }

          const itemIndex = i
          const item = items[i]

          promises.push(
            semaphore.acquire().then(async (release) => {
              try {
                await processItem(item, itemIndex)
              } finally {
                release()
              }
            })
          )
        }

        await Promise.all(promises)
      }
    } finally {
      // Final persistence update
      if ((persist || resume) && actionId && actionsAPI) {
        const finalResult: ForEachResult = {
          total,
          completed,
          failed,
          skipped,
          elapsed: Date.now() - startTime,
          errors,
          cancelled,
          actionId,
        }

        const updatePayload: Partial<ForEachActionState> = {
          status: cancelled ? 'failed' : 'completed',
          progress: completed + failed + skipped,
          data: { processedIds: Array.from(processedIds) },
          result: finalResult,
        }
        const errorMessage = cancelled
          ? 'Cancelled'
          : errors.length > 0
          ? `${errors.length} items failed`
          : undefined
        if (errorMessage !== undefined) {
          updatePayload.error = errorMessage
        }
        await actionsAPI.update(actionId, updatePayload)
      }
    }

    return {
      total,
      completed,
      failed,
      skipped,
      elapsed: Date.now() - startTime,
      errors,
      cancelled,
      ...(actionId !== undefined && { actionId }),
    }
  }

  /**
   * Async iteration
   *
   * The yield casts use a local type alias because TypeScript cannot narrow
   * the conditional type `T extends (infer I)[] ? I : T` at runtime.
   */
  async *[Symbol.asyncIterator](): AsyncIterator<T extends (infer I)[] ? I : T> {
    type IterItem = T extends (infer I)[] ? I : T
    const items = await this.resolve()
    if (Array.isArray(items)) {
      for (const item of items) {
        yield item as IterItem
      }
    } else {
      yield items as IterItem
    }
  }

  /**
   * Promise interface - then()
   */
  then<TResult1 = T, TResult2 = never>(
    onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.resolve().then(onfulfilled, onrejected)
  }

  /**
   * Promise interface - catch()
   */
  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null
  ): Promise<T | TResult> {
    return this.then(null, onrejected)
  }

  /**
   * Promise interface - finally()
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
}

// =============================================================================
// Proxy Handlers
// =============================================================================

/**
 * Known DBPromise methods that need proxy handling.
 */
const DBPROMISE_METHODS = new Set([
  'map',
  'filter',
  'sort',
  'limit',
  'first',
  'forEach',
  'resolve',
  'then',
  'catch',
  'finally',
])

/**
 * Known internal properties that need proxy handling.
 */
const INTERNAL_PROPS = new Set(['accessedProps', 'path', 'isResolved'])

/**
 * Type-safe interface for accessing DBPromise internals in proxy context.
 */
interface DBPromiseInternals {
  _options: DBPromiseOptions<unknown>
  accessedProps: Set<string>
  path: string[]
  isResolved: boolean
  [key: string]: unknown
}

/**
 * Access a property on DBPromise by name, with type safety.
 */
function getDBPromiseProperty(target: DBPromise<unknown>, prop: string): unknown {
  return (target as unknown as DBPromiseInternals)[prop]
}

/**
 * Get and bind a method from DBPromise by name.
 */
function bindDBPromiseMethod(
  target: DBPromise<unknown>,
  prop: string
): (...args: unknown[]) => unknown {
  const method = getDBPromiseProperty(target, prop)
  if (typeof method === 'function') {
    return method.bind(target) as (...args: unknown[]) => unknown
  }
  throw new Error(`${prop} is not a method on DBPromise`)
}

/**
 * Proxy handlers for DBPromise property access tracking.
 *
 * Uses type-safe helper functions to access class methods and properties
 * from within the ProxyHandler where the target type is DBPromise<unknown>.
 */
const DB_PROXY_HANDLERS: ProxyHandler<DBPromise<unknown>> = {
  get(target, prop: string | symbol) {
    // Handle symbols - access internal symbol-keyed properties
    if (typeof prop === 'symbol') {
      if (prop === DB_PROMISE_SYMBOL) return true
      if (prop === RAW_DB_PROMISE_SYMBOL) return target
      if (prop === Symbol.asyncIterator) return target[Symbol.asyncIterator].bind(target)
      // Use getSymbolProperty for type-safe symbol access
      return getSymbolProperty(target, prop)
    }

    // Handle promise and DBPromise methods
    if (DBPROMISE_METHODS.has(prop)) {
      return bindDBPromiseMethod(target, prop)
    }

    // Handle internal properties - private properties and getters
    if (prop.startsWith('_') || INTERNAL_PROPS.has(prop)) {
      return getDBPromiseProperty(target, prop)
    }

    // Track property access
    target.accessedProps.add(prop)

    // Keep the full path for introspection. The executor reads just this
    // property after the immediate parent (including lazy relations) resolves.
    const internals = target as unknown as DBPromiseInternals
    const typeValue = internals._options?.type
    return new DBPromise<unknown>({
      readContext: internals._options.readContext,
      ...(typeValue !== undefined && { type: typeValue }),
      propertyPath: [...target.path, prop],
      executor: async () => {
        const parentValue = await target.resolve()
        return getNestedValue(parentValue, [prop])
      },
    })
  },

  set() {
    throw new Error('DBPromise properties are read-only')
  },

  deleteProperty() {
    throw new Error('DBPromise properties cannot be deleted')
  },
}

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Sleep helper
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Get nested value from object
 */
function getNestedValue(obj: unknown, path: string[]): unknown {
  let current = obj
  for (const key of path) {
    if (current === null || current === undefined) return undefined
    current = (current as Record<string, unknown>)[key]
  }
  return current
}

/**
 * Create an array that has a batch-loading map method
 * When .map() is called on the resolved array, it performs batch loading of relations
 */
function createBatchLoadingArray<T>(items: T[], readContext?: ReadContext): T[] {
  const batchArray = [...items]
  // Scalar projections have no relationships to discover. Preserve native map.
  if (!items.some((item) => item !== null && typeof item === 'object')) return batchArray

  // Override the map method to do batch loading only when needed
  // Returns synchronously when no relations are accessed (preserving native Array behavior)
  // Returns a Promise when relations need to be batch-loaded
  Object.defineProperty(batchArray, 'map', {
    value: function <U>(callback: (item: T, index: number) => U): U[] | Promise<U[]> {
      const items = this as T[]

      // Record all rows into the same tree. Two callbacks can follow the
      // same relation but read different fields several levels below it.
      const paths: RelationPaths = new Map()
      for (const [index, item] of items.entries()) {
        if (!isPlainObject(item) || !mayHaveRelations(item)) continue
        try {
          callback(createRecordingProxy(item, paths) as T, index)
        } catch {
          // A placeholder may lack the requested value. Run again with the real data below.
        }
      }

      // If no relations were accessed, run synchronously like native Array.map
      if (!paths.size) {
        try {
          return Array.from(items, callback)
        } catch (error) {
          return Promise.reject(error)
        }
      }

      return (async () => {
        const provider = await (readContext ? readContext.getProvider() : providerResolver?.())
        const loaded = provider
          ? await loadRelations(
              items,
              paths,
              provider,
              readContext?.relationInfo ?? schemaRelationInfo
            )
          : items
        return Array.from(loaded, (item, index) => callback(item as T, index))
      })()
    },
    writable: true,
    configurable: true,
    enumerable: false,
  })

  return batchArray
}

type RelationPaths = Map<string, RelationPaths>

function recordPath(paths: RelationPaths, field: string): RelationPaths {
  let nested = paths.get(field)
  if (!nested) {
    nested = new Map()
    paths.set(field, nested)
  }
  return nested
}

// After crossing a relation we only know the requested property names.
// The schema identifies which names are further relations once the row arrives.
function placeholder(paths: RelationPaths): unknown {
  return new Proxy(
    {},
    {
      get(_, prop) {
        if (typeof prop === 'string') return placeholder(recordPath(paths, prop))
        return undefined
      },
    }
  )
}

function isRelation(value: unknown): boolean {
  return (
    Boolean(extractMarkerType(value)) ||
    isEntityArray(value) ||
    (Array.isArray(value) && value.some(extractMarkerType))
  )
}

// Skip the recording pass for ordinary records without evaluating lazy getters.
function mayHaveRelations(item: Record<string, unknown>): boolean {
  return Object.keys(item).some((key) => {
    const field = Object.getOwnPropertyDescriptor(item, key)
    return Boolean(field?.get) || isRelation(field?.value)
  })
}

function createRecordingProxy(item: Record<string, unknown>, paths: RelationPaths): unknown {
  return new Proxy(item, {
    get(target, prop) {
      const value = Reflect.get(target, prop)
      if (typeof prop === 'symbol') return value
      if (isRelation(value)) {
        const nested = recordPath(paths, prop)
        return Array.isArray(value)
          ? Array.from(value, () => placeholder(nested))
          : placeholder(nested)
      }
      return value
    },
  })
}

/** Resolve each distinct typed reference once per field, then hydrate its requested children. */
async function loadRelations(
  items: unknown[],
  paths: RelationPaths,
  provider: DBProvider,
  relationInfo: ReadContext['relationInfo'] | null
): Promise<unknown[]> {
  if (!paths.size) return items
  const loaded = Array.from(items, (item) => (isPlainObject(item) ? { ...item } : item))
  for (const [field, children] of paths) {
    const requests = new Map<string, { type: string; id: string }>()
    const references = new Map<Record<string, unknown>, string[]>()
    for (const item of loaded) {
      if (!isPlainObject(item)) continue
      const value = item[field]
      const parentType = extractMarkerType(item)
      const target =
        extractMarkerType(value) ?? (parentType && relationInfo?.get(parentType)?.get(field))
      const keys: string[] = []
      for (const entry of Array.isArray(value) ? value : [value]) {
        const type = extractMarkerType(entry) ?? target
        if (!type) continue
        const id = extractEntityId(entry)
        if (!id) continue
        const key = makeCacheKey(type, id)
        keys.push(key)
        requests.set(key, { type, id })
      }
      if (keys.length) references.set(item, keys)
    }

    if (!requests.size) continue
    const rows = await Promise.all(
      Array.from(requests.values(), ({ type, id }) => provider.get(type, id))
    )
    const nested = await loadRelations(rows, children, provider, relationInfo)
    const targets = new Map(Array.from(requests.keys(), (key, i) => [key, nested[i]]))
    for (const [item, keys] of references) {
      const values = keys.map((key) => targets.get(key)).filter((value) => value != null)
      if (Array.isArray(item[field])) item[field] = values
      else if (values.length) item[field] = values[0]
    }
  }
  return loaded
}

// =============================================================================
// Check Functions
// =============================================================================

/**
 * Check if a value is a DBPromise
 */
export function isDBPromise(value: unknown): value is DBPromise<unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    DB_PROMISE_SYMBOL in value &&
    (value as Record<symbol, unknown>)[DB_PROMISE_SYMBOL] === true
  )
}

/**
 * Get the raw DBPromise from a proxied value
 */
export function getRawDBPromise<T>(value: DBPromise<T>): DBPromise<T> {
  return getSymbolProperty<DBPromise<T>>(value, RAW_DB_PROMISE_SYMBOL) ?? value
}

// =============================================================================
// Factory Functions
// =============================================================================

/**
 * Create a DBPromise for a list query
 */
export function createListPromise<T>(type: string, executor: () => Promise<T[]>): DBPromise<T[]> {
  return new DBPromise<T[]>({ type, executor })
}

/**
 * Create a DBPromise for a single entity query
 */
export function createEntityPromise<T>(
  type: string,
  executor: () => Promise<T | null>
): DBPromise<T | null> {
  return new DBPromise<T | null>({ type, executor })
}

/**
 * Create a DBPromise for a search query
 */
export function createSearchPromise<T>(type: string, executor: () => Promise<T[]>): DBPromise<T[]> {
  return new DBPromise<T[]>({ type, executor })
}

// =============================================================================
// Entity Operations Wrapper
// =============================================================================

// Import types for wrapEntityOperations
import type {
  ListOptions,
  SearchOptions,
  SemanticSearchOptions,
  HybridSearchOptions,
  CreateEntityOptions,
  DraftOptions,
  ResolveOptions,
  Draft,
  Resolved,
} from './schema/types.js'

/** Type for entity data without system fields */
type EntityData<T> = Omit<T, '$id' | '$type'>

/** Type for partial entity update data */
type EntityUpdateData<T> = Partial<EntityData<T>>

/**
 * Input operations interface for wrapEntityOperations
 * This is compatible with EntityOperations<T> from schema/index.ts
 */
interface WrapEntityInput<T> {
  get: (id: string) => Promise<T | null>
  list: (options?: ListOptions) => Promise<T[]>
  find: (where: Partial<T>) => Promise<T[]>
  search: (query: string, options?: SearchOptions) => Promise<T[]>
  semanticSearch?: (
    query: string,
    options?: SemanticSearchOptions
  ) => Promise<Array<T & { $score: number }>>
  hybridSearch?: (
    query: string,
    options?: HybridSearchOptions
  ) => Promise<
    Array<T & { $rrfScore: number; $ftsRank: number; $semanticRank: number; $score: number }>
  >
  // create has overloads in EntityOperations - accept either signature
  create: {
    (data: EntityData<T>): Promise<T>
    (id: string, data: EntityData<T>): Promise<T>
  }
  update: (id: string, data: EntityUpdateData<T>) => Promise<T>
  upsert: (id: string, data: EntityData<T>) => Promise<T>
  delete: (id: string) => Promise<boolean>
  // forEach has overloads in EntityOperations - accept either signature
  forEach: {
    (callback: (entity: T) => void | Promise<void>): Promise<void>
    (options: ListOptions, callback: (entity: T) => void | Promise<void>): Promise<void>
  }
  // Optional draft/resolve from two-phase API
  // Using Draft<T>/Resolved<T> types to match EntityOperations signature
  draft?: (data: Partial<EntityData<T>>, options?: DraftOptions) => Promise<Draft<T>>
  resolve?: (draft: Draft<T>, options?: ResolveOptions) => Promise<Resolved<T>>
}

/**
 * Output operations interface for wrapEntityOperations
 * Returns DBPromise for read operations and adds enhanced forEach
 */
interface WrapEntityOutput<T> {
  get: (id: string) => DBPromise<T | null>
  list: (options?: ListOptions) => DBPromise<T[]>
  find: (where: Partial<T>) => DBPromise<T[]>
  search: (query: string, options?: SearchOptions) => DBPromise<T[]>
  semanticSearch: (
    query: string,
    options?: SemanticSearchOptions
  ) => Promise<Array<T & { $score: number }>>
  hybridSearch: (
    query: string,
    options?: HybridSearchOptions
  ) => Promise<
    Array<T & { $rrfScore: number; $ftsRank: number; $semanticRank: number; $score: number }>
  >
  // create supports both (data, options?) and (id, data, options?) signatures
  create: {
    (data: EntityData<T>, options?: CreateEntityOptions): Promise<T>
    (id: string, data: EntityData<T>, options?: CreateEntityOptions): Promise<T>
  }
  update: (id: string, data: EntityUpdateData<T>) => Promise<T>
  upsert: (id: string, data: EntityData<T>) => Promise<T>
  delete: (id: string) => Promise<boolean>
  forEach<U>(
    callback: (item: T, index: number) => U | Promise<U>,
    options?: ForEachOptions<T>
  ): Promise<ForEachResult>
  forEach<U>(
    options: ForEachOptions<T>,
    callback: (item: T, index: number) => U | Promise<U>
  ): Promise<ForEachResult>
  first: () => DBPromise<T | null>
  // These may be overwritten after wrapEntityOperations returns
  // Using unknown return type for compatibility - actual returns are Draft<T>/Resolved<T>
  draft?: (data: EntityData<T>, options?: DraftOptions) => Promise<unknown>
  resolve?: (draft: unknown, options?: ResolveOptions) => Promise<unknown>
}

/**
 * Wrap EntityOperations to return DBPromise
 */
export function wrapEntityOperations<T>(
  typeName: string,
  operations: WrapEntityInput<T>,
  actionsAPI?: ForEachActionsAPI,
  readContext?: ReadContext
): WrapEntityOutput<T> {
  function query<U>(executor: () => Promise<U>): DBPromise<U> {
    return new DBPromise({
      type: typeName,
      readContext,
      executor,
      ...(actionsAPI !== undefined && { actionsAPI }),
    })
  }

  return {
    get: (id) => query(() => operations.get(id)),
    list: (options) => query(() => operations.list(options)),
    find: (where) => query(() => operations.find(where)),
    search: (term, options) => query(() => operations.search(term, options)),
    first: () => query(async () => (await operations.list({ limit: 1 }))[0] ?? null),

    /**
     * Process all entities with concurrency, progress, and optional persistence
     *
     * Supports two calling styles:
     * - forEach(callback, options?) - callback first
     * - forEach(options, callback) - options first (with where filter)
     *
     * @example
     * ```ts
     * await db.Lead.forEach(lead => console.log(lead.name))
     * await db.Lead.forEach(processLead, { concurrency: 10 })
     * await db.Lead.forEach({ where: { status: 'active' } }, processLead)
     * await db.Lead.forEach(processLead, { persist: true })
     * await db.Lead.forEach(processLead, { resume: 'action-123' })
     * ```
     */
    async forEach<U>(
      callbackOrOptions: ((item: T, index: number) => U | Promise<U>) | ForEachOptions<T>,
      callbackOrOpts?: ((item: T, index: number) => U | Promise<U>) | ForEachOptions<T>
    ): Promise<ForEachResult> {
      // Detect which calling style is being used
      const isOptionsFirst =
        typeof callbackOrOptions === 'object' &&
        callbackOrOptions !== null &&
        !('call' in callbackOrOptions)

      const callback = isOptionsFirst
        ? (callbackOrOpts as (item: T, index: number) => U | Promise<U>)
        : (callbackOrOptions as (item: T, index: number) => U | Promise<U>)

      const options = isOptionsFirst
        ? (callbackOrOptions as ForEachOptions<T>)
        : ((callbackOrOpts ?? {}) as ForEachOptions<T>)

      // Extract where filter and pass to list
      const listOptions = options.where ? { where: options.where } : undefined

      const listPromise = query(() => operations.list(listOptions))
      // The callback and options are properly typed for T, but DBPromise.forEach
      // uses a conditional type. Use asCallback for the callback conversion.
      type ItemType = T[] extends (infer I)[] ? I : T
      return listPromise.forEach(
        asCallback(callback) as (item: ItemType, index: number) => U | Promise<U>,
        options as ForEachOptions<ItemType>
      )
    },

    // Semantic search methods - delegate to underlying operations
    // Return empty array if not available for graceful degradation
    semanticSearch(
      query: string,
      options?: SemanticSearchOptions
    ): Promise<Array<T & { $score: number }>> {
      if (!operations.semanticSearch) {
        // Return empty array for graceful degradation when semantic search not available
        return Promise.resolve([])
      }
      return operations.semanticSearch(query, options)
    },

    hybridSearch(
      query: string,
      options?: HybridSearchOptions
    ): Promise<
      Array<T & { $rrfScore: number; $ftsRank: number; $semanticRank: number; $score: number }>
    > {
      if (!operations.hybridSearch) {
        // Return empty array for graceful degradation when hybrid search not available
        return Promise.resolve([])
      }
      return operations.hybridSearch(query, options)
    },

    // Mutations - pass through create which supports both (data, options?) and (id, data, options?)
    create: operations.create as WrapEntityOutput<T>['create'],
    update: operations.update,
    upsert: operations.upsert,
    delete: operations.delete,
  }
}
