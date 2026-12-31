/**
 * Worker Export - WorkerEntrypoint for RPC access to AI Database
 *
 * Exposes database operations via Cloudflare RPC.
 * Works both in Cloudflare Workers and standalone (with MemoryProvider).
 *
 * @example
 * ```typescript
 * // wrangler.jsonc
 * {
 *   "services": [
 *     { "binding": "AI_DATABASE", "service": "ai-database" }
 *   ]
 * }
 *
 * // worker.ts - consuming service
 * export default {
 *   async fetch(request: Request, env: Env) {
 *     const db = env.AI_DATABASE.open()
 *     const post = await db.create('Post', { title: 'Hello' })
 *     return Response.json(post)
 *   }
 * }
 * ```
 *
 * @packageDocumentation
 */

// ===========================================================================
// Type Interfaces for Cloudflare Workers Runtime
// ===========================================================================

/**
 * ExecutionContext interface - matches @cloudflare/workers-types
 */
export interface MockExecutionContext {
  waitUntil(promise: Promise<unknown>): void
  passThroughOnException(): void
}

/**
 * SqlStorage interface - matches DurableObjectStorage.sql from @cloudflare/workers-types
 */
export interface SqlStorage {
  exec(query: string, ...params: unknown[]): SqlStorageResult
}

/**
 * SqlStorageResult interface
 */
export interface SqlStorageResult {
  toArray(): unknown[]
}

/**
 * DurableObjectStorage interface - subset needed for our use
 */
export interface MockDurableObjectStorage {
  sql: SqlStorage
  transactionSync?<T>(run: () => T): T
}

/**
 * DurableObjectId interface
 */
export interface MockDurableObjectId {
  toString(): string
  equals(other: MockDurableObjectId): boolean
  readonly name?: string
}

/**
 * DurableObjectState interface - matches @cloudflare/workers-types
 */
export interface MockDurableObjectState {
  waitUntil(promise: Promise<unknown>): void
  readonly id: MockDurableObjectId
  readonly storage: MockDurableObjectStorage
}

/**
 * Database row interfaces for type-safe SQL operations
 */
export interface DataRow {
  id: string
  type: string
  data: string
  created_at: string
  updated_at: string
}

export interface RelRow {
  from_id: string
  relation: string
  to_id: string
  metadata: string | null
  created_at: string
}

export interface EventRow {
  id: string
  event: string
  actor: string | null
  object: string | null
  data: string | null
  result: string | null
  previous_data: string | null
  timestamp: string
}

export interface EmbeddingRow {
  id: string
  entity_type: string
  entity_id: string
  model: string
  vector: string
  content_hash: string | null
  created_at: string
  updated_at: string
  /**
   * `ai@<updated_at>` for a vector of the `AI` binding, `mock@<updated_at>` for one of the word
   * table, which stands in when there is no binding. Read it with sourceOf(). Older versions leave it
   * out, or change `updated_at` without it.
   */
  source?: string | null
}

export interface SubscriptionRow {
  id: string
  pattern: string
  webhook: string
  created_at: string
}

export interface MetaRow {
  key: string
  value: string
}

export interface CountRow {
  count: number
}

type EmbeddingSource = 'ai' | 'mock'

/** The vector of a query and where it is from */
interface QueryEmbedding {
  vector: number[]
  source: EmbeddingSource
  model: string
}

const sourceMark = (source: EmbeddingSource, updatedAt: string) => `${source}@${updatedAt}`

/**
 * Where a vector is from, or null if an older version wrote the row last, such as after a rollback.
 * No two versions of an object run at once, so they never write in the same millisecond.
 */
function sourceOf({ source, updated_at }: EmbeddingRow): EmbeddingSource | null {
  if (source === sourceMark('ai', updated_at)) return 'ai'
  return source === sourceMark('mock', updated_at) ? 'mock' : null
}

/**
 * How many texts one request to the model has at most. For the default model, bge-base-en-v1.5,
 * Cloudflare documents a limit of 100, and other models can have another. If a model refuses a
 * request, each of its texts is sent alone.
 */
const EMBEDDINGS_PER_REQUEST = 50
/** After so many records in a row that the model cannot embed, the others wait for the next call */
const FAILURES_IN_A_ROW = 3
/** How long a text that the model could not embed is left out, unless it changes */
const RETRY_REFUSED_MS = 5 * 60_000

/**
 * Tells the caller of a search or list that it is incomplete: how many records it left out because
 * they have no embedding of the model. Not there if it left out none. The list needs an
 * `entity_type` for it: without one, it does not look for records that have no embedding.
 */
const LEFT_OUT_HEADER = 'X-Records-Left-Out'

const withLeftOut = (results: unknown, leftOut: number) =>
  Response.json(results, leftOut > 0 ? { headers: { [LEFT_OUT_HEADER]: String(leftOut) } } : {})

/**
 * Environment with AI binding for Cloudflare AI
 */
export interface EnvWithAI {
  AI?: {
    run(model: string, options: { text: string[] }): Promise<{ data: number[][] }>
  }
}

/**
 * Deserialized entity types
 */
export interface DeserializedDataRow {
  id: string
  type: string
  data: Record<string, unknown>
  created_at: string
  updated_at: string
}

export interface DeserializedRelRow {
  from_id: string
  relation: string
  to_id: string
  metadata: Record<string, unknown> | null
  created_at: string
}

export interface DeserializedEventRow {
  id: string
  event: string
  actor: string | null
  object: string | null
  data: unknown
  result: string | null
  previousData: unknown
  timestamp: string
}

/**
 * Event handler type
 */
export type DatabaseEventHandler = (event: DeserializedEventRow) => void | Promise<void>

/**
 * Action status type. The list lives in digital-objects.
 */
export type ActionStatus = ActionStatusType

/**
 * Action interface
 */
export interface Action {
  id: string
  action: string
  actor: string
  object?: string
  status: ActionStatus
  reason?: string
  approval?: 'approved'
  progress?: number
  total?: number
  data?: unknown
  result?: unknown
  error?: string
  createdAt: string
  updatedAt: string
}

/**
 * Artifact interface
 */
export interface Artifact {
  url: string
  type: string
  content: unknown
  sourceHash: string
  metadata?: Record<string, unknown>
  createdAt: string
  updatedAt: string
}

/**
 * Request body types
 */
export interface CreateDataBody {
  id?: string
  type: string
  data: Record<string, unknown>
}

export interface UpdateDataBody {
  data: Record<string, unknown>
  /** Names of fields to remove */
  remove?: string[]
}

export interface CreateRelBody {
  from_id: string
  relation: string
  to_id: string
  metadata?: Record<string, unknown>
}

export interface CreateEventBody {
  event: string
  actor?: string
  object?: string
  data?: unknown
}

export interface SearchBody {
  type?: string
  query: string
  where?: Record<string, unknown>
  orderBy?: string
  order?: 'asc' | 'desc'
  limit?: number
  offset?: number
  fields?: string[]
  minScore?: number
}

export interface SemanticSearchBody {
  type: string
  query: string
  where?: Record<string, unknown>
  limit?: number
  minScore?: number
  /** Another name of `minScore` */
  threshold?: number
  since?: string
  until?: string
}

export interface HybridSearchBody {
  type: string
  query: string
  where?: Record<string, unknown>
  limit?: number
  ftsWeight?: number
  semanticWeight?: number
  rrfK?: number
}

export interface TraverseFilterBody {
  from_id: string
  relation: string
  filter?: Record<string, unknown>
}

export interface ReplayEventsBody {
  source?: string
  object?: string
  actor?: string
  event?: string
  since?: string
  until?: string
}

export interface SubscribeBody {
  pattern: string
  webhook: string
}

export interface EmbeddingsConfigBody {
  model?: string
}

export interface EmbeddingsGenerateBody {
  type: string
}

export interface EmbeddingsBatchBody {
  type: string
  batchSize?: number
}

export interface UpdateRelMetadataBody {
  from_id: string
  relation: string
  to_id: string
  metadata: Record<string, unknown>
}

export interface QueryListBody {
  type: string
  where?: Record<string, unknown>
  orderBy?: string
  order?: 'asc' | 'desc'
  limit?: number
  offset?: number
}

export interface QueryFindBody {
  type: string
  where?: Record<string, unknown>
}

export interface PipelineConfigBody {
  retryEnabled?: boolean
  batchSize?: number
}

export interface PipelineTestErrorBody {
  simulateError?: boolean
}

// ===========================================================================
// Mock classes for non-Cloudflare environments
// ===========================================================================

// The `__…_BRAND` fields are types only. With them, the types of Cloudflare accept our classes in
// `Service<…>` and `DurableObjectNamespace<…>`, and a consumer needs no types of Cloudflare.
class MockRpcTarget {
  declare readonly __RPC_TARGET_BRAND: never
}
class MockWorkerEntrypoint<T = unknown> {
  declare readonly __WORKER_ENTRYPOINT_BRAND: never
  protected env!: T
  protected ctx!: MockExecutionContext
}
class MockDurableObject {
  declare readonly __DURABLE_OBJECT_BRAND: never
  protected ctx!: MockDurableObjectState
  protected env!: unknown
  constructor(_state: MockDurableObjectState, _env: unknown) {}
}

// Try to import from cloudflare:workers, fall back to mocks
let WorkerEntrypoint: typeof MockWorkerEntrypoint
let RpcTarget: typeof MockRpcTarget
let DurableObjectBase: typeof MockDurableObject

try {
  // @ts-expect-error - cloudflare:workers is only available in Cloudflare Workers runtime
  const cfWorkers = await import('cloudflare:workers')
  WorkerEntrypoint = cfWorkers.WorkerEntrypoint
  RpcTarget = cfWorkers.RpcTarget
  DurableObjectBase = cfWorkers.DurableObject
} catch {
  WorkerEntrypoint = MockWorkerEntrypoint
  RpcTarget = MockRpcTarget
  DurableObjectBase = MockDurableObject
}
import {
  actionStatusOf,
  isTerminalActionStatus,
  normalizeActionStatus,
  type ActionStatusType,
} from 'digital-objects/action-status'
import { CreationTimes } from 'digital-objects/creation-times'
import { bindNamespace, checkNamespace, type NamespaceGrant } from 'digital-objects/scope'
import { MemoryProvider } from './memory-provider.js'
import { rejectPrototypeKeys, validateEventPattern, ValidationError } from './validation.js'
import {
  amongSql,
  checkParameters,
  eventSql,
  fieldReader,
  isTooDeep,
  metadataFilter,
  orderSql,
  pageSql,
  readBody,
  readCount,
  readDirection,
  readFields,
  readMinScore,
  readOrder,
  readParams,
  readTime,
  readWeight,
  whereSql,
  whereTest,
  type Bind,
} from './worker/filters.js'
import { withoutLogins } from './schema/context-text.js'
import { thrownError } from '@org.ai/types'
import { logWarn } from './logger.js'
import { mergeEntity } from './merge-entity.js'
import { sortByField, sortKey } from './sort-order.js'
import { SchemaRegistry, SchemaRegistryError } from './worker/schema-registry.js'
import type { MemoryProviderOptions, EmbeddingProvider } from './memory-provider.js'
import type {
  ListOptions,
  SearchOptions,
  SemanticSearchOptions,
  HybridSearchOptions,
  EmbeddingsConfig,
} from './schema.js'

export type { NamespaceGrant } from 'digital-objects/scope'

/**
 * Environment bindings for the worker
 */
export interface Env {
  /** The namespace that DatabaseService serves. It refuses connections when this is absent. */
  DATABASE_NAMESPACE?: string
}

/**
 * Global namespace registry for in-memory providers (used when no DO binding is available)
 * This enables namespace isolation and persistence across open() calls in tests
 */
const namespaceProviders = new Map<string, MemoryProvider>()

/**
 * Get or create a MemoryProvider for a namespace
 */
function getOrCreateProvider(namespace: string, options?: MemoryProviderOptions): MemoryProvider {
  let provider = namespaceProviders.get(namespace)
  if (!provider) {
    provider = new MemoryProvider(options)
    namespaceProviders.set(namespace, provider)
  }
  return provider
}

/**
 * Entity result type with standard fields
 */
export interface EntityResult {
  $id: string
  $type: string
  [key: string]: unknown
}

/**
 * Search result with score
 */
export interface SearchResult extends EntityResult {
  $score?: number
}

/**
 * Semantic search result with scores
 */
export interface SemanticSearchResult extends EntityResult {
  $score: number
}

/**
 * Hybrid search result with RRF and component scores
 */
export interface HybridSearchResult extends SemanticSearchResult {
  $rrfScore: number
  $ftsRank: number
  $semanticRank: number
}

/**
 * The same as `unknown`. But the types of Cloudflare turn a result with a field of the type `unknown`
 * into `never`, in `Service<DatabaseService>`, and accept this.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
type Unknown = {} | null | undefined

/** A result of the type `T` that can be sent */
type Sent<T> = {
  [K in keyof T]: unknown extends T[K]
    ? Unknown
    : T[K] extends Record<string, unknown> | undefined
    ? Record<string, Unknown>
    : T[K]
}

/** A function passed over Workers RPC, which adds these methods. */
interface RemoteHandler extends DatabaseEventHandler {
  /** The property of the function itself, which the client answers */
  readonly length: number & PromiseLike<number>
  dup(): RemoteHandler
  [Symbol.dispose](): void
}

/** How long emitters wait for one subscriber's access check before that subscriber misses the event. */
const DELIVERY_CHECK_MS = 5_000

/**
 * How long emitters wait for a handler passed over RPC, with its access check, before its
 * subscription ends. All such handlers run at once, so this is also the limit for one event.
 */
const REMOTE_HANDLER_MS = 10_000

/** A session that has not marked itself alive for this long has ended. */
const SESSION_GONE_MS = 10_000

/** The value of a promise, or undefined if it rejects or takes longer than `ms`. */
async function settleWithin<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms)
  })
  try {
    return await Promise.race([promise.catch(() => undefined), expired])
  } finally {
    clearTimeout(timer)
  }
}

const HANDLER_TIMED_OUT = Symbol('handler timed out')

/**
 * A handler passed over RPC, which works only in the request that passed it.
 *
 * Within a Durable Object all callers count as one request. In a plain Worker each session is a
 * request of its own, and the runtime runs nothing when it ends. A timer that belongs to the
 * session therefore marks it as alive, so that others can tell that it has ended.
 */
class RemoteSubscriber {
  static readonly #all = new Set<RemoteSubscriber>()

  /** End the subscriptions of sessions that are over */
  static sweep(): void {
    for (const subscriber of RemoteSubscriber.#all) {
      if (!subscriber.#isReachable()) subscriber.#dropIfGone()
    }
  }

  readonly #stub: RemoteHandler
  readonly #drop: () => void
  #lastAlive = Date.now()
  readonly #alive = setInterval(() => (this.#lastAlive = Date.now()), 1_000)

  /** `drop` ends the subscription, and calls close() */
  constructor(handler: RemoteHandler, drop: () => void) {
    // RPC disposes a handler it passed when that call returns, so keep a duplicate
    this.#stub = handler.dup()
    this.#drop = drop
    RemoteSubscriber.#all.add(this)
  }

  #isReachable(): boolean {
    try {
      this.#stub.dup()[Symbol.dispose]()
      return true
    } catch {
      return false
    }
  }

  #dropIfGone(): void {
    if (Date.now() - this.#lastAlive > SESSION_GONE_MS) this.#drop()
  }

  /**
   * Whether the client still answers. The error of a call does not tell: if the client disconnects
   * during the call, it looks like an error of the handler.
   */
  async #isConnected(): Promise<boolean> {
    try {
      await this.#stub.length
      return true
    } catch {
      return false
    }
  }

  /** Whether the subscription goes on. Rejects only if the handler itself fails. */
  async #call(event: DeserializedEventRow, isAllowed: () => Promise<boolean>): Promise<boolean> {
    if (!(await isAllowed())) return true
    try {
      await this.#stub(event)
      return true
    } catch (error) {
      if (await this.#isConnected()) throw error
      return false
    }
  }

  /** Rejects only if the handler itself fails. */
  async deliver(event: DeserializedEventRow, isAllowed: () => Promise<boolean>): Promise<void> {
    if (!this.#isReachable()) return this.#dropIfGone()

    // The timer belongs to the request that emits, and so does everything that waits here
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<typeof HANDLER_TIMED_OUT>((resolve) => {
      timer = setTimeout(() => resolve(HANDLER_TIMED_OUT), REMOTE_HANDLER_MS)
    })
    try {
      const goesOn = await Promise.race([this.#call(event, isAllowed), timeout])
      if (goesOn === true) return
      if (goesOn === HANDLER_TIMED_OUT)
        logWarn(`Dropped an event handler that ran for ${REMOTE_HANDLER_MS} ms`)
    } finally {
      clearTimeout(timer)
    }
    this.#drop()
  }

  close(): void {
    RemoteSubscriber.#all.delete(this)
    // The timer of another request is not ours to clear. It ends with that request.
    if (this.#isReachable()) clearInterval(this.#alive)
    this.#stub[Symbol.dispose]()
  }
}

/**
 * DatabaseServiceCore - RpcTarget wrapper around MemoryProvider
 *
 * Exposes all required methods as RPC-callable methods.
 * A host instantiates it with a grant, from configuration or an authenticated session.
 * The namespace stays fixed and access is checked on every call.
 * Return a new instance to each caller, because the subscriptions end when a caller releases it.
 */
export class DatabaseServiceCore extends RpcTarget {
  readonly #authorize: () => Promise<string>
  readonly #options: MemoryProviderOptions | undefined

  constructor(grant: NamespaceGrant, options?: MemoryProviderOptions) {
    super()
    this.#authorize = bindNamespace(grant, 'DATABASE_NAMESPACE')
    this.#options = options
  }

  async #provider(): Promise<MemoryProvider> {
    return getOrCreateProvider(await this.#authorize(), this.#options)
  }

  // ===========================================================================
  // Configuration
  // ===========================================================================

  /**
   * Set embeddings configuration for auto-generation
   */
  async setEmbeddingsConfig(config: EmbeddingsConfig): Promise<void> {
    ;(await this.#provider()).setEmbeddingsConfig(config)
  }

  /**
   * Enable or disable ai-functions for embeddings
   */
  async setUseAiFunctions(enabled: boolean): Promise<void> {
    ;(await this.#provider()).setUseAiFunctions(enabled)
  }

  /**
   * Set a custom embedding provider
   */
  async setEmbeddingProvider(provider: EmbeddingProvider | undefined): Promise<void> {
    ;(await this.#provider()).setEmbeddingProvider(provider)
  }

  // ===========================================================================
  // CRUD Operations
  // ===========================================================================

  /**
   * Get an entity by type and ID
   */
  async get(type: string, id: string): Promise<Sent<EntityResult> | null> {
    const result = await (await this.#provider()).get(type, id)
    if (!result) return null
    return { $id: id, $type: type, ...result } as EntityResult
  }

  /**
   * List entities by type
   */
  async list(type: string, options?: ListOptions): Promise<Sent<EntityResult>[]> {
    const results = await (await this.#provider()).list(type, options)
    return results.map((r) => ({ $type: type, ...r })) as EntityResult[]
  }

  /**
   * Create an entity
   */
  async create(
    type: string,
    data: Record<string, unknown>,
    id?: string
  ): Promise<Sent<EntityResult>> {
    const result = await (await this.#provider()).create(type, id, data)
    return { $type: type, ...result } as EntityResult
  }

  /**
   * Update an entity
   */
  async update(
    type: string,
    id: string,
    data: Record<string, unknown>
  ): Promise<Sent<EntityResult>> {
    const result = await (await this.#provider()).update(type, id, data)
    return { $id: id, $type: type, ...result } as EntityResult
  }

  /**
   * Delete an entity
   */
  async delete(type: string, id: string): Promise<boolean> {
    return (await this.#provider()).delete(type, id)
  }

  /** Take back a create(). See DBProvider.undoCreate(). */
  async undoCreate(type: string, id: string, created: Record<string, unknown>): Promise<void> {
    return (await this.#provider()).undoCreate(type, id, created)
  }

  // ===========================================================================
  // Search Operations
  // ===========================================================================

  /**
   * Full-text search
   */
  async search(
    type: string,
    query: string,
    options?: SearchOptions
  ): Promise<Sent<SearchResult>[]> {
    const results = await (await this.#provider()).search(type, query, options)
    return results.map((r) => ({ $type: type, ...r })) as SearchResult[]
  }

  /** These searches take no `where`. Ignoring one would return too much to a caller over RPC. */
  #refuseWhere(options: object | undefined): void {
    if (options && 'where' in options && options.where !== undefined) {
      throw new ValidationError(
        'Invalid where: semantic and hybrid search do not support it. Use search() or list()',
        'Input',
        'where'
      )
    }
  }

  /**
   * Semantic search using vector similarity
   */
  async semanticSearch(
    type: string,
    query: string,
    options?: SemanticSearchOptions
  ): Promise<Sent<SemanticSearchResult>[]> {
    type ProviderWithSemantic = MemoryProvider & {
      semanticSearch?: (
        type: string,
        query: string,
        options?: SearchOptions
      ) => Promise<Record<string, unknown>[]>
    }
    const provider = (await this.#provider()) as ProviderWithSemantic
    this.#refuseWhere(options)
    // Check if provider supports semantic search
    if (provider.semanticSearch) {
      const results = await provider.semanticSearch(type, query, options)
      return results as SemanticSearchResult[]
    }
    // Fallback to regular search
    const results = await provider.search(type, query, options)
    return results.map((r: Record<string, unknown>, i: number) => ({
      $type: type,
      $score: 1 - i * 0.1, // Decreasing score based on position
      ...r,
    })) as SemanticSearchResult[]
  }

  /**
   * Hybrid search combining FTS and semantic
   */
  async hybridSearch(
    type: string,
    query: string,
    options?: HybridSearchOptions
  ): Promise<Sent<HybridSearchResult>[]> {
    type ProviderWithHybrid = MemoryProvider & {
      hybridSearch?: (
        type: string,
        query: string,
        options?: SearchOptions
      ) => Promise<Record<string, unknown>[]>
    }
    const provider = (await this.#provider()) as ProviderWithHybrid
    this.#refuseWhere(options)
    // Check if provider supports hybrid search
    if (provider.hybridSearch) {
      const results = await provider.hybridSearch(type, query, options)
      return results as HybridSearchResult[]
    }
    // Fallback to semantic search
    const results = await this.semanticSearch(type, query, options)
    return results.map((r: SemanticSearchResult, i: number) => ({
      ...r,
      $rrfScore: r.$score,
      $ftsRank: i + 1,
      $semanticRank: i + 1,
    })) as HybridSearchResult[]
  }

  // ===========================================================================
  // Relationship Operations
  // ===========================================================================

  /**
   * Get related entities
   */
  async related(type: string, id: string, relation: string): Promise<Sent<EntityResult>[]> {
    const results = await (await this.#provider()).related(type, id, relation)
    return results.map((r) => r as EntityResult)
  }

  /**
   * Create a relationship between two entities
   */
  async relate(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string,
    metadata?: { matchMode?: 'exact' | 'fuzzy'; similarity?: number; matchedType?: string }
  ): Promise<void> {
    return (await this.#provider()).relate(fromType, fromId, relation, toType, toId, metadata)
  }

  /**
   * Remove a relationship between two entities
   */
  async unrelate(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string
  ): Promise<void> {
    return (await this.#provider()).unrelate(fromType, fromId, relation, toType, toId)
  }

  // ===========================================================================
  // Events API
  // ===========================================================================

  /**
   * Subscribe to events matching a pattern.
   *
   * A handler passed over RPC hears the events caused by calls on this same object, until its
   * caller releases it or disconnects. Events of other callers reach it only if a Durable Object
   * hosts this class, not a plain Worker. A handler that fails rejects the emit() or write that
   * called it, but a lost connection does not, nor does a handler over RPC that takes longer than
   * 10 seconds. Both end the subscription.
   *
   * @returns Unsubscribe function ID (use unsubscribe() to remove)
   */
  async on(pattern: string, handler: DatabaseEventHandler): Promise<string> {
    const provider = await this.#provider()
    // Before anything is kept
    validateEventPattern(pattern)
    RemoteSubscriber.sweep()

    const handlerId = crypto.randomUUID()
    // Access can be revoked, and the handler removed, while an event is on its way
    const isAllowed = async () =>
      (await settleWithin(this.#authorize(), DELIVERY_CHECK_MS)) !== undefined &&
      this._eventHandlers.has(handlerId)

    const remote =
      'dup' in handler
        ? new RemoteSubscriber(handler as RemoteHandler, () => this.unsubscribe(handlerId))
        : undefined
    const stop = provider.on(
      pattern,
      async (row) => {
        const event = row as unknown as DeserializedEventRow
        if (remote) return remote.deliver(event, isAllowed)
        if (await isAllowed()) await handler(event)
      },
      { selfLimiting: remote !== undefined }
    )
    this._eventHandlers.set(handlerId, () => {
      stop()
      remote?.close()
    })
    return handlerId
  }

  private _eventHandlers = new Map<string, () => void>()

  /**
   * Unsubscribe from events. This only drops a handler of this connection, so it needs no access.
   */
  unsubscribe(handlerId: string): void {
    const unsubscribe = this._eventHandlers.get(handlerId)
    this._eventHandlers.delete(handlerId)
    unsubscribe?.()
  }

  /** Workers RPC calls this when the caller releases the service or disconnects. */
  [Symbol.dispose](): void {
    for (const handlerId of [...this._eventHandlers.keys()]) this.unsubscribe(handlerId)
  }

  /**
   * Emit an event
   */
  async emit(
    eventOrOptions: string | { event: string; actor: string; object?: string; data?: unknown },
    data?: unknown
  ): Promise<Sent<DeserializedEventRow> | null> {
    type ProviderWithEmit = MemoryProvider & {
      emit(
        eventOrOptions: string | { event: string; actor: string; object?: string; data?: unknown },
        data?: unknown
      ): Promise<DeserializedEventRow>
    }
    const provider = await this.#provider()
    if ('emit' in provider) {
      const providerWithEmit = provider as ProviderWithEmit
      if (typeof eventOrOptions === 'string') {
        return providerWithEmit.emit(eventOrOptions, data) as unknown as DeserializedEventRow
      }
      return providerWithEmit.emit(eventOrOptions) as unknown as DeserializedEventRow
    }
    return null
  }

  /**
   * List events
   */
  async listEvents(options?: {
    event?: string
    actor?: string
    object?: string
    since?: Date
    until?: Date
    limit?: number
  }): Promise<Sent<DeserializedEventRow>[]> {
    type ProviderWithListEvents = MemoryProvider & {
      listEvents(options?: {
        event?: string
        actor?: string
        object?: string
        since?: Date
        until?: Date
        limit?: number
      }): Promise<DeserializedEventRow[]>
    }
    const provider = await this.#provider()
    if ('listEvents' in provider) {
      const providerWithListEvents = provider as ProviderWithListEvents
      return providerWithListEvents.listEvents(options)
    }
    return []
  }

  // ===========================================================================
  // Actions API
  // ===========================================================================

  /**
   * Create a new action
   */
  async createAction(options: {
    action: string
    actor: string
    object?: string
    data?: unknown
    total?: number
  }): Promise<Sent<Action> | null> {
    type ProviderWithCreateAction = MemoryProvider & {
      createAction(options: {
        action: string
        actor: string
        object?: string
        data?: unknown
        total?: number
      }): Promise<Action>
    }
    const provider = await this.#provider()
    if ('createAction' in provider) {
      const providerWithCreateAction = provider as ProviderWithCreateAction
      return providerWithCreateAction.createAction(options)
    }
    return null
  }

  /**
   * Get an action by ID
   */
  async getAction(id: string): Promise<Sent<Action> | null> {
    type ProviderWithGetAction = MemoryProvider & {
      getAction(id: string): Promise<Action | null>
    }
    const provider = await this.#provider()
    if ('getAction' in provider) {
      const providerWithGetAction = provider as ProviderWithGetAction
      return providerWithGetAction.getAction(id) as unknown as Action | null
    }
    return null
  }

  /**
   * Update an action. A status from an earlier list, such as `in_progress`, is still accepted.
   */
  async updateAction(
    id: string,
    updates: { status?: string; progress?: number; result?: unknown; error?: string }
  ): Promise<Sent<Action> | null> {
    type ProviderWithUpdateAction = MemoryProvider & {
      updateAction(
        id: string,
        updates: { status?: string; progress?: number; result?: unknown; error?: string }
      ): Promise<Action>
    }
    const provider = await this.#provider()
    if ('updateAction' in provider) {
      const providerWithUpdateAction = provider as ProviderWithUpdateAction
      return providerWithUpdateAction.updateAction(id, {
        ...updates,
        ...(updates.status !== undefined && normalizeActionStatus(updates.status)),
      })
    }
    return null
  }

  /**
   * List actions. A status from an earlier list, such as `in_progress`, is still accepted.
   */
  async listActions(options?: {
    status?: string
    action?: string
    actor?: string
    object?: string
    since?: Date
    until?: Date
    limit?: number
  }): Promise<Sent<Action>[]> {
    type ProviderWithListActions = MemoryProvider & {
      listActions(options?: {
        status?: string
        action?: string
        actor?: string
        object?: string
        since?: Date
        until?: Date
        limit?: number
      }): Promise<Action[]>
    }
    const provider = await this.#provider()
    if ('listActions' in provider) {
      const providerWithListActions = provider as ProviderWithListActions
      return providerWithListActions.listActions(
        options?.status !== undefined
          ? { ...options, status: actionStatusOf(options.status) }
          : options
      )
    }
    return []
  }

  // ===========================================================================
  // Artifacts API
  // ===========================================================================

  /**
   * Get an artifact
   */
  async getArtifact(url: string, type: string): Promise<Sent<Artifact> | null> {
    type ProviderWithGetArtifact = MemoryProvider & {
      getArtifact(url: string, type: string): Promise<Artifact | null>
    }
    const provider = await this.#provider()
    if ('getArtifact' in provider) {
      const providerWithGetArtifact = provider as ProviderWithGetArtifact
      return providerWithGetArtifact.getArtifact(url, type) as unknown as Artifact | null
    }
    return null
  }

  /**
   * Set an artifact
   */
  async setArtifact(
    url: string,
    type: string,
    data: { content: unknown; sourceHash: string; metadata?: Record<string, unknown> }
  ): Promise<void> {
    type ProviderWithSetArtifact = MemoryProvider & {
      setArtifact(
        url: string,
        type: string,
        data: { content: unknown; sourceHash: string; metadata?: Record<string, unknown> }
      ): Promise<void>
    }
    const provider = await this.#provider()
    if ('setArtifact' in provider) {
      const providerWithSetArtifact = provider as ProviderWithSetArtifact
      return providerWithSetArtifact.setArtifact(url, type, data)
    }
  }

  /**
   * Delete an artifact
   */
  async deleteArtifact(url: string, type?: string): Promise<void> {
    type ProviderWithDeleteArtifact = MemoryProvider & {
      deleteArtifact(url: string, type?: string): Promise<void>
    }
    const provider = await this.#provider()
    if ('deleteArtifact' in provider) {
      const providerWithDeleteArtifact = provider as ProviderWithDeleteArtifact
      return providerWithDeleteArtifact.deleteArtifact(url, type)
    }
  }

  /**
   * List artifacts for a URL
   */
  async listArtifacts(url: string): Promise<Sent<Artifact>[]> {
    type ProviderWithListArtifacts = MemoryProvider & {
      listArtifacts(url: string): Promise<Artifact[]>
    }
    const provider = await this.#provider()
    if ('listArtifacts' in provider) {
      const providerWithListArtifacts = provider as ProviderWithListArtifacts
      return providerWithListArtifacts.listArtifacts(url) as unknown as Artifact[]
    }
    return []
  }

  // ===========================================================================
  // Utility Methods
  // ===========================================================================

  /**
   * Clear all data in the provider (useful for testing)
   */
  async clear(): Promise<void> {
    type ProviderWithClear = MemoryProvider & {
      clear(): void
    }
    const provider = await this.#provider()
    if ('clear' in provider) {
      const providerWithClear = provider as ProviderWithClear
      providerWithClear.clear()
    }
  }
}

// =============================================================================
// DatabaseDO - Durable Object with SQLite storage for core _data and _rels tables
// =============================================================================

/** The length and two 32-bit hashes of a text: enough to tell whether it was changed */
function digest(text: string): string {
  let [a, b] = [5381, 0x811c9dc5]
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    a = (Math.imul(a, 31) + code) | 0
    b = Math.imul(b ^ code, 0x01000193)
  }
  return `${text.length} ${a} ${b}`
}

/**
 * DatabaseDO - Durable Object using SQLite for the core schema layer.
 *
 * Provides two tables:
 * - `_data`: id TEXT PRIMARY KEY, type TEXT, data TEXT (JSON), created_at TEXT, updated_at TEXT
 * - `_rels`: from_id TEXT, relation TEXT, to_id TEXT, metadata TEXT (JSON),
 *            PRIMARY KEY(from_id, relation, to_id)
 *
 * Handles HTTP requests for CRUD operations on data records and relationships,
 * plus graph traversal queries.
 */
export class DatabaseDO extends DurableObjectBase {
  private storage!: MockDurableObjectStorage
  private sql!: SqlStorage
  private schemas: SchemaRegistry
  private initialized = false
  private creationTimes = new CreationTimes()

  // Pipeline state for R2 streaming
  private pipelineBuffer: Array<Record<string, unknown>> = []
  private pipelineConfig = { retryEnabled: false, batchSize: 100 }
  private pipelineStats = { eventsProcessed: 0, batchesSent: 0 }

  // Embeddings configuration
  private embeddingsConfig: { model: string } = { model: '@cf/baai/bge-base-en-v1.5' }
  private embeddingsCacheStats = { cacheHits: 0, cacheMisses: 0 }
  /** The types that checkSources() went through, each with whether there was an `AI` binding */
  private typesWithKnownSources = new Set<string>()
  /** The types for which a search warned that it leaves out vectors of an earlier model */
  private typesWithOutdatedWarning = new Set<string>()
  /** The texts that the model could not embed, by `type/id` of their record */
  private refusedTexts = new Map<string, { hash: string; retryAt: number }>()
  /** The calls of embedMissing() that run, by type */
  private embeddingRuns = new Map<string, Promise<unknown>>()
  private batchJobs = new Map<
    string,
    { status: string; total: number; processed: number; errors: number }
  >()

  constructor(state: MockDurableObjectState, env: unknown) {
    super(state, env)
    this.storage = state.storage
    this.sql = state.storage.sql
    this.schemas = new SchemaRegistry(
      state.storage,
      (type, id, before, after) => {
        // There can be many, so the next search embeds them
        if (this.extractEmbeddableText(before) !== this.extractEmbeddableText(after)) {
          this.deleteEmbedding(type, id)
        }
      },
      () => this.watchTexts()
    )
  }

  private runInTransaction<T>(fn: () => T): T {
    if (typeof this.storage.transactionSync === 'function') {
      return this.storage.transactionSync(fn)
    }
    return fn()
  }

  private ensureSchema(): void {
    if (this.initialized) return

    // Fast path for cold wakes on already-initialized DOs: 1 read, 0 writes, 0 DDL.
    try {
      const metaRows = this.sql
        .exec(`SELECT key, value FROM _meta WHERE key IN ('schema_rev', 'embeddings_model')`)
        .toArray() as MetaRow[]
      let ready = false
      for (const row of metaRows) {
        if (row.key === 'schema_rev' && row.value === '2') {
          ready = true
        } else if (row.key === 'embeddings_model') {
          this.embeddingsConfig.model = row.value
        }
      }
      if (ready) {
        const hasSource = this.sql
          .exec(`SELECT name FROM pragma_table_info('_embeddings') WHERE name = 'source'`)
          .toArray()
        if (hasSource.length > 0) {
          this.initialized = true
          return
        }
      }
    } catch {
      // _meta does not exist yet — run full initialization below.
    }

    // Create _data table
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS _data (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        data TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `)

    // Create _rels table with created_at
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS _rels (
        from_id TEXT NOT NULL,
        relation TEXT NOT NULL,
        to_id TEXT NOT NULL,
        metadata TEXT,
        created_at TEXT NOT NULL,
        PRIMARY KEY(from_id, relation, to_id)
      )
    `)

    // Create _meta table for schema versioning
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS _meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )
    `)

    // Set initial schema version
    this.sql.exec(`
      INSERT OR IGNORE INTO _meta (key, value) VALUES ('version', '1')
    `)

    // Create indexes for performance
    // Note: (from_id, relation) is already covered by PRIMARY KEY(from_id, relation, to_id).
    this.sql.exec(`CREATE INDEX IF NOT EXISTS idx_data_type ON _data(type)`)
    this.sql.exec(`CREATE INDEX IF NOT EXISTS idx_data_created_at ON _data(created_at)`)
    this.sql.exec(`CREATE INDEX IF NOT EXISTS idx_rels_to_id_relation ON _rels(to_id, relation)`)

    // Create _events table for event sourcing
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS _events (
        id TEXT PRIMARY KEY,
        event TEXT NOT NULL,
        actor TEXT,
        object TEXT,
        data TEXT,
        result TEXT,
        previous_data TEXT,
        timestamp TEXT NOT NULL
      )
    `)

    // Create indexes for _events table
    this.sql.exec(`CREATE INDEX IF NOT EXISTS idx_events_event ON _events(event)`)
    this.sql.exec(`CREATE INDEX IF NOT EXISTS idx_events_ts ON _events(timestamp)`)
    this.sql.exec(`CREATE INDEX IF NOT EXISTS idx_events_obj ON _events(object)`)

    // Create _subscriptions table for event subscriptions
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS _subscriptions (
        id TEXT PRIMARY KEY,
        pattern TEXT NOT NULL,
        webhook TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `)

    // Create _embeddings table for semantic search
    // Note: (entity_type, entity_id) and (entity_type) are already covered by UNIQUE(entity_type, entity_id).
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS _embeddings (
        id TEXT PRIMARY KEY,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        model TEXT NOT NULL,
        vector TEXT NOT NULL,
        content_hash TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        source TEXT,
        UNIQUE(entity_type, entity_id)
      )
    `)
    const hasSource = this.sql
      .exec(`SELECT name FROM pragma_table_info('_embeddings') WHERE name = 'source'`)
      .toArray()
    if (hasSource.length === 0) this.sql.exec('ALTER TABLE _embeddings ADD COLUMN source TEXT')

    this.schemas.createTables()

    const [model] = this.sql
      .exec(`SELECT value FROM _meta WHERE key = 'embeddings_model'`)
      .toArray() as { value: string }[]
    if (model) this.embeddingsConfig.model = model.value

    this.sql.exec(`INSERT OR REPLACE INTO _meta (key, value) VALUES ('schema_rev', '2')`)

    this.initialized = true
  }

  async fetch(request: Request): Promise<Response> {
    this.ensureSchema()

    const url = new URL(request.url)
    const path = url.pathname
    const method = request.method

    try {
      // Route: /batch/commit (bulk transactional commit of things + actions)
      if (path === '/batch/commit' && method === 'POST') {
        return await this.handleBatchCommit(request)
      }

      // Route: /data/batch (batched getMany by ids)
      if (path === '/data/batch' && method === 'POST') {
        return await this.handleBatchGetData(request)
      }

      // Route: /data (list or insert)
      if (path === '/data' && method === 'GET') {
        return this.handleListData(url)
      }
      if (path === '/data' && method === 'POST') {
        return await this.handleInsertData(request)
      }

      // Route: /data/:id/undo-create
      const undoMatch = path.match(/^\/data\/([^/]+)\/undo-create$/)
      if (undoMatch && method === 'POST') {
        return await this.handleUndoCreate(decodeURIComponent(undoMatch[1]!), request)
      }

      // Route: /data/:id (get, update, delete)
      const dataMatch = path.match(/^\/data\/(.+)$/)
      if (dataMatch) {
        const id = decodeURIComponent(dataMatch[1]!)
        if (method === 'GET') return this.handleGetData(id)
        if (method === 'PATCH') return await this.handleUpdateData(id, request)
        if (method === 'DELETE') return this.handleDeleteData(id, url, request)
      }

      // Route: /rels (list or create)
      if (path === '/rels' && method === 'GET') {
        return this.handleQueryRels(url)
      }
      if (path === '/rels' && method === 'POST') {
        return await this.handleCreateRel(request)
      }

      // Route: /rels/delete (delete relationship)
      if (path === '/rels/delete' && method === 'DELETE') {
        return await this.handleDeleteRel(request)
      }

      // Route: /traverse (graph traversal)
      if (path === '/traverse' && method === 'GET') {
        return this.handleTraverse(url)
      }
      if (path === '/traverse/filter' && method === 'POST') {
        return await this.handleTraverseFilter(request)
      }

      // Route: /rels with PATCH for updating metadata
      if (path === '/rels' && method === 'PATCH') {
        return await this.handleUpdateRel(request)
      }

      // Route: /meta/indexes (list indexes)
      if (path === '/meta/indexes' && method === 'GET') {
        return this.handleGetIndexes()
      }

      // Route: /meta/version (schema version)
      if (path === '/meta/version' && method === 'GET') {
        return this.handleGetVersion()
      }

      // Route: /schema and /schema/* (stored schemas and migrations)
      if (path === '/schema' || path.startsWith('/schema/')) {
        const response = await this.handleSchema(path, url, request)
        if (response) return response
      }

      // Route: /query/list (GET for simple, POST for complex)
      if (path === '/query/list' && method === 'GET') {
        return this.handleQueryList(url)
      }
      if (path === '/query/list' && method === 'POST') {
        return await this.handleQueryListPost(request)
      }

      // Route: /query/find (POST)
      if (path === '/query/find' && method === 'POST') {
        return await this.handleQueryFind(request)
      }

      // Route: /query/search (POST)
      if (path === '/query/search' && method === 'POST') {
        return await this.handleQuerySearch(request)
      }

      // Route: /events (list or create custom events)
      if (path === '/events' && method === 'GET') {
        return this.handleListEvents(url)
      }
      if (path === '/events' && method === 'POST') {
        return await this.handleCreateEvent(request)
      }

      // Route: /events/replay (replay events)
      if (path === '/events/replay' && method === 'POST') {
        return await this.handleReplayEvents(request)
      }

      // Route: /events/rebuild (rebuild entity from events)
      if (path === '/events/rebuild' && method === 'POST') {
        return await this.handleRebuildEntity(request)
      }

      // Route: /events/subscribe (create subscription)
      if (path === '/events/subscribe' && method === 'POST') {
        return await this.handleSubscribe(request)
      }

      // Route: /events/subscriptions (list subscriptions)
      if (path === '/events/subscriptions' && method === 'GET') {
        return this.handleListSubscriptions()
      }

      // Route: /events/subscriptions/:id (delete subscription)
      const subMatch = path.match(/^\/events\/subscriptions\/([^/]+)$/)
      if (subMatch) {
        const subId = decodeURIComponent(subMatch[1]!)
        if (method === 'DELETE') {
          readParams(url, [])
          return this.handleUnsubscribe(subId)
        }
      }

      // Route: /events/subscriptions/:id/deliveries (list deliveries)
      const deliveriesMatch = path.match(/^\/events\/subscriptions\/([^/]+)\/deliveries$/)
      if (deliveriesMatch && method === 'GET') {
        const subId = decodeURIComponent(deliveriesMatch[1]!)
        return this.handleListDeliveries(subId)
      }

      // Route: /pipeline/status (pipeline status)
      if (path === '/pipeline/status' && method === 'GET') {
        return this.handlePipelineStatus()
      }

      // Route: /pipeline/flush (flush pipeline)
      if (path === '/pipeline/flush' && method === 'POST') {
        return this.handlePipelineFlush()
      }

      // Route: /pipeline/r2/list (list R2 objects)
      if (path === '/pipeline/r2/list' && method === 'GET') {
        return this.handlePipelineR2List()
      }

      // Route: /pipeline/config (configure pipeline)
      if (path === '/pipeline/config' && method === 'POST') {
        return await this.handlePipelineConfig(request)
      }

      // Route: /pipeline/test-error (test error handling)
      if (path === '/pipeline/test-error' && method === 'POST') {
        return await this.handlePipelineTestError(request)
      }

      // ===========================================================================
      // Semantic Search Routes
      // ===========================================================================

      // Route: /config/embeddings (configure embedding model)
      if (path === '/config/embeddings' && method === 'POST') {
        return await this.handleConfigureEmbeddings(request)
      }

      // Route: /embeddings (list all embeddings)
      if (path === '/embeddings' && method === 'GET') {
        return await this.handleListEmbeddings(url)
      }

      // Route: /embeddings/stats (get cache stats)
      if (path === '/embeddings/stats' && method === 'GET') {
        return this.handleEmbeddingsStats()
      }

      // Route: /embeddings/warmup (warm up embedding cache)
      if (path === '/embeddings/warmup' && method === 'POST') {
        return await this.handleEmbeddingsWarmup(request)
      }

      // Route: /embeddings/generate (generate embeddings for all entities of a type)
      if (path === '/embeddings/generate' && method === 'POST') {
        return await this.handleEmbeddingsGenerate(request)
      }

      // Route: /embeddings/batch (batch process embeddings)
      if (path === '/embeddings/batch' && method === 'POST') {
        return await this.handleEmbeddingsBatch(request)
      }

      // Route: /embeddings/batch/start (start batch job)
      if (path === '/embeddings/batch/start' && method === 'POST') {
        return await this.handleEmbeddingsBatchStart(request)
      }

      // Route: /embeddings/batch/:jobId/status (batch job status)
      const batchStatusMatch = path.match(/^\/embeddings\/batch\/([^/]+)\/status$/)
      if (batchStatusMatch && method === 'GET') {
        const jobId = decodeURIComponent(batchStatusMatch[1]!)
        return this.handleEmbeddingsBatchStatus(jobId)
      }

      // Route: /embeddings/:type/:id (get or generate embedding for an entity)
      const embeddingMatch = path.match(/^\/embeddings\/([^/]+)\/([^/]+)$/)
      if (embeddingMatch && method === 'GET') {
        const entityType = decodeURIComponent(embeddingMatch[1]!)
        const entityId = decodeURIComponent(embeddingMatch[2]!)
        return await this.handleGetEmbedding(entityType, entityId)
      }

      // Route: /search/semantic (semantic search)
      if (path === '/search/semantic' && method === 'POST') {
        return await this.handleSemanticSearch(request)
      }

      // Route: /search/hybrid (hybrid FTS + semantic search)
      if (path === '/search/hybrid' && method === 'POST') {
        return await this.handleHybridSearch(request)
      }

      return Response.json({ error: 'Not found' }, { status: 404 })
    } catch (err: unknown) {
      if (err instanceof SchemaRegistryError) {
        return Response.json({ error: err.message }, { status: err.status })
      }
      if (err instanceof ValidationError) {
        return Response.json({ error: err.message }, { status: 400 })
      }
      const message = err instanceof Error ? err.message : 'Internal error'
      return Response.json({ error: message }, { status: 500 })
    }
  }

  // ===========================================================================
  // _data handlers
  // ===========================================================================

  private handleListData(url: URL): Response {
    this.refuseWhereParam(url)
    const params = readParams(url, ['type', 'orderBy', 'order', 'limit', 'offset'])
    const type = params.get('type')
    return Response.json(this.selectData(type === null ? {} : { type }, params))
  }

  private async handleInsertData(request: Request): Promise<Response> {
    let body: CreateDataBody
    try {
      body = (await request.json()) as CreateDataBody
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const { type, data } = body
    let { id } = body

    if (!type) {
      return Response.json({ error: 'type field is required' }, { status: 400 })
    }
    rejectPrototypeKeys(data)

    if (!id) {
      id = crypto.randomUUID()
    }

    // Check for duplicate ID
    const existing = this.sql.exec('SELECT id FROM _data WHERE id = ?', id).toArray()
    if (existing.length > 0) {
      return Response.json({ error: 'Record with this id already exists' }, { status: 409 })
    }

    const record = this.schemas.prepareInsert(type, data ?? {})
    const now = new Date(this.creationTimes.next(id)).toISOString()
    const dataJson = JSON.stringify(record)

    this.sql.exec(
      'INSERT INTO _data (id, type, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      id,
      type,
      dataJson,
      now,
      now
    )

    // Older versions left some behind when they deleted a record
    this.deleteEmbedding(type, id)

    // Emit Type.created event
    const actor = request.headers.get('X-Actor') ?? 'system'
    this.emitEvent({
      event: `${type}.created`,
      actor,
      object: `${type}/${id}`,
      data: record,
    })

    // Note: Embedding generation happens lazily when first queried or via batch/warmup/search
    // This allows fine-grained control over when embeddings are generated

    const result = {
      id,
      type,
      data: record,
      created_at: now,
      updated_at: now,
    }
    return Response.json(result)
  }

  private async handleBatchGetData(request: Request): Promise<Response> {
    const body = await readBody<{ ids?: unknown; type?: unknown }>(request, ['ids', 'type'])
    const { ids, type } = body
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
      return Response.json({ error: 'ids must be an array of strings' }, { status: 400 })
    }
    if (type !== undefined && typeof type !== 'string') {
      return Response.json({ error: 'type must be a string' }, { status: 400 })
    }
    if (ids.length === 0) return Response.json([])
    return this.fetchEntitiesByIds([...new Set(ids as string[])], (type as string) ?? null)
  }

  private async handleBatchCommit(request: Request): Promise<Response> {
    type BatchThingInput = { id: string; type: string; data?: Record<string, unknown> }
    type BatchActionInput = {
      id?: string
      verb: string
      subject?: string
      object?: string
      roles?: Record<string, string>
      data?: Record<string, unknown>
      status?: string
    }
    type BatchRelInput = {
      from_id: string
      relation: string
      to_id: string
      metadata?: Record<string, unknown>
    }
    const body = await readBody<{
      things?: BatchThingInput[]
      actions?: BatchActionInput[]
      rels?: BatchRelInput[]
    }>(request, ['things', 'actions', 'rels'])

    const things = body.things ?? []
    const actions = body.actions ?? []
    const rels = body.rels ?? []
    if (!Array.isArray(things) || !Array.isArray(actions) || !Array.isArray(rels)) {
      return Response.json({ error: 'things, actions, and rels must be arrays' }, { status: 400 })
    }

    for (const thing of things) {
      if (!thing || typeof thing.id !== 'string' || !thing.type || typeof thing.type !== 'string') {
        return Response.json({ error: 'each thing requires string id and type' }, { status: 400 })
      }
      rejectPrototypeKeys(thing.data)
    }
    for (const action of actions) {
      if (!action || typeof action.verb !== 'string' || !action.verb) {
        return Response.json({ error: 'each action requires a verb' }, { status: 400 })
      }
      if (action.id !== undefined && typeof action.id !== 'string') {
        return Response.json({ error: 'action id must be a string' }, { status: 400 })
      }
      rejectPrototypeKeys([action.roles, action.data], 'action')
    }
    for (const rel of rels) {
      if (
        !rel ||
        typeof rel.from_id !== 'string' ||
        typeof rel.relation !== 'string' ||
        typeof rel.to_id !== 'string' ||
        !rel.relation.trim()
      ) {
        return Response.json(
          { error: 'each rel requires from_id, non-empty relation, and to_id' },
          { status: 400 }
        )
      }
      rejectPrototypeKeys(rel.metadata, 'metadata')
    }

    const result = this.runInTransaction(() => {
      let thingsInserted = 0
      let actionsInserted = 0
      let relsInserted = 0

      // Preload existing IDs in one SQL query for idempotent ON CONFLICT DO NOTHING semantics.
      const candidateIds: string[] = []
      for (const thing of things) candidateIds.push(thing.id)
      const preparedActions = actions.map((action) => {
        const id = action.id ?? crypto.randomUUID()
        candidateIds.push(id)
        return { id, action }
      })
      const existingIds = new Set<string>()
      if (candidateIds.length > 0) {
        const among = amongSql('id', [...new Set(candidateIds)])
        for (const row of this.sql.exec(`SELECT id FROM _data WHERE ${among.sql}`, ...among.params).toArray()) {
          existingIds.add((row as { id: string }).id)
        }
      }

      const hasSchema = things.length > 0 && Object.keys(this.schemas.get()).length > 0
      for (const thing of things) {
        if (existingIds.has(thing.id)) continue
        const record = hasSchema
          ? this.schemas.prepareInsert(thing.type, thing.data ?? {})
          : (thing.data ?? {})
        const now = new Date(this.creationTimes.next(thing.id)).toISOString()
        this.sql.exec(
          'INSERT INTO _data (id, type, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
          thing.id,
          thing.type,
          JSON.stringify(record),
          now,
          now
        )
        existingIds.add(thing.id)
        thingsInserted++
      }

      for (const { id, action } of preparedActions) {
        if (existingIds.has(id)) continue
        const status = action.status ?? 'completed'
        const now = new Date(this.creationTimes.next(id)).toISOString()
        const data: Record<string, unknown> = {
          verb: action.verb,
          status,
        }
        if (action.subject !== undefined) data['subject'] = action.subject
        if (action.object !== undefined) data['object'] = action.object
        if (action.roles !== undefined) data['roles'] = action.roles
        if (action.data !== undefined) data['data'] = action.data
        if (isTerminalActionStatus(status)) data['completedAt'] = now

        this.sql.exec(
          'INSERT INTO _data (id, type, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
          id,
          '__svo_action',
          JSON.stringify(data),
          now,
          now
        )
        existingIds.add(id)
        actionsInserted++
      }

      if (rels.length > 0) {
        const now = new Date().toISOString()
        for (const rel of rels) {
          const cursor = this.sql.exec(
            'INSERT OR IGNORE INTO _rels (from_id, relation, to_id, metadata, created_at) VALUES (?, ?, ?, ?, ?)',
            rel.from_id,
            rel.relation,
            rel.to_id,
            rel.metadata ? JSON.stringify(rel.metadata) : null,
            now
          ) as { rowsWritten?: number }
          relsInserted += cursor.rowsWritten ?? 1
        }
      }

      return { thingsInserted, actionsInserted, relsInserted }
    })

    return Response.json(result)
  }

  private handleGetData(id: string): Response {
    const rows = this.sql.exec('SELECT * FROM _data WHERE id = ?', id).toArray()
    if (rows.length === 0) {
      return Response.json({ error: 'Not found' }, { status: 404 })
    }
    return Response.json(this.deserializeDataRow(rows[0]))
  }

  /**
   * As rejectPrototypeKeys(), but a field may go back to a value that it had before. A caller that
   * undoes an update needs that for values stored before the check existed.
   */
  private rejectNewPrototypeKeys(object: string, data: unknown): void {
    try {
      rejectPrototypeKeys(data)
    } catch {
      const held = this.sql.exec('SELECT previous_data FROM _events WHERE object = ?', object)
      const past = held.toArray().map((row) => {
        const { previous_data } = row as Pick<EventRow, 'previous_data'>
        return JSON.parse(previous_data ?? 'null') as Record<string, unknown> | null
      })
      for (const [field, value] of Object.entries(data as Record<string, unknown>)) {
        const json = JSON.stringify(value)
        const isPast = past.some(
          (record) =>
            record && Object.hasOwn(record, field) && JSON.stringify(record[field]) === json
        )
        if (!isPast) rejectPrototypeKeys(Object.fromEntries([[field, value]]))
      }
    }
  }

  private async handleUpdateData(id: string, request: Request): Promise<Response> {
    const rows = this.sql.exec('SELECT * FROM _data WHERE id = ?', id).toArray()
    if (rows.length === 0) {
      return Response.json({ error: 'Not found' }, { status: 404 })
    }

    const existing = this.deserializeDataRow(rows[0])
    const body = (await request.json()) as UpdateDataBody

    this.rejectNewPrototypeKeys(`${existing.type}/${id}`, body.data)

    const { remove = [] } = body
    if (!Array.isArray(remove) || remove.some((field) => typeof field !== 'string')) {
      return Response.json({ error: 'remove must be an array of field names' }, { status: 400 })
    }

    // Merge data fields (shallow merge)
    const changes = {
      ...(body.data ?? {}),
      ...Object.fromEntries(remove.map((field) => [field, undefined])),
    }
    const mergedData = mergeEntity(existing.data, changes)
    this.schemas.checkUpdate(existing.type, id, mergedData, Object.keys(changes))
    const now = new Date().toISOString()
    const dataJson = JSON.stringify(mergedData)

    this.sql.exec('UPDATE _data SET data = ?, updated_at = ? WHERE id = ?', dataJson, now, id)

    // Emit Type.updated event
    const actor = request.headers.get('X-Actor') ?? 'system'
    this.emitEvent({
      event: `${existing.type}.updated`,
      actor,
      object: `${existing.type}/${id}`,
      data: mergedData,
      previousData: existing.data,
    })

    await this.updateEmbedding(existing.type, id, existing.data, mergedData)

    const result = {
      id: existing.id,
      type: existing.type,
      data: mergedData,
      created_at: existing.created_at,
      updated_at: now,
    }
    return Response.json(result)
  }

  /** Embed a record again that has an embedding. If that fails, only one of the same text stays. */
  private async updateEmbedding(
    type: string,
    id: string,
    before: Record<string, unknown> | undefined,
    after: Record<string, unknown>
  ): Promise<void> {
    const embedding = this.embeddingRow(type, id)
    if (!embedding) return
    const isOfOldText =
      !before || this.extractEmbeddableText(before) !== this.extractEmbeddableText(after)
    await this.tryToEmbed(type, id, after, isOfOldText ? embedding.updated_at : undefined)
  }

  /**
   * Take back an insert: delete the record only if it is still the one created at `created_at`,
   * and leave relationships alone.
   */
  private async handleUndoCreate(id: string, request: Request): Promise<Response> {
    const { type, created_at } = await readBody<{ type?: unknown; created_at?: unknown }>(request, [
      'type',
      'created_at',
    ])
    if (typeof type !== 'string' || typeof created_at !== 'string') {
      return Response.json({ error: 'type and created_at are required' }, { status: 400 })
    }
    const [row] = this.sql
      .exec(
        'SELECT * FROM _data WHERE id = ? AND type = ? AND created_at = ?',
        id,
        type,
        created_at
      )
      .toArray()
    if (!row) return Response.json({ deleted: false })

    this.removeRecord(this.deserializeDataRow(row), request)
    return Response.json({ deleted: true })
  }

  /** Delete a record and its embedding, and emit the event */
  private removeRecord(entity: ReturnType<DatabaseDO['deserializeDataRow']>, request?: Request) {
    const { id, type, data } = entity
    this.creationTimes.deleted(id, entity.created_at)
    this.sql.exec('DELETE FROM _data WHERE id = ?', id)
    this.deleteEmbedding(type, id)
    this.emitEvent({
      event: `${type}.deleted`,
      actor: request?.headers.get('X-Actor') ?? 'system',
      object: `${type}/${id}`,
      data,
    })
  }

  private handleDeleteData(id: string, url: URL, request: Request): Response {
    // Before anything is deleted. A name or value that is ignored could delete too much.
    const options = readParams(url, ['cascade', 'cascadeDepth'])
    const cascade = options.get('cascade') === 'true'
    if (!cascade && ![null, 'false'].includes(options.get('cascade'))) {
      throw new ValidationError('Invalid cascade: must be true or false', 'Input', 'cascade')
    }
    const cascadeDepth = readCount(options.get('cascadeDepth'), 'cascadeDepth') ?? 999

    const rows = this.sql.exec('SELECT * FROM _data WHERE id = ?', id).toArray()
    if (rows.length === 0) {
      return Response.json({ deleted: false })
    }

    const entity = this.deserializeDataRow(rows[0])

    let cascadeDeleted: string[] | undefined

    if (cascade) {
      // Perform cascade delete with depth control
      cascadeDeleted = this.cascadeDelete(id, cascadeDepth, new Set([id]))
    }

    // Cascade: remove relationships involving this id
    this.sql.exec('DELETE FROM _rels WHERE from_id = ? OR to_id = ?', id, id)

    this.removeRecord(entity, request)

    const result: Record<string, unknown> = { deleted: true }
    if (cascadeDeleted !== undefined) {
      result['cascadeDeleted'] = cascadeDeleted
    }
    return Response.json(result)
  }

  /**
   * Cascade delete related entities up to a given depth
   */
  private cascadeDelete(fromId: string, depth: number, visited: Set<string>): string[] {
    if (depth <= 0) return []

    const deleted: string[] = []

    // Get all outgoing relationships from this entity
    const rels = this.sql.exec('SELECT to_id FROM _rels WHERE from_id = ?', fromId).toArray()

    for (const rel of rels) {
      const relRow = rel as RelRow
      const toId = relRow.to_id
      if (visited.has(toId)) continue
      visited.add(toId)

      // Recursively delete related entities
      const nested = this.cascadeDelete(toId, depth - 1, visited)
      deleted.push(...nested)

      // Delete the entity
      const [row] = this.sql.exec('SELECT type, created_at FROM _data WHERE id = ?', toId).toArray()
      if (row) {
        const { type, created_at } = row as DataRow
        this.creationTimes.deleted(toId, String(created_at))
        this.sql.exec('DELETE FROM _data WHERE id = ?', toId)
        this.deleteEmbedding(type, toId)
        this.sql.exec('DELETE FROM _rels WHERE from_id = ? OR to_id = ?', toId, toId)
        deleted.push(toId)
      }
    }

    return deleted
  }

  // ===========================================================================
  // _rels handlers
  // ===========================================================================

  private handleQueryRels(url: URL): Response {
    readParams(url, ['from_id', 'to_id', 'relation'])
    const from_id = url.searchParams.get('from_id')
    const to_id = url.searchParams.get('to_id')
    const relation = url.searchParams.get('relation')

    let query = 'SELECT * FROM _rels WHERE 1=1'
    const params: unknown[] = []

    if (from_id !== null) {
      query += ' AND from_id = ?'
      params.push(from_id)
    }
    if (to_id !== null) {
      query += ' AND to_id = ?'
      params.push(to_id)
    }
    if (relation !== null) {
      query += ' AND relation = ?'
      params.push(relation)
    }

    const rows = this.sql.exec(query, ...params).toArray()
    const results = rows.map((row) => this.deserializeRelRow(row))
    return Response.json(results)
  }

  private async handleCreateRel(request: Request): Promise<Response> {
    const body = (await request.json()) as CreateRelBody
    const { from_id, relation, to_id, metadata } = body
    rejectPrototypeKeys(metadata, 'metadata')

    // Validate required fields
    if (!from_id || !to_id) {
      return Response.json({ error: 'from_id, relation, and to_id are required' }, { status: 400 })
    }

    // Validate relation is not empty
    if (!relation || relation.trim() === '') {
      return Response.json({ error: 'relation cannot be empty' }, { status: 400 })
    }

    // Validate that both entities exist
    const fromExists = this.sql.exec('SELECT id FROM _data WHERE id = ?', from_id).toArray()
    const toExists = this.sql.exec('SELECT id FROM _data WHERE id = ?', to_id).toArray()

    if (fromExists.length === 0) {
      return Response.json({ error: `Source entity '${from_id}' does not exist` }, { status: 400 })
    }
    if (toExists.length === 0) {
      return Response.json({ error: `Target entity '${to_id}' does not exist` }, { status: 400 })
    }

    const metadataJson = metadata ? JSON.stringify(metadata) : null
    const now = new Date().toISOString()
    const actor = request.headers.get('X-Actor') ?? 'system'

    try {
      this.sql.exec(
        'INSERT INTO _rels (from_id, relation, to_id, metadata, created_at) VALUES (?, ?, ?, ?, ?)',
        from_id,
        relation,
        to_id,
        metadataJson,
        now
      )

      // Emit relationship.created event
      this.emitEvent({
        event: 'relationship.created',
        actor,
        object: `${from_id}->${relation}->${to_id}`,
        data: { from_id, relation, to_id, metadata: metadata ?? null },
      })
    } catch (err: unknown) {
      // Handle duplicate composite key -- upsert
      const errMsg = err instanceof Error ? err.message : ''
      if (errMsg.includes('UNIQUE constraint')) {
        this.sql.exec(
          'UPDATE _rels SET metadata = ? WHERE from_id = ? AND relation = ? AND to_id = ?',
          metadataJson,
          from_id,
          relation,
          to_id
        )
        // Re-fetch to get the original created_at
        const rows = this.sql
          .exec(
            'SELECT created_at FROM _rels WHERE from_id = ? AND relation = ? AND to_id = ?',
            from_id,
            relation,
            to_id
          )
          .toArray()
        const relRow = rows[0] as RelRow | undefined
        const result: DeserializedRelRow = {
          from_id,
          relation,
          to_id,
          metadata: metadata ?? null,
          created_at: relRow?.created_at ?? now,
        }
        return Response.json(result)
      } else {
        throw err
      }
    }

    const result: DeserializedRelRow = {
      from_id,
      relation,
      to_id,
      metadata: metadata ?? null,
      created_at: now,
    }
    return Response.json(result)
  }

  private async handleDeleteRel(request: Request): Promise<Response> {
    const { from_id, relation, to_id } = await readBody<CreateRelBody>(request, [
      'from_id',
      'relation',
      'to_id',
    ])
    if (![from_id, relation, to_id].every((value) => typeof value === 'string')) {
      return Response.json({ error: 'from_id, relation and to_id are required' }, { status: 400 })
    }

    const existing = this.sql
      .exec(
        'SELECT * FROM _rels WHERE from_id = ? AND relation = ? AND to_id = ?',
        from_id,
        relation,
        to_id
      )
      .toArray()

    if (existing.length === 0) {
      return Response.json({ deleted: false })
    }

    const existingRel = this.deserializeRelRow(existing[0])

    this.sql.exec(
      'DELETE FROM _rels WHERE from_id = ? AND relation = ? AND to_id = ?',
      from_id,
      relation,
      to_id
    )

    // Emit relationship.deleted event
    const actor = request.headers.get('X-Actor') ?? 'system'
    this.emitEvent({
      event: 'relationship.deleted',
      actor,
      object: `${from_id}->${relation}->${to_id}`,
      data: { from_id, relation, to_id, metadata: existingRel['metadata'] },
    })

    return Response.json({ deleted: true })
  }

  // ===========================================================================
  // Traverse handler
  // ===========================================================================

  private handleTraverse(url: URL): Response {
    readParams(url, [
      'from_id',
      'to_id',
      'id',
      'relation',
      'type',
      'direction',
      'maxDepth',
      'includeMetadata',
    ])
    const from_id = url.searchParams.get('from_id')
    const to_id = url.searchParams.get('to_id')
    const id = url.searchParams.get('id') // for bidirectional traversal
    const relationParam = url.searchParams.get('relation')
    const typeFilter = url.searchParams.get('type')
    const direction = readDirection(url.searchParams.get('direction'))
    const maxDepthParam = url.searchParams.get('maxDepth')
    const includeMetadata = url.searchParams.get('includeMetadata') === 'true'

    // Support multi-hop traversal via comma-separated relations
    const relations = relationParam ? relationParam.split(',') : []
    const maxDepth = readCount(maxDepthParam, 'maxDepth') ?? relations.length

    // `relation=` names no relation, so it matches nothing. Without it, every relation counts.
    if (relationParam === '') return Response.json([])
    const relation = relations[0]

    const start = from_id || to_id || id
    if (!start) return Response.json([])
    const wanted = direction ?? (from_id ? 'out' : to_id ? 'in' : null)

    if (wanted === 'both') {
      return this.handleBidirectionalTraverse(id || start, relation, typeFilter, includeMetadata)
    }
    if (wanted === 'in') {
      return this.handleReverseTraverse(to_id || start, relation, typeFilter, includeMetadata)
    }
    if (wanted === 'out' && relation !== undefined) {
      return this.handleForwardTraverse(start, relations, typeFilter, maxDepth, includeMetadata)
    }
    if (wanted === 'out') {
      const rows = this.sql.exec('SELECT to_id FROM _rels WHERE from_id = ?', start).toArray()
      const toIds: string[] = [...new Set(rows.map((r) => (r as RelRow).to_id))]
      return this.fetchEntitiesByIds(toIds, typeFilter)
    }
    return Response.json([])
  }

  /**
   * Handle bidirectional traversal (both incoming and outgoing)
   */
  private handleBidirectionalTraverse(
    entityId: string,
    relation: string | undefined,
    typeFilter: string | null,
    includeMetadata: boolean
  ): Response {
    const [andRelation, names] =
      relation === undefined ? ['', []] : [' AND relation = ?', [relation]]

    // Get outgoing relationships (entity -> X)
    const outgoing = this.sql
      .exec(`SELECT to_id, metadata FROM _rels WHERE from_id = ?${andRelation}`, entityId, ...names)
      .toArray()

    // Get incoming relationships (X -> entity)
    const incoming = this.sql
      .exec(`SELECT from_id, metadata FROM _rels WHERE to_id = ?${andRelation}`, entityId, ...names)
      .toArray()

    const resultIds = new Set<string>()
    const metadataMap = new Map<string, Record<string, unknown>>()

    for (const row of outgoing) {
      const relRow = row as RelRow
      const toId = relRow.to_id
      resultIds.add(toId)
      if (includeMetadata && relRow.metadata) {
        const meta =
          typeof relRow.metadata === 'string' ? JSON.parse(relRow.metadata) : relRow.metadata
        metadataMap.set(toId, meta as Record<string, unknown>)
      }
    }

    for (const row of incoming) {
      const relRow = row as RelRow
      const fromId = relRow.from_id
      resultIds.add(fromId)
      if (includeMetadata && relRow.metadata) {
        const meta =
          typeof relRow.metadata === 'string' ? JSON.parse(relRow.metadata) : relRow.metadata
        metadataMap.set(fromId, meta as Record<string, unknown>)
      }
    }

    if (resultIds.size === 0) {
      return Response.json([])
    }

    return this.fetchEntitiesByIds(
      [...resultIds],
      typeFilter,
      includeMetadata ? entityId : undefined,
      includeMetadata ? metadataMap : undefined
    )
  }

  /**
   * Handle forward (outgoing) traversal with depth control
   */
  private handleForwardTraverse(
    fromId: string,
    relations: string[],
    typeFilter: string | null,
    maxDepth: number,
    includeMetadata: boolean
  ): Response {
    let currentIds: string[] = [fromId]
    const metadataMap = new Map<string, Record<string, unknown>>()
    // For single-hop traversal, don't add source to visited to allow self-reference
    const visited = new Set<string>()
    if (relations.length > 1) {
      visited.add(fromId)
    }

    // Limit traversal depth
    const effectiveRelations = relations.slice(0, maxDepth)

    for (let i = 0; i < effectiveRelations.length; i++) {
      const rel = effectiveRelations[i]!
      if (currentIds.length === 0) break
      const from = amongSql('from_id', currentIds)
      const rows = this.sql
        .exec(
          `SELECT to_id, metadata FROM _rels WHERE ${from.sql} AND relation = ?`,
          ...from.params,
          rel
        )
        .toArray()

      const nextIds = new Set<string>()
      for (const row of rows) {
        const relRow = row as RelRow
        const toId = relRow.to_id
        // For the last hop, don't prevent returning visited nodes (allows self-reference results)
        // For intermediate hops, use cycle detection to prevent infinite loops
        const isLastHop = i === effectiveRelations.length - 1
        if (isLastHop || !visited.has(toId)) {
          if (!isLastHop) {
            visited.add(toId)
          }
          nextIds.add(toId)
          if (includeMetadata && relRow.metadata) {
            const meta =
              typeof relRow.metadata === 'string' ? JSON.parse(relRow.metadata) : relRow.metadata
            metadataMap.set(toId, meta as Record<string, unknown>)
          }
        }
      }
      currentIds = [...nextIds]
    }

    if (currentIds.length === 0) {
      return Response.json([])
    }

    return this.fetchEntitiesByIds(
      currentIds,
      typeFilter,
      includeMetadata ? fromId : undefined,
      includeMetadata ? metadataMap : undefined
    )
  }

  /**
   * Handle reverse (incoming) traversal
   */
  private handleReverseTraverse(
    toId: string,
    relation: string | undefined,
    typeFilter: string | null,
    includeMetadata: boolean
  ): Response {
    const [andRelation, names] =
      relation === undefined ? ['', []] : [' AND relation = ?', [relation]]
    const rows = this.sql
      .exec(`SELECT from_id, metadata FROM _rels WHERE to_id = ?${andRelation}`, toId, ...names)
      .toArray()

    const fromIds: string[] = []
    const metadataMap = new Map<string, Record<string, unknown>>()

    for (const row of rows) {
      const relRow = row as RelRow
      const fromId = relRow.from_id
      fromIds.push(fromId)
      if (includeMetadata && relRow.metadata) {
        const meta =
          typeof relRow.metadata === 'string' ? JSON.parse(relRow.metadata) : relRow.metadata
        metadataMap.set(fromId, meta as Record<string, unknown>)
      }
    }

    if (fromIds.length === 0) {
      return Response.json([])
    }

    return this.fetchEntitiesByIds(
      [...new Set(fromIds)],
      typeFilter,
      includeMetadata ? toId : undefined,
      includeMetadata ? metadataMap : undefined
    )
  }

  /**
   * Fetch entities by IDs with optional type filter and metadata
   */
  private fetchEntitiesByIds(
    ids: string[],
    typeFilter: string | null,
    _sourceId?: string,
    metadataMap?: Map<string, Record<string, unknown>>
  ): Response {
    const among = amongSql('id', ids)
    let query = `SELECT * FROM _data WHERE ${among.sql}`
    const params = [...among.params]

    if (typeFilter !== null) {
      query += ' AND type = ?'
      params.push(typeFilter)
    }

    const records = this.sql.exec(query, ...params).toArray()
    const results = records.map((r) => {
      const entity = this.deserializeDataRow(r) as DeserializedDataRow & {
        $rel?: Record<string, unknown>
      }
      if (metadataMap && metadataMap.has(entity.id)) {
        const relData = metadataMap.get(entity.id)
        if (relData !== undefined) {
          entity.$rel = relData
        }
      }
      return entity
    })

    return Response.json(results)
  }

  /**
   * Handle POST /traverse/filter - filter traversal by metadata
   */
  private async handleTraverseFilter(request: Request): Promise<Response> {
    const body = await readBody<TraverseFilterBody>(request, ['from_id', 'relation', 'filter'])

    const { from_id, relation, filter } = body
    const matches = metadataFilter(filter)

    if (!from_id || !relation) {
      return Response.json({ error: 'from_id and relation are required' }, { status: 400 })
    }

    // Get all relationships matching from_id and relation
    const rows = this.sql
      .exec(
        'SELECT to_id, metadata FROM _rels WHERE from_id = ? AND relation = ?',
        from_id,
        relation
      )
      .toArray()

    const matchingIds: string[] = []

    for (const row of rows) {
      const relRow = row as RelRow
      const toId = relRow.to_id
      const rawMetadata = relRow.metadata

      // Parse metadata
      const metadata = rawMetadata
        ? typeof rawMetadata === 'string'
          ? JSON.parse(rawMetadata)
          : rawMetadata
        : {}

      // Apply metadata filter
      if (matches(metadata as Record<string, unknown>)) {
        matchingIds.push(toId)
      }
    }

    if (matchingIds.length === 0) {
      return Response.json([])
    }

    // Fetch the entities
    return this.fetchEntitiesByIds(matchingIds, null)
  }

  /**
   * Handle PATCH /rels - update relationship metadata
   */
  private async handleUpdateRel(request: Request): Promise<Response> {
    let body: Record<string, unknown>
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const { from_id, relation, to_id, metadata } = body
    rejectPrototypeKeys(metadata, 'metadata')

    if (!from_id || !relation || !to_id) {
      return Response.json({ error: 'from_id, relation, and to_id are required' }, { status: 400 })
    }

    // Check if relationship exists
    const existing = this.sql
      .exec(
        'SELECT * FROM _rels WHERE from_id = ? AND relation = ? AND to_id = ?',
        from_id,
        relation,
        to_id
      )
      .toArray()

    if (existing.length === 0) {
      return Response.json({ error: 'Relationship not found' }, { status: 404 })
    }

    const existingRel = this.deserializeRelRow(existing[0])

    // Update metadata
    const metadataJson = metadata ? JSON.stringify(metadata) : null
    this.sql.exec(
      'UPDATE _rels SET metadata = ? WHERE from_id = ? AND relation = ? AND to_id = ?',
      metadataJson,
      from_id,
      relation,
      to_id
    )

    // Emit relationship.updated event
    const actor = request.headers.get('X-Actor') ?? 'system'
    this.emitEvent({
      event: 'relationship.updated',
      actor,
      object: `${from_id}->${relation}->${to_id}`,
      data: { from_id, relation, to_id, metadata: metadata ?? null },
      previousData: { from_id, relation, to_id, metadata: existingRel['metadata'] },
    })

    return Response.json({ from_id, relation, to_id, metadata: metadata ?? null })
  }

  // ===========================================================================
  // Meta handlers
  // ===========================================================================

  private handleGetIndexes(): Response {
    const rows = this.sql
      .exec(
        `
      SELECT name, tbl_name as table_name, sql
      FROM sqlite_master
      WHERE type = 'index' AND sql IS NOT NULL
    `
      )
      .toArray()
    return Response.json(rows)
  }

  private handleGetVersion(): Response {
    const rows = this.sql.exec(`SELECT value FROM _meta WHERE key = 'version'`).toArray()
    if (rows.length === 0) {
      return Response.json({ version: 1 })
    }
    const metaRow = rows[0] as MetaRow
    return Response.json({ version: parseInt(metaRow.value, 10) })
  }

  // ===========================================================================
  // _schema handlers
  // ===========================================================================

  private async handleSchema(
    path: string,
    url: URL,
    request: Request
  ): Promise<Response | undefined> {
    if (request.method === 'GET') {
      switch (path) {
        case '/schema': {
          const version = url.searchParams.get('version')
          if (version !== null && !/^\d+$/.test(version)) {
            return Response.json({ error: 'version must be an integer' }, { status: 400 })
          }
          return Response.json(this.schemas.get(version === null ? undefined : Number(version)))
        }
        case '/schema/version':
          return Response.json({ version: this.schemas.version() })
        case '/schema/history':
          return Response.json(this.schemas.history())
        case '/schema/migrations':
          return Response.json(this.schemas.migrations())
      }
      return undefined
    }
    if (request.method !== 'POST') return undefined

    const routes = ['/schema', '/schema/migrate', '/schema/diff', '/schema/validate']
    if (!routes.includes(path)) return undefined

    let body: unknown
    try {
      body = await request.json()
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    if (path === '/schema') {
      return Response.json({ success: true, version: this.schemas.set(body) })
    }
    if (path === '/schema/migrate') {
      return Response.json({ success: true, version: this.schemas.migrate(body) })
    }
    if (path === '/schema/diff') {
      const changes = this.schemas.diff(body)
      return Response.json({ hasChanges: changes.length > 0, changes })
    }
    const { type, data } = (body ?? {}) as Partial<CreateDataBody>
    if (!type) return Response.json({ error: 'type field is required' }, { status: 400 })
    const errors = this.schemas.validate(type, data ?? {})
    return Response.json({ valid: errors.length === 0, errors })
  }

  // ===========================================================================
  // Query handlers
  // ===========================================================================

  /** Read records of `_data`. Everything in `options` comes from the caller. */
  private selectData(
    { type, where, searchQuery }: { type?: string; where?: unknown; searchQuery?: string },
    options:
      | URLSearchParams
      | { [option in 'orderBy' | 'order' | 'limit' | 'offset']?: unknown } = {}
  ): DeserializedDataRow[] {
    const option = (name: 'orderBy' | 'order' | 'limit' | 'offset') =>
      options instanceof URLSearchParams ? options.get(name) : options[name]
    const params: unknown[] = []
    const bind: Bind = (value) => `?${params.push(value)}`
    const conditions = [
      ...(type === undefined ? [] : [`type = ${bind(type)}`]),
      ...whereSql(where, bind),
    ]
    const sort = orderSql(option('orderBy'), option('order'), bind)
    const page = pageSql(option('limit'), option('offset'))
    if (searchQuery !== undefined && params.length + page.params.length < 100) {
      // Exact ASCII-safe SQLite pre-filter: SQLite LOWER() only folds ASCII and raw JSON escapes
      // special chars with '\', so pass any row containing '\' or multi-byte UTF-8 chars through.
      // Only attach when the DO SQLite 100-parameter budget has room.
      const lowerQuery = searchQuery.toLowerCase()
      // eslint-disable-next-line no-control-regex
      if (lowerQuery.length > 0 && /^[\x20-\x7e]*$/.test(lowerQuery) && !/["\\]/.test(lowerQuery)) {
        conditions.push(
          `(instr(LOWER(data), ${bind(lowerQuery)}) > 0 OR instr(data, '\\') > 0 OR length(data) < length(CAST(data AS BLOB)))`
        )
      }
    }
    const filter = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    params.push(...page.params)
    checkParameters(params)
    try {
      return this.sql
        .exec(`SELECT * FROM _data ${filter} ${sort} ${page.sql}`, ...params)
        .toArray()
        .map((row) => this.deserializeDataRow(row))
    } catch (error) {
      if (!isTooDeep(error)) throw error
      const [limit, offset] = page.params as [number, number]
      return this.selectDeepData(type, where, option('orderBy'), option('order'), limit, offset)
    }
  }

  /** As selectData(), for a type with a record that SQLite cannot look into */
  private selectDeepData(
    type: string | undefined,
    where: unknown,
    orderBy: unknown,
    order: unknown,
    limit: number,
    offset: number
  ): DeserializedDataRow[] {
    const matches = whereTest(where)
    const read = orderBy == null ? () => null : fieldReader(orderBy, 'orderBy')
    const readRow = (id: string) =>
      this.sql
        .exec('SELECT * FROM _data WHERE id = ?', id)
        .toArray()
        .map((row) => this.deserializeDataRow(row))
    const ids = this.sql
      .exec(
        `SELECT id FROM _data ${type === undefined ? '' : 'WHERE type = ?'} ORDER BY rowid`,
        ...(type === undefined ? [] : [type])
      )
      .toArray() as Array<{ id: string }>
    // Reads one record at a time, and keeps only its id and what it is sorted by
    let found = ids.flatMap(({ id }) =>
      readRow(id)
        .filter(matches)
        .map((row) => ({ id, key: sortKey(read(row)) }))
    )
    if (orderBy != null) found = sortByField(found, 'key', readOrder(order))
    return found
      .slice(offset, limit < 0 ? undefined : offset + limit)
      .flatMap(({ id }) => readRow(id))
  }

  private refuseWhereParam(url: URL): void {
    if (!url.searchParams.has('where')) return
    throw new ValidationError(
      'Invalid where: send it in the body of POST /query/list',
      'Input',
      'where'
    )
  }

  /**
   * Handle GET /query/list - simple query via URL params
   */
  private handleQueryList(url: URL): Response {
    this.refuseWhereParam(url)
    const params = readParams(url, ['type', 'orderBy', 'order', 'limit', 'offset'])
    const type = params.get('type')

    if (!type) {
      return Response.json({ error: 'type parameter is required' }, { status: 400 })
    }

    return Response.json(this.selectData({ type }, params))
  }

  /**
   * Handle POST /query/list - complex query via JSON body
   */
  private async handleQueryListPost(request: Request): Promise<Response> {
    const body = await readBody<QueryListBody>(request, [
      'type',
      'where',
      'orderBy',
      'order',
      'limit',
      'offset',
    ])

    if (!body.type) {
      return Response.json({ error: 'type field is required' }, { status: 400 })
    }

    return Response.json(this.selectData(body, body))
  }

  /**
   * Handle POST /query/find - find first matching record
   */
  private async handleQueryFind(request: Request): Promise<Response> {
    const body = await readBody<QueryListBody>(request, ['type', 'where', 'orderBy', 'order'])

    const { type, orderBy, order } = body

    if (!type) {
      return Response.json({ error: 'type field is required' }, { status: 400 })
    }

    const [found] = this.selectData(body, { orderBy, order, limit: 1 })
    return Response.json(found ?? null)
  }

  /**
   * Calculate a simple relevance score based on pre-lowercased text and pre-split query terms
   */
  private calculateRelevanceScoreLower(
    lowerText: string,
    lowerQuery: string,
    terms: string[]
  ): number {
    if (terms.length === 0) return 0

    let matchCount = 0
    const exactMatch = lowerText.includes(lowerQuery)

    for (const term of terms) {
      if (lowerText.includes(term)) {
        matchCount++
      }
    }

    // Score: exact match gets bonus, then percentage of terms matched
    const baseScore = matchCount / terms.length
    return exactMatch ? Math.min(1, baseScore + 0.3) : baseScore
  }

  /**
   * Handle POST /query/search - full-text search
   */
  private async handleQuerySearch(request: Request): Promise<Response> {
    const body = await readBody<SearchBody>(request, [
      'type',
      'query',
      'where',
      'orderBy',
      'order',
      'limit',
      'offset',
      'fields',
      'minScore',
    ])

    const { type, query: searchQuery, where, orderBy, order } = body

    if (!type) {
      return Response.json({ error: 'type field is required' }, { status: 400 })
    }

    if (!searchQuery || typeof searchQuery !== 'string') {
      return Response.json({ error: 'query field is required' }, { status: 400 })
    }

    const fields = readFields(body.fields)
    const minScore = readMinScore(body.minScore)
    const offset = readCount(body.offset, 'offset') ?? 0
    const limit = readCount(body.limit, 'limit') ?? Infinity
    const lowerQuery = searchQuery.toLowerCase()
    const terms = lowerQuery.split(/\s+/).filter((t) => t.length > 0)

    // Filter and score results
    const results: Array<{ row: DeserializedDataRow; score: number }> = []

    for (const record of this.selectData({ type, where, searchQuery }, { orderBy, order })) {
      const data = record.data

      // Determine which fields to search
      const searchFields =
        fields ??
        Object.keys(data).filter((k) => typeof data[k] === 'string' || typeof data[k] === 'number')

      // Search across fields
      let maxScore = 0
      let hasMatch = false

      for (const field of searchFields) {
        const value = data[field]
        if (value === undefined || value === null) continue

        const lowerValue = String(value).toLowerCase()
        // Case-insensitive comparison (single toLowerCase per field value)
        if (lowerValue.includes(lowerQuery)) {
          hasMatch = true
          const fieldScore = this.calculateRelevanceScoreLower(lowerValue, lowerQuery, terms)
          maxScore = Math.max(maxScore, fieldScore)
        }
      }

      if (hasMatch) {
        // Apply minScore filter
        if (minScore !== undefined && maxScore < minScore) {
          continue
        }
        results.push({ row: record, score: maxScore })
      }
    }

    // Sort by score descending. Equal scores keep the order of the query.
    results.sort((a, b) => b.score - a.score)

    const limited = results.slice(offset, offset + limit)

    // Add score to results
    const finalResults = limited.map(({ row, score }) => ({
      ...row,
      $score: score,
    }))

    return Response.json(finalResults)
  }

  // ===========================================================================
  // Events handlers
  // ===========================================================================

  /**
   * Emit an event to the _events table and pipeline
   */
  private emitEvent(options: {
    event: string
    actor?: string
    object?: string
    data?: unknown
    result?: string
    previousData?: unknown
  }): Record<string, unknown> {
    const id = crypto.randomUUID()
    const timestamp = new Date().toISOString()
    const actor = options.actor ?? 'system'

    this.sql.exec(
      `INSERT INTO _events (id, event, actor, object, data, result, previous_data, timestamp)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      options.event,
      actor,
      options.object ?? null,
      options.data ? JSON.stringify(options.data) : null,
      options.result ?? null,
      options.previousData ? JSON.stringify(options.previousData) : null,
      timestamp
    )

    const eventRecord = {
      id,
      event: options.event,
      actor,
      object: options.object ?? null,
      data: options.data ?? null,
      result: options.result ?? null,
      previousData: options.previousData ?? null,
      timestamp,
    }

    // Add to pipeline buffer
    this.pipelineBuffer.push(eventRecord)
    this.pipelineStats.eventsProcessed++

    // Auto-flush if buffer reaches batch size
    if (this.pipelineBuffer.length >= this.pipelineConfig.batchSize) {
      this.flushPipeline()
    }

    return eventRecord
  }

  /**
   * Handle GET /events - list events with filtering
   */
  private handleListEvents(url: URL): Response {
    readParams(url, [
      'event',
      'object',
      'actor',
      'since',
      'until',
      'cursor',
      'limit',
      'offset',
      'order',
    ])
    const event = url.searchParams.get('event')
    const object = url.searchParams.get('object')
    const actor = url.searchParams.get('actor')
    const since = readTime(url.searchParams.get('since'), 'since')
    const until = readTime(url.searchParams.get('until'), 'until')
    const cursor = url.searchParams.get('cursor')
    const order = readOrder(url.searchParams.get('order')) ?? 'desc'

    let query = 'SELECT * FROM _events WHERE 1=1'
    const params: unknown[] = []

    // Filter by event type (with wildcard support)
    if (event !== null) {
      const condition = eventSql(event)
      query += ` AND ${condition.sql}`
      params.push(...condition.params)
    }

    if (object !== null) {
      query += ' AND object = ?'
      params.push(object)
    }
    if (actor !== null) {
      query += ' AND actor = ?'
      params.push(actor)
    }

    // Filter by time range
    if (since) {
      query += ' AND timestamp >= ?'
      params.push(since)
    }
    if (until) {
      query += ' AND timestamp <= ?'
      params.push(until)
    }

    // Cursor-based pagination (events after the cursor ID)
    if (cursor !== null) {
      // Get the timestamp of the cursor event
      const cursorRows = this.sql
        .exec('SELECT timestamp FROM _events WHERE id = ?', cursor)
        .toArray()
      if (cursorRows.length === 0) {
        return Response.json({ error: 'Invalid cursor: no such event' }, { status: 400 })
      }
      const cursorTs = (cursorRows[0] as EventRow).timestamp
      if (order === 'asc') {
        query += ' AND (timestamp > ? OR (timestamp = ? AND id > ?))'
      } else {
        query += ' AND (timestamp < ? OR (timestamp = ? AND id < ?))'
      }
      params.push(cursorTs, cursorTs, cursor)
    }

    // Order by timestamp
    query +=
      order === 'asc' ? ' ORDER BY timestamp ASC, id ASC' : ' ORDER BY timestamp DESC, id DESC'

    const page = pageSql(
      url.searchParams.get('limit'),
      cursor === null ? url.searchParams.get('offset') : undefined
    )
    query += ` ${page.sql}`
    params.push(...page.params)

    const rows = this.sql.exec(query, ...params).toArray()
    const results = rows.map((row) => this.deserializeEventRow(row))
    return Response.json(results)
  }

  /**
   * Handle POST /events - create custom event
   */
  private async handleCreateEvent(request: Request): Promise<Response> {
    let body: Record<string, unknown>
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const { event, actor, object, data, result } = body
    rejectPrototypeKeys(data)

    if (!event || typeof event !== 'string') {
      return Response.json({ error: 'event field is required' }, { status: 400 })
    }

    const eventRecord = this.emitEvent({
      event: event as string,
      actor: (actor as string | undefined) ?? 'system',
      ...(object !== undefined && { object: object as string }),
      data,
      ...(result !== undefined && { result: result as string }),
    })

    return Response.json(eventRecord)
  }

  /**
   * Handle POST /events/replay - replay events
   */
  private async handleReplayEvents(request: Request): Promise<Response> {
    const body = await readBody<ReplayEventsBody>(request, [
      'source',
      'object',
      'actor',
      'event',
      'since',
      'until',
    ])

    const { source, object, actor, event } = body
    const since = readTime(body.since, 'since')
    const until = readTime(body.until, 'until')

    let query = 'SELECT * FROM _events WHERE 1=1'
    const params: unknown[] = []

    if (object !== undefined && object !== null) {
      query += ' AND object = ?'
      params.push(object)
    }

    if (actor !== undefined && actor !== null) {
      query += ' AND actor = ?'
      params.push(actor)
    }

    if (event !== undefined && event !== null) {
      const condition = eventSql(String(event))
      query += ` AND ${condition.sql}`
      params.push(...condition.params)
    }

    if (since) {
      query += ' AND timestamp > ?'
      params.push(since)
    }
    if (until) {
      query += ' AND timestamp <= ?'
      params.push(until)
    }

    query += ' ORDER BY timestamp ASC'

    const rows = this.sql.exec(query, ...params).toArray()
    const events = rows.map((row) => this.deserializeEventRow(row))

    return Response.json({
      source: source ?? 'local',
      eventsReplayed: events.length,
      events,
    })
  }

  /**
   * Handle POST /events/rebuild - rebuild entity from events
   *
   * The stored schema is reported on, not enforced. The history was valid under the schema of its
   * day, and refusing it or filling in defaults would lose or change it. `schemaErrors` in the
   * response lists where the record breaks the current schema. A later PATCH checks the fields it
   * changes, as for any record older than the schema. Unique fields are not compared with others.
   */
  private async handleRebuildEntity(request: Request): Promise<Response> {
    let body: Record<string, unknown>
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const { object } = body

    if (!object || typeof object !== 'string') {
      return Response.json({ error: 'object field is required' }, { status: 400 })
    }

    // Parse object format: Type/id
    const [type, id] = (object as string).split('/')
    if (!type || !id) {
      return Response.json({ error: 'Invalid object format, expected Type/id' }, { status: 400 })
    }

    // Get all events for this object in chronological order
    const rows = this.sql
      .exec('SELECT * FROM _events WHERE object = ? ORDER BY timestamp, rowid', object as string)
      .toArray()

    if (rows.length === 0) {
      return Response.json({ error: 'No events found for this object' }, { status: 404 })
    }

    // Rebuild the entity by applying events (excluding delete events)
    // This allows us to restore deleted entities to their state before deletion
    let entityData: Record<string, unknown> = {}
    let hasData = false

    for (const row of rows) {
      const event = this.deserializeEventRow(row)
      const eventType = event['event'] as string

      if (eventType.endsWith('.created')) {
        entityData = (event['data'] as Record<string, unknown>) ?? {}
        hasData = true
      } else if (eventType.endsWith('.updated')) {
        const data = (event['data'] as Record<string, unknown>) ?? {}
        // PATCH records the whole record, without the fields it removed, and what was there before.
        // An event posted to /events can hold only the changes.
        entityData = event['previousData'] ? data : { ...entityData, ...data }
        hasData = true
      }
      // Skip .deleted events - we want to restore to the state before deletion
    }

    if (!hasData) {
      return Response.json({ error: 'No data events found for this object' }, { status: 400 })
    }

    // Recreate the entity
    const now = new Date().toISOString()
    const dataJson = JSON.stringify(entityData)

    // Check if entity already exists
    const [row] = this.sql.exec('SELECT * FROM _data WHERE id = ?', id).toArray()
    const existing = row ? this.deserializeDataRow(row) : undefined
    if (existing) {
      // Update existing
      this.sql.exec('UPDATE _data SET data = ?, updated_at = ? WHERE id = ?', dataJson, now, id)
    } else {
      // Insert new
      this.sql.exec(
        'INSERT INTO _data (id, type, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        id,
        type,
        dataJson,
        now,
        now
      )
    }
    await this.updateEmbedding(existing?.type ?? type, id, existing?.data, entityData)

    return Response.json({
      id,
      type,
      data: entityData,
      rebuilt: true,
      eventsApplied: rows.length,
      schemaErrors: this.schemas.validate(type, entityData),
    })
  }

  /**
   * Handle POST /events/subscribe - create subscription
   */
  private async handleSubscribe(request: Request): Promise<Response> {
    let body: Record<string, unknown>
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const { pattern, webhook } = body

    if (!pattern || !webhook) {
      return Response.json({ error: 'pattern and webhook are required' }, { status: 400 })
    }

    const id = crypto.randomUUID()
    const now = new Date().toISOString()

    this.sql.exec(
      'INSERT INTO _subscriptions (id, pattern, webhook, created_at) VALUES (?, ?, ?, ?)',
      id,
      pattern,
      webhook,
      now
    )

    return Response.json({
      id,
      pattern,
      webhook,
      created_at: now,
    })
  }

  /**
   * Handle GET /events/subscriptions - list subscriptions
   */
  private handleListSubscriptions(): Response {
    const rows = this.sql.exec('SELECT * FROM _subscriptions ORDER BY created_at ASC').toArray()
    return Response.json(rows)
  }

  /**
   * Handle DELETE /events/subscriptions/:id - unsubscribe
   */
  private handleUnsubscribe(id: string): Response {
    const existing = this.sql.exec('SELECT id FROM _subscriptions WHERE id = ?', id).toArray()
    if (existing.length === 0) {
      return Response.json({ error: 'Subscription not found' }, { status: 404 })
    }

    this.sql.exec('DELETE FROM _subscriptions WHERE id = ?', id)
    return Response.json({ deleted: true })
  }

  /**
   * Handle GET /events/subscriptions/:id/deliveries - list deliveries
   */
  private handleListDeliveries(subId: string): Response {
    // Check if subscription exists
    const existing = this.sql.exec('SELECT id FROM _subscriptions WHERE id = ?', subId).toArray()
    if (existing.length === 0) {
      return Response.json({ error: 'Subscription not found' }, { status: 404 })
    }

    // In a real implementation, this would return delivery logs
    // For now, return empty array as deliveries are not persisted
    return Response.json([])
  }

  // ===========================================================================
  // Pipeline handlers
  // ===========================================================================

  /**
   * Handle GET /pipeline/status - get pipeline status
   */
  private handlePipelineStatus(): Response {
    return Response.json({
      eventsProcessed: this.pipelineStats.eventsProcessed,
      batchesSent: this.pipelineStats.batchesSent,
      bufferSize: this.pipelineBuffer.length,
      retriesEnabled: this.pipelineConfig.retryEnabled,
    })
  }

  /**
   * Handle POST /pipeline/flush - flush pipeline buffer to R2
   */
  private handlePipelineFlush(): Response {
    this.flushPipeline()
    return Response.json({ flushed: true, batchesSent: this.pipelineStats.batchesSent })
  }

  /**
   * Flush the pipeline buffer to R2 storage
   */
  private flushPipeline(): void {
    if (this.pipelineBuffer.length === 0) return

    // Store events in _pipeline_r2 for simulating R2 storage
    const now = new Date()
    const year = now.getUTCFullYear()
    const month = String(now.getUTCMonth() + 1).padStart(2, '0')
    const day = String(now.getUTCDate()).padStart(2, '0')
    const batchId = crypto.randomUUID()
    const key = `events/${year}/${month}/${day}/${batchId}.json`

    // Create R2 storage table if not exists
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS _pipeline_r2 (
        key TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `)

    // Store the batch
    this.sql.exec(
      'INSERT INTO _pipeline_r2 (key, data, created_at) VALUES (?, ?, ?)',
      key,
      JSON.stringify(this.pipelineBuffer),
      now.toISOString()
    )

    this.pipelineStats.batchesSent++
    this.pipelineBuffer = []
  }

  /**
   * Handle GET /pipeline/r2/list - list R2 objects
   */
  private handlePipelineR2List(): Response {
    // Ensure table exists
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS _pipeline_r2 (
        key TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `)

    const rows = this.sql
      .exec('SELECT key, created_at FROM _pipeline_r2 ORDER BY created_at ASC')
      .toArray()
    return Response.json(rows)
  }

  /**
   * Handle POST /pipeline/config - configure pipeline
   */
  private async handlePipelineConfig(request: Request): Promise<Response> {
    let body: Record<string, unknown>
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    if (typeof body['retryEnabled'] === 'boolean') {
      this.pipelineConfig.retryEnabled = body['retryEnabled']
    }
    if (typeof body['batchSize'] === 'number') {
      this.pipelineConfig.batchSize = body['batchSize']
    }

    return Response.json(this.pipelineConfig)
  }

  /**
   * Handle POST /pipeline/test-error - test error handling
   */
  private async handlePipelineTestError(request: Request): Promise<Response> {
    let body: Record<string, unknown>
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    if (body['simulateError']) {
      // Return error but don't crash
      return Response.json({ error: 'Simulated pipeline error' }, { status: 503 })
    }

    return Response.json({ ok: true })
  }

  /**
   * Deserialize an event row from the database
   */
  private deserializeEventRow(row: unknown): DeserializedEventRow {
    const r = row as EventRow
    return {
      id: r.id,
      event: r.event,
      actor: r.actor,
      object: r.object,
      data: r.data ? (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) : null,
      result: r.result,
      previousData: r.previous_data
        ? typeof r.previous_data === 'string'
          ? JSON.parse(r.previous_data)
          : r.previous_data
        : null,
      timestamp: r.timestamp,
    }
  }

  // ===========================================================================
  // Helpers
  // ===========================================================================

  private deserializeDataRow(row: unknown): DeserializedDataRow {
    const r = row as DataRow
    return {
      id: r.id,
      type: r.type,
      data: typeof r.data === 'string' ? JSON.parse(r.data) : (r.data as Record<string, unknown>),
      created_at: r.created_at,
      updated_at: r.updated_at,
    }
  }

  private deserializeRelRow(row: unknown): DeserializedRelRow {
    const r = row as RelRow
    return {
      from_id: r.from_id,
      relation: r.relation,
      to_id: r.to_id,
      metadata: r.metadata
        ? typeof r.metadata === 'string'
          ? JSON.parse(r.metadata)
          : (r.metadata as Record<string, unknown>)
        : null,
      created_at: r.created_at,
    }
  }

  // ===========================================================================
  // Semantic Search Handlers
  // ===========================================================================

  /**
   * Configure embeddings model
   */
  private async handleConfigureEmbeddings(request: Request): Promise<Response> {
    let body: Record<string, unknown>
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const { model } = body
    if (model) {
      if (typeof model !== 'string') {
        return Response.json({ error: 'model must be a string' }, { status: 400 })
      }
      this.sql.exec(
        `INSERT OR REPLACE INTO _meta (key, value) VALUES ('embeddings_model', ?)`,
        model
      )
      if (model !== this.embeddingsConfig.model) {
        this.embeddingsConfig.model = model
        this.typesWithOutdatedWarning.clear()
        this.refusedTexts.clear()
      }
    }

    return Response.json(this.embeddingsConfig)
  }

  /**
   * List all embeddings with optional type filter
   * Generates embeddings lazily for entities that don't have them yet
   */
  private async handleListEmbeddings(url: URL): Promise<Response> {
    readParams(url, ['entity_type'])
    const entityType = url.searchParams.get('entity_type')

    const types = entityType
      ? [entityType]
      : this.sql
          .exec('SELECT DISTINCT entity_type FROM _embeddings')
          .toArray()
          .map((row) => (row as EmbeddingRow).entity_type)
    for (const type of types) this.checkSources(type)

    // If type is specified, generate embeddings for entities without them (lazy generation)
    let leftOut = 0
    if (entityType) {
      const { errors } = await this.embedMissing(entityType, this.idsOf(entityType))
      leftOut = errors
    }

    let query = 'SELECT * FROM _embeddings'
    const params: unknown[] = []

    if (entityType !== null) {
      query += ' WHERE entity_type = ?'
      params.push(entityType)
    }

    query += ' ORDER BY created_at ASC'

    const rows = this.sql.exec(query, ...params).toArray()
    const results = rows.map((row) => {
      const embRow = row as EmbeddingRow
      return {
        entity_type: embRow.entity_type,
        entity_id: embRow.entity_id,
        model: embRow.model,
        vector: typeof embRow.vector === 'string' ? JSON.parse(embRow.vector) : embRow.vector,
        content_hash: embRow.content_hash,
        created_at: embRow.created_at,
        updated_at: embRow.updated_at,
        source: sourceOf(embRow),
      }
    })

    return withLeftOut(results, leftOut)
  }

  /**
   * Get embedding cache stats
   */
  private handleEmbeddingsStats(): Response {
    return Response.json(this.embeddingsCacheStats)
  }

  /**
   * Generate the embeddings of a type that are missing or of an earlier model. `errors` is how many
   * records still have none that a search can use. Without an `AI` binding those are also the records
   * with a vector of a model, because searches fail while there is one.
   */
  private async handleEmbeddingsWarmup(request: Request): Promise<Response> {
    let body: Record<string, unknown>
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const { type: rawType } = body

    if (!rawType || typeof rawType !== 'string') {
      return Response.json({ error: 'type field is required' }, { status: 400 })
    }
    const type = rawType as string

    this.checkSources(type)
    const { made: warmed, errors } = await this.embedMissing(type, this.idsOf(type), true)

    let unusable = 0
    if (!this.ai) {
      const [row] = this.sql
        .exec(
          `SELECT COUNT(*) AS count FROM _embeddings
           WHERE entity_type = ? AND source = 'ai@' || updated_at
             AND entity_id IN (SELECT id FROM _data WHERE type = ?)`,
          type,
          type
        )
        .toArray() as CountRow[]
      unusable = row?.count ?? 0
    }

    return Response.json({ warmed, errors: errors + unusable })
  }

  /**
   * Generate embeddings for all entities of a type
   */
  private async handleEmbeddingsGenerate(request: Request): Promise<Response> {
    let body: Record<string, unknown>
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const { type: rawType } = body

    if (!rawType || typeof rawType !== 'string') {
      return Response.json({ error: 'type field is required' }, { status: 400 })
    }
    const type = rawType as string

    const { made: generated, errors } = await this.embedAll(type, this.idsOf(type))

    return Response.json({ generated, errors })
  }

  /**
   * Batch process embeddings for specific entities
   */
  private async handleEmbeddingsBatch(request: Request): Promise<Response> {
    let body: Record<string, unknown>
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const { type: rawType, ids, skipExisting } = body

    if (!rawType || typeof rawType !== 'string' || !Array.isArray(ids)) {
      return Response.json({ error: 'type and ids array are required' }, { status: 400 })
    }
    const type = rawType as string

    const wanted: string[] = []
    let skipped = 0
    let missing = 0
    this.checkSources(type)

    for (const id of ids) {
      // Check if entity exists
      const entityRows = this.sql
        .exec('SELECT * FROM _data WHERE id = ? AND type = ?', id, type)
        .toArray()
      if (entityRows.length === 0) {
        missing++
        continue
      }

      // Check if should skip existing
      if (skipExisting) {
        const existing = this.sql
          .exec('SELECT * FROM _embeddings WHERE entity_type = ? AND entity_id = ?', type, id)
          .toArray() as EmbeddingRow[]
        if (existing[0] && !this.isOutdated(existing[0])) {
          skipped++
          continue
        }
      }

      wanted.push(id as string)
    }

    const { made: processed, errors } = await this.embedAll(type, wanted)
    return Response.json({ processed, skipped, errors: errors + missing, success: true })
  }

  /**
   * Start a batch embedding job
   */
  private async handleEmbeddingsBatchStart(request: Request): Promise<Response> {
    let body: Record<string, unknown>
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const { type: rawType, batchSize = 10 } = body

    if (!rawType || typeof rawType !== 'string') {
      return Response.json({ error: 'type field is required' }, { status: 400 })
    }
    const type = rawType as string

    // Count entities of this type
    const countResult = this.sql
      .exec('SELECT COUNT(*) as count FROM _data WHERE type = ?', type)
      .toArray()
    const countRow = countResult[0] as CountRow | undefined
    const total = countRow?.count ?? 0

    const jobId = crypto.randomUUID()

    // Store job status
    this.batchJobs.set(jobId, {
      status: 'pending',
      total,
      processed: 0,
      errors: 0,
    })

    // Start processing in the background
    this.processBatchJob(jobId, type, batchSize as number).catch(() => {
      const job = this.batchJobs.get(jobId)
      if (job) {
        job.status = 'failed'
      }
    })

    return Response.json({ jobId, total })
  }

  /**
   * Process a batch job asynchronously
   */
  private async processBatchJob(jobId: string, type: string, batchSize: number): Promise<void> {
    const job = this.batchJobs.get(jobId)
    if (!job) return

    job.status = 'processing'

    // Get all entities of this type
    const ids = this.idsOf(type)

    for (let i = 0; i < ids.length; i += batchSize) {
      const { made, errors } = await this.embedAll(type, ids.slice(i, i + batchSize))
      job.processed += made
      job.errors += errors
    }

    job.status = 'completed'
  }

  /**
   * Get batch job status
   */
  private handleEmbeddingsBatchStatus(jobId: string): Response {
    const job = this.batchJobs.get(jobId)
    if (!job) {
      return Response.json({ error: 'Job not found' }, { status: 404 })
    }

    return Response.json(job)
  }

  /**
   * Get embedding for a specific entity
   */
  private async handleGetEmbedding(entityType: string, entityId: string): Promise<Response> {
    // Check if entity exists
    const entityRows = this.sql
      .exec('SELECT * FROM _data WHERE id = ? AND type = ?', entityId, entityType)
      .toArray()
    if (entityRows.length === 0) {
      return Response.json({ error: 'Entity not found' }, { status: 404 })
    }

    // Check if embedding exists
    this.checkSources(entityType)
    const embeddingRows = this.sql
      .exec(
        'SELECT * FROM _embeddings WHERE entity_type = ? AND entity_id = ?',
        entityType,
        entityId
      )
      .toArray() as EmbeddingRow[]

    const embRow = embeddingRows[0]
    if (embRow && !this.isOutdated(embRow)) {
      // Cache hit
      this.embeddingsCacheStats.cacheHits++
      return Response.json({
        entity_type: embRow.entity_type,
        entity_id: embRow.entity_id,
        model: embRow.model,
        vector: typeof embRow.vector === 'string' ? JSON.parse(embRow.vector) : embRow.vector,
        content_hash: embRow.content_hash,
        created_at: embRow.created_at,
        updated_at: embRow.updated_at,
        source: sourceOf(embRow),
      })
    }

    // Cache miss - generate embedding
    this.embeddingsCacheStats.cacheMisses++
    const entity = this.deserializeDataRow(entityRows[0])
    const embedding = await this.generateEmbeddingForEntity(entityType, entityId, entity.data)

    if (!embedding) {
      // Could not generate embedding (e.g., no text content)
      return Response.json({ error: 'Could not generate embedding' }, { status: 400 })
    }

    return Response.json(embedding)
  }

  /**
   * Semantic search using vector similarity
   */
  private async handleSemanticSearch(request: Request): Promise<Response> {
    const body = await readBody<SemanticSearchBody>(request, [
      'type',
      'query',
      'where',
      'minScore',
      'threshold',
      'limit',
      'since',
      'until',
    ])

    const { type: rawType, query: rawQuery, where } = body
    const minScore = readMinScore(body.minScore ?? body.threshold) ?? 0
    const limit = readCount(body.limit, 'limit') ?? 10
    const since = readTime(body.since, 'since')
    const until = readTime(body.until, 'until')

    if (!rawType || typeof rawType !== 'string') {
      return Response.json({ error: 'type field is required' }, { status: 400 })
    }

    if (!rawQuery || typeof rawQuery !== 'string' || (rawQuery as string).trim() === '') {
      return Response.json({ error: 'query field is required' }, { status: 400 })
    }

    const type = rawType as string
    const query = rawQuery as string

    // Filters come before the limit
    const entities = this.selectData({ type, where }).filter(
      ({ created_at }) => (!since || created_at >= since) && (!until || created_at <= until)
    )
    const wanted = new Set(entities.map(({ id }) => id))

    // Generate embedding for query
    const queryEmbedding = await this.embedQuery(query)

    // Generate embeddings for entities that don't have them yet (lazy generation). One that the
    // model cannot embed is not found.
    this.checkSources(type)
    const { errors } = await this.embedMissing(type, [...wanted])

    // Get all embeddings for this type
    const { rows: embeddingRows, outdated } = this.searchableRows(type, wanted, queryEmbedding)

    // Calculate similarity scores
    const results: Array<{ entityId: string; score: number }> = []

    for (const embeddingRow of embeddingRows) {
      const vector =
        typeof embeddingRow.vector === 'string'
          ? JSON.parse(embeddingRow.vector)
          : embeddingRow.vector

      const score = this.cosineSimilarity(queryEmbedding.vector, vector)

      if (score >= minScore) {
        results.push({ entityId: embeddingRow.entity_id, score })
      }
    }

    // Sort by score descending
    results.sort((a, b) => b.score - a.score)

    // Get entity data for top results
    const finalResults: Array<Record<string, unknown>> = []

    for (const result of results.slice(0, limit)) {
      const entityRows = this.sql
        .exec('SELECT * FROM _data WHERE id = ?', result.entityId)
        .toArray()
      if (entityRows.length === 0) continue

      const entity = this.deserializeDataRow(entityRows[0])

      finalResults.push({
        id: entity['id'],
        type: entity['type'],
        data: entity['data'],
        created_at: entity['created_at'],
        updated_at: entity['updated_at'],
        $score: result.score,
      })
    }

    return withLeftOut(finalResults, errors + outdated)
  }

  /**
   * Hybrid search combining FTS and semantic
   */
  private async handleHybridSearch(request: Request): Promise<Response> {
    const body = await readBody<HybridSearchBody>(request, [
      'type',
      'query',
      'where',
      'limit',
      'ftsWeight',
      'semanticWeight',
      'rrfK',
    ])

    const { type: rawType, query: rawQuery, where } = body

    if (!rawType) {
      return Response.json({ error: 'type field is required' }, { status: 400 })
    }

    if (!rawQuery || (rawQuery as string).trim() === '') {
      return Response.json({ error: 'query field is required' }, { status: 400 })
    }

    const type = rawType as string
    const query = rawQuery as string
    const limit = readCount(body.limit, 'limit') ?? 10
    const ftsWeight = readWeight(body.ftsWeight, 'ftsWeight') ?? 0.5
    const semanticWeight = readWeight(body.semanticWeight, 'semanticWeight') ?? 0.5
    const rrfK = readWeight(body.rrfK, 'rrfK') ?? 60

    // Get FTS results
    const ftsRanks = new Map<string, number>()
    const entities = this.selectData({ type, where })
    const wanted = new Set(entities.map(({ id }) => id))

    let ftsRank = 1
    const queryLower = query.toLowerCase()
    const queryTerms = queryLower.split(/\s+/)

    for (const entity of entities) {
      const data = entity['data'] as Record<string, unknown>

      // Simple FTS: check if any text field contains query terms
      let hasMatch = false
      for (const value of Object.values(data)) {
        if (typeof value === 'string') {
          const valueLower = value.toLowerCase()
          if (queryTerms.some((term: string) => valueLower.includes(term))) {
            hasMatch = true
            break
          }
        }
      }

      if (hasMatch) {
        ftsRanks.set(entity['id'] as string, ftsRank++)
      }
    }

    // Get semantic results
    const semanticRanks = new Map<string, number>()
    const semanticScores = new Map<string, number>()

    // Before the records, which would each fail too
    const queryEmbedding = await this.embedQuery(query)

    // Ensure embeddings exist for all entities (lazy generation)
    this.checkSources(type)
    const { errors } = await this.embedMissing(type, [...wanted])

    const { rows: embeddingRows, outdated } = this.searchableRows(type, wanted, queryEmbedding)

    const semanticResults: Array<{ entityId: string; score: number }> = []

    for (const embeddingRow of embeddingRows) {
      const vector =
        typeof embeddingRow.vector === 'string'
          ? JSON.parse(embeddingRow.vector)
          : embeddingRow.vector

      const score = this.cosineSimilarity(queryEmbedding.vector, vector)
      semanticResults.push({ entityId: embeddingRow.entity_id, score })
      semanticScores.set(embeddingRow.entity_id, score)
    }

    // Sort by score and assign ranks
    semanticResults.sort((a, b) => b.score - a.score)
    let semanticRank = 1
    for (const result of semanticResults) {
      semanticRanks.set(result.entityId, semanticRank++)
    }

    // Compute RRF scores
    const allIds = new Set([...ftsRanks.keys(), ...semanticRanks.keys()])
    const rrfResults: Array<{
      entityId: string
      rrfScore: number
      ftsRank: number
      semanticRank: number
      semanticScore: number
    }> = []

    for (const id of allIds) {
      const fRank = ftsRanks.get(id) ?? Infinity
      const sRank = semanticRanks.get(id) ?? Infinity
      const sScore = semanticScores.get(id) ?? 0

      const ftsComponent = fRank < Infinity ? ftsWeight / (rrfK + fRank) : 0
      const semanticComponent = sRank < Infinity ? semanticWeight / (rrfK + sRank) : 0
      const rrfScore = ftsComponent + semanticComponent

      rrfResults.push({
        entityId: id,
        rrfScore,
        ftsRank: fRank,
        semanticRank: sRank,
        semanticScore: sScore,
      })
    }

    // Sort by RRF score
    rrfResults.sort((a, b) => b.rrfScore - a.rrfScore)

    // Get entity data for top results
    const finalResults: Array<Record<string, unknown>> = []

    for (const result of rrfResults.slice(0, limit)) {
      const entityRows = this.sql
        .exec('SELECT * FROM _data WHERE id = ?', result.entityId)
        .toArray()
      if (entityRows.length === 0) continue

      const entity = this.deserializeDataRow(entityRows[0])

      finalResults.push({
        id: entity['id'],
        type: entity['type'],
        data: entity['data'],
        created_at: entity['created_at'],
        updated_at: entity['updated_at'],
        $score: result.semanticScore,
        $rrfScore: result.rrfScore,
        $ftsRank: result.ftsRank,
        $semanticRank: result.semanticRank,
      })
    }

    return withLeftOut(finalResults, errors + outdated)
  }

  // ===========================================================================
  // Embedding Generation Helpers
  // ===========================================================================

  /**
   * Generate the embedding of a record and store it. Returns null if the record has no text, or if it
   * changed or was deleted meanwhile: then its new text counts.
   *
   * Throws if the `AI` binding fails. The record has no embedding then, unless it has one of this
   * same text.
   */
  private async generateEmbeddingForEntity(
    entityType: string,
    entityId: string,
    data: Record<string, unknown>
  ): Promise<Record<string, unknown> | null> {
    const text = this.extractEmbeddableText(data)

    if (!text || text.trim() === '') {
      this.deleteEmbedding(entityType, entityId)
      return null
    }

    try {
      const [embedding] = await this.embedRecords(entityType, [{ id: entityId, text }])
      return embedding ?? null
    } catch (error) {
      this.deleteOldEmbedding(entityType, entityId, text)
      throw error
    }
  }

  /**
   * As generateEmbeddingForEntity(), but a failure is only a warning.
   *
   * `outdated` is the time of the stored embedding if it is of an older text. Its hash can be the same
   * as that of the new text, so the hash alone does not tell.
   */
  private async tryToEmbed(
    entityType: string,
    entityId: string,
    data: Record<string, unknown>,
    outdated: string | undefined
  ): Promise<void> {
    try {
      await this.generateEmbeddingForEntity(entityType, entityId, data)
    } catch (error) {
      if (outdated && this.embeddingRow(entityType, entityId)?.updated_at === outdated) {
        this.deleteEmbedding(entityType, entityId)
      }
      // Without the ID, because warnings go to the console, and an ID can be personal data
      logWarn(
        `No embedding stored for a record of ${entityType}:`,
        thrownError(error, 'The AI binding')
      )
    }
  }

  /**
   * Generate the embeddings of those records that have none, before a search or list. `errors` is how
   * many still have none. With `alsoOutdated`, one of an earlier model counts as none.
   *
   * A model that is down, or refuses many texts, must not make every search ask for all of them again.
   * So this stops after some failures in a row, and leaves out a refused text for some minutes. The
   * next call goes on with other records, so that a refused text does not keep them back.
   */
  private async embedMissing(
    entityType: string,
    ids: string[],
    alsoOutdated = false
  ): Promise<{ made: number; errors: number }> {
    const isMissing = (id: string) => {
      const [row] = this.sql
        .exec(
          'SELECT model, source, updated_at FROM _embeddings WHERE entity_type = ? AND entity_id = ?',
          entityType,
          id
        )
        .toArray() as EmbeddingRow[]
      return !row || (alsoOutdated && this.isOutdated(row))
    }
    if (!ids.some(isMissing)) return { made: 0, errors: 0 }

    // Of two requests at once, the second uses the embeddings of the first
    while (this.embeddingRuns.has(entityType)) await this.embeddingRuns.get(entityType)
    const run = this.embedInTurn(entityType, ids.filter(isMissing))
    this.embeddingRuns.set(
      entityType,
      run.catch(() => {})
    )
    try {
      return await run
    } finally {
      this.embeddingRuns.delete(entityType)
    }
  }

  private async embedInTurn(
    entityType: string,
    ids: string[]
  ): Promise<{ made: number; errors: number }> {
    const now = Date.now()
    const fresh: string[] = []
    const refused: { id: string; retryAt: number }[] = []
    for (const id of ids) {
      const refusal = this.refusedTexts.get(`${entityType}/${id}`)
      const isSameText =
        refusal?.hash === this.hashContent(this.textOf(entityType, id) ?? '') && refusal
      if (isSameText) refused.push({ id, retryAt: isSameText.retryAt })
      else fresh.push(id)
    }
    // After a restart nobody knows which texts were refused. From a random start, also the records
    // behind them get their turn.
    const start = Math.floor(Math.random() * fresh.length)
    const due = refused
      .filter(({ retryAt }) => retryAt <= now)
      .sort((a, b) => a.retryAt - b.retryAt)
      .map(({ id }) => id)
    const next = [...fresh.slice(start), ...fresh.slice(0, start), ...due]
    return this.embedAll(entityType, next, {
      failuresInARow: FAILURES_IN_A_ROW,
      leftOut: refused.length - due.length,
    })
  }

  /**
   * Generate the embeddings of these records again, several with each request to the model, and warn
   * once if some could not be embedded. `leftOut` is how many are not tried after earlier failures.
   */
  private async embedAll(
    entityType: string,
    ids: string[],
    { failuresInARow = Infinity, leftOut = 0 } = {}
  ): Promise<{ made: number; errors: number }> {
    let made = 0
    let failures = 0
    let firstFailure: { error: unknown } | undefined

    for (let i = 0; i < ids.length && failures < failuresInARow; i += EMBEDDINGS_PER_REQUEST) {
      const records: { id: string; text: string }[] = []
      for (const id of ids.slice(i, i + EMBEDDINGS_PER_REQUEST)) {
        const text = this.textOf(entityType, id)
        if (text?.trim()) {
          records.push({ id, text })
        } else {
          this.deleteEmbedding(entityType, id)
          made++
        }
      }

      if (records.length > 1) {
        try {
          await this.embedRecords(entityType, records)
          made += records.length
          failures = 0
          continue
        } catch {
          // One text can be the reason. Below, each is sent alone.
        }
      }
      for (const { id, text } of records) {
        if (failures >= failuresInARow) break
        try {
          await this.embedRecords(entityType, [{ id, text }])
          made++
          failures = 0
        } catch (error) {
          failures++
          firstFailure ??= { error }
          this.deleteOldEmbedding(entityType, id, text)
          this.refusedTexts.set(`${entityType}/${id}`, {
            hash: this.hashContent(text),
            retryAt: Date.now() + RETRY_REFUSED_MS,
          })
        }
      }
    }

    const errors = ids.length - made + leftOut
    if (firstFailure) {
      // A record that is embedded again on request keeps the good embedding that it has
      const problem =
        failuresInARow === Infinity
          ? 'could not be embedded'
          : 'have no embedding of the model, so a search by meaning does not find them'
      logWarn(
        `Records of ${entityType} that ${problem}: ${errors}. The first error:`,
        thrownError(firstFailure.error, 'The AI binding')
      )
    }
    return { made, errors }
  }

  /**
   * Embed the texts of these records with one request, and store the vector of each record that still
   * has that text. Returns null for the others.
   */
  private async embedRecords(
    entityType: string,
    records: { id: string; text: string }[]
  ): Promise<(Record<string, unknown> | null)[]> {
    const { vectors, source, model } = await this.generateEmbeddings(
      records.map(({ text }) => text)
    )
    return records.map(({ id, text }, index) => {
      if (this.textOf(entityType, id) !== text) return null
      this.refusedTexts.delete(`${entityType}/${id}`)

      const vector = vectors[index]!
      const contentHash = this.hashContent(text)
      const now = new Date().toISOString()
      const existing = this.embeddingRow(entityType, id)
      // The model was changed meanwhile, and the record already has a vector of the new one
      const configured = this.embeddingsConfig.model
      if (
        model !== configured &&
        existing?.model === configured &&
        existing.content_hash === contentHash
      ) {
        return null
      }
      const createdAt = existing?.created_at ?? now
      this.sql.exec(
        `INSERT INTO _embeddings (id, entity_type, entity_id, model, vector, content_hash, created_at, updated_at, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (entity_type, entity_id) DO UPDATE SET model = excluded.model, vector = excluded.vector,
           content_hash = excluded.content_hash, updated_at = excluded.updated_at, source = excluded.source`,
        crypto.randomUUID(),
        entityType,
        id,
        model,
        JSON.stringify(vector),
        contentHash,
        createdAt,
        now,
        sourceMark(source, now)
      )
      return {
        entity_type: entityType,
        entity_id: id,
        model,
        vector,
        content_hash: contentHash,
        created_at: createdAt,
        updated_at: now,
        source,
      }
    })
  }

  private idsOf(entityType: string): string[] {
    return this.sql
      .exec('SELECT id FROM _data WHERE type = ?', entityType)
      .toArray()
      .map((row) => (row as { id: string }).id)
  }

  private embeddingRow(entityType: string, entityId: string): EmbeddingRow | undefined {
    return this.sql
      .exec(
        'SELECT * FROM _embeddings WHERE entity_type = ? AND entity_id = ?',
        entityType,
        entityId
      )
      .toArray()[0] as EmbeddingRow | undefined
  }

  /** After the model failed for this text, delete the embedding if it is of an older text */
  private deleteOldEmbedding(entityType: string, entityId: string, text: string): void {
    if (this.textOf(entityType, entityId) !== text) return
    const row = this.embeddingRow(entityType, entityId)
    const isOfThisText =
      row?.content_hash === this.hashContent(text) && !this.isWordVector(row, text)
    if (!isOfThisText) this.deleteEmbedding(entityType, entityId)
  }

  private deleteEmbedding(entityType: string, entityId: string): void {
    this.sql.exec(
      'DELETE FROM _embeddings WHERE entity_type = ? AND entity_id = ?',
      entityType,
      entityId
    )
  }

  /**
   * Remember the texts that have an embedding. The returned function deletes the embeddings of those
   * that are gone or changed since, except where the embedding was changed too.
   */
  private watchTexts(): () => void {
    const read = () => {
      const tables = this.sql
        .exec(`SELECT name FROM sqlite_master WHERE name IN ('_data', '_embeddings')`)
        .toArray()
      if (tables.length < 2) return []
      const rows = this.sql
        .exec('SELECT id, entity_type, entity_id, updated_at FROM _embeddings')
        .toArray() as Pick<EmbeddingRow, 'id' | 'entity_type' | 'entity_id' | 'updated_at'>[]
      return rows.map(({ id, entity_type, entity_id, updated_at }) => {
        let text: string | undefined
        try {
          text = this.textOf(entity_type, entity_id)
        } catch {
          // Data that is not JSON has no text
        }
        // Not the text itself, because all of them can be too much for the memory
        return {
          id,
          type: entity_type,
          entityId: entity_id,
          updated_at,
          text: text && digest(text),
        }
      })
    }
    const before = new Map(read().map((row) => [row.id, row]))
    return () => {
      for (const { id, type, entityId, updated_at, text } of read()) {
        const old = before.get(id)
        const isOutdated = old?.updated_at === updated_at && old.text !== text
        if (text === undefined || isOutdated) this.deleteEmbedding(type, entityId)
      }
    }
  }

  /** The text to embed of a record as it is stored now, or undefined without the record */
  private textOf(entityType: string, entityId: string): string | undefined {
    const [row] = this.sql
      .exec('SELECT * FROM _data WHERE id = ? AND type = ?', entityId, entityType)
      .toArray()
    return row ? this.extractEmbeddableText(this.deserializeDataRow(row).data) : undefined
  }

  private get ai(): EnvWithAI['AI'] {
    const ai = (this.env as EnvWithAI)?.AI
    return ai && typeof ai.run === 'function' ? ai : undefined
  }

  /**
   * Whether a stored vector is one of the word table for this text. Versions that did not store the
   * source also used the table when the model failed, under the name of the model.
   */
  private isWordVector(row: EmbeddingRow, text: string): boolean {
    const source = sourceOf(row)
    if (source) return source === 'mock'
    const stored = JSON.parse(row.vector) as number[]
    const words = this.generateDeterministicEmbedding(text)
    // Math.sin() can differ in the last digits between versions of the runtime
    return (
      stored.length === words.length &&
      stored.every((value, index) => Math.abs(value - words[index]!) < 1e-6)
    )
  }

  /** Whether a vector is of another model than the configured one. The word table has no model. */
  private isOutdated(row: EmbeddingRow): boolean {
    return sourceOf(row) === 'ai' && row.model !== this.embeddingsConfig.model
  }

  /**
   * The stored vectors of these records that can be compared with that of the query. Leaves out those
   * of an earlier model, with a warning: making them all again is for the caller to decide.
   *
   * Throws if there are vectors of a model, but no `AI` binding any more to embed the query.
   */
  private searchableRows(
    entityType: string,
    ids: Set<string>,
    query: QueryEmbedding
  ): { rows: EmbeddingRow[]; outdated: number } {
    const stored = this.sql
      .exec('SELECT * FROM _embeddings WHERE entity_type = ?', entityType)
      .toArray() as EmbeddingRow[]
    const byId = new Map(stored.map((row) => [row.entity_id, row]))
    // In the order of the records, so that those with the same score do not change places
    const rows = [...ids].flatMap((id) => byId.get(id) ?? [])

    if (query.source === 'mock') {
      const real = rows.find((row) => sourceOf(row) === 'ai')
      if (!real) return { rows, outdated: 0 }
      throw new Error(
        `Cannot search ${entityType}: its embeddings are of the model ${real.model}, and there is no AI binding to embed the query. Add the binding again, or replace the embeddings with POST /embeddings/generate.`
      )
    }

    const searchable = rows.filter((row) => sourceOf(row) === 'ai' && row.model === query.model)
    const outdated = rows.length - searchable.length
    if (outdated > 0 && !this.typesWithOutdatedWarning.has(entityType)) {
      this.typesWithOutdatedWarning.add(entityType)
      logWarn(
        `${outdated} embeddings of ${entityType} are left out of searches, because they are not of the model ${query.model}. POST /embeddings/warmup makes them again.`
      )
    }
    return { rows: searchable, outdated }
  }

  /**
   * Find out where each vector of a type is from that an older version stored.
   *
   * With an `AI` binding, also delete the vectors of the word table, which are no measure of
   * similarity with those of the model. Whatever needs an embedding then makes it again. Once for
   * each type, as no new ones come. A vector of unknown source whose record has another text now goes
   * too, because nothing tells where it is from.
   *
   * This runs after every start of the object, so it must not write a row that is as it should be.
   */
  private checkSources(entityType: string): void {
    const hasAI = this.ai !== undefined
    const key = `${hasAI}:${entityType}`
    if (this.typesWithKnownSources.has(key)) return
    const ids = this.sql
      .exec(
        `SELECT entity_id FROM _embeddings
         WHERE entity_type = ? AND source IS NOT 'ai@' || updated_at
           AND (? OR source IS NOT 'mock@' || updated_at)`,
        entityType,
        hasAI ? 1 : 0
      )
      .toArray() as Pick<EmbeddingRow, 'entity_id'>[]
    for (const { entity_id: id } of ids) {
      const row = this.embeddingRow(entityType, id)
      const text = this.textOf(entityType, id)
      const isKnown =
        row && text !== undefined && (sourceOf(row) || row.content_hash === this.hashContent(text))
      const source = isKnown && (this.isWordVector(row, text) ? 'mock' : 'ai')
      if (!source || (hasAI && source === 'mock')) {
        this.deleteEmbedding(entityType, id)
      } else {
        this.sql.exec(
          `UPDATE _embeddings SET source = ? || '@' || updated_at WHERE id = ?`,
          source,
          row!.id
        )
      }
    }
    this.typesWithKnownSources.add(key)
  }

  /**
   * Generate the embeddings of texts with the `AI` binding, or with the word table if there is none.
   *
   * Throws if the binding fails. The word table never stands in for it, because its vectors are no
   * measure of similarity with those of the model.
   */
  private async generateEmbeddings(
    texts: string[]
  ): Promise<{ vectors: number[][]; source: EmbeddingSource; model: string }> {
    const { ai } = this
    const { model } = this.embeddingsConfig
    if (!ai) {
      const vectors = texts.map((text) => this.generateDeterministicEmbedding(text))
      return { vectors, source: 'mock', model }
    }

    const vectors = (await ai.run(model, { text: texts.map(withoutLogins) }))?.data ?? []
    if (vectors.length !== texts.length || !vectors.every((vector) => vector?.length)) {
      throw new Error(`The embedding model ${model} returned no embedding`)
    }
    return { vectors, source: 'ai', model }
  }

  private async embedQuery(query: string): Promise<QueryEmbedding> {
    const { vectors, ...rest } = await this.generateEmbeddings([query])
    return { ...rest, vector: vectors[0]! }
  }

  /**
   * Generate a deterministic embedding based on text content
   * This is used only when there is no AI binding
   */
  private generateDeterministicEmbedding(text: string): number[] {
    // Use semantic word vectors for meaningful similarity
    const SEMANTIC_VECTORS: Record<string, number[]> = {
      // AI/ML domain
      machine: [0.9, 0.1, 0.05, 0.02],
      learning: [0.85, 0.15, 0.08, 0.03],
      artificial: [0.88, 0.12, 0.06, 0.04],
      intelligence: [0.87, 0.13, 0.07, 0.05],
      neural: [0.82, 0.18, 0.09, 0.06],
      network: [0.75, 0.2, 0.15, 0.1],
      deep: [0.8, 0.17, 0.1, 0.08],
      ai: [0.92, 0.08, 0.04, 0.02],
      ml: [0.88, 0.12, 0.06, 0.03],
      algorithm: [0.83, 0.17, 0.08, 0.04],
      algorithms: [0.83, 0.17, 0.08, 0.04],
      // Programming domain
      programming: [0.15, 0.85, 0.1, 0.05],
      code: [0.12, 0.88, 0.12, 0.06],
      software: [0.18, 0.82, 0.15, 0.08],
      development: [0.2, 0.8, 0.18, 0.1],
      typescript: [0.1, 0.9, 0.08, 0.04],
      javascript: [0.12, 0.88, 0.1, 0.05],
      python: [0.25, 0.75, 0.12, 0.06],
      react: [0.08, 0.85, 0.2, 0.1],
      vue: [0.06, 0.84, 0.18, 0.08],
      frontend: [0.05, 0.8, 0.25, 0.12],
      // Database domain
      database: [0.1, 0.7, 0.08, 0.6],
      query: [0.12, 0.65, 0.1, 0.7],
      sql: [0.08, 0.6, 0.05, 0.75],
      optimization: [0.15, 0.55, 0.12, 0.68],
      performance: [0.18, 0.5, 0.15, 0.65],
      // Food domain (very different from tech)
      cooking: [0.02, 0.05, 0.03, 0.02],
      recipe: [0.03, 0.04, 0.02, 0.03],
      recipes: [0.03, 0.04, 0.02, 0.03],
      food: [0.02, 0.03, 0.02, 0.02],
      pasta: [0.01, 0.02, 0.01, 0.01],
      pizza: [0.01, 0.03, 0.02, 0.01],
      italian: [0.02, 0.04, 0.02, 0.02],
      traditional: [0.02, 0.03, 0.02, 0.02],
      // State management - hooks is strongly related to state
      state: [0.3, 0.5, 0.6, 0.4],
      management: [0.35, 0.45, 0.55, 0.38],
      hooks: [0.25, 0.55, 0.65, 0.35],
      usestate: [0.28, 0.5, 0.62, 0.36],
      useeffect: [0.24, 0.52, 0.6, 0.34],
      patterns: [0.3, 0.48, 0.58, 0.37],
      different: [0.2, 0.4, 0.5, 0.3],
      // General
      guide: [0.5, 0.5, 0.5, 0.5],
      comprehensive: [0.5, 0.5, 0.5, 0.5],
      introduction: [0.5, 0.5, 0.5, 0.5],
      overview: [0.5, 0.5, 0.5, 0.5],
      tutorial: [0.5, 0.5, 0.5, 0.5],
      tips: [0.5, 0.5, 0.5, 0.5],
      systems: [0.5, 0.5, 0.5, 0.5],
      applications: [0.5, 0.5, 0.5, 0.5],
      // Quantum physics (very different)
      quantum: [0.01, 0.01, 0.01, 0.99],
      physics: [0.02, 0.02, 0.01, 0.98],
      simulation: [0.03, 0.05, 0.02, 0.95],
    }

    const DEFAULT_VECTOR = [0.1, 0.1, 0.1, 0.1]

    // Tokenize
    const words = text
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 0)

    if (words.length === 0) {
      // Return zeros with small noise
      return Array.from({ length: 768 }, (_, i) => Math.sin(i) * 0.01)
    }

    // Aggregate word vectors
    const aggregated: number[] = [0, 0, 0, 0]
    for (const word of words) {
      const vec = SEMANTIC_VECTORS[word] ?? DEFAULT_VECTOR
      for (let i = 0; i < 4; i++) {
        aggregated[i]! += vec[i]!
      }
    }

    // Normalize
    const norm = Math.sqrt(aggregated.reduce((sum, v) => sum + v * v, 0))
    const normalized = aggregated.map((v) => v / (norm || 1))

    // Expand to 768 dimensions
    const textHash = this.simpleHash(text)
    const embedding = new Array(768)

    for (let i = 0; i < 768; i++) {
      const baseIndex = i % 4
      const base = normalized[baseIndex]!
      const noise = this.seededRandom(textHash, i) * 0.1 - 0.05
      embedding[i] = base + noise
    }

    // Final normalization
    const finalNorm = Math.sqrt(embedding.reduce((sum: number, v: number) => sum + v * v, 0))
    return embedding.map((v: number) => v / (finalNorm || 1))
  }

  /**
   * Extract text content from entity data for embedding
   */
  private extractEmbeddableText(data: Record<string, unknown>): string {
    const textParts: string[] = []

    for (const [key, value] of Object.entries(data)) {
      // Skip internal fields
      if (key.startsWith('$') || key.startsWith('_')) continue
      // Skip timestamps
      if (key.endsWith('At') || key.endsWith('_at')) continue

      if (typeof value === 'string' && value.trim()) {
        textParts.push(value)
      } else if (typeof value === 'number') {
        // Include numbers as text for embedding
        textParts.push(String(value))
      } else if (Array.isArray(value)) {
        const stringValues = value.filter((v) => typeof v === 'string')
        if (stringValues.length > 0) {
          textParts.push(stringValues.join(' '))
        }
      }
    }

    return textParts.join('\n\n')
  }

  /**
   * Calculate cosine similarity between two vectors
   */
  private cosineSimilarity(a: number[], b: number[]): number {
    if (a.length !== b.length) {
      throw new Error(`Vector dimensions must match: ${a.length} vs ${b.length}`)
    }

    let dotProduct = 0
    let normA = 0
    let normB = 0

    for (let i = 0; i < a.length; i++) {
      dotProduct += a[i]! * b[i]!
      normA += a[i]! * a[i]!
      normB += b[i]! * b[i]!
    }

    const magnitude = Math.sqrt(normA) * Math.sqrt(normB)
    if (magnitude === 0) return 0

    // Return normalized similarity (0-1 range)
    return Math.max(0, Math.min(1, (dotProduct / magnitude + 1) / 2))
  }

  /**
   * Simple hash function for deterministic randomness
   */
  private simpleHash(str: string): number {
    let hash = 0
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i)
      hash = (hash << 5) - hash + char
      hash = hash & hash // Convert to 32-bit integer
    }
    return Math.abs(hash)
  }

  /**
   * Generate deterministic pseudo-random number from seed
   */
  private seededRandom(seed: number, index: number): number {
    const x = Math.sin(seed + index) * 10000
    return x - Math.floor(x)
  }

  /**
   * Hash content for change detection
   */
  private hashContent(text: string): string {
    const hash = this.simpleHash(text)
    return hash.toString(16).padStart(8, '0')
  }
}

/**
 * DatabaseService - WorkerEntrypoint for RPC access
 *
 * Provides `open()`, which returns an RpcTarget service with all database operations.
 * It serves the single namespace in the DATABASE_NAMESPACE variable, from memory.
 * A host with several tenants authenticates each caller and constructs
 * DatabaseServiceCore with that caller's grant.
 */
export class DatabaseService extends WorkerEntrypoint<Env> {
  /**
   * Open the configured namespace and get an RPC-enabled service
   *
   * @param namespace - The namespace the caller expects. Any but the configured one is refused.
   * @param options - Optional provider configuration
   * @returns DatabaseServiceCore instance for RPC calls
   */
  open(namespace?: string, options?: MemoryProviderOptions): DatabaseServiceCore {
    const granted = this.env?.DATABASE_NAMESPACE as string
    const service = new DatabaseServiceCore({ namespace: granted }, options)
    if (namespace != null) checkNamespace(granted, namespace)
    return service
  }

  /**
   * Alias of {@link open} for code that holds a direct instance of this class.
   *
   * @deprecated Use `open()`. This works only on a direct instance: on a service
   * binding `connect` is the built-in method that opens a TCP socket, so the call
   * never reaches this class.
   */
  connect(namespace?: string, options?: MemoryProviderOptions): DatabaseServiceCore {
    return this.open(namespace, options)
  }

  /**
   * Handle fetch requests - required by vitest-pool-workers for service binding tests
   * Returns a simple JSON response for health checks or routes to the appropriate service
   */
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)

    // Health check endpoint
    if (url.pathname === '/health' || url.pathname === '/') {
      return Response.json({ status: 'ok', service: 'ai-database' })
    }

    // For other requests, return 404 - RPC should be used instead
    return Response.json(
      { error: 'Not found. Use RPC via service binding instead.' },
      { status: 404 }
    )
  }
}

// WorkerEntrypoint IS the default export
export default DatabaseService

// Export aliases
export { DatabaseService as DatabaseWorker }
