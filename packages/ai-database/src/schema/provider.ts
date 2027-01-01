/**
 * Database Provider Interface and Resolution
 *
 * Contains the DBProvider interface and provider resolution logic.
 *
 * @packageDocumentation
 */

import type {
  SemanticSearchOptions,
  HybridSearchOptions,
  DBEvent,
  DBAction,
  DBArtifact,
  CreateEventOptions,
  CreateActionOptions,
  EmbeddingsConfig,
} from './types.js'
import type { DBProvider, Transaction } from './provider-contract.js'
import type { ParsedSchema } from '../types.js'
import { setProviderResolver } from '../ai-promise-db.js'
import { logWarn } from '../logger.js'

export type { DBProvider, Transaction } from './provider-contract.js'

// =============================================================================
// Provider Interfaces
// =============================================================================

/**
 * Semantic search result with score
 */
export interface SemanticSearchResult {
  $id: string
  $type: string
  $score: number
  [key: string]: unknown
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
 * Extended provider interface with semantic search, events, actions, and artifacts
 *
 * Providers that support advanced features implement this interface.
 * Use type guards like `'semanticSearch' in provider` to check for support.
 */
export interface DBProviderExtended extends DBProvider {
  /** Configure embeddings for auto-generation */
  setEmbeddingsConfig(config: EmbeddingsConfig): void

  /** Semantic search using vector similarity */
  semanticSearch(
    type: string,
    query: string,
    options?: SemanticSearchOptions
  ): Promise<SemanticSearchResult[]>

  /** Hybrid search combining FTS and semantic */
  hybridSearch(
    type: string,
    query: string,
    options?: HybridSearchOptions
  ): Promise<HybridSearchResult[]>

  // Events API
  /** Subscribe to events matching a pattern */
  on(pattern: string, handler: (event: DBEvent) => void | Promise<void>): () => void
  /** Emit an event */
  emit(options: CreateEventOptions): Promise<DBEvent>
  emit(type: string, data: unknown): Promise<DBEvent>
  /** List events */
  listEvents(options?: {
    event?: string
    actor?: string
    object?: string
    since?: Date
    until?: Date
    limit?: number
  }): Promise<DBEvent[]>
  /** Replay events through a handler */
  replayEvents(options: {
    event?: string
    actor?: string
    since?: Date
    handler: (event: DBEvent) => void | Promise<void>
  }): Promise<void>

  // Actions API
  /** Create a new action */
  createAction(
    options: CreateActionOptions | { type: string; data: unknown; total?: number }
  ): Promise<DBAction>
  /** Get an action by ID */
  getAction(id: string): Promise<DBAction | null>
  /** Update an action */
  updateAction(
    id: string,
    updates: Partial<Pick<DBAction, 'status' | 'progress' | 'result' | 'error'>>
  ): Promise<DBAction>
  /** List actions */
  listActions(options?: {
    status?: DBAction['status']
    action?: string
    actor?: string
    object?: string
    since?: Date
    until?: Date
    limit?: number
  }): Promise<DBAction[]>
  /** Retry a failed action */
  retryAction(id: string): Promise<DBAction>
  /** Cancel an action */
  cancelAction(id: string): Promise<void>

  // Artifacts API
  /** Get an artifact */
  getArtifact(url: string, type: string): Promise<DBArtifact | null>
  /** Set an artifact */
  setArtifact(
    url: string,
    type: string,
    data: { content: unknown; sourceHash: string; metadata?: Record<string, unknown> }
  ): Promise<void>
  /** Delete an artifact */
  deleteArtifact(url: string, type?: string): Promise<void>
  /** List artifacts for a URL */
  listArtifacts(url: string): Promise<DBArtifact[]>
}

/**
 * Type guard to check if provider has semantic search
 */
export function hasSemanticSearch(
  provider: DBProvider
): provider is DBProvider & Pick<DBProviderExtended, 'semanticSearch'> {
  return 'semanticSearch' in provider
}

/**
 * Type guard to check if provider has hybrid search
 */
export function hasHybridSearch(
  provider: DBProvider
): provider is DBProvider & Pick<DBProviderExtended, 'hybridSearch'> {
  return 'hybridSearch' in provider
}

/**
 * Type guard to check if provider has events API
 */
export function hasEventsAPI(
  provider: DBProvider
): provider is DBProvider &
  Pick<DBProviderExtended, 'on' | 'emit' | 'listEvents' | 'replayEvents'> {
  return 'on' in provider && 'emit' in provider
}

/**
 * Type guard to check if provider has actions API
 */
export function hasActionsAPI(
  provider: DBProvider
): provider is DBProvider &
  Pick<
    DBProviderExtended,
    'createAction' | 'getAction' | 'updateAction' | 'listActions' | 'retryAction' | 'cancelAction'
  > {
  return 'createAction' in provider && 'getAction' in provider
}

/**
 * Type guard to check if provider has artifacts API
 */
export function hasArtifactsAPI(
  provider: DBProvider
): provider is DBProvider &
  Pick<DBProviderExtended, 'getArtifact' | 'setArtifact' | 'deleteArtifact' | 'listArtifacts'> {
  return 'getArtifact' in provider && 'setArtifact' in provider
}

/** Provider with transaction support */
interface TransactionalProvider extends DBProvider {
  beginTransaction(): Promise<Transaction>
}

/**
 * Type guard to check if provider supports transactions
 */
export function hasTransactionSupport(provider: DBProvider): provider is TransactionalProvider {
  return (
    'beginTransaction' in provider &&
    typeof (provider as TransactionalProvider).beginTransaction === 'function'
  )
}

/**
 * Type guard to check if provider has embeddings config
 */
export function hasEmbeddingsConfig(
  provider: DBProvider
): provider is DBProvider & Pick<DBProviderExtended, 'setEmbeddingsConfig'> {
  return 'setEmbeddingsConfig' in provider
}

// =============================================================================
// Provider Resolution
// =============================================================================

type ProviderResolver = () => Promise<DBProvider>

// Share an in-flight factory call. A failed initialization can be retried.
function lazyProvider(factory: () => DBProvider | Promise<DBProvider>): ProviderResolver {
  let pending: Promise<DBProvider> | undefined
  return () =>
    (pending ??= Promise.resolve()
      .then(factory)
      .catch((error) => {
        pending = undefined
        throw error
      }))
}

const injected = new WeakMap<ParsedSchema, ProviderResolver>()
const injectedStores = new WeakMap<ParsedSchema, DBProvider>()
let defaultProvider = lazyProvider(loadProvider)

/** What setProvider() got last, and whether it was used since */
let given: DBProvider | null = null
let wasUsed = false
let hasWarned = false
const SECOND_STORE =
  'setProvider() got a second store after the first one was used. There is one for the whole process, ' +
  'so a call that still runs with the first store now uses the second. Data of one customer can go to ' +
  'the store of another. If you have several stores, use DB(schema, { provider }) instead. A ' +
  'Durable Object that restarted causes this message too, because its new store looks like another ' +
  'one. To replace the store on purpose, such as in a test, call setProvider(null) first.'

export function providerFor(schema: ParsedSchema): ProviderResolver {
  return injected.get(schema) ?? resolveProvider
}

export function bindProvider(
  schema: ParsedSchema,
  source?: DBProvider | (() => DBProvider | Promise<DBProvider>)
): ProviderResolver {
  if (!source) return resolveProvider
  const get = typeof source === 'function' ? lazyProvider(source) : () => Promise.resolve(source)
  injected.set(schema, get)
  if (typeof source !== 'function') injectedStores.set(schema, source)
  return get
}

/** Whether a handler of db.on() hears the default store, because setProvider() was not called before */
let hasEarlyHandler = false
const EARLY_HANDLER =
  'setProvider() came after db.on() or events.on(), so those handlers hear the default store and never ' +
  'this one. Call setProvider() before them, or use DB(schema, { provider }).'

/** Remember that a handler of this schema subscribes now, so that setProvider() can warn */
export function noteHandler(schema: ParsedSchema): void {
  if (!injected.has(schema) && !given) hasEarlyHandler = true
}

/** The store that a schema uses, if that is known without waiting for one */
export function knownProvider(schema: ParsedSchema): DBProvider | null {
  return injected.has(schema) ? injectedStores.get(schema) ?? null : given
}

/** File count threshold for suggesting ClickHouse upgrade */
const FILE_COUNT_THRESHOLD = 10_000

/**
 * Set the store of every `DB()` that got no `provider` of its own.
 *
 * There is one for the whole process, and the last call wins, also for a `DB()` made before. Two
 * Durable Objects can share a process, and so can two requests. Where they have different stores,
 * do not call this: a call then writes to the store of another. Give each its own instead:
 *
 * ```ts
 * const { db } = DB(schema, { provider })
 * ```
 *
 * It warns once, when it gets a second store after the first was used. A Durable Object that restarts
 * also brings a new store, which looks the same from here. To replace the store on purpose, such as
 * in a test, pass null first.
 *
 * Pass null to reset the default and resolve DATABASE_URL on the next read.
 */
export function setProvider(provider: DBProvider | null): void {
  if (provider && hasEarlyHandler) logWarn(EARLY_HANDLER)
  hasEarlyHandler = false
  if (provider !== given) {
    if (provider && given && wasUsed && !hasWarned) {
      hasWarned = true
      logWarn(SECOND_STORE)
    }
    given = provider
    wasUsed = false
  }
  defaultProvider = provider
    ? () => {
        wasUsed = true
        return Promise.resolve(provider)
      }
    : lazyProvider(loadProvider)
  setProviderResolver(resolveProvider)
}

/**
 * Parsed DATABASE_URL
 */
interface ParsedDatabaseUrl {
  provider: 'fs' | 'sqlite' | 'clickhouse' | 'memory'
  /** Content root directory */
  root: string
  /** Remote URL for Turso/ClickHouse HTTP */
  remoteUrl?: string
}

/**
 * Parse DATABASE_URL into provider type and paths
 *
 * Local storage (all use .db/ folder):
 * - `./content` => fs (default)
 * - `sqlite://./content` => sqlite stored in ./content/.db/index.sqlite
 * - `chdb://./content` => clickhouse stored in ./content/.db/clickhouse/
 *
 * Remote:
 * - `libsql://your-db.turso.io` => Turso SQLite
 * - `clickhouse://host:8123` => ClickHouse HTTP
 * - `:memory:` => in-memory
 */
function parseDatabaseUrl(url: string): ParsedDatabaseUrl {
  if (!url) return { provider: 'fs', root: './content' }

  // In-memory
  if (url === ':memory:') {
    return { provider: 'memory', root: '' }
  }

  // Remote Turso
  if (url.startsWith('libsql://') || url.includes('.turso.io')) {
    return { provider: 'sqlite', root: '', remoteUrl: url }
  }

  // Remote ClickHouse
  if (url.startsWith('clickhouse://') && url.includes(':')) {
    // clickhouse://host:port/db
    return { provider: 'clickhouse', root: '', remoteUrl: url.replace('clickhouse://', 'https://') }
  }

  // Local SQLite: sqlite://./content => ./content/.db/index.sqlite
  if (url.startsWith('sqlite://')) {
    const root = url.replace('sqlite://', '') || './content'
    return { provider: 'sqlite', root }
  }

  // Local ClickHouse (chDB): chdb://./content => ./content/.db/clickhouse/
  if (url.startsWith('chdb://')) {
    const root = url.replace('chdb://', '') || './content'
    return { provider: 'clickhouse', root }
  }

  // Default: filesystem
  return { provider: 'fs', root: url }
}

/**
 * Resolve provider from DATABASE_URL environment variable
 *
 * @example
 * ```bash
 * # Filesystem (default) - stores in ./content with .db/ metadata
 * DATABASE_URL=./content
 *
 * # Local SQLite - stores in ./content/.db/index.sqlite
 * DATABASE_URL=sqlite://./content
 *
 * # Remote Turso
 * DATABASE_URL=libsql://your-db.turso.io
 *
 * # Local ClickHouse (chDB) - stores in ./content/.db/clickhouse/
 * DATABASE_URL=chdb://./content
 *
 * # Remote ClickHouse
 * DATABASE_URL=clickhouse://localhost:8123
 *
 * # In-memory (testing)
 * DATABASE_URL=:memory:
 * ```
 */
export function resolveProvider(): Promise<DBProvider> {
  return defaultProvider()
}

async function loadProvider(): Promise<DBProvider> {
  setProviderResolver(resolveProvider)
  const databaseUrl =
    (typeof process !== 'undefined' && process.env?.['DATABASE_URL']) || './content'
  const { provider, root, remoteUrl } = parseDatabaseUrl(databaseUrl)

  try {
    switch (provider) {
      case 'fs': {
        const { createFsProvider } = await import('@mdxdb/fs')
        const db = await createFsProvider({ root })
        void checkFileCountThreshold(root)
        return db
      }
      case 'sqlite': {
        const { createSqliteProvider } = await import('@mdxdb/sqlite')
        return await createSqliteProvider({ url: remoteUrl ?? `file:${root}/.db/index.sqlite` })
      }
      case 'clickhouse': {
        const { createClickhouseProvider } = await import('@mdxdb/clickhouse')
        return await createClickhouseProvider(
          remoteUrl
            ? { mode: 'http', url: remoteUrl }
            : { mode: 'chdb', url: `${root}/.db/clickhouse` }
        )
      }
    }
  } catch {
    logWarn(`@mdxdb/${provider} not available, falling back to memory provider`)
  }
  const { createMemoryProvider } = await import('../memory-provider.js')
  return createMemoryProvider()
}

/**
 * Check file count and warn if approaching threshold
 */
async function checkFileCountThreshold(root: string): Promise<void> {
  try {
    const fs = await import('node:fs/promises')
    const path = await import('node:path')

    async function countFiles(dir: string): Promise<number> {
      let count = 0
      try {
        const entries = await fs.readdir(dir, { withFileTypes: true })
        for (const entry of entries) {
          if (entry.name.startsWith('.')) continue
          if (entry.isDirectory()) {
            count += await countFiles(path.join(dir, entry.name))
          } else if (entry.name.endsWith('.mdx') || entry.name.endsWith('.md')) {
            count++
          }
        }
      } catch {
        // Directory doesn't exist yet
      }
      return count
    }

    const count = await countFiles(root)
    if (count > FILE_COUNT_THRESHOLD) {
      logWarn(
        `You have ${count.toLocaleString()} MDX files. ` +
          `Consider upgrading to ClickHouse for better performance: ` +
          `DATABASE_URL=chdb://./data/clickhouse`
      )
    }
  } catch {
    // Ignore errors in file counting
  }
}
