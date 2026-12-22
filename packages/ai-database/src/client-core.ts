/** Client contracts for ai-database. The caller supplies the transport and endpoint. */

import type { ActionStatusType } from 'digital-objects/action-status'
// ==================== Types ====================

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
 * Deserialized event row
 */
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
 * Action interface
 */
export interface Action {
  id: string
  action: string
  actor: string
  object?: string
  status: ActionStatusType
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

// ==================== API Type ====================

/**
 * DatabaseServiceCoreAPI - Type-safe interface matching DatabaseServiceCore RPC methods
 *
 * This interface mirrors all public methods on DatabaseServiceCore so that
 * the RPC client provides full type safety when calling remote methods.
 */
export interface DatabaseServiceCoreAPI {
  // CRUD Operations
  get(type: string, id: string): Promise<EntityResult | null>
  list(type: string, options?: { limit?: number; offset?: number }): Promise<EntityResult[]>
  create(type: string, data: Record<string, unknown>, id?: string): Promise<EntityResult>
  update(type: string, id: string, data: Record<string, unknown>): Promise<EntityResult>
  delete(type: string, id: string): Promise<boolean>

  // Search Operations
  search(
    type: string,
    query: string,
    options?: { limit?: number; fields?: string[] }
  ): Promise<SearchResult[]>
  semanticSearch(
    type: string,
    query: string,
    options?: { limit?: number; threshold?: number }
  ): Promise<SemanticSearchResult[]>
  hybridSearch(
    type: string,
    query: string,
    options?: { limit?: number; ftsWeight?: number; semanticWeight?: number }
  ): Promise<HybridSearchResult[]>

  // Relationship Operations
  related(type: string, id: string, relation: string): Promise<EntityResult[]>
  relate(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string,
    metadata?: { matchMode?: 'exact' | 'fuzzy'; similarity?: number; matchedType?: string }
  ): Promise<void>
  unrelate(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string
  ): Promise<void>

  // Events API
  on(pattern: string, handler: (event: DeserializedEventRow) => void | Promise<void>): string
  unsubscribe(handlerId: string): void
  emit(
    eventOrOptions: string | { event: string; actor: string; object?: string; data?: unknown },
    data?: unknown
  ): Promise<DeserializedEventRow | null>
  listEvents(options?: {
    event?: string
    actor?: string
    object?: string
    since?: Date
    until?: Date
    limit?: number
  }): Promise<DeserializedEventRow[]>

  // Actions API
  createAction(options: {
    action: string
    actor: string
    object?: string
    data?: unknown
    total?: number
  }): Promise<Action | null>
  getAction(id: string): Promise<Action | null>
  updateAction(
    id: string,
    updates: { status?: string; progress?: number; result?: unknown; error?: string }
  ): Promise<Action | null>
  listActions(options?: {
    status?: string
    action?: string
    actor?: string
    object?: string
    since?: Date
    until?: Date
    limit?: number
  }): Promise<Action[]>

  // Artifacts API
  getArtifact(url: string, type: string): Promise<Artifact | null>
  setArtifact(
    url: string,
    type: string,
    data: { content: unknown; sourceHash: string; metadata?: Record<string, unknown> }
  ): Promise<void>
  deleteArtifact(url: string, type?: string): Promise<void>
  listArtifacts(url: string): Promise<Artifact[]>

  // Utility Methods
  clear(): void
}

/**
 * DatabaseServiceAPI - Type-safe interface matching DatabaseService RPC methods
 */
export interface DatabaseServiceAPI {
  connect(namespace?: string): DatabaseServiceCoreAPI
}

// ==================== Client Options ====================

/**
 * Options for creating an AI Database RPC client
 */
export interface DatabaseClientOptions {
  /** Authentication token or API key */
  token?: string
  /** Request timeout in milliseconds */
  timeout?: number
  /** Custom headers to include in requests */
  headers?: Record<string, string>
}

/** Remote methods always return a promise, including synchronous service methods. */
export type DatabaseClientProxy = {
  [K in keyof DatabaseServiceAPI]: DatabaseServiceAPI[K] extends (...args: infer A) => infer R
    ? (...args: A) => Promise<Awaited<R>>
    : DatabaseServiceAPI[K]
}

/** Port through which the client reaches a worker. */
export interface DatabaseTransport<Client extends DatabaseClientProxy = DatabaseClientProxy> {
  connect(url: string, options?: DatabaseClientOptions): Client
}

/** Connect using the caller's transport, preserving its additional client features. */
export function createDatabaseClient<Client extends DatabaseClientProxy>(
  transport: DatabaseTransport<Client>,
  url: string,
  options?: DatabaseClientOptions
): Client {
  return transport.connect(url, options)
}
