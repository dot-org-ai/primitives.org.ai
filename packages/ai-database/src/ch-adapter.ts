/**
 * ClickHouse DBProvider adapter (Stack A analytics layer)
 *
 * First-class adapter for the analytical leg of Stack A per
 * [ADR-0003](../../../docs/adr/0003-storage-strategy-pg-clickhouse-default.md).
 * Implements the {@link DBProviderPort} surface with:
 *
 * - **Tier 1 (entity CRUD)** against a `things` table backed by a
 *   `ReplacingMergeTree` so updates produce a logical upsert at merge time.
 * - **Tier 2 (graph traversal)** via Actions: subject/object/recipient/...
 *   queries against an append-only `actions` table.
 * - **Tier 3 (analytics)** declared **first-class** — ClickHouse is the
 *   substrate for cross-cascade aggregations, time-series rollups, and
 *   large-scan analytical queries (cf. ADR-0003 "Tier 3 first-class on
 *   ClickHouse"). `analyticsQuery` is exposed for ad-hoc SQL.
 * - **Tier 4 (vector search)** native via ClickHouse's vector distance
 *   functions (`cosineDistance`, `L2Distance`, `dotProduct`) up to
 *   ~64,000 dimensions. Embeddings live in a companion `embeddings`
 *   table (`ns, thing_id, type, embedding Array(Float32)`) joined to
 *   `things`. Callers seed it via {@link ClickHouseProvider.upsertEmbedding}
 *   and query via {@link ClickHouseProvider.vectorSearch}. Frame-aware
 *   role filtering is deferred to a follow-up refinement bead.
 * - **SVO Action recording** + **Verb registry** declared via
 *   `hasActionRecording: true` and `hasVerbRegistry: true`.
 * - **Sharding**: `unsharded` by default (ClickHouse's strength is wide
 *   tables on a single cluster). The `ns` column doubles as a partition
 *   key for callers that want logical tenant separation; declaring
 *   `partitioned-by-tenant` switches the capability flag.
 *
 * ## Cascade write path
 *
 * The cascade-scale write path on ClickHouse is **bulk INSERT via
 * `JSONEachRow` format** — a single HTTP POST per batch carries the full
 * write set. {@link ClickHouseProvider.commitBatch} implements this shape;
 * each batch becomes one HTTP request.
 *
 * ## Driver choice
 *
 * The adapter is HTTP-based and driver-agnostic. It consumes a
 * {@link ClickHouseHttpFetcher} — a function that takes a SQL query plus
 * an optional body and returns the response text. Any HTTP client
 * (`fetch`, `node-fetch`, `undici`, Cloudflare Workers `fetch`) works.
 *
 * For ad-hoc scripting against a ClickHouse Cloud or self-hosted instance,
 * {@link createClickHouseHttpFetcher} wraps a basic-auth fetch call.
 *
 * ## Schema
 *
 * The adapter assumes a database named `aidb` (configurable). DDL:
 *
 * ```sql
 * CREATE DATABASE IF NOT EXISTS aidb;
 *
 * CREATE TABLE IF NOT EXISTS aidb.things (
 *   ns         String,
 *   id         String,
 *   type       String,
 *   data       String,             -- JSON-encoded payload
 *   created_at DateTime64(3) DEFAULT now64(3),
 *   updated_at DateTime64(3) DEFAULT now64(3),
 *   version    UInt64        DEFAULT toUnixTimestamp64Milli(now64(3))
 * ) ENGINE = ReplacingMergeTree(version)
 * ORDER BY (ns, type, id);
 *
 * CREATE TABLE IF NOT EXISTS aidb.actions (
 *   ns          String,
 *   id          String,
 *   verb        String,
 *   subject     String,
 *   object      String,
 *   roles       String,            -- JSON-encoded role map
 *   data        String,            -- JSON-encoded payload
 *   status      LowCardinality(String) DEFAULT 'pending',
 *   created_at  DateTime64(3) DEFAULT now64(3),
 *   completed_at Nullable(DateTime64(3))
 * ) ENGINE = MergeTree
 * PARTITION BY toYYYYMM(created_at)
 * ORDER BY (ns, verb, subject, created_at);
 *
 * CREATE TABLE IF NOT EXISTS aidb.verbs (
 *   name       String,
 *   data       String,
 *   created_at DateTime64(3) DEFAULT now64(3),
 *   version    UInt64        DEFAULT toUnixTimestamp64Milli(now64(3))
 * ) ENGINE = ReplacingMergeTree(version)
 * ORDER BY name;
 * ```
 *
 * `bootstrapClickHouseSchema(fetcher)` ships the DDL above.
 *
 * @packageDocumentation
 */

import {
  isTerminalActionStatus,
  normalizeActionStatus,
  actionStatusOf,
  storedActionStatuses,
} from 'digital-objects/action-status'
import type { ActionState } from 'digital-objects/action-status'
import type { DBProvider } from './schema/provider.js'
import type { ListOptions, SearchOptions } from './schema/types.js'
import type {
  DBProviderPort,
  ProviderTierCapabilities,
  SVOAction,
  ActionQuery,
  VerbDefinitionInput,
  VerbRecord,
  DBProviderSVO,
  VectorSearchPort,
  VectorSearchHit,
  VectorSimilarityMetric,
} from './db-provider-port.js'
import {
  validateTypeName,
  validateEntityId,
  validateEntityData,
  validateRelationName,
  validateSearchQuery,
  validateListOptions,
  vectorSearchLimit,
  validateSearchOptions,
  isDangerousField,
  rejectPrototypeKeys,
  validateBatch,
  validateSqlIdentifier,
} from './validation.js'
import { EntityAlreadyExistsError, EntityNotFoundError } from './errors.js'
import { stampEntity, updateEntity } from './merge-entity.js'
import { uniqueTimestamp } from './unique-timestamp.js'

// =============================================================================
// Fetcher shape — driver-agnostic
// =============================================================================

/**
 * HTTP-shaped ClickHouse query / insert fetcher.
 *
 * The single function takes a SQL query (URL-encoded into the request) plus
 * an optional body (used for `INSERT ... FORMAT JSONEachRow` payloads) and
 * returns the response text. JSON parsing is performed by the adapter.
 *
 * Implementations may pin a base URL, credentials, and database — the
 * adapter only asks for `(query, body, params)`.
 *
 * @param query - The SQL query to run. The adapter ALWAYS appends
 *   `FORMAT JSON` (for SELECT) or `FORMAT JSONEachRow` (for INSERT) where
 *   appropriate before passing in.
 * @param body - Optional HTTP request body (for inserts).
 * @param params - Values for the `{name:Type}` placeholders in the query. Send each as the URL
 *   parameter `param_<name>`, with backslash, tab and newline escaped as `\\`, `\t` and `\n`.
 *   Filters and searches use them. ClickHouse rejects a query whose parameters are missing.
 * @returns Raw response text from ClickHouse. Reject when the HTTP status is not a success.
 */
export type ClickHouseHttpFetcher = (
  query: string,
  body?: string,
  params?: Readonly<Record<string, string>>
) => Promise<string>

/**
 * Options for {@link createClickHouseHttpFetcher}.
 */
export interface ClickHouseHttpFetcherOptions {
  /** Base URL of the ClickHouse HTTP endpoint, e.g. `https://abc.clickhouse.cloud:8443`. */
  url: string
  /** Username for HTTP basic auth. */
  username?: string
  /** Password for HTTP basic auth. */
  password?: string
  /** Database to scope queries to (sent via `database=` query string param). */
  database?: string
  /** A `fetch`-compatible function. Defaults to global `fetch`. */
  fetchImpl?: typeof fetch
}

/**
 * Wrap a `fetch`-compatible function into a {@link ClickHouseHttpFetcher}.
 *
 * Sends queries via POST with the SQL as the request body for SELECTs and
 * with the data block as the body when `body` is supplied (insert path).
 * Basic-auth credentials are encoded into the `Authorization` header.
 *
 * @example
 * ```ts
 * import { createClickHouseHttpFetcher, createClickHouseProvider } from 'ai-database'
 *
 * const fetcher = createClickHouseHttpFetcher({
 *   url: env.CLICKHOUSE_URL,
 *   username: env.CLICKHOUSE_USER,
 *   password: env.CLICKHOUSE_PASSWORD,
 *   database: 'aidb',
 * })
 * const provider = createClickHouseProvider({
 *   fetcher,
 *   namespace: 'tenant-9',
 * })
 * ```
 */
export function createClickHouseHttpFetcher(
  options: ClickHouseHttpFetcherOptions
): ClickHouseHttpFetcher {
  const fetchImpl = options.fetchImpl ?? fetch
  const auth =
    options.username !== undefined
      ? 'Basic ' + btoa(`${options.username}:${options.password ?? ''}`)
      : undefined
  const dbParam = options.database ? `database=${encodeURIComponent(options.database)}` : null

  return async (query, body, values = {}) => {
    const params: string[] = []
    if (dbParam) params.push(dbParam)
    for (const [name, value] of Object.entries(values)) {
      // ClickHouse reads parameters in its tab-separated format
      const escaped = value.replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\n/g, '\\n')
      params.push(`param_${name}=${encodeURIComponent(escaped)}`)
    }
    // When body is supplied (insert path), the SQL goes via the `query=` param
    // and the body carries the rows. Otherwise, send SQL as the body.
    let url = options.url
    let requestBody: string
    if (body !== undefined) {
      params.push(`query=${encodeURIComponent(query)}`)
      requestBody = body
    } else {
      requestBody = query
    }
    if (params.length > 0) url = `${url}?${params.join('&')}`

    const headers: Record<string, string> = {
      'Content-Type': 'text/plain; charset=utf-8',
    }
    if (auth) headers['Authorization'] = auth

    const response = await fetchImpl(url, {
      method: 'POST',
      headers,
      body: requestBody,
    })
    const text = await response.text()
    if (!response.ok) {
      throw new Error(`ClickHouse HTTP ${response.status}: ${text.slice(0, 500)}`)
    }
    return text
  }
}

// =============================================================================
// Configuration
// =============================================================================

/**
 * Options for {@link createClickHouseProvider}.
 */
export interface ClickHouseProviderOptions {
  /** HTTP fetcher (typically constructed via {@link createClickHouseHttpFetcher}). */
  fetcher: ClickHouseHttpFetcher

  /**
   * Namespace / partition key written into every row.
   *
   * @default 'default'
   */
  namespace?: string

  /**
   * ClickHouse database housing the tables. Must already exist (or use
   * {@link bootstrapClickHouseSchema}).
   *
   * @default 'aidb'
   */
  database?: string

  /**
   * Sharding model to declare. ClickHouse defaults to `unsharded` because
   * a single cluster handles wide-table analytical queries, but
   * deployments using namespace partitioning may declare
   * `partitioned-by-tenant` to signal the boundary to callers.
   *
   * @default 'unsharded'
   */
  shardingModel?: 'unsharded' | 'partitioned-by-tenant'

  /**
   * Vector dimensions for the embedding columns. Used by the capability
   * declaration only — the actual vector column shape is defined by the
   * schema DDL.
   *
   * @default 1536
   */
  vectorDimensions?: number

  /**
   * Driver name for logs / capability metadata.
   *
   * @default 'clickhouse-http'
   */
  driver?: 'clickhouse-http' | string
}

// =============================================================================
// SQL helpers
// =============================================================================

const DEFAULT_DATABASE = 'aidb'
const DEFAULT_NAMESPACE = 'default'
const DEFAULT_VECTOR_DIMS = 1536
const CH_MAX_VECTOR_DIMS = 64_000

/** Generate a UUID for adapter-issued ids. */
function genId(): string {
  return crypto.randomUUID()
}

/**
 * SQL string-literal escape — ClickHouse accepts single-quoted strings
 * with backslash escapes.
 */
export function quote(value: string | null | undefined): string {
  if (value === null || value === undefined) return 'NULL'
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

/**
 * Coerce arbitrary string-encoded JSON column values into a plain object.
 * The schema stores `data`, `roles` as String for portability across
 * ClickHouse versions — JSON type support varies by deployment.
 */
function asJsonb(value: unknown): Record<string, unknown> {
  if (!value) return {}
  if (typeof value === 'string') {
    if (value.length === 0) return {}
    try {
      return JSON.parse(value) as Record<string, unknown>
    } catch {
      return {}
    }
  }
  if (typeof value === 'object') return value as Record<string, unknown>
  return {}
}

function asDate(value: unknown): Date | undefined {
  if (!value) return undefined
  if (value instanceof Date) return value
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value)
    return Number.isNaN(d.getTime()) ? undefined : d
  }
  return undefined
}

function asString(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined
  if (typeof value === 'string' && value.length === 0) return undefined
  return String(value)
}

/**
 * ReplacingMergeTree keeps the highest version. An update uses the time in milliseconds. A create
 * uses this minus the time, which is lower than any update since 2024 (and positive until 2077), so
 * the earlier of two creations of one id wins a merge and the later one sees it.
 */
const FIRST_CREATE_WINS = 3.4e12

/**
 * Format a Date as ClickHouse `DateTime64(3)`-compatible literal:
 * `'2026-05-05 12:34:56.789'`.
 */
function chDateTime(date: Date): string {
  // ClickHouse accepts `YYYY-MM-DD HH:MM:SS.sss` in single-quotes.
  const iso = date.toISOString()
  // 2026-05-05T12:34:56.789Z -> 2026-05-05 12:34:56.789
  return iso.replace('T', ' ').replace('Z', '')
}

/**
 * ClickHouse JSON response shape for `FORMAT JSON` queries.
 */
interface CHJsonResponse<T> {
  data: T[]
  rows?: number
  rows_before_limit_at_least?: number
  meta?: Array<{ name: string; type: string }>
}

function parseJsonResponse<T = Record<string, unknown>>(text: string): T[] {
  if (!text || text.length === 0) return []
  try {
    const parsed = JSON.parse(text) as CHJsonResponse<T>
    return parsed.data ?? []
  } catch {
    // Some ClickHouse responses for non-SELECT statements are empty or
    // plain text; treat as no data.
    return []
  }
}

/** As parseJsonResponse, but rejects an answer that ClickHouse cut short after sending `200` */
function parseCompleteResponse<T>(text: string): T[] {
  if (!text) return []
  let parsed: CHJsonResponse<T> & { exception?: string }
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error(`ClickHouse sent an unreadable response: ${text.slice(-500)}`)
  }
  if (parsed.exception) throw new Error(`ClickHouse: ${parsed.exception}`)
  return parsed.data ?? []
}

/** Adds a query parameter and returns its placeholder */
type Bind = (value: string | number, type?: 'String' | 'Float64') => string

function parameters(): { bind: Bind; params: Record<string, string> } {
  const params: Record<string, string> = {}
  const bind: Bind = (value, type = 'String') => {
    const name = `p${Object.keys(params).length}`
    params[name] = String(value)
    return `{${name}:${type}}`
  }
  return { bind, params }
}

/** Conditions that match as `entity[key] === value` does, or undefined when nothing can match */
function whereConditions(where: ListOptions['where'], bind: Bind): string[] | undefined {
  const conditions: string[] = []
  for (const [key, value] of Object.entries(where ?? {})) {
    if (key === '$id' || key === '$type') {
      if (typeof value !== 'string') return undefined
      conditions.push(`${key === '$id' ? 'id' : 'type'} = ${bind(value)}`)
    } else if (typeof value === 'string') {
      // JSONExtractString returns '' for a missing field and for one that is not text
      const field = `data, ${bind(key)}`
      conditions.push(
        `JSONType(${field}) = 'String'`,
        `JSONExtractString(${field}) = ${bind(value)}`
      )
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      conditions.push(
        `toFloat64OrNull(JSONExtractRaw(data, ${bind(key)})) = ${bind(value, 'Float64')}`
      )
    } else if (value === undefined || value === null || typeof value === 'boolean') {
      conditions.push(`JSONExtractRaw(data, ${bind(key)}) = ${bind(JSON.stringify(value) ?? '')}`)
    } else {
      // Objects cannot be reference-equal to a deserialized field
      return undefined
    }
  }
  return conditions
}

function fieldText(field: string, bind: Bind): string {
  if (field === '$id' || field === '$type') return field.slice(1)
  const path = `data, ${bind(field)}`
  return `if(JSONType(${path}) = 'String', JSONExtractString(${path}), JSONExtractRaw(${path}))`
}

/**
 * Sorts as DatabaseDO does: numbers by value, with true and false as 1 and 0, then text by code
 * point. A missing or null field comes last. Descending is the reverse.
 */
function orderByTerms({ orderBy, order }: ListOptions = {}, bind: Bind): string[] {
  if (!orderBy) return []
  const direction = order === 'desc' ? 'DESC' : 'ASC'
  const text = fieldText(orderBy, bind)
  if (orderBy === '$id' || orderBy === '$type') return [`${text} ${direction}`]
  const raw = `JSONExtractRaw(data, ${bind(orderBy)})`
  const missing = `${raw} IN ('', 'null')`
  const number = `toFloat64OrNull(transform(${raw}, ['true', 'false'], ['1', '0'], ${raw}))`
  return [
    `${missing} ${direction}`,
    `isNull(${number}) ${direction}`,
    `${number} ${direction}`,
    `if(${missing} OR isNotNull(${number}), '', ${text}) ${direction}`,
  ]
}

function pageClause({ limit, offset }: ListOptions = {}): string {
  return [
    ...(limit !== undefined && limit !== Infinity ? [`LIMIT ${Number(limit)}`] : []),
    ...(offset ? [`OFFSET ${Number(offset)}`] : []),
  ].join(' ')
}

// =============================================================================
// ClickHouseProvider
// =============================================================================

/** For the lists of values in a query. By default ClickHouse takes 262,144 bytes for all of it. */
const MAX_LIST_BYTES = 200_000

/** The HTTP interface has the code in the text. `@clickhouse/client` takes it out, into fields. */
function isUnknownTable(error: unknown): boolean {
  const { code, type } = Object(error) as { code?: unknown; type?: unknown }
  return (
    type === 'UNKNOWN_TABLE' ||
    String(code) === '60' ||
    /UNKNOWN_TABLE|Code: 60\b/.test(String(error))
  )
}

/**
 * ClickHouse adapter implementing {@link DBProviderPort} and
 * {@link DBProviderSVO}.
 */
export class ClickHouseProvider implements DBProviderPort, DBProviderSVO, VectorSearchPort {
  private readonly fetcher: ClickHouseHttpFetcher
  private readonly namespace: string
  private readonly database: string
  private readonly _shardingModel: 'unsharded' | 'partitioned-by-tenant'
  private readonly vectorDimensions: number
  private readonly driver: string

  constructor(options: ClickHouseProviderOptions) {
    this.fetcher = options.fetcher
    this.namespace = options.namespace ?? DEFAULT_NAMESPACE
    this.database = options.database ?? DEFAULT_DATABASE
    validateSqlIdentifier(this.database, 'database', { backticks: true })
    this._shardingModel = options.shardingModel ?? 'unsharded'
    this.vectorDimensions = Math.min(
      options.vectorDimensions ?? DEFAULT_VECTOR_DIMS,
      CH_MAX_VECTOR_DIMS
    )
    this.driver = options.driver ?? 'clickhouse-http'
  }

  /**
   * Tier capability declaration. Declares Tier 3 first-class (CH's
   * strength) and Tier 4 (native vector functions, up to 64,000 dims,
   * cosine/L2/dot). Both `hasActionRecording` and `hasVerbRegistry` are
   * `true` — see the SVO methods on this class.
   */
  get capabilities(): ProviderTierCapabilities {
    return {
      adapter: 'clickhouse',
      shardingModel: this._shardingModel,
      analytics: {
        hasAggregations: true,
        hasTimeSeries: true,
        hasLargeScans: true,
      },
      vectorSearch: {
        maxDimensions: this.vectorDimensions,
        metrics: ['cosine', 'l2', 'dot'],
        implementation: 'native',
      },
      hasActionRecording: true,
      hasVerbRegistry: true,
    }
  }

  // ===========================================================================
  // Tier 1 — Entity CRUD
  // ===========================================================================

  async get(type: string, id: string): Promise<Record<string, unknown> | null> {
    validateTypeName(type)
    validateEntityId(id)
    const sql = `SELECT data FROM ${this.database}.things FINAL
       WHERE ns = ${quote(this.namespace)} AND type = ${quote(type)} AND id = ${quote(id)}
       LIMIT 1 FORMAT JSON`
    const text = await this.fetcher(sql)
    const rows = parseJsonResponse<{ data: string }>(text)
    if (rows.length === 0) return null
    const data = asJsonb(rows[0]!['data'])
    return { ...data, $id: id, $type: type }
  }

  /**
   * List entities, ordered by id unless `orderBy` is given. Returns every match unless `limit` is
   * given, so pass `limit` and `offset` to read a large type in pages.
   */
  async list(type: string, options?: ListOptions): Promise<Record<string, unknown>[]> {
    validateTypeName(type)
    validateListOptions(options)
    const { bind, params } = parameters()
    const conditions = whereConditions(options?.where, bind)
    if (!conditions) return []
    return this.selectEntities(type, conditions, orderByTerms(options, bind), options, params)
  }

  /**
   * Find entities whose stored text, or `options.fields`, contains `query`, ignoring case. The
   * earlier the match, the higher the score; best first, then `orderBy`, then id. Returns every
   * match unless `limit` is given.
   */
  async search(
    type: string,
    query: string,
    options?: SearchOptions
  ): Promise<Record<string, unknown>[]> {
    validateTypeName(type)
    validateSearchQuery(query)
    validateSearchOptions(options)
    const fields = (options?.fields ?? ['$all']).filter((field) => !isDangerousField(field))
    if (fields.length === 0) return []

    const { bind, params } = parameters()
    const conditions = whereConditions(options?.where, bind)
    if (!conditions) return []

    const text = fields.includes('$all')
      ? 'data'
      : `arrayStringConcat([${fields.map((f) => fieldText(f, bind)).join(', ')}], ' ')`
    const position = `positionCaseInsensitiveUTF8(${text}, ${bind(query)})`
    const score = `(1 - (${position} - 1) / greatest(lengthUTF8(${text}), 1))`
    conditions.push(`${position} > 0`)
    if (options?.minScore) conditions.push(`${score} >= ${bind(options.minScore, 'Float64')}`)

    const order = [`${score} DESC`, ...orderByTerms(options, bind)]
    return this.selectEntities(type, conditions, order, options, params)
  }

  private async selectEntities(
    type: string,
    conditions: string[],
    order: string[],
    options: ListOptions | undefined,
    params: Record<string, string>
  ): Promise<Record<string, unknown>[]> {
    const scope = [`ns = ${quote(this.namespace)}`, `type = ${quote(type)}`]
    const sql = `SELECT id, data FROM ${this.database}.things FINAL
       WHERE ${[...scope, ...conditions].join(' AND ')}
       ORDER BY ${[...order, 'id'].join(', ')}
       ${pageClause(options)}
       FORMAT JSON`
    // Without filters, a fetcher that takes only (query, body) still works
    const text = await (Object.keys(params).length > 0
      ? this.fetcher(sql, undefined, params)
      : this.fetcher(sql))
    return parseCompleteResponse<{ id: string; data: string }>(text).map((row) => ({
      ...asJsonb(row.data),
      $id: String(row.id),
      $type: type,
    }))
  }

  /** Ids this instance is creating */
  private readonly creating = new Set<string>()

  /**
   * Create an entity, and reject an id that exists.
   *
   * ClickHouse has no unique constraint, so this looks, inserts, and looks again for the row of a
   * concurrent create(). The one that finds another row gives up its own. When several instances
   * create one id at the same moment:
   *
   * - Usually one or none succeeds. Every caller can be rejected although one row stays.
   * - The id can end up empty although one caller succeeded. The later row can replace the earlier
   *   one, and then be given up, if both have the same millisecond or the clocks disagree.
   * - Two can succeed if replicas lag, because that hides the other row.
   *
   * Use Postgres or a Durable Object where ids must be claimed safely.
   */
  async create(
    type: string,
    id: string | undefined,
    data: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    validateTypeName(type)
    if (id !== undefined) validateEntityId(id)
    validateEntityData(data)

    if (id === undefined) return this.insertNew(type, genId(), data)
    const key = JSON.stringify([type, id])
    if (this.creating.has(key)) throw new EntityAlreadyExistsError(type, id, 'create')
    this.creating.add(key)
    try {
      if (await this.get(type, id)) throw new EntityAlreadyExistsError(type, id, 'create')
      const created = await this.insertNew(type, id, data)
      if (await this.hasOtherCreation(type, id, created['createdAt'])) {
        await this.undoCreate(type, id, created)
        throw new EntityAlreadyExistsError(type, id, 'create')
      }
      return created
    } finally {
      this.creating.delete(key)
    }
  }

  /** Reads every stored row of the id, not only the one that wins, to see a concurrent create() */
  private async hasOtherCreation(type: string, id: string, createdAt: unknown): Promise<boolean> {
    const text = await this.fetcher(
      `SELECT count() AS count FROM ${this.database}.things
       WHERE ns = ${quote(this.namespace)} AND type = ${quote(type)} AND id = ${quote(id)}
         AND JSONExtractString(data, 'createdAt') != ${quote(String(createdAt))}
       FORMAT JSON`
    )
    return Number(parseJsonResponse<{ count: string }>(text)[0]?.count ?? 0) > 0
  }

  private async insertNew(
    type: string,
    entityId: string,
    data: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const now = new Date()
    const nowIso = now.toISOString()
    const payload = { ...data, createdAt: uniqueTimestamp(now), updatedAt: nowIso }

    // INSERT via JSONEachRow body
    const row = {
      ns: this.namespace,
      id: entityId,
      type,
      data: JSON.stringify(payload),
      created_at: chDateTime(now),
      updated_at: chDateTime(now),
      version: FIRST_CREATE_WINS - now.getTime(),
    }
    await this.fetcher(
      `INSERT INTO ${this.database}.things (ns, id, type, data, created_at, updated_at, version) FORMAT JSONEachRow`,
      JSON.stringify(row) + '\n'
    )
    return { ...payload, $id: entityId, $type: type }
  }

  async update(
    type: string,
    id: string,
    data: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    validateTypeName(type)
    validateEntityId(id)
    validateEntityData(data)

    const existing = await this.get(type, id)
    if (!existing) throw new EntityNotFoundError(type, id, 'update')
    const { $id: _id, $type: _type, ...rest } = existing as Record<string, unknown>
    const now = new Date()
    const merged = updateEntity(rest, data, now)

    // ReplacingMergeTree: a fresh row with a higher `version` supersedes
    // the prior row on merge. For read-after-write consistency we use
    // `FINAL` in `get()`/`list()`.
    const row = {
      ns: this.namespace,
      id,
      type,
      data: JSON.stringify(merged),
      created_at: chDateTime(asDate(merged['createdAt']) ?? now),
      updated_at: chDateTime(now),
      version: now.getTime(),
    }
    await this.fetcher(
      `INSERT INTO ${this.database}.things (ns, id, type, data, created_at, updated_at, version) FORMAT JSONEachRow`,
      JSON.stringify(row) + '\n'
    )
    return { ...merged, $id: id, $type: type }
  }

  /**
   * Delete an entity and the actions that name it. While a record of another type has the same id,
   * only the relations that name this type go. Other actions with the id could be about that record.
   */
  async delete(type: string, id: string): Promise<boolean> {
    validateTypeName(type)
    validateEntityId(id)

    const types = await this.typesWithId(id)
    if (!types.delete(type)) return false
    const isEnd = (end: 'subject' | 'object', typeKey: 'fromType' | 'toType') =>
      types.size === 0
        ? `${end} = ${quote(id)}`
        : `(${end} = ${quote(id)} AND JSONExtractString(data, '${typeKey}') = ${quote(type)})`

    // First, because after the record is gone a second call would not come here
    await this.deleteEmbedding(type, id)
    // ALTER ... DELETE is asynchronous on MergeTree; for synchronous
    // visibility we use lightweight DELETE (CH 23.3+) with mutations
    // SETTINGS to wait. Fallback path uses ALTER ... DELETE.
    await this.fetcher(
      `DELETE FROM ${this.database}.things WHERE ns = ${quote(this.namespace)} AND type = ${quote(
        type
      )} AND id = ${quote(id)}`
    )
    await this.fetcher(
      `DELETE FROM ${this.database}.actions WHERE ns = ${quote(this.namespace)} AND (${isEnd(
        'subject',
        'fromType'
      )} OR ${isEnd('object', 'toType')})`
    )
    return true
  }

  /** Matches the rows this create() wrote and its updates, not those of a concurrent create() */
  async undoCreate(type: string, id: string, created: Record<string, unknown>): Promise<void> {
    await this.fetcher(
      `DELETE FROM ${this.database}.things WHERE ns = ${quote(this.namespace)} AND type = ${quote(
        type
      )} AND id = ${quote(id)} AND JSONExtractString(data, 'createdAt') = ${quote(
        String(created['createdAt'])
      )}`
    )
    if (!(await this.get(type, id))) await this.deleteEmbedding(type, id)
  }

  private async deleteEmbedding(type: string, id: string): Promise<void> {
    try {
      await this.fetcher(
        `DELETE FROM ${this.database}.embeddings WHERE ns = ${quote(
          this.namespace
        )} AND type = ${quote(type)} AND thing_id = ${quote(id)}`
      )
    } catch (error) {
      // A database of an older version does not have the table
      if (!isUnknownTable(error)) throw error
    }
  }

  // ===========================================================================
  // Tier 2 — Graph traversal via Actions
  // ===========================================================================

  async related(type: string, id: string, relation: string): Promise<Record<string, unknown>[]> {
    validateTypeName(type)
    validateEntityId(id)
    validateRelationName(relation)

    const sql = `SELECT t.id AS id, t.type AS type, t.data AS data,
         a.id AS relation_id, a.data AS relation_data
       FROM ${this.database}.actions a
       INNER JOIN ${this.database}.things AS t FINAL
         ON t.ns = a.ns AND t.id = a.object
       WHERE a.ns = ${quote(this.namespace)} AND a.subject = ${quote(id)} AND a.verb = ${quote(
      relation
    )}
       FORMAT JSON`
    type Row = Record<'id' | 'type' | 'data' | 'relation_id' | 'relation_data', string>
    const rows = parseJsonResponse<Row>(await this.fetcher(sql)).map((row) => ({
      ...row,
      relation: asJsonb(row.relation_data),
    }))
    const isFrom = await this.typeTest('fromType', type, id, rows)

    // The join finds a record of every type with the id
    const typesOf = new Map<string, Set<string>>()
    for (const { relation_id, type } of rows) {
      const types = typesOf.get(relation_id)
      if (types) types.add(type)
      else typesOf.set(relation_id, new Set([type]))
    }
    return rows
      .filter(({ relation, relation_id, type }) => {
        const toType = relation['toType'] as string
        return isFrom(relation) && (type === toType || !typesOf.get(relation_id)!.has(toType))
      })
      .map((row) => ({
        ...asJsonb(row.data),
        $id: String(row.id),
        $type: String(row.type),
      }))
  }

  /**
   * A test for the data of a relation: whether one end of it is this record, given that the id is
   * the same. The type can be wrong if a union was written or is asked for, or missing if
   * recordAction() wrote the relation. So another type only counts if both have a record.
   */
  private async typeTest(
    end: 'fromType' | 'toType',
    type: string,
    id: string,
    relations: Array<{ relation: Record<string, unknown> }>
  ): Promise<(relation: Record<string, unknown>) => boolean> {
    if (relations.every(({ relation }) => (relation[end] ?? type) === type)) return () => true
    const types: Set<unknown> = await this.typesWithId(id)
    return ({ [end]: other = type }) => other === type || !types.has(type) || !types.has(other)
  }

  /** The types that have a record with this id */
  private async typesWithId(id: string): Promise<Set<string>> {
    const sql = `SELECT DISTINCT type AS record_type FROM ${this.database}.things FINAL
       WHERE ns = ${quote(this.namespace)} AND id = ${quote(id)} FORMAT JSON`
    const rows = parseJsonResponse<{ record_type: string }>(await this.fetcher(sql))
    return new Set(rows.map((row) => row.record_type))
  }

  /** The ids of the actions that hold a relation */
  private async relationIds(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string
  ): Promise<string[]> {
    const sql = `SELECT id, data FROM ${this.database}.actions
       WHERE ns = ${quote(this.namespace)} AND verb = ${quote(relation)} AND subject = ${quote(
      fromId
    )} AND object = ${quote(toId)} FORMAT JSON`
    const rows = parseJsonResponse<{ id: string; data: string }>(await this.fetcher(sql)).map(
      ({ id, data }) => ({ id, relation: asJsonb(data) })
    )
    const isFrom = await this.typeTest('fromType', fromType, fromId, rows)
    const isTo = await this.typeTest('toType', toType, toId, rows)
    return rows.filter(({ relation }) => isFrom(relation) && isTo(relation)).map(({ id }) => id)
  }

  async hasRelation(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string
  ): Promise<boolean> {
    validateTypeName(fromType)
    validateEntityId(fromId)
    validateRelationName(relation)
    validateTypeName(toType)
    validateEntityId(toId)

    return (await this.relationIds(fromType, fromId, relation, toType, toId)).length > 0
  }

  async relate(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string,
    metadata?: { matchMode?: 'exact' | 'fuzzy'; similarity?: number; matchedType?: string }
  ): Promise<void> {
    validateTypeName(fromType)
    validateEntityId(fromId)
    validateRelationName(relation)
    validateTypeName(toType)
    validateEntityId(toId)

    await this.recordAction({
      verb: relation,
      subject: fromId,
      object: toId,
      data: {
        fromType,
        toType,
        ...(metadata ? { metadata } : {}),
      },
      status: 'completed',
    })
  }

  async unrelate(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string
  ): Promise<void> {
    validateTypeName(fromType)
    validateEntityId(fromId)
    validateRelationName(relation)
    validateTypeName(toType)
    validateEntityId(toId)

    const ids = await this.relationIds(fromType, fromId, relation, toType, toId)
    if (ids.length === 0) return
    await this.fetcher(
      `DELETE FROM ${this.database}.actions
       WHERE ns = ${quote(this.namespace)} AND id IN (${ids.map(quote).join(', ')})`
    )
  }

  // ===========================================================================
  // SVO Action recording (DBProviderSVO)
  // ===========================================================================

  async recordAction<T extends Record<string, unknown> = Record<string, unknown>>(
    input: Omit<SVOAction<T>, 'id' | 'createdAt' | keyof ActionState> & {
      status?: SVOAction['status']
    }
  ): Promise<SVOAction<T>> {
    rejectPrototypeKeys([input.roles, input.data], 'action')
    const id = genId()
    const status = input.status ?? 'pending'
    const createdAt = new Date()
    const completedAt = isTerminalActionStatus(status) ? createdAt : undefined

    const row = {
      ns: this.namespace,
      id,
      verb: input.verb,
      subject: input.subject ?? '',
      object: input.object ?? '',
      roles: JSON.stringify(input.roles ?? {}),
      data: JSON.stringify(input.data ?? {}),
      status,
      created_at: chDateTime(createdAt),
      completed_at: completedAt ? chDateTime(completedAt) : null,
    }
    await this.fetcher(
      `INSERT INTO ${this.database}.actions
        (ns, id, verb, subject, object, roles, data, status, created_at, completed_at)
       FORMAT JSONEachRow`,
      JSON.stringify(row) + '\n'
    )

    const action: SVOAction<T> = {
      id,
      verb: input.verb,
      ...(input.subject !== undefined && { subject: input.subject }),
      ...(input.object !== undefined && { object: input.object }),
      ...(input.roles !== undefined && { roles: input.roles }),
      ...(input.data !== undefined && { data: input.data }),
      status,
      createdAt,
      ...(completedAt !== undefined && { completedAt }),
    }
    return action
  }

  /**
   * Find actions, oldest first. Returns every match unless `limit` is given, so pass `limit` and
   * `offset` to read a long history in pages.
   */
  async queryActions<T extends Record<string, unknown> = Record<string, unknown>>(
    query: ActionQuery = {}
  ): Promise<SVOAction<T>[]> {
    validateListOptions(query)
    const conditions: string[] = [`ns = ${quote(this.namespace)}`]

    if (query.verb !== undefined) {
      conditions.push(`verb = ${quote(query.verb)}`)
    }
    if (query.subject !== undefined) {
      conditions.push(`subject = ${quote(query.subject)}`)
    }
    if (query.object !== undefined) {
      conditions.push(`object = ${quote(query.object)}`)
    }
    if (query.role) {
      for (const [role, value] of Object.entries(query.role)) {
        // Skipping the filter would return every action
        if (typeof value !== 'string') return []
        if (role === 'subject' || role === 'object') {
          conditions.push(`${role} = ${quote(value)}`)
        } else {
          conditions.push(`JSONExtractString(roles, ${quote(role)}) = ${quote(value)}`)
        }
      }
    }
    if (query.status !== undefined) {
      const wanted = [query.status].flat().map(actionStatusOf)
      if (wanted.length === 0) return []
      const statuses = wanted.flatMap(storedActionStatuses)
      const inList = statuses.map((s) => quote(s)).join(', ')
      conditions.push(`status IN (${inList})`)
    }
    if (query.since) {
      conditions.push(`created_at >= ${quote(chDateTime(query.since))}`)
    }
    if (query.until) {
      conditions.push(`created_at <= ${quote(chDateTime(query.until))}`)
    }

    const sql = `SELECT id, verb, subject, object, roles, data, status,
        toString(created_at) AS created_at,
        toString(completed_at) AS completed_at
       FROM ${this.database}.actions
       WHERE ${conditions.join(' AND ')}
       ORDER BY actions.created_at ASC, id
       ${pageClause(query)}
       FORMAT JSON`
    const text = await this.fetcher(sql)
    const rows = parseCompleteResponse<{
      id: string
      verb: string
      subject: string
      object: string
      roles: string
      data: string
      status: string
      created_at: string
      completed_at: string | null
    }>(text)

    return rows.map((row) => {
      const action: SVOAction<T> = {
        id: String(row['id']),
        verb: String(row['verb']),
        ...normalizeActionStatus(row['status'] ?? 'pending'),
        createdAt: asDate(row['created_at']) ?? new Date(0),
      }
      const subject = asString(row['subject'])
      if (subject !== undefined) action.subject = subject
      const object = asString(row['object'])
      if (object !== undefined) action.object = object
      const roles = asJsonb(row['roles'])
      if (Object.keys(roles).length > 0) {
        action.roles = roles as NonNullable<SVOAction<T>['roles']>
      }
      const data = asJsonb(row['data'])
      if (Object.keys(data).length > 0) {
        action.data = data as T
      }
      const completedAt = asDate(row['completed_at'])
      if (completedAt) action.completedAt = completedAt
      return action
    })
  }

  // ===========================================================================
  // Verb registry (DBProviderSVO)
  // ===========================================================================

  async defineVerb(def: VerbDefinitionInput): Promise<VerbRecord> {
    rejectPrototypeKeys(def, 'verb')
    const verb: VerbRecord = {
      name: def.name,
      action: def.action ?? def.name,
      act: def.act ?? `${def.name}s`,
      activity: def.activity ?? `${def.name}ing`,
      event: def.event ?? `${def.name}d`,
      ...(def.reverseBy !== undefined && { reverseBy: def.reverseBy }),
      ...(def.reverseAt !== undefined && { reverseAt: def.reverseAt }),
      ...(def.reverseIn !== undefined && { reverseIn: def.reverseIn }),
      ...(def.inverse !== undefined && { inverse: def.inverse }),
      ...(def.description !== undefined && { description: def.description }),
      ...(def.frame !== undefined && { frame: def.frame }),
      ...(def.source !== undefined && { source: def.source }),
      ...(def.canonical !== undefined && { canonical: def.canonical }),
      createdAt: new Date(),
    }

    const now = new Date()
    const row = {
      name: verb.name,
      data: JSON.stringify(verb),
      created_at: chDateTime(now),
      version: now.getTime(),
    }
    await this.fetcher(
      `INSERT INTO ${this.database}.verbs (name, data, created_at, version) FORMAT JSONEachRow`,
      JSON.stringify(row) + '\n'
    )
    return verb
  }

  async getVerb(name: string): Promise<VerbRecord | null> {
    const sql = `SELECT data, toString(created_at) AS created_at FROM ${
      this.database
    }.verbs FINAL WHERE name = ${quote(name)} LIMIT 1 FORMAT JSON`
    const text = await this.fetcher(sql)
    const rows = parseJsonResponse<{ data: string; created_at: string }>(text)
    if (rows.length === 0) return null
    const data = asJsonb(rows[0]!['data']) as Partial<VerbRecord>
    const createdAt = asDate(rows[0]!['created_at']) ?? new Date(0)
    return { ...(data as VerbRecord), createdAt }
  }

  async listVerbs(): Promise<VerbRecord[]> {
    const sql = `SELECT data, toString(created_at) AS created_at FROM ${this.database}.verbs FINAL ORDER BY name ASC FORMAT JSON`
    const text = await this.fetcher(sql)
    const rows = parseJsonResponse<{ data: string; created_at: string }>(text)
    return rows.map((row) => {
      const data = asJsonb(row['data']) as Partial<VerbRecord>
      const createdAt = asDate(row['created_at']) ?? new Date(0)
      return { ...(data as VerbRecord), createdAt }
    })
  }

  // ===========================================================================
  // Cascade write fast path — bulk JSONEachRow
  // ===========================================================================

  /**
   * Bulk-commit Things and Actions in two single-table inserts via
   * `JSONEachRow`. Each table's payload is one HTTP POST, two HTTP
   * requests total per batch. ClickHouse swallows duplicate inserts via
   * the `ReplacingMergeTree` engine on `things` (versioned dedup at merge
   * time) and via append-only writes on `actions` (caller is responsible
   * for deduping ids if needed).
   *
   * Returns the count of rows submitted (CH does not report inserted-row
   * counts via the HTTP interface in a uniform way; the values here
   * reflect the input batch sizes).
   *
   * @example
   * ```ts
   * const { thingsInserted, actionsInserted } = await provider.commitBatch({
   *   things: [
   *     { type: 'Customer', id: 'c1', data: { name: 'Acme' } },
   *     { type: 'Order', id: 'o1', data: { total: 100 } },
   *   ],
   *   actions: [
   *     { id: 'a1', verb: 'placedBy', subject: 'o1', object: 'c1', status: 'completed' },
   *   ],
   * })
   * ```
   */
  async commitBatch(input: {
    things?: ReadonlyArray<{ id: string; type: string; data: Record<string, unknown> }>
    actions?: ReadonlyArray<{
      id?: string
      verb: string
      subject?: string | undefined
      object?: string | undefined
      roles?: Record<string, string> | undefined
      data?: Record<string, unknown> | undefined
      status?: SVOAction['status'] | undefined
    }>
  }): Promise<{ thingsInserted: number; actionsInserted: number }> {
    const things = input.things ?? []
    if (things.length === 0 && !input.actions?.length) {
      return { thingsInserted: 0, actionsInserted: 0 }
    }
    validateBatch(input)
    const actions = await this.withoutStored(input.actions ?? [])

    const now = new Date()
    const nowStr = chDateTime(now)
    const version = now.getTime()

    if (things.length > 0) {
      const lines = things
        .map((t) =>
          JSON.stringify({
            ns: this.namespace,
            id: t.id,
            type: t.type,
            data: JSON.stringify(stampEntity(t.data, now.toISOString())),
            created_at: nowStr,
            updated_at: nowStr,
            version,
          })
        )
        .join('\n')
      await this.fetcher(
        `INSERT INTO ${this.database}.things (ns, id, type, data, created_at, updated_at, version) FORMAT JSONEachRow`,
        lines + '\n'
      )
    }

    if (actions.length > 0) {
      const lines = actions
        .map((a) => {
          const status = a.status ?? 'pending'
          const completed = isTerminalActionStatus(status) ? nowStr : null
          return JSON.stringify({
            ns: this.namespace,
            id: a.id ?? genId(),
            verb: a.verb,
            subject: a.subject ?? '',
            object: a.object ?? '',
            roles: JSON.stringify(a.roles ?? {}),
            data: JSON.stringify(a.data ?? {}),
            status,
            created_at: nowStr,
            completed_at: completed,
          })
        })
        .join('\n')
      await this.fetcher(
        `INSERT INTO ${this.database}.actions
          (ns, id, verb, subject, object, roles, data, status, created_at, completed_at)
         FORMAT JSONEachRow`,
        lines + '\n'
      )
    }

    return { thingsInserted: things.length, actionsInserted: actions.length }
  }

  /**
   * The actions that are not stored under their ID yet. The table keeps every row, also with an ID
   * that it has. Two calls at the same time can still store an action twice. So can one whose texts
   * alone are too long for a query.
   */
  private async withoutStored<
    A extends { id?: string; verb: string; subject?: string | undefined }
  >(actions: ReadonlyArray<A>): Promise<A[]> {
    const given = actions.filter(({ id }) => id !== undefined)
    const oneOf = (values: string[]) => [...new Set(values)].map(quote).join(', ')
    const seen = new Set<string>()
    // In parts, because ClickHouse limits the length of a query
    const parts: A[][] = []
    let room = 0
    for (const action of given) {
      const texts = [action.id!, action.verb, action.subject ?? '']
        .map((text) => `${quote(text)}, `)
        .join('')
      const size = new TextEncoder().encode(texts).length
      if (size > MAX_LIST_BYTES) continue
      if (size > room || parts.at(-1)!.length === 200) {
        parts.push([])
        room = MAX_LIST_BYTES
      }
      parts.at(-1)!.push(action)
      room -= size
    }
    for (const part of parts) {
      // The table is sorted by verb and subject, not by id
      const rows = parseCompleteResponse<{ id: string }>(
        await this.fetcher(
          `SELECT id FROM ${this.database}.actions
           WHERE ns = ${quote(this.namespace)}
             AND verb IN (${oneOf(part.map(({ verb }) => verb))})
             AND subject IN (${oneOf(part.map(({ subject }) => subject ?? ''))})
             AND id IN (${oneOf(part.map(({ id }) => id!))})
           FORMAT JSON`
        )
      )
      for (const { id } of rows) seen.add(id)
    }
    return actions.filter(({ id }) => {
      if (id === undefined) return true
      const isNew = !seen.has(id)
      seen.add(id)
      return isNew
    })
  }

  // ===========================================================================
  // Tier 3 — analytics (declared)
  // ===========================================================================

  /**
   * Pass-through for ad-hoc analytical SQL. Appends `FORMAT JSON` if the
   * caller hasn't specified an output format; the parsed `data` array is
   * returned. Use for time-series rollups, aggregations, or callers that
   * want to reach into ClickHouse without going through the adapter's
   * CRUD surface.
   *
   * Note: parameter substitution is left to the caller (ClickHouse's
   * `query_parameters` HTTP shape varies by version), so this throws if it
   * gets `params`. Pre-format the SQL with `quote()` or use
   * `parametrizeQuery` upstream.
   */
  async analyticsQuery(
    query: string,
    params?: Record<string, unknown>
  ): Promise<Array<Record<string, unknown>>> {
    if (params && Object.keys(params).length > 0) {
      throw new Error(
        'analyticsQuery() of ClickHouse does not take parameters. Put them in the SQL.'
      )
    }
    const trimmed = query.trim().replace(/;$/, '')
    const sql = /\bFORMAT\s+\w+\s*$/i.test(trimmed) ? trimmed : `${trimmed} FORMAT JSON`
    const text = await this.fetcher(sql)
    return parseJsonResponse<Record<string, unknown>>(text)
  }

  // ===========================================================================
  // Tier 4 — vector search via native distance functions
  // ===========================================================================

  /**
   * Upsert an embedding for a Thing into the `embeddings` table. Backed by
   * `ReplacingMergeTree(version)` so callers may overwrite an embedding
   * by re-inserting; the higher version wins at merge time.
   *
   * @example
   * ```ts
   * await provider.upsertEmbedding('Document', 'doc-1', new Array(1536).fill(0))
   * ```
   */
  async upsertEmbedding(type: string, id: string, embedding: ReadonlyArray<number>): Promise<void> {
    validateTypeName(type)
    validateEntityId(id)
    if (!Array.isArray(embedding) || embedding.length === 0) {
      throw new Error('upsertEmbedding: embedding must be a non-empty array of numbers')
    }
    if (embedding.length > this.vectorDimensions) {
      throw new Error(
        `upsertEmbedding: embedding length ${embedding.length} exceeds adapter vectorDimensions ${this.vectorDimensions}`
      )
    }
    for (const v of embedding) {
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        throw new Error('upsertEmbedding: embedding values must be finite numbers')
      }
    }

    const now = new Date()
    const row = {
      ns: this.namespace,
      thing_id: id,
      type,
      embedding: Array.from(embedding),
      version: now.getTime(),
    }
    await this.fetcher(
      `INSERT INTO ${this.database}.embeddings (ns, thing_id, type, embedding, version) FORMAT JSONEachRow`,
      JSON.stringify(row) + '\n'
    )
  }

  /**
   * Tier 4 — vector search via ClickHouse native distance functions.
   *
   * Function selection by metric:
   * - `'cosine'` (default): `cosineDistance(embedding, query)` — score is
   *   `1 - distance`.
   * - `'l2'`: `L2Distance(embedding, query)` — score is `-distance`.
   * - `'dot'`: `dotProduct(embedding, query)` — score is the inner product
   *   directly.
   *
   * Frame-aware role filtering is deferred (see PG adapter doc).
   */
  async vectorSearch<T extends Record<string, unknown> = Record<string, unknown>>(
    type: string,
    queryEmbedding: number[],
    options?: {
      metric?: VectorSimilarityMetric
      limit?: number
      minScore?: number
    }
  ): Promise<VectorSearchHit<T>[]> {
    validateTypeName(type)
    if (!Array.isArray(queryEmbedding) || queryEmbedding.length === 0) {
      throw new Error('vectorSearch: queryEmbedding must be a non-empty array of numbers')
    }
    if (queryEmbedding.length > this.vectorDimensions) {
      throw new Error(
        `vectorSearch: query length ${queryEmbedding.length} exceeds adapter vectorDimensions ${this.vectorDimensions}`
      )
    }
    for (const v of queryEmbedding) {
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        throw new Error('vectorSearch: queryEmbedding values must be finite numbers')
      }
    }

    const metric: VectorSimilarityMetric = options?.metric ?? 'cosine'
    const limit = vectorSearchLimit(options?.limit)
    if (limit === 0) return []

    let scoreExpr: string
    let orderExpr: string
    switch (metric) {
      case 'cosine':
        scoreExpr = `1 - cosineDistance(e.embedding, [${queryEmbedding.join(',')}])`
        orderExpr = `cosineDistance(e.embedding, [${queryEmbedding.join(',')}]) ASC`
        break
      case 'l2':
        scoreExpr = `-L2Distance(e.embedding, [${queryEmbedding.join(',')}])`
        orderExpr = `L2Distance(e.embedding, [${queryEmbedding.join(',')}]) ASC`
        break
      case 'dot':
        scoreExpr = `dotProduct(e.embedding, [${queryEmbedding.join(',')}])`
        orderExpr = `dotProduct(e.embedding, [${queryEmbedding.join(',')}]) DESC`
        break
      case 'hamming':
        throw new Error('vectorSearch: ClickHouse adapter does not support hamming metric')
      default:
        throw new Error(`vectorSearch: unsupported metric "${String(metric)}"`)
    }

    const sql = `SELECT t.id AS id, t.type AS type, t.data AS data, ${scoreExpr} AS score
       FROM ${this.database}.embeddings AS e FINAL
       INNER JOIN ${this.database}.things AS t FINAL
         ON t.ns = e.ns AND t.type = e.type AND t.id = e.thing_id
       WHERE e.ns = ${quote(this.namespace)} AND t.type = ${quote(type)}
       ORDER BY ${orderExpr}
       LIMIT ${Number(limit)}
       FORMAT JSON`
    const text = await this.fetcher(sql)
    const rows = parseJsonResponse<{ id: string; type: string; data: string; score: number }>(text)

    let hits: VectorSearchHit<T>[] = rows.map((row) => {
      const data = asJsonb(row['data'])
      const rawScore = row['score']
      const score = typeof rawScore === 'number' ? rawScore : Number(rawScore ?? 0)
      return {
        entity: { ...data, $id: String(row['id']), $type: String(row['type']) } as T & {
          $id: string
          $type: string
        },
        score,
      }
    })

    if (options?.minScore !== undefined) {
      const min = options.minScore
      hits = hits.filter((h) => h.score >= min)
    }
    return hits
  }

  /**
   * Driver / connection metadata for diagnostics.
   */
  describe(): { adapter: string; driver: string; namespace: string; database: string } {
    return {
      adapter: 'clickhouse',
      driver: this.driver,
      namespace: this.namespace,
      database: this.database,
    }
  }
}

// =============================================================================
// Schema bootstrap
// =============================================================================

/**
 * Run the canonical DDL against a ClickHouse fetcher. Idempotent — uses
 * `IF NOT EXISTS` throughout. Designed for one-shot cluster bootstrap and
 * for test harnesses; production deployments typically run schema
 * migrations via a CI tool.
 */
export async function bootstrapClickHouseSchema(
  fetcher: ClickHouseHttpFetcher,
  options: { database?: string; vectorDimensions?: number } = {}
): Promise<void> {
  const database = options.database ?? DEFAULT_DATABASE
  validateSqlIdentifier(database, 'database', { backticks: true })
  // vectorDimensions is informational — Array(Float32) is dynamically
  // sized in CH; we capture it for future-proofing (e.g. switching to
  // fixed Tuple types) but no DDL pin needed today.
  void options.vectorDimensions

  await fetcher(`CREATE DATABASE IF NOT EXISTS ${database}`)

  await fetcher(
    `CREATE TABLE IF NOT EXISTS ${database}.things (
      ns         String,
      id         String,
      type       String,
      data       String,
      created_at DateTime64(3) DEFAULT now64(3),
      updated_at DateTime64(3) DEFAULT now64(3),
      version    UInt64        DEFAULT toUnixTimestamp64Milli(now64(3))
    ) ENGINE = ReplacingMergeTree(version)
    ORDER BY (ns, type, id)`
  )

  await fetcher(
    `CREATE TABLE IF NOT EXISTS ${database}.actions (
      ns           String,
      id           String,
      verb         String,
      subject      String,
      object       String,
      roles        String,
      data         String,
      status       LowCardinality(String) DEFAULT 'pending',
      created_at   DateTime64(3) DEFAULT now64(3),
      completed_at Nullable(DateTime64(3))
    ) ENGINE = MergeTree
    PARTITION BY toYYYYMM(created_at)
    ORDER BY (ns, verb, subject, created_at)`
  )

  await fetcher(
    `CREATE TABLE IF NOT EXISTS ${database}.verbs (
      name       String,
      data       String,
      created_at DateTime64(3) DEFAULT now64(3),
      version    UInt64        DEFAULT toUnixTimestamp64Milli(now64(3))
    ) ENGINE = ReplacingMergeTree(version)
    ORDER BY name`
  )

  // Tier 4 — embeddings table. Array(Float32) accepts variable-length
  // vectors, which keeps the schema portable across embedding models. The
  // adapter validates dimension against `vectorDimensions` at the API
  // surface; CH itself does not pin the dimension.
  //
  // `type` must be the type of the record in `things`. vectorSearch() joins by
  // type and id, because two types can have a record with the same id, so a row
  // with another type or an empty one is never found.
  await fetcher(
    `CREATE TABLE IF NOT EXISTS ${database}.embeddings (
      ns         String,
      thing_id   String,
      type       String,
      embedding  Array(Float32),
      version    UInt64 DEFAULT toUnixTimestamp64Milli(now64(3))
    ) ENGINE = ReplacingMergeTree(version)
    ORDER BY (ns, type, thing_id)`
  )

  // Hint to keep DBProvider import warm.
  void true as DBProvider | unknown
}

// =============================================================================
// Factory
// =============================================================================

/**
 * Convenience factory for {@link ClickHouseProvider}.
 *
 * @example
 * ```ts
 * import { createClickHouseProvider, createClickHouseHttpFetcher } from 'ai-database'
 *
 * const fetcher = createClickHouseHttpFetcher({
 *   url: env.CLICKHOUSE_URL,
 *   username: env.CLICKHOUSE_USER,
 *   password: env.CLICKHOUSE_PASSWORD,
 *   database: 'aidb',
 * })
 * const provider = createClickHouseProvider({
 *   fetcher,
 *   namespace: 'tenant-9',
 * })
 * ```
 */
export function createClickHouseProvider(options: ClickHouseProviderOptions): ClickHouseProvider {
  return new ClickHouseProvider(options)
}
