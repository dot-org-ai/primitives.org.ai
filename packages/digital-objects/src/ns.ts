/**
 * NS - Namespace Durable Object
 *
 * SQLite-based implementation of DigitalObjectsProvider for Cloudflare Workers.
 * Each NS instance represents a namespace (tenant) with isolated data.
 */

/// <reference types="@cloudflare/workers-types" />

import type {
  DigitalObjectsProvider,
  ExportPage,
  ExportFilter,
  Noun,
  NounDefinition,
  Verb,
  VerbDefinition,
  VerbSource,
  Frame,
  Thing,
  Action,
  ActionStatusType,
  ListOptions,
  ThingSearchOptions,
  ActionOptions,
  ValidationOptions,
  Direction,
} from './types.js'
import {
  validateExportKind,
  MAX_LIMIT,
  EXPORT_PAGE_SIZE,
  MAX_BATCH_SIZE,
  validateDirection,
  ActionStatus,
} from './types.js'
import { actionStatusOf, normalizeActionStatus, storedActionStatuses } from './action-status.js'
import { deriveNoun, deriveVerb } from './linguistic.js'
import { requireThingId, validateData } from './schema-validation.js'
import { NotFoundError, ValidationError, errorToResponse } from './errors.js'
import { CreationTimes } from './creation-times.js'
import { recordJSON, recordsJSON } from './record-json.js'
import { sortByField } from './sort-order.js'
import { effectiveLimit, validateListOptions } from './list-options.js'
import { bindNamespace, checkNamespace, isTooLarge, type NamespaceGrant } from './scope.js'
import { ZodError } from 'zod'
import {
  NounDefinitionSchema,
  VerbDefinitionSchema,
  CreateThingSchema,
  PutThingSchema,
  UpdateThingSchema,
  PerformActionSchema,
  BatchCreateThingsSchema,
  BatchUpdateThingsSchema,
  BatchDeleteThingsSchema,
  BatchPerformActionsSchema,
} from './http-schemas.js'
import { decodeUpdate } from './removed-fields.js'
import {
  type NSOptions,
  type NSStorageMode,
  type ActionGcMode,
  type ActionColumn,
  type ActionScanOptions,
  type PackedThingEntry,
  type ActionColumnarBlock,
  type ActionZoneMap,
  type ThingColumnarBlock,
  type ThingZoneMap,
  ACTION_COLUMNS,
  DEFAULT_ACTION_EPOCH_ROWS,
  DEFAULT_ACTION_RING_CAPACITY,
  clampPageSize,
  clampBlockRows,
  compareBinaryText,
  findPageIndex,
  findEntryIndex,
  lowerBoundEntry,
  splitPackedEntries,
  computeActionZoneMap,
  actionZoneMapMatches,
  encodeActionBlock,
  decodeActionColumns,
  emptyActionBlock,
  computeThingZoneMap,
  encodeThingBlock,
  decodeThingColumns,
  emptyThingBlock,
} from './ns-storage.js'

export type { NSOptions, NSStorageMode, ActionGcMode, ActionColumn, ActionScanOptions }

/**
 * Convert a ZodError to a ValidationError
 */
function zodErrorToValidationError(error: ZodError): ValidationError {
  const fieldErrors = error.errors.map((issue) => ({
    field: issue.path.join('.') || 'root',
    message: issue.message,
  }))
  return new ValidationError('Request validation failed', fieldErrors)
}

const json = (text: string) =>
  new Response(text, { headers: { 'Content-Type': 'application/json' } })

/** Read the status query parameter. It accepts every word that means exactly one status. */
function actionStatusParam(value: string): ActionStatusType {
  try {
    return actionStatusOf(value)
  } catch (error) {
    throw new ValidationError('Invalid status', [
      { field: 'status', message: error instanceof Error ? error.message : String(error) },
    ])
  }
}

function actionFromRow<T>(row: Record<string, unknown>): Action<T> {
  return {
    id: row['id'] as string,
    verb: row['verb'] as string,
    subject: (row['subject'] ?? undefined) as string | undefined,
    object: (row['object'] ?? undefined) as string | undefined,
    data: row['data'] ? (JSON.parse(row['data'] as string) as T) : undefined,
    ...normalizeActionStatus(row['status']),
    createdAt: new Date(row['created_at'] as number),
    completedAt: row['completed_at'] == null ? undefined : new Date(row['completed_at'] as number),
  }
}

function verbFromRow(row: Record<string, unknown>): Verb {
  const text = (column: string) => (row[column] ?? undefined) as string | undefined
  const frame = text('frame')
  return {
    name: row['name'] as string,
    action: row['action'] as string,
    act: row['act'] as string,
    activity: row['activity'] as string,
    event: row['event'] as string,
    reverseBy: text('reverse_by'),
    reverseAt: text('reverse_at'),
    reverseIn: text('reverse_in'),
    inverse: text('inverse'),
    description: text('description'),
    frame: frame === undefined ? undefined : (JSON.parse(frame) as Frame),
    source: text('source') as VerbSource | undefined,
    canonical: row['canonical'] == null ? undefined : row['canonical'] === 1,
    createdAt: new Date(row['created_at'] as number),
  }
}

function thingFromRow<T>(row: Record<string, unknown>): Thing<T> {
  return {
    id: row['id'] as string,
    noun: row['noun'] as string,
    data: JSON.parse(row['data'] as string) as T,
    createdAt: new Date(row['created_at'] as number),
    updatedAt: new Date(row['updated_at'] as number),
  }
}

/** Now, but not before the thing was created: see CreationTimes */
function updateTime({ createdAt }: Thing<unknown>): number {
  return Math.max(Date.now(), createdAt.getTime())
}

interface Conditions {
  sql: string
  params: unknown[]
  /** Whether a row that SQL gives meets the conditions. Absent if it always does. */
  matches?: ((row: Record<string, unknown>) => boolean) | undefined
  /** Set if `matches` can only refuse a row that is not {@link READABLE} */
  onlyDeep?: boolean
}

/**
 * Whether SQLite can read the JSON of a thing. It reads up to 1,000 levels, and a JSON function
 * fails for a row with more, and so does the whole query. Each of them therefore stands in a CASE
 * after this check, which is the only thing that fixes the order. Less text cannot have as many
 * levels.
 */
const READABLE = '(length(data) <= 2000 OR json_valid(data))'
const canBeDeep = (row: Record<string, unknown>) => (row['data'] as string).length > 2000

/** How many levels must be left when a thing is stored, since the code that reads it needs some */
const SPARE_LEVELS = 500

/** Whether the data has a field with this value. An absent field has the value undefined. */
function hasValue(data: unknown, [key, value]: [key: string, value: unknown]): boolean {
  const isObject = typeof data === 'object' && data !== null && !Array.isArray(data)
  const found =
    isObject && Object.hasOwn(data, key) ? (data as Record<string, unknown>)[key] : undefined
  return found === value
}

function isStorable(value: unknown): boolean {
  return value == null || ['boolean', 'number', 'string'].includes(typeof value)
}

/**
 * What a statement of a Durable Object has room for. An expression can be 100 levels deep, and each
 * field of a `where` takes two. The names are part of the text, which can have 100 KB.
 */
const MAX_SQL_FIELDS = 30
const MAX_SQL_NAME = 200

/**
 * SQL for `where`, to add to a query on things. It passes on every row that SQLite cannot read, and
 * the check decides on them. Undefined if no stored value can match.
 */
function whereConditions(where: Record<string, unknown> | undefined): Conditions | undefined {
  const parts: string[] = []
  const params: unknown[] = []
  const fields: [key: string, value: unknown][] = []
  /** The fields that SQL has no room for */
  const others: [key: string, value: unknown][] = []
  // Use Object.getOwnPropertyNames to also catch __proto__ which is not enumerable with Object.entries
  for (const key of Object.getOwnPropertyNames(where ?? {})) {
    // Validate field name to prevent JSON path traversal and prototype pollution
    validateWhereField(key)
    const value = where![key]
    if (typeof value === 'number' ? !Number.isFinite(value) : !isStorable(value)) return undefined
    fields.push([key, value])
    if (parts.length === MAX_SQL_FIELDS || key.length > MAX_SQL_NAME) {
      others.push([key, value])
      continue
    }
    const type = `json_type(data, '$.${key}')`
    // SQLite extracts true/false as 1/0 and both null and missing fields as NULL.
    if (value === undefined) {
      parts.push(`${type} IS NULL`)
    } else if (value === null || typeof value === 'boolean') {
      parts.push(`${type} = ?`)
      params.push(String(value))
    } else {
      const types = typeof value === 'string' ? `= 'text'` : `IN ('integer', 'real')`
      parts.push(`${type} ${types} AND json_extract(data, '$.${key}') = ?`)
      params.push(value)
    }
  }
  if (fields.length === 0) return { sql: '', params }
  return {
    sql: parts.length ? ` AND CASE WHEN ${READABLE} THEN ${parts.join(' AND ')} ELSE 1 END` : '',
    params,
    matches: (row) => {
      const unchecked = canBeDeep(row) ? fields : others
      if (unchecked.length === 0) return true
      const data: unknown = JSON.parse(row['data'] as string)
      return unchecked.every((field) => hasValue(data, field))
    },
    onlyDeep: others.length === 0,
  }
}

/** One RPC call carries 32 MiB, and a character can take two bytes */
const MAX_FIND_SIZE = 12_000_000

/**
 * SQL for a filter, to use after WHERE in a query on things, and a check for each row that it
 * gives. Undefined if no stored value can match.
 *
 * SQLite lowers only ASCII letters, so it passes on every row with other characters, and the check
 * compares as the memory provider does. LIKE is of no use: a Durable Object refuses a pattern of
 * more than 50 bytes.
 */
function thingConditions({ noun, where, query }: ExportFilter): Conditions | undefined {
  const conditions = whereConditions(where)
  if (!conditions) return undefined
  const parts: string[] = []
  const params: unknown[] = []
  const text = query?.toLowerCase()
  if (text !== undefined) {
    parts.push('(instr(LOWER(data), ?) > 0 OR length(data) < length(CAST(data AS BLOB)))')
    params.push(text)
  }
  if (noun !== undefined) {
    parts.push('noun = ?')
    params.push(noun)
  }
  const { matches, onlyDeep = true } = conditions
  return {
    onlyDeep: onlyDeep && text === undefined,
    sql: (parts.join(' AND ') || '1=1') + conditions.sql,
    params: [...params, ...conditions.params],
    matches:
      text === undefined
        ? matches
        : (row) =>
            (row['data'] as string).toLowerCase().includes(text) && (!matches || matches(row)),
  }
}

/** The `where` of a request for things or actions */
function whereFromUrl(url: URL): Record<string, unknown> {
  const where: Record<string, unknown> = {}
  // Preserve legacy where=field=value requests.
  for (const pair of url.searchParams.get('where')?.split('&') ?? []) {
    const eqIdx = pair.indexOf('=')
    if (eqIdx > 0) {
      const key = pair.substring(0, eqIdx)
      validateWhereField(key)
      where[key] = pair.substring(eqIdx + 1)
    }
  }
  // One URL parameter per field preserves delimiters and JSON scalar types.
  url.searchParams.forEach((raw, name) => {
    if (!name.startsWith('where.')) return
    const field = name.slice('where.'.length)
    validateWhereField(field)
    try {
      where[field] = raw === '' ? undefined : JSON.parse(raw)
    } catch {
      throw new ValidationError('Invalid where value', [{ field, message: 'Expected JSON' }])
    }
  })
  return where
}

/** The options of a request for things or actions */
function listOptionsFromUrl(url: URL): ListOptions {
  const options: ListOptions = { where: whereFromUrl(url) }
  const limit = url.searchParams.get('limit')
  const offset = url.searchParams.get('offset')
  const orderBy = url.searchParams.get('orderBy')
  const order = url.searchParams.get('order')
  if (limit) options.limit = Number(limit)
  if (offset) options.offset = Number(offset)
  if (orderBy) options.orderBy = orderBy
  if (order === 'asc' || order === 'desc') options.order = order
  return options
}

// Dangerous field names that could enable prototype pollution or other attacks
const DANGEROUS_FIELDS = ['__proto__', 'constructor', 'prototype']

/**
 * Validates a where clause field name to prevent JSON path traversal and prototype pollution.
 * Throws ValidationError if the field name is invalid.
 *
 * Rejects:
 * - Dots (.) in field names (JSON path traversal)
 * - __proto__, constructor, prototype (prototype pollution)
 * - Special JSON path characters ([, ], $, @)
 */
function validateWhereField(field: string): void {
  // Check for dangerous prototype-related field names
  if (DANGEROUS_FIELDS.includes(field)) {
    throw new ValidationError(`Invalid where field: '${field}' is not allowed`, [
      { field, message: `Field name '${field}' is not allowed for security reasons` },
    ])
  }

  // Check for dots (JSON path traversal)
  if (field.includes('.')) {
    throw new ValidationError(`Invalid where field: '${field}' contains dots`, [
      { field, message: 'Field names cannot contain dots (JSON path traversal prevention)' },
    ])
  }

  // Check for special JSON path characters
  if (/[[\]$@]/.test(field)) {
    throw new ValidationError(`Invalid where field: '${field}' contains special characters`, [
      { field, message: 'Field names cannot contain special JSON path characters ([, ], $, @)' },
    ])
  }

  // Must match valid identifier pattern (starts with letter or underscore, followed by alphanumeric or underscore)
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(field)) {
    throw new ValidationError(`Invalid where field: '${field}'`, [
      {
        field,
        message: 'Field name must be a valid identifier (letters, numbers, underscores only)',
      },
    ])
  }
}

// Environment bindings
export interface Env {
  NS: DurableObjectNamespace
  /** The namespace that the default handler serves. It refuses requests when this is absent. */
  NS_NAMESPACE?: string
}

interface ActionEpochMeta {
  epoch: number
  firstSeq: number
  lastSeq: number
  rowCount: number
  tableName: string
  sealed: number
}

const DEFAULT_ACTIONS_TABLE = 'actions'
const PARAM_CHUNK = 90

/** Compare two strings using standard JS/UTF-8 order; helper for sorting actions/things. */
function actionMatchesWhere(data: unknown, fields: [string, unknown][]): boolean {
  return fields.every((field) => hasValue(data, field))
}

function actionRowFromColumns(
  cols: Partial<ActionColumnarBlock>,
  i: number
): Action<unknown> {
  return {
    id: cols.id![i]!,
    verb: cols.verb![i]!,
    subject: cols.subject![i] ?? undefined,
    object: cols.object![i] ?? undefined,
    data: cols.data![i] == null ? undefined : JSON.parse(cols.data![i]!),
    ...normalizeActionStatus(cols.status![i]),
    createdAt: new Date(cols.createdAt![i]!),
    completedAt: cols.completedAt![i] == null ? undefined : new Date(cols.completedAt![i]!),
  }
}

/**
 * NS - Namespace Durable Object
 */
export class NS implements DigitalObjectsProvider {
  private storage: DurableObjectStorage
  private sql: SqlStorage
  private initialized = false
  private creationTimes = new CreationTimes()

  // Storage layout configuration
  readonly storageMode: NSStorageMode
  readonly pageSizeBytes: number
  readonly blockRows: number
  readonly actionGcMode: ActionGcMode
  readonly actionRingCapacity: number
  readonly actionEpochRows: number
  readonly columnarThings: boolean

  // Runtime capability & legacy-schema detection
  private hasJsonb = false
  private legacyThingsTable = false
  private legacyActionsTable = false
  private thingSeqCol: 'seq' | 'rowid' = 'seq'
  private actionSeqCol: 'seq' | 'rowid' = 'seq'

  // Caches for noun and verb definitions to reduce database lookups
  private nounCache = new Map<string, Noun>()
  private verbCache = new Map<string, Verb>()

  // Lazy indexes/counters for WITHOUT ROWID, packed, and columnar modes
  private thingNounById = new Map<string, string>()
  private thingNounIndexLoaded = false
  private nextThingSeq = 0
  private thingSeqLoaded = false
  private pageDirCache = new Map<string, string[]>()
  private thingBlockDirCache = new Map<string, number[]>()
  private nextThingBlockId = 0
  private thingBlockSeqLoaded = false
  private thingBlockById = new Map<string, { noun: string; blockId: number }>()

  private nextActionSeq = 0
  private actionSeqLoaded = false
  private actionBlockSeq = 0
  private actionBlockSeqLoaded = false
  private actionBlockById = new Map<string, { table: string; blockId: number }>()
  private actionEpochs: ActionEpochMeta[] = []
  private actionEpochsLoaded = false

  constructor(ctx: DurableObjectState, _env: Env, options?: NSOptions) {
    this.storage = ctx.storage
    this.sql = ctx.storage.sql
    const merged: NSOptions = { ...this.storageOptions, ...options }
    this.storageMode = merged.storageMode ?? 'row'
    this.pageSizeBytes = clampPageSize(merged.pageSizeBytes)
    this.blockRows = clampBlockRows(merged.blockRows)
    this.actionGcMode = merged.actionGcMode ?? 'table'
    this.actionRingCapacity = Math.max(1, Math.floor(merged.actionRingCapacity ?? DEFAULT_ACTION_RING_CAPACITY))
    this.actionEpochRows = Math.max(1, Math.floor(merged.actionEpochRows ?? DEFAULT_ACTION_EPOCH_ROWS))
    this.columnarThings = merged.columnarThings === true
  }

  /** Subclasses deployed as Cloudflare DOs can override to set storage options without a custom constructor. */
  protected get storageOptions(): NSOptions {
    return {}
  }

  private get usePackedThings(): boolean {
    return this.storageMode === 'packed'
  }

  private get useColumnarThings(): boolean {
    return this.storageMode === 'columnar' && this.columnarThings
  }

  private get useColumnarActions(): boolean {
    return this.storageMode === 'columnar'
  }

  private runTx<T>(fn: () => T): T {
    if (typeof this.storage.transactionSync === 'function') {
      return this.storage.transactionSync(fn)
    }
    return fn()
  }

  private detectJsonb(): boolean {
    try {
      const rows = [...this.sql.exec(`SELECT typeof(jsonb('{"a":1}')) AS t`)]
      return rows[0]?.['t'] === 'blob'
    } catch {
      return false
    }
  }

  private tableColumns(table: string): Set<string> {
    try {
      return new Set(
        [...this.sql.exec(`SELECT name FROM pragma_table_info('${table}')`)].map(
          ({ name }) => name as string
        )
      )
    } catch {
      return new Set()
    }
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) return

    const parts: string[] = [
      `CREATE TABLE IF NOT EXISTS nouns (
        name TEXT PRIMARY KEY,
        singular TEXT NOT NULL,
        plural TEXT NOT NULL,
        slug TEXT NOT NULL,
        description TEXT,
        schema TEXT,
        created_at INTEGER NOT NULL
      ) WITHOUT ROWID;`,
      `CREATE TABLE IF NOT EXISTS verbs (
        name TEXT PRIMARY KEY,
        action TEXT NOT NULL,
        act TEXT NOT NULL,
        activity TEXT NOT NULL,
        event TEXT NOT NULL,
        reverse_by TEXT,
        reverse_at TEXT,
        reverse_in TEXT,
        inverse TEXT,
        description TEXT,
        created_at INTEGER NOT NULL,
        frame TEXT,
        source TEXT,
        canonical INTEGER
      ) WITHOUT ROWID;`,
    ]

    if (this.usePackedThings) {
      parts.push(`CREATE TABLE IF NOT EXISTS _thing_pages (
        noun TEXT NOT NULL,
        min_id TEXT NOT NULL,
        payload BLOB NOT NULL,
        PRIMARY KEY (noun, min_id)
      ) WITHOUT ROWID;`)
    } else if (this.useColumnarThings) {
      parts.push(`CREATE TABLE IF NOT EXISTS _thing_blocks (
        noun TEXT NOT NULL,
        block_id INTEGER NOT NULL,
        row_count INTEGER NOT NULL,
        zone_map TEXT NOT NULL,
        columns_blob BLOB NOT NULL,
        PRIMARY KEY (noun, block_id)
      ) WITHOUT ROWID;`)
    } else {
      // Lean 'row' mode: WITHOUT ROWID keyed (noun, id) eliminates idx_things_noun (3 -> 1 write/thing)
      parts.push(`CREATE TABLE IF NOT EXISTS things (
        noun TEXT NOT NULL,
        id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        data TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (noun, id)
      ) WITHOUT ROWID;`)
    }

    if (this.actionGcMode === 'epoch-drop') {
      parts.push(`CREATE TABLE IF NOT EXISTS _action_epochs (
        epoch INTEGER PRIMARY KEY,
        first_seq INTEGER NOT NULL,
        last_seq INTEGER NOT NULL,
        row_count INTEGER NOT NULL,
        table_name TEXT NOT NULL,
        sealed INTEGER NOT NULL DEFAULT 0
      ) WITHOUT ROWID;`)
    } else if (this.actionGcMode === 'ring' && !this.useColumnarActions) {
      parts.push(`CREATE TABLE IF NOT EXISTS _action_ring (
        slot INTEGER PRIMARY KEY,
        seq INTEGER NOT NULL,
        id TEXT NOT NULL,
        verb TEXT NOT NULL,
        subject TEXT,
        object TEXT,
        data TEXT,
        status TEXT NOT NULL DEFAULT 'completed',
        created_at INTEGER NOT NULL,
        completed_at INTEGER
      ) WITHOUT ROWID;`)
    } else if (this.useColumnarActions) {
      parts.push(`CREATE TABLE IF NOT EXISTS _action_blocks (
        block_id INTEGER PRIMARY KEY,
        row_count INTEGER NOT NULL,
        zone_map TEXT NOT NULL,
        columns_blob BLOB NOT NULL
      ) WITHOUT ROWID;`)
    } else {
      // Lean 'row' actions: WITHOUT ROWID + drop low-cardinality idx_actions_status (6 -> 4 writes/action)
      parts.push(`CREATE TABLE IF NOT EXISTS actions (
        id TEXT PRIMARY KEY,
        seq INTEGER NOT NULL,
        verb TEXT NOT NULL,
        subject TEXT,
        object TEXT,
        data TEXT,
        status TEXT NOT NULL DEFAULT 'completed',
        created_at INTEGER NOT NULL,
        completed_at INTEGER
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS idx_actions_verb ON actions(verb);
      CREATE INDEX IF NOT EXISTS idx_actions_subject_verb ON actions(subject, verb);
      CREATE INDEX IF NOT EXISTS idx_actions_object_verb ON actions(object, verb);`)
    }

    this.sql.exec(parts.join('\n\n'))

    // Detect optional SQLite jsonb() support (graceful JSON TEXT fallback)
    if (this.usePackedThings) {
      this.hasJsonb = this.detectJsonb()
    }

    // Earlier versions made the verbs table without these columns.
    const columns = this.tableColumns('verbs')
    if (columns.size > 0) {
      for (const column of ['frame TEXT', 'source TEXT', 'canonical INTEGER'])
        if (!columns.has(column.split(' ')[0]!))
          this.sql.exec(`ALTER TABLE verbs ADD COLUMN ${column}`)
    }

    // Detect legacy rowid-based things / actions tables for backwards compatibility
    if (!this.usePackedThings && !this.useColumnarThings) {
      const thingCols = this.tableColumns('things')
      if (thingCols.size > 0 && !thingCols.has('seq')) {
        this.legacyThingsTable = true
        this.thingSeqCol = 'rowid'
      } else {
        this.legacyThingsTable = false
        this.thingSeqCol = 'seq'
      }
    }

    if (!this.useColumnarActions && this.actionGcMode === 'table') {
      const actionCols = this.tableColumns('actions')
      if (actionCols.size > 0 && !actionCols.has('seq')) {
        this.legacyActionsTable = true
        this.actionSeqCol = 'rowid'
      } else {
        this.legacyActionsTable = false
        this.actionSeqCol = 'seq'
      }
    }

    this.initialized = true
  }

  // HTTP API handler
  async fetch(request: Request): Promise<Response> {
    await this.ensureInitialized()

    const url = new URL(request.url)
    const path = url.pathname
    const method = request.method

    try {
      // Route to appropriate handler
      if (path === '/nouns' && method === 'POST') {
        const rawBody = await request.json()
        const body = NounDefinitionSchema.parse(rawBody)
        const noun = await this.defineNoun(body)
        return json(recordJSON(noun))
      }

      if (path.startsWith('/nouns/') && method === 'GET') {
        const name = decodeURIComponent(path.slice('/nouns/'.length))
        const noun = await this.getNoun(name)
        return noun ? json(recordJSON(noun)) : new Response('Not found', { status: 404 })
      }

      if (path === '/nouns' && method === 'GET') {
        const nouns = await this.listNouns()
        return json(recordsJSON(nouns))
      }

      if (path === '/verbs' && method === 'POST') {
        const rawBody = await request.json()
        const body = VerbDefinitionSchema.parse(rawBody)
        const verb = await this.defineVerb(body)
        return json(recordJSON(verb))
      }

      if (path.startsWith('/verbs/') && method === 'GET') {
        const name = decodeURIComponent(path.slice('/verbs/'.length))
        const verb = await this.getVerb(name)
        return verb ? json(recordJSON(verb)) : new Response('Not found', { status: 404 })
      }

      if (path === '/verbs' && method === 'GET') {
        const verbs = await this.listVerbs()
        return json(recordsJSON(verbs))
      }

      if (path === '/things' && method === 'POST') {
        const rawBody = await request.json()
        const { noun, data, id } = CreateThingSchema.parse(rawBody)
        const thing = await this.create(noun, data, id)
        return json(recordJSON(thing))
      }

      if (path.startsWith('/things/') && method === 'GET') {
        const id = decodeURIComponent(path.slice('/things/'.length))
        const thing = await this.get(id)
        return thing ? json(recordJSON(thing)) : new Response('Not found', { status: 404 })
      }

      if (path.startsWith('/things/') && method === 'PATCH') {
        const id = decodeURIComponent(path.slice('/things/'.length))
        const rawBody = await request.json()
        const thing = await this.update(id, decodeUpdate(UpdateThingSchema.parse(rawBody)))
        return json(recordJSON(thing))
      }

      if (path.startsWith('/things/') && method === 'PUT') {
        const id = decodeURIComponent(path.slice('/things/'.length))
        const rawBody = (await request.json()) as object
        const { noun, data } = PutThingSchema.parse({ ...rawBody, id })
        const thing = await this.put(noun, data, id)
        return json(recordJSON(thing))
      }

      if (path.startsWith('/things/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/things/'.length))
        const deleted = await this.delete(id)
        return Response.json({ deleted })
      }

      if (path === '/things' && method === 'GET') {
        const noun = url.searchParams.get('noun')
        if (!noun) {
          return new Response('noun parameter required', { status: 400 })
        }
        const things = await this.list(noun, listOptionsFromUrl(url))
        return json(recordsJSON(things))
      }

      if (path === '/search' && method === 'GET') {
        const query = url.searchParams.get('q') ?? ''
        const noun = url.searchParams.get('noun') ?? undefined
        const things = await this.search(query, { ...listOptionsFromUrl(url), noun })
        return json(recordsJSON(things))
      }

      if (path === '/actions' && method === 'POST') {
        const rawBody = await request.json()
        const { verb, subject, object, data } = PerformActionSchema.parse(rawBody)
        const action = await this.perform(verb, subject, object, data)
        return json(recordJSON(action))
      }

      if (path.startsWith('/actions/') && method === 'GET') {
        const id = decodeURIComponent(path.slice('/actions/'.length))
        const action = await this.getAction(id)
        return action ? json(recordJSON(action)) : new Response('Not found', { status: 404 })
      }

      if (path.startsWith('/actions/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/actions/'.length))
        const deleted = await this.deleteAction(id)
        return Response.json({ deleted })
      }

      if (path === '/actions' && method === 'GET') {
        const options: ActionOptions = listOptionsFromUrl(url)
        const verb = url.searchParams.get('verb')
        const subject = url.searchParams.get('subject')
        const object = url.searchParams.get('object')
        const statuses = url.searchParams.getAll('status').filter(Boolean)
        if (verb) options.verb = verb
        if (subject) options.subject = subject
        if (object) options.object = object
        if (statuses.length > 0) options.status = statuses.map(actionStatusParam)
        const actions = await this.listActions(options)
        return json(recordsJSON(actions))
      }

      if (path.startsWith('/edges/') && method === 'GET') {
        const id = decodeURIComponent(path.slice('/edges/'.length))
        const verb = url.searchParams.get('verb') ?? undefined
        const directionParam = url.searchParams.get('direction') ?? 'out'
        const direction = validateDirection(directionParam)
        const edges = await this.edges(id, verb, direction, listOptionsFromUrl(url))
        return json(recordsJSON(edges))
      }

      if (path.startsWith('/related/') && method === 'GET') {
        const id = decodeURIComponent(path.slice('/related/'.length))
        const verb = url.searchParams.get('verb') ?? undefined
        const directionParam = url.searchParams.get('direction') ?? 'out'
        const direction = validateDirection(directionParam)
        const things = await this.related(id, verb, direction, listOptionsFromUrl(url))
        return json(recordsJSON(things))
      }

      // Batch operations
      if (path === '/batch/things' && method === 'POST') {
        const rawBody = await request.json()
        const { noun, items } = BatchCreateThingsSchema.parse(rawBody)
        const things = await this.createMany(noun, items)
        return json(recordsJSON(things))
      }

      if (path === '/batch/things' && method === 'PATCH') {
        const rawBody = await request.json()
        const { updates } = BatchUpdateThingsSchema.parse(rawBody)
        const things = await this.updateMany(
          updates.map((update) => ({ id: update.id, data: decodeUpdate(update) }))
        )
        return json(recordsJSON(things))
      }

      if (path === '/batch/things' && method === 'DELETE') {
        const rawBody = await request.json()
        const { ids } = BatchDeleteThingsSchema.parse(rawBody)
        const results = await this.deleteMany(ids)
        return Response.json(results)
      }

      if (path === '/batch/actions' && method === 'POST') {
        const rawBody = await request.json()
        const { actions } = BatchPerformActionsSchema.parse(rawBody)
        const results = await this.performMany(
          actions as Array<{ verb: string; subject?: string; object?: string; data?: unknown }>
        )
        return json(recordsJSON(results))
      }

      if (path.startsWith('/export/') && method === 'GET') {
        const kind = path.slice('/export/'.length)
        const after = Number(url.searchParams.get('after') ?? 0)
        if (!Number.isSafeInteger(after) || after < 0)
          throw new ValidationError('Export after a position that NS returned', [
            { field: 'after', message: 'Invalid position' },
          ])
        const filter: ExportFilter = {
          noun: url.searchParams.get('noun') ?? undefined,
          where: whereFromUrl(url),
          query: url.searchParams.get('q') ?? undefined,
        }
        const { items, next } = await this.exportPage(
          kind as 'things',
          after,
          kind === 'things' ? filter : undefined
        )
        return json(`{"items":${recordsJSON(items)}${next === undefined ? '' : `,"next":${next}`}}`)
      }

      return Response.json({ error: 'NOT_FOUND', message: 'Endpoint not found' }, { status: 404 })
    } catch (error) {
      // Convert ZodError to ValidationError for consistent error handling
      const normalizedError = error instanceof ZodError ? zodErrorToValidationError(error) : error
      const { body, status } = errorToResponse(normalizedError)
      return Response.json(body, { status })
    }
  }

  // ==================== Nouns ====================

  async defineNoun(def: NounDefinition): Promise<Noun> {
    await this.ensureInitialized()

    const derived = deriveNoun(def.name)
    const now = Date.now()

    this.store(
      `noun "${def.name}"`,
      `INSERT OR REPLACE INTO nouns (name, singular, plural, slug, description, schema, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      def.name,
      def.singular ?? derived.singular,
      def.plural ?? derived.plural,
      derived.slug,
      def.description ?? null,
      def.schema ? JSON.stringify(def.schema) : null,
      now
    )

    const noun: Noun = {
      name: def.name,
      singular: def.singular ?? derived.singular,
      plural: def.plural ?? derived.plural,
      slug: derived.slug,
      description: def.description,
      schema: def.schema,
      createdAt: new Date(now),
    }

    // Update cache
    this.nounCache.set(def.name, noun)

    return noun
  }

  async getNoun(name: string): Promise<Noun | null> {
    await this.ensureInitialized()

    // Check cache first
    const cached = this.nounCache.get(name)
    if (cached) return cached

    const rows = [...this.sql.exec('SELECT * FROM nouns WHERE name = ?', name)]
    if (rows.length === 0) return null

    const row = rows[0] as Record<string, unknown>
    const noun: Noun = {
      name: row['name'] as string,
      singular: row['singular'] as string,
      plural: row['plural'] as string,
      slug: row['slug'] as string,
      description: (row['description'] ?? undefined) as string | undefined,
      schema: row['schema'] ? JSON.parse(row['schema'] as string) : undefined,
      createdAt: new Date(row['created_at'] as number),
    }

    // Populate cache
    this.nounCache.set(name, noun)

    return noun
  }

  async listNouns(): Promise<Noun[]> {
    await this.ensureInitialized()

    const rows = [...this.sql.exec('SELECT * FROM nouns')]
    return rows.map((row) => {
      const r = row as Record<string, unknown>
      return {
        name: r['name'] as string,
        singular: r['singular'] as string,
        plural: r['plural'] as string,
        slug: r['slug'] as string,
        description: (r['description'] ?? undefined) as string | undefined,
        schema: r['schema'] ? JSON.parse(r['schema'] as string) : undefined,
        createdAt: new Date(r['created_at'] as number),
      }
    })
  }

  // ==================== Verbs ====================

  async defineVerb(def: VerbDefinition): Promise<Verb> {
    await this.ensureInitialized()

    const derived = deriveVerb(def.name)
    const now = Date.now()

    // The canonical registries (verbs.org.ai, process.org.ai, tasks.org.ai) are not published, so
    // none of their verbs are here from the start.
    const verb: Verb = {
      name: def.name,
      action: def.action ?? derived.action,
      act: def.act ?? derived.act,
      activity: def.activity ?? derived.activity,
      event: def.event ?? derived.event,
      reverseBy: def.reverseBy ?? derived.reverseBy,
      reverseAt: def.reverseAt ?? derived.reverseAt,
      reverseIn: def.reverseIn ?? derived.reverseIn,
      inverse: def.inverse,
      description: def.description,
      frame: def.frame,
      source: def.source ?? 'domain',
      canonical: def.canonical ?? false,
      createdAt: new Date(now),
    }
    this.store(
      `verb "${def.name}"`,
      `INSERT OR REPLACE INTO verbs
       (name, action, act, activity, event, reverse_by, reverse_at, reverse_in, inverse, description, created_at, frame, source, canonical)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      verb.name,
      verb.action,
      verb.act,
      verb.activity,
      verb.event,
      verb.reverseBy,
      verb.reverseAt,
      verb.reverseIn,
      verb.inverse ?? null,
      verb.description ?? null,
      now,
      verb.frame ? JSON.stringify(verb.frame) : null,
      verb.source,
      verb.canonical ? 1 : 0
    )

    // Update cache
    this.verbCache.set(def.name, verb)

    return verb
  }

  async getVerb(name: string): Promise<Verb | null> {
    await this.ensureInitialized()

    // Check cache first
    const cached = this.verbCache.get(name)
    if (cached) return cached

    const rows = [...this.sql.exec('SELECT * FROM verbs WHERE name = ?', name)]
    if (rows.length === 0) return null

    const verb = verbFromRow(rows[0] as Record<string, unknown>)

    // Populate cache
    this.verbCache.set(name, verb)

    return verb
  }

  async listVerbs(): Promise<Verb[]> {
    await this.ensureInitialized()

    return [...this.sql.exec('SELECT * FROM verbs')].map(verbFromRow)
  }

  // ==================== Things ====================

  private ensureThingSeqLoaded(): void {
    if (this.thingSeqLoaded) return
    if (this.usePackedThings) {
      let maxSeq = 0
      for (const row of this.sql.exec('SELECT noun, min_id FROM _thing_pages')) {
        const entries = this.readPackedPage(row['noun'] as string, row['min_id'] as string)
        for (const e of entries) {
          if (e[1] > maxSeq) maxSeq = e[1]
          this.thingNounById.set(e[0], row['noun'] as string)
        }
      }
      this.nextThingSeq = maxSeq
      this.thingNounIndexLoaded = true
    } else if (this.useColumnarThings) {
      let maxSeq = 0
      let maxBlock = 0
      for (const row of this.sql.exec('SELECT noun, block_id, zone_map FROM _thing_blocks')) {
        const blockId = row['block_id'] as number
        if (blockId > maxBlock) maxBlock = blockId
        const zm = JSON.parse(row['zone_map'] as string) as ThingZoneMap
        if (zm.seq && zm.seq[1] > maxSeq) maxSeq = zm.seq[1]
      }
      this.nextThingSeq = maxSeq
      this.nextThingBlockId = maxBlock
      this.thingBlockSeqLoaded = true
    } else if (!this.legacyThingsTable) {
      try {
        const rows = [...this.sql.exec('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM things')]
        this.nextThingSeq = Number(rows[0]?.['max_seq'] ?? 0)
      } catch {
        this.nextThingSeq = 0
      }
    }
    this.thingSeqLoaded = true
  }

  private allocThingSeq(): number {
    this.ensureThingSeqLoaded()
    return ++this.nextThingSeq
  }

  private ensureThingNounIndexLoaded(): void {
    if (this.thingNounIndexLoaded) return
    if (this.usePackedThings) {
      for (const row of this.sql.exec('SELECT noun, min_id FROM _thing_pages')) {
        const noun = row['noun'] as string
        const minId = row['min_id'] as string
        const entries = this.readPackedPage(noun, minId)
        for (const e of entries) this.thingNounById.set(e[0], noun)
      }
    } else if (this.useColumnarThings) {
      for (const row of this.sql.exec('SELECT noun, block_id, columns_blob FROM _thing_blocks')) {
        const noun = row['noun'] as string
        const blockId = row['block_id'] as number
        const cols = decodeThingColumns(row['columns_blob'], [0])
        for (const id of cols.id ?? []) {
          this.thingNounById.set(id, noun)
          this.thingBlockById.set(id, { noun, blockId })
        }
      }
    } else if (!this.legacyThingsTable) {
      try {
        for (const row of this.sql.exec('SELECT id, noun FROM things')) {
          this.thingNounById.set(row['id'] as string, row['noun'] as string)
        }
      } catch {
        // Minimal mock adapters may not handle projection query
      }
    }
    this.thingNounIndexLoaded = true
  }

  private resolveThingNoun(id: string): string | undefined {
    const cached = this.thingNounById.get(id)
    if (cached !== undefined) return cached
    if (!this.thingNounIndexLoaded) {
      this.ensureThingNounIndexLoaded()
      return this.thingNounById.get(id)
    }
    return undefined
  }

  // -------------------- Packed Things Helpers --------------------

  private getPageDir(noun: string): string[] {
    let dir = this.pageDirCache.get(noun)
    if (!dir) {
      dir = [...this.sql.exec('SELECT min_id FROM _thing_pages WHERE noun = ? ORDER BY min_id', noun)].map(
        (r) => r['min_id'] as string
      )
      this.pageDirCache.set(noun, dir)
    }
    return dir
  }

  private readPackedPage(noun: string, minId: string): PackedThingEntry[] {
    const query = this.hasJsonb
      ? 'SELECT json(payload) AS payload FROM _thing_pages WHERE noun = ? AND min_id = ?'
      : 'SELECT payload FROM _thing_pages WHERE noun = ? AND min_id = ?'
    const rows = [...this.sql.exec(query, noun, minId)]
    if (rows.length === 0) return []
    const raw = rows[0]!['payload']
    return JSON.parse(
      typeof raw === 'string'
        ? raw
        : new TextDecoder().decode(
            raw instanceof ArrayBuffer ? new Uint8Array(raw) : (raw as unknown as Uint8Array)
          )
    ) as PackedThingEntry[]
  }

  private writePackedPage(noun: string, minId: string, entries: PackedThingEntry[]): void {
    const encoded = JSON.stringify(entries)
    if (this.hasJsonb) {
      this.store(
        `packed page "${noun}:${minId}"`,
        `INSERT INTO _thing_pages (noun, min_id, payload) VALUES (?, ?, jsonb(?))
         ON CONFLICT(noun, min_id) DO UPDATE SET payload = excluded.payload`,
        noun,
        minId,
        encoded
      )
    } else {
      this.store(
        `packed page "${noun}:${minId}"`,
        `INSERT INTO _thing_pages (noun, min_id, payload) VALUES (?, ?, ?)
         ON CONFLICT(noun, min_id) DO UPDATE SET payload = excluded.payload`,
        noun,
        minId,
        encoded
      )
    }
  }

  private deletePackedPage(noun: string, minId: string): void {
    this.sql.exec('DELETE FROM _thing_pages WHERE noun = ? AND min_id = ?', noun, minId)
  }

  private entryToThing<T>(noun: string, e: PackedThingEntry): Thing<T> {
    return {
      id: e[0],
      noun,
      data: e[4] as T,
      createdAt: new Date(e[2]),
      updatedAt: new Date(e[3]),
    }
  }

  private readPackedThing<T>(id: string, nounHint?: string): { noun: string; minId: string; entry: PackedThingEntry } | null {
    const noun = nounHint ?? this.resolveThingNoun(id)
    if (noun === undefined) return null
    const dir = this.getPageDir(noun)
    const idx = findPageIndex(dir, id)
    if (idx < 0) return null
    const minId = dir[idx]!
    const entries = this.readPackedPage(noun, minId)
    const eIdx = findEntryIndex(entries, id)
    if (eIdx < 0) return null
    return { noun, minId, entry: entries[eIdx]! }
  }

  private writePackedUpserts(noun: string, upserts: PackedThingEntry[], deletes: string[] = []): void {
    if (upserts.length === 0 && deletes.length === 0) return
    const currentDir = this.getPageDir(noun)
    let nextDir = [...currentDir]
    const touched = new Map<string, { entries: PackedThingEntry[]; dirty: boolean }>()

    const loadPage = (minId: string) => {
      let state = touched.get(minId)
      if (!state) {
        state = { entries: this.readPackedPage(noun, minId), dirty: false }
        touched.set(minId, state)
      }
      return state
    }

    if (nextDir.length === 0) {
      if (upserts.length === 0) return
      const sorted = [...upserts].sort((a, b) => compareBinaryText(a[0], b[0]))
      const chunks = splitPackedEntries(sorted, this.pageSizeBytes)
      const createdDir: string[] = []
      for (let i = 0; i < chunks.length; i++) {
        const minId = i === 0 ? '' : chunks[i]![0]![0]
        this.writePackedPage(noun, minId, chunks[i]!)
        createdDir.push(minId)
      }
      this.pageDirCache.set(noun, createdDir)
      return
    }

    // Apply deletes
    for (const id of deletes) {
      const idx = findPageIndex(nextDir, id)
      if (idx < 0) continue
      const page = loadPage(nextDir[idx]!)
      const eIdx = findEntryIndex(page.entries, id)
      if (eIdx >= 0) {
        page.entries.splice(eIdx, 1)
        page.dirty = true
      }
    }

    // Apply upserts
    for (const entry of upserts) {
      const idx = findPageIndex(nextDir, entry[0])
      const minId = nextDir[idx]!
      const page = loadPage(minId)
      const pos = lowerBoundEntry(page.entries, entry[0])
      if (pos < page.entries.length && page.entries[pos]![0] === entry[0]) {
        page.entries[pos] = entry
      } else {
        page.entries.splice(pos, 0, entry)
      }
      page.dirty = true
    }

    // Persist dirty pages, splitting on overflow and removing emptied pages
    for (const [minId, state] of touched) {
      if (!state.dirty) continue
      if (state.entries.length === 0) {
        this.deletePackedPage(noun, minId)
        nextDir = nextDir.filter((k) => k !== minId)
        continue
      }
      const chunks = splitPackedEntries(state.entries, this.pageSizeBytes)
      this.writePackedPage(noun, minId, chunks[0]!)
      for (let i = 1; i < chunks.length; i++) {
        const splitMinId = chunks[i]![0]![0]
        this.writePackedPage(noun, splitMinId, chunks[i]!)
        const insertAt = nextDir.findIndex((k) => compareBinaryText(k, splitMinId) > 0)
        if (insertAt < 0) nextDir.push(splitMinId)
        else nextDir.splice(insertAt, 0, splitMinId)
      }
    }
    this.pageDirCache.set(noun, nextDir)
  }

  private *iterPackedThings(noun?: string): Iterable<{ noun: string; entry: PackedThingEntry }> {
    const nouns =
      noun !== undefined
        ? [noun]
        : [
            ...new Set(
              [...this.sql.exec('SELECT DISTINCT noun FROM _thing_pages ORDER BY noun')].map(
                (r) => r['noun'] as string
              )
            ),
          ]
    for (const n of nouns) {
      const dir = this.getPageDir(n)
      for (const minId of dir) {
        const entries = this.readPackedPage(n, minId)
        for (const entry of entries) yield { noun: n, entry }
      }
    }
  }

  private readPackedEntriesByIds(
    ids: string[]
  ): Map<string, { noun: string; entry: PackedThingEntry }> {
    const result = new Map<string, { noun: string; entry: PackedThingEntry }>()
    const byPage = new Map<string, { noun: string; minId: string; ids: string[] }>()
    for (const id of ids) {
      const noun = this.resolveThingNoun(id)
      if (noun === undefined) continue
      const dir = this.getPageDir(noun)
      const idx = findPageIndex(dir, id)
      if (idx < 0) continue
      const minId = dir[idx]!
      const key = `${noun}\0${minId}`
      let group = byPage.get(key)
      if (!group) {
        group = { noun, minId, ids: [] }
        byPage.set(key, group)
      }
      group.ids.push(id)
    }
    for (const { noun, minId, ids: groupIds } of byPage.values()) {
      const entries = this.readPackedPage(noun, minId)
      for (const id of groupIds) {
        const eIdx = findEntryIndex(entries, id)
        if (eIdx >= 0) result.set(id, { noun, entry: entries[eIdx]! })
      }
    }
    return result
  }

  private readPackedThingsByIds<T>(ids: string[]): Map<string, Thing<T>> {
    const raw = this.readPackedEntriesByIds(ids)
    const result = new Map<string, Thing<T>>()
    for (const [id, { noun, entry }] of raw) {
      result.set(id, this.entryToThing<T>(noun, entry))
    }
    return result
  }

  // -------------------- Columnar Things Helpers --------------------

  private getThingBlockDir(noun: string): number[] {
    let dir = this.thingBlockDirCache.get(noun)
    if (!dir) {
      dir = [
        ...this.sql.exec(
          'SELECT block_id FROM _thing_blocks WHERE noun = ? ORDER BY block_id',
          noun
        ),
      ].map((r) => r['block_id'] as number)
      this.thingBlockDirCache.set(noun, dir)
    }
    return dir
  }

  private readThingBlock(noun: string, blockId: number): ThingColumnarBlock {
    const rows = [
      ...this.sql.exec(
        'SELECT columns_blob FROM _thing_blocks WHERE noun = ? AND block_id = ?',
        noun,
        blockId
      ),
    ]
    if (rows.length === 0) return emptyThingBlock()
    const cols = decodeThingColumns(rows[0]!['columns_blob'])
    return {
      id: cols.id ?? [],
      seq: cols.seq ?? [],
      createdAt: cols.createdAt ?? [],
      updatedAt: cols.updatedAt ?? [],
      data: cols.data ?? [],
    }
  }

  private writeThingBlock(noun: string, blockId: number, block: ThingColumnarBlock): void {
    const zm = computeThingZoneMap(block)
    const blob = encodeThingBlock(block)
    this.store(
      `thing block "${noun}:${blockId}"`,
      `INSERT INTO _thing_blocks (noun, block_id, row_count, zone_map, columns_blob)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(noun, block_id) DO UPDATE SET
         row_count = excluded.row_count,
         zone_map = excluded.zone_map,
         columns_blob = excluded.columns_blob`,
      noun,
      blockId,
      block.id.length,
      JSON.stringify(zm),
      blob
    )
  }

  private appendColumnarThings(
    noun: string,
    items: Array<{ id: string; seq: number; createdAt: number; updatedAt: number; encoded: string }>
  ): Array<{ id: string; blockId: number }> {
    this.ensureThingSeqLoaded()
    const dir = [...this.getThingBlockDir(noun)]
    const assignments: Array<{ id: string; blockId: number }> = []
    let idx = 0

    // Fill open tail block first if it has room
    if (dir.length > 0 && idx < items.length) {
      const tailId = dir[dir.length - 1]!
      const tail = this.readThingBlock(noun, tailId)
      if (tail.id.length < this.blockRows) {
        while (tail.id.length < this.blockRows && idx < items.length) {
          const item = items[idx++]!
          tail.id.push(item.id)
          tail.seq.push(item.seq)
          tail.createdAt.push(item.createdAt)
          tail.updatedAt.push(item.updatedAt)
          tail.data.push(item.encoded)
          assignments.push({ id: item.id, blockId: tailId })
        }
        this.writeThingBlock(noun, tailId, tail)
      }
    }

    while (idx < items.length) {
      const blockId = ++this.nextThingBlockId
      const block = emptyThingBlock()
      while (block.id.length < this.blockRows && idx < items.length) {
        const item = items[idx++]!
        block.id.push(item.id)
        block.seq.push(item.seq)
        block.createdAt.push(item.createdAt)
        block.updatedAt.push(item.updatedAt)
        block.data.push(item.encoded)
        assignments.push({ id: item.id, blockId })
      }
      this.writeThingBlock(noun, blockId, block)
      dir.push(blockId)
    }

    this.thingBlockDirCache.set(noun, dir)
    return assignments
  }

  private *iterColumnarThings(
    noun?: string
  ): Iterable<{ noun: string; seq: number; id: string; createdAt: number; updatedAt: number; dataStr: string }> {
    const query =
      noun !== undefined
        ? 'SELECT noun, block_id, columns_blob FROM _thing_blocks WHERE noun = ? ORDER BY block_id'
        : 'SELECT noun, block_id, columns_blob FROM _thing_blocks ORDER BY noun, block_id'
    const rows = noun !== undefined ? this.sql.exec(query, noun) : this.sql.exec(query)
    for (const row of rows) {
      const n = row['noun'] as string
      const cols = decodeThingColumns(row['columns_blob'])
      const ids = cols.id!
      for (let i = 0; i < ids.length; i++) {
        yield {
          noun: n,
          id: ids[i]!,
          seq: cols.seq![i]!,
          createdAt: cols.createdAt![i]!,
          updatedAt: cols.updatedAt![i]!,
          dataStr: cols.data![i]!,
        }
      }
    }
  }

  private readColumnarThing<T>(id: string): { noun: string; blockId: number; thing: Thing<T> } | null {
    const loc = this.thingBlockById.get(id)
    if (loc) {
      const block = this.readThingBlock(loc.noun, loc.blockId)
      const i = block.id.indexOf(id)
      if (i >= 0) {
        return {
          noun: loc.noun,
          blockId: loc.blockId,
          thing: {
            id,
            noun: loc.noun,
            data: JSON.parse(block.data[i]!) as T,
            createdAt: new Date(block.createdAt[i]!),
            updatedAt: new Date(block.updatedAt[i]!),
          },
        }
      }
    }
    // Cold wake: scan zone maps + id column only
    for (const row of this.sql.exec('SELECT noun, block_id, zone_map FROM _thing_blocks')) {
      const zm = JSON.parse(row['zone_map'] as string) as ThingZoneMap
      if (zm.id && (id < zm.id[0] || id > zm.id[1])) continue
      const noun = row['noun'] as string
      const blockId = row['block_id'] as number
      const block = this.readThingBlock(noun, blockId)
      const i = block.id.indexOf(id)
      if (i >= 0) {
        this.thingNounById.set(id, noun)
        this.thingBlockById.set(id, { noun, blockId })
        return {
          noun,
          blockId,
          thing: {
            id,
            noun,
            data: JSON.parse(block.data[i]!) as T,
            createdAt: new Date(block.createdAt[i]!),
            updatedAt: new Date(block.updatedAt[i]!),
          },
        }
      }
    }
    return null
  }

  // -------------------- Public Thing CRUD --------------------

  async create<T>(
    noun: string,
    data: T,
    id?: string,
    options?: ValidationOptions
  ): Promise<Thing<T>> {
    await this.ensureInitialized()

    // Validate data against noun schema if validation is enabled
    if (options?.validate) {
      const nounDef = await this.getNoun(noun)
      validateData(data as Record<string, unknown>, nounDef?.schema, options)
    }

    const thingId = id ?? crypto.randomUUID()
    requireThingId(thingId)
    const now = this.creationTimes.next(thingId)
    const record = `thing "${thingId}"`
    const encoded = this.encode(record, data)

    if (this.usePackedThings) {
      const prevSeq = this.nextThingSeq
      const seq = this.allocThingSeq()
      try {
        this.runTx(() => {
          this.writePackedUpserts(noun, [[thingId, seq, now, now, JSON.parse(encoded)]])
        })
        this.thingNounById.set(thingId, noun)
      } catch (err) {
        this.nextThingSeq = prevSeq
        throw err
      }
    } else if (this.useColumnarThings) {
      const prevSeq = this.nextThingSeq
      const prevBlock = this.nextThingBlockId
      const seq = this.allocThingSeq()
      try {
        let assigned: { id: string; blockId: number }[] = []
        this.runTx(() => {
          assigned = this.appendColumnarThings(noun, [
            { id: thingId, seq, createdAt: now, updatedAt: now, encoded },
          ])
        })
        this.thingNounById.set(thingId, noun)
        if (assigned[0]) this.thingBlockById.set(thingId, { noun, blockId: assigned[0].blockId })
      } catch (err) {
        this.nextThingSeq = prevSeq
        this.nextThingBlockId = prevBlock
        throw err
      }
    } else if (this.legacyThingsTable) {
      this.store(
        record,
        `INSERT INTO things (id, noun, data, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        thingId,
        noun,
        encoded,
        now,
        now
      )
    } else {
      const prevSeq = this.nextThingSeq
      const seq = this.allocThingSeq()
      try {
        this.store(
          record,
          `INSERT INTO things (id, noun, data, created_at, updated_at, seq)
           VALUES (?, ?, ?, ?, ?, ?)`,
          thingId,
          noun,
          encoded,
          now,
          now,
          seq
        )
        this.thingNounById.set(thingId, noun)
      } catch (err) {
        this.nextThingSeq = prevSeq
        throw err
      }
    }

    return {
      id: thingId,
      noun,
      data,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    }
  }

  /** A statement with data to store. A Durable Object limits the size of a value and of a row. */
  private store(
    record: string,
    sql: string,
    ...params: unknown[]
  ): Iterable<Record<string, unknown>> {
    try {
      return this.sql.exec(sql, ...params)
    } catch (error) {
      if (!isTooLarge(error)) throw error
      throw new ValidationError(`The data of ${record} is too large to store in one record`, [
        { field: 'data', message: 'Too large' },
      ])
    }
  }

  /**
   * The JSON of a thing or an action. Some data with thousands of levels needs stack for each level.
   * See recordJSON(). Leave some for the code that reads it, or else nothing could read the record,
   * nor any list or export with it.
   */
  private encode(record: string, data: unknown): string {
    try {
      const json = JSON.stringify(data)
      if (json?.length > 2000) {
        const [row] = this.store(record, 'SELECT json_valid(?) AS valid', json)
        if (row?.['valid'] === 0) {
          let answer: unknown = { data }
          for (let i = 0; i < SPARE_LEVELS; i++) answer = [answer]
          JSON.stringify(answer)
        }
      }
      return json
    } catch (error) {
      if (!(error instanceof RangeError && /call stack/i.test(error.message))) throw error
      throw new ValidationError(`The data of ${record} is nested too deeply to be stored`, [
        { field: 'data', message: 'Nested too deeply' },
      ])
    }
  }

  async get<T>(id: string): Promise<Thing<T> | null> {
    await this.ensureInitialized()
    return this.readThing<T>(id)
  }

  /** Read synchronously, so that a transaction can call it. */
  private readThing<T>(id: string): Thing<T> | null {
    if (this.usePackedThings) {
      const found = this.readPackedThing<T>(id)
      return found ? this.entryToThing<T>(found.noun, found.entry) : null
    }
    if (this.useColumnarThings) {
      const found = this.readColumnarThing<T>(id)
      return found ? found.thing : null
    }
    if (!this.legacyThingsTable) {
      const noun = this.resolveThingNoun(id)
      if (noun === undefined) return null
      const rows = [...this.sql.exec('SELECT * FROM things WHERE noun = ? AND id = ?', noun, id)]
      if (rows.length === 0) return null
      return thingFromRow<T>(rows[0] as Record<string, unknown>)
    }
    const rows = [...this.sql.exec('SELECT * FROM things WHERE id = ?', id)]
    if (rows.length === 0) return null
    return thingFromRow<T>(rows[0] as Record<string, unknown>)
  }

  async list<T>(noun: string, options?: ListOptions): Promise<Thing<T>[]> {
    await this.ensureInitialized()
    return this.select<T>({ noun, where: options?.where }, options)
  }

  private selectInMemory<T>(filter: ExportFilter, options?: ListOptions): Thing<T>[] {
    validateListOptions(options)
    const where = filter.where ?? {}
    const fields = Object.getOwnPropertyNames(where).map((key): [string, unknown] => {
      validateWhereField(key)
      return [key, where[key]]
    })
    for (const [, value] of fields) {
      if (typeof value === 'number' ? !Number.isFinite(value) : !isStorable(value)) return []
    }
    const text = filter.query?.toLowerCase()
    const { orderBy, order, limit, offset } = options ?? {}
    const start = offset ?? 0
    const end = start + effectiveLimit(limit)
    const matched: Array<{ seq: number; thing: Thing<T> }> = []

    if (this.usePackedThings) {
      for (const { noun, entry } of this.iterPackedThings(filter.noun)) {
        if (text !== undefined && !JSON.stringify(entry[4]).toLowerCase().includes(text)) continue
        if (fields.length > 0 && !fields.every((f) => hasValue(entry[4], f))) continue
        matched.push({ seq: entry[1], thing: this.entryToThing<T>(noun, entry) })
      }
    } else {
      for (const row of this.iterColumnarThings(filter.noun)) {
        if (text !== undefined && !row.dataStr.toLowerCase().includes(text)) continue
        const data = JSON.parse(row.dataStr) as T
        if (fields.length > 0 && !fields.every((f) => hasValue(data, f))) continue
        matched.push({
          seq: row.seq,
          thing: {
            id: row.id,
            noun: row.noun,
            data,
            createdAt: new Date(row.createdAt),
            updatedAt: new Date(row.updatedAt),
          },
        })
      }
    }

    matched.sort((a, b) => a.seq - b.seq)
    const items = matched.map((m) => m.thing)
    return (orderBy ? sortByField(items, orderBy, order) : items).slice(start, end)
  }

  /** The things that meet a filter, in order, from the offset to the limit */
  private select<T>(filter: ExportFilter, options?: ListOptions): Thing<T>[] {
    if (this.usePackedThings || this.useColumnarThings) {
      return this.selectInMemory<T>(filter, options)
    }
    const conditions = thingConditions(filter)
    validateListOptions(options)
    if (!conditions) return []
    const orderBy = options?.orderBy
    const seqCol = this.thingSeqCol
    if (!conditions.onlyDeep || (orderBy?.length ?? 0) > MAX_SQL_NAME)
      return this.selectMatching<T>(conditions, options)
    if (!orderBy && conditions.matches) return this.selectMatching<T>(conditions, options)
    const params = [...conditions.params]
    let sql = `SELECT *${orderBy ? `, ${READABLE} AS readable` : ''} FROM things WHERE ${
      conditions.sql
    }`

    if (orderBy) {
      // Only code can check and sort what SQLite cannot read, so that comes first, to be noticed
      if (options.offset && this.hasDeep(conditions))
        return this.selectMatching<T>(conditions, options)
      // The order of sort-order.ts
      const nulls = options.order === 'desc' ? 'DESC NULLS FIRST' : 'ASC NULLS LAST'
      sql += ` ORDER BY readable, CASE WHEN ${READABLE} THEN json_extract(data, '$.${orderBy}') END ${nulls}, ${seqCol}`
    } else {
      sql += ` ORDER BY ${seqCol}`
    }

    // Apply limit with safety bounds
    sql += ` LIMIT ?`
    params.push(effectiveLimit(options?.limit))

    if (options?.offset) {
      sql += ` OFFSET ?`
      params.push(options.offset)
    }

    const things: Thing<T>[] = []
    for (const row of this.sql.exec(sql, ...params)) {
      if (orderBy && !row['readable']) return this.selectMatching<T>(conditions, options)
      things.push(thingFromRow<T>(row))
    }
    return things
  }

  /** Whether there is a thing that SQLite cannot read among those that meet the conditions in SQL */
  private hasDeep({ sql, params }: Conditions): boolean {
    const found = this.sql.exec(
      `SELECT 1 FROM things WHERE ${sql} AND NOT ${READABLE} LIMIT 1`,
      ...params
    )
    return [...found].length > 0
  }

  /** `select()` with a part that is done here and not in SQL */
  private selectMatching<T>(
    conditions: Conditions,
    { orderBy, order, limit, offset }: ListOptions = {}
  ): Thing<T>[] {
    const start = offset ?? 0
    const end = start + effectiveLimit(limit)
    let things: Thing<T>[] = []
    if (!orderBy) {
      if (this.thingSeqCol !== 'rowid') {
        const rows: Array<{ seq: number; thing: Thing<T> }> = []
        for (const row of this.matchingRows('things', conditions, 0, Infinity, false)) {
          rows.push({ seq: Number(row['position'] ?? 0), thing: thingFromRow<T>(row) })
        }
        rows.sort((a, b) => a.seq - b.seq)
        return rows.slice(start, end).map((r) => r.thing)
      }
      let skip = start
      for (const row of this.matchingRows('things', conditions, 0, end))
        if (skip-- <= 0) things.push(thingFromRow<T>(row))
      return things
    }
    const rows: Array<{ seq: number; thing: Thing<T> }> = []
    for (const row of this.matchingRows('things', conditions, 0, Infinity, false)) {
      rows.push({ seq: Number(row['position'] ?? 0), thing: thingFromRow<T>(row) })
    }
    rows.sort((a, b) => a.seq - b.seq)
    return sortByField(
      rows.map((r) => r.thing),
      orderBy,
      order
    ).slice(start, end)
  }

  /** The records that a query gives in order, with the options applied. SQL does it if it can. */
  private readSelected<Item extends { data?: unknown }>(
    sql: string,
    params: unknown[],
    read: (row: Record<string, unknown>) => Item,
    options: ListOptions = {}
  ): Item[] {
    const { where = {}, orderBy, order, limit, offset } = options
    const fields = Object.getOwnPropertyNames(where).map((key): [string, unknown] => {
      validateWhereField(key)
      return [key, where[key]]
    })
    validateListOptions(options)
    const count = effectiveLimit(limit)
    if (fields.length === 0 && !orderBy) {
      return [...this.sql.exec(`${sql} LIMIT ? OFFSET ?`, ...params, count, offset ?? 0)].map(read)
    }

    const start = offset ?? 0
    const end = start + count
    let items: Item[] = []
    if (!(end > start)) return items
    for (const row of this.sql.exec(sql, ...params)) {
      const item = read(row)
      if (!fields.every((field) => hasValue(item.data, field))) continue
      items.push(item)
      if (!orderBy && items.length >= end) break
      // Keep no more in memory than the answer can need
      if (orderBy && items.length >= 2 * end)
        items = sortByField(items, orderBy, order).slice(0, end)
    }
    return (orderBy ? sortByField(items, orderBy, order) : items).slice(start, end)
  }

  /** At most `count` rows after a position, in the order of creation */
  private *matchingRows(
    table: 'things' | 'actions',
    { sql, params, matches }: Conditions,
    after = 0,
    count = Infinity,
    ordered = true
  ): Iterable<Record<string, unknown>> {
    if (!(count > 0)) return
    const seqCol = table === 'things' ? this.thingSeqCol : this.actionSeqCol
    const isSeqClustered = seqCol === 'rowid'
    if (!isSeqClustered) {
      const orderClause = ordered ? ` ORDER BY ${seqCol}` : ''
      // On WITHOUT ROWID tables where `seq` is not the clustered PK, scan once
      // instead of re-running ORDER BY seq LIMIT N in a loop (which re-sorts every pass).
      for (const row of this.sql.exec(
        `SELECT ${seqCol} AS position, * FROM ${table} WHERE ${seqCol} > ? AND ${sql}${orderClause}`,
        after,
        ...params
      )) {
        if (matches && !matches(row)) continue
        yield row
        if (--count <= 0) return
      }
      return
    }
    let read: number
    let wanted: number
    do {
      // SQL has to know how many to give, because a cursor always looks for one more. It
      // continues after the last row when some of them did not match.
      read = 0
      wanted = count
      for (const row of this.sql.exec(
        `SELECT ${seqCol} AS position, * FROM ${table} WHERE ${seqCol} > ? AND ${sql} ORDER BY ${seqCol} LIMIT ?`,
        after,
        ...params,
        Number.isFinite(wanted) ? wanted : -1
      )) {
        read++
        after = row['position'] as number
        if (matches && !matches(row)) continue
        count--
        yield row
      }
    } while (count > 0 && read === wanted)
  }

  async find<T>(noun: string, where: Partial<T>): Promise<Thing<T>[]> {
    await this.ensureInitialized()
    if (this.usePackedThings || this.useColumnarThings) {
      const fields = Object.getOwnPropertyNames(where ?? {}).map((key): [string, unknown] => {
        validateWhereField(key)
        return [key, (where as Record<string, unknown>)[key]]
      })
      for (const [, value] of fields) {
        if (typeof value === 'number' ? !Number.isFinite(value) : !isStorable(value)) return []
      }
      const things: Array<{ seq: number; thing: Thing<T> }> = []
      let size = 0
      const push = (seq: number, thing: Thing<T>, dataLen: number) => {
        size += dataLen + 200
        if (size > MAX_FIND_SIZE)
          throw new ValidationError(
            'Too much data matches for one answer. Use exportPage() with a filter, or list() with a limit.',
            [{ field: 'where', message: 'Matches too much data' }]
          )
        things.push({ seq, thing })
      }
      if (this.usePackedThings) {
        for (const { entry } of this.iterPackedThings(noun)) {
          if (!fields.every((f) => hasValue(entry[4], f))) continue
          push(entry[1], this.entryToThing<T>(noun, entry), JSON.stringify(entry[4]).length)
        }
      } else {
        for (const row of this.iterColumnarThings(noun)) {
          const data = JSON.parse(row.dataStr) as T
          if (!fields.every((f) => hasValue(data, f))) continue
          push(
            row.seq,
            {
              id: row.id,
              noun,
              data,
              createdAt: new Date(row.createdAt),
              updatedAt: new Date(row.updatedAt),
            },
            row.dataStr.length
          )
        }
      }
      things.sort((a, b) => a.seq - b.seq)
      return things.map((t) => t.thing)
    }
    const conditions = thingConditions({ noun, where: where as Record<string, unknown> })
    if (!conditions) return []
    const things: Thing<T>[] = []
    let size = 0
    for (const row of this.sql.exec(
      `SELECT * FROM things WHERE ${conditions.sql} ORDER BY ${this.thingSeqCol}`,
      ...conditions.params
    )) {
      if (conditions.matches && !conditions.matches(row)) continue
      size += (row['data'] as string).length + 200
      if (size > MAX_FIND_SIZE)
        throw new ValidationError(
          'Too much data matches for one answer. Use exportPage() with a filter, or list() with a limit.',
          [{ field: 'where', message: 'Matches too much data' }]
        )
      things.push(thingFromRow<T>(row))
    }
    return things
  }

  async update<T>(id: string, data: Partial<T>, options?: ValidationOptions): Promise<Thing<T>> {
    await this.ensureInitialized()

    if (this.usePackedThings) {
      const found = this.readPackedThing<T>(id)
      if (!found) throw new NotFoundError('Thing', id)
      const existing = this.entryToThing<T>(found.noun, found.entry)
      const updated = { ...existing.data, ...data } as T
      if (options?.validate) {
        const nounDef = await this.getNoun(existing.noun)
        validateData(updated as Record<string, unknown>, nounDef?.schema, options)
      }
      const now = updateTime(existing)
      const encoded = this.encode(`thing "${id}"`, updated)
      this.runTx(() => {
        this.writePackedUpserts(found.noun, [
          [id, found.entry[1], found.entry[2], now, JSON.parse(encoded)],
        ])
      })
      return { ...existing, data: updated, updatedAt: new Date(now) }
    }

    if (this.useColumnarThings) {
      const found = this.readColumnarThing<T>(id)
      if (!found) throw new NotFoundError('Thing', id)
      const updated = { ...found.thing.data, ...data } as T
      if (options?.validate) {
        const nounDef = await this.getNoun(found.noun)
        validateData(updated as Record<string, unknown>, nounDef?.schema, options)
      }
      const now = updateTime(found.thing)
      const encoded = this.encode(`thing "${id}"`, updated)
      this.runTx(() => {
        const block = this.readThingBlock(found.noun, found.blockId)
        const idx = block.id.indexOf(id)
        if (idx >= 0) {
          block.data[idx] = encoded
          block.updatedAt[idx] = now
          this.writeThingBlock(found.noun, found.blockId, block)
        }
      })
      return { ...found.thing, data: updated, updatedAt: new Date(now) }
    }

    const existing = await this.get<T>(id)
    if (!existing) throw new NotFoundError('Thing', id)

    const updated = { ...existing.data, ...data } as T

    // Validate merged data against noun schema if validation is enabled
    if (options?.validate) {
      const nounDef = await this.getNoun(existing.noun)
      validateData(updated as Record<string, unknown>, nounDef?.schema, options)
    }

    const now = updateTime(existing)
    const record = `thing "${id}"`
    if (this.legacyThingsTable) {
      this.store(
        record,
        `UPDATE things SET data = ?, updated_at = ? WHERE id = ?`,
        this.encode(record, updated),
        now,
        id
      )
    } else {
      this.store(
        record,
        `UPDATE things SET data = ?, updated_at = ? WHERE noun = ? AND id = ?`,
        this.encode(record, updated),
        now,
        existing.noun,
        id
      )
    }

    return {
      ...existing,
      data: updated,
      updatedAt: new Date(now),
    }
  }

  async put<T>(noun: string, data: T, id: string, options?: ValidationOptions): Promise<Thing<T>> {
    requireThingId(id)
    await this.ensureInitialized()

    if (options?.validate) {
      const nounDef = await this.getNoun(noun)
      validateData(data as Record<string, unknown>, nounDef?.schema, options)
    }

    const record = `thing "${id}"`
    const encoded = this.encode(record, data)

    if (this.usePackedThings) {
      const existing = this.readPackedThing(id)
      if (existing) this.creationTimes.deleted(id, new Date(existing.entry[2]))
      const now = this.creationTimes.next(id)
      const prevSeq = this.nextThingSeq
      const seq = existing ? existing.entry[1] : this.allocThingSeq()
      try {
        this.runTx(() => {
          if (existing && existing.noun !== noun) {
            this.writePackedUpserts(existing.noun, [], [id])
          }
          this.writePackedUpserts(noun, [[id, seq, now, now, JSON.parse(encoded)]])
        })
        this.thingNounById.set(id, noun)
      } catch (err) {
        this.nextThingSeq = prevSeq
        throw err
      }
      return { id, noun, data, createdAt: new Date(now), updatedAt: new Date(now) }
    }

    if (this.useColumnarThings) {
      const existing = this.readColumnarThing(id)
      if (existing) this.creationTimes.deleted(id, existing.thing.createdAt)
      const now = this.creationTimes.next(id)
      const prevSeq = this.nextThingSeq
      const prevBlock = this.nextThingBlockId
      try {
        let newBlockId: number | undefined
        const seq = this.allocThingSeq()
        this.runTx(() => {
          if (existing) {
            const block = this.readThingBlock(existing.noun, existing.blockId)
            const i = block.id.indexOf(id)
            if (i >= 0) {
              if (existing.noun === noun) {
                block.data[i] = encoded
                block.createdAt[i] = now
                block.updatedAt[i] = now
                this.writeThingBlock(noun, existing.blockId, block)
                newBlockId = existing.blockId
                return
              }
              block.id.splice(i, 1)
              block.seq.splice(i, 1)
              block.createdAt.splice(i, 1)
              block.updatedAt.splice(i, 1)
              block.data.splice(i, 1)
              if (block.id.length === 0) {
                this.sql.exec(
                  'DELETE FROM _thing_blocks WHERE noun = ? AND block_id = ?',
                  existing.noun,
                  existing.blockId
                )
                this.thingBlockDirCache.set(
                  existing.noun,
                  this.getThingBlockDir(existing.noun).filter((b) => b !== existing.blockId)
                )
              } else {
                this.writeThingBlock(existing.noun, existing.blockId, block)
              }
            }
          }
          const assigned = this.appendColumnarThings(noun, [
            { id, seq, createdAt: now, updatedAt: now, encoded },
          ])
          newBlockId = assigned[0]?.blockId
        })
        this.thingNounById.set(id, noun)
        if (newBlockId !== undefined) this.thingBlockById.set(id, { noun, blockId: newBlockId })
      } catch (err) {
        this.nextThingSeq = prevSeq
        this.nextThingBlockId = prevBlock
        throw err
      }
      return { id, noun, data, createdAt: new Date(now), updatedAt: new Date(now) }
    }

    // One statement, so a failure leaves the old thing
    const existing = this.readThing(id)
    if (existing) this.creationTimes.deleted(id, existing.createdAt)
    const now = this.creationTimes.next(id)

    if (this.legacyThingsTable) {
      this.store(
        record,
        `INSERT INTO things (id, noun, data, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET noun = excluded.noun, data = excluded.data,
           created_at = excluded.created_at, updated_at = excluded.updated_at`,
        id,
        noun,
        encoded,
        now,
        now
      )
    } else {
      const prevSeq = this.nextThingSeq
      const seq = this.allocThingSeq()
      try {
        this.runTx(() => {
          if (existing && existing.noun !== noun) {
            this.sql.exec('DELETE FROM things WHERE noun = ? AND id = ?', existing.noun, id)
            this.store(
              record,
              `INSERT INTO things (id, noun, data, created_at, updated_at, seq)
               VALUES (?, ?, ?, ?, ?, ?)`,
              id,
              noun,
              encoded,
              now,
              now,
              seq
            )
          } else {
            this.store(
              record,
              `INSERT INTO things (id, noun, data, created_at, updated_at, seq)
               VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT(noun, id) DO UPDATE SET data = excluded.data,
                 created_at = excluded.created_at, updated_at = excluded.updated_at`,
              id,
              noun,
              encoded,
              now,
              now,
              seq
            )
          }
        })
        this.thingNounById.set(id, noun)
      } catch (err) {
        this.nextThingSeq = prevSeq
        throw err
      }
    }

    return { id, noun, data, createdAt: new Date(now), updatedAt: new Date(now) }
  }

  async delete(id: string): Promise<boolean> {
    await this.ensureInitialized()

    return this.removeThing(id)
  }

  /** Synchronous, so that a transaction can call it. */
  private removeThing(id: string): boolean {
    if (this.usePackedThings) {
      const found = this.readPackedThing(id)
      if (!found) return false
      this.creationTimes.deleted(id, new Date(found.entry[2]))
      this.runTx(() => {
        this.writePackedUpserts(found.noun, [], [id])
      })
      this.thingNounById.delete(id)
      return true
    }
    if (this.useColumnarThings) {
      const found = this.readColumnarThing(id)
      if (!found) return false
      this.creationTimes.deleted(id, found.thing.createdAt)
      this.runTx(() => {
        const block = this.readThingBlock(found.noun, found.blockId)
        const i = block.id.indexOf(id)
        if (i >= 0) {
          block.id.splice(i, 1)
          block.seq.splice(i, 1)
          block.createdAt.splice(i, 1)
          block.updatedAt.splice(i, 1)
          block.data.splice(i, 1)
          if (block.id.length === 0) {
            this.sql.exec(
              'DELETE FROM _thing_blocks WHERE noun = ? AND block_id = ?',
              found.noun,
              found.blockId
            )
            this.thingBlockDirCache.set(
              found.noun,
              this.getThingBlockDir(found.noun).filter((b) => b !== found.blockId)
            )
          } else {
            this.writeThingBlock(found.noun, found.blockId, block)
          }
        }
      })
      this.thingNounById.delete(id)
      this.thingBlockById.delete(id)
      return true
    }
    const thing = this.readThing(id)
    if (!thing) return false
    this.creationTimes.deleted(id, thing.createdAt)
    if (this.legacyThingsTable) {
      return this.sql.exec('DELETE FROM things WHERE id = ?', id).rowsWritten > 0
    }
    const deleted =
      this.sql.exec('DELETE FROM things WHERE noun = ? AND id = ?', thing.noun, id).rowsWritten > 0
    if (deleted) this.thingNounById.delete(id)
    return deleted
  }

  async search<T>(query: string, options?: ThingSearchOptions): Promise<Thing<T>[]> {
    await this.ensureInitialized()

    return this.select<T>({ query, noun: options?.noun, where: options?.where }, options)
  }

  // ==================== Actions ====================

  private get useColumnarActionRing(): boolean {
    return this.useColumnarActions && this.actionGcMode === 'ring'
  }

  private get maxRingBlocks(): number {
    return Math.max(1, Math.ceil(this.actionRingCapacity / this.blockRows))
  }

  private actionEpochTableName(epoch: number): string {
    return this.useColumnarActions ? `_action_blocks_e${epoch}` : `_actions_e${epoch}`
  }

  private createActionEpochTable(tableName: string): void {
    if (this.useColumnarActions) {
      this.sql.exec(`CREATE TABLE IF NOT EXISTS ${tableName} (
        block_id INTEGER PRIMARY KEY,
        row_count INTEGER NOT NULL,
        zone_map TEXT NOT NULL,
        columns_blob BLOB NOT NULL
      ) WITHOUT ROWID`)
    } else {
      this.sql.exec(`CREATE TABLE IF NOT EXISTS ${tableName} (
        seq INTEGER PRIMARY KEY,
        id TEXT NOT NULL,
        verb TEXT NOT NULL,
        subject TEXT,
        object TEXT,
        data TEXT,
        status TEXT NOT NULL DEFAULT 'completed',
        created_at INTEGER NOT NULL,
        completed_at INTEGER
      ) WITHOUT ROWID`)
    }
  }

  private ensureActionEpochsLoaded(): void {
    if (this.actionEpochsLoaded) return
    this.actionEpochs = [
      ...this.sql.exec(
        'SELECT epoch, first_seq, last_seq, row_count, table_name, sealed FROM _action_epochs ORDER BY epoch'
      ),
    ].map((r) => ({
      epoch: r['epoch'] as number,
      firstSeq: r['first_seq'] as number,
      lastSeq: r['last_seq'] as number,
      rowCount: r['row_count'] as number,
      tableName: r['table_name'] as string,
      sealed: r['sealed'] as number,
    }))
    this.actionEpochsLoaded = true
  }

  private saveActionEpoch(meta: ActionEpochMeta): void {
    this.sql.exec(
      `INSERT INTO _action_epochs (epoch, first_seq, last_seq, row_count, table_name, sealed)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(epoch) DO UPDATE SET
         first_seq = excluded.first_seq,
         last_seq = excluded.last_seq,
         row_count = excluded.row_count,
         table_name = excluded.table_name,
         sealed = excluded.sealed`,
      meta.epoch,
      meta.firstSeq,
      meta.lastSeq,
      meta.rowCount,
      meta.tableName,
      meta.sealed
    )
  }

  private activeActionEpoch(createIfMissing: boolean): ActionEpochMeta | undefined {
    this.ensureActionEpochsLoaded()
    const last = this.actionEpochs[this.actionEpochs.length - 1]
    if (last && !last.sealed) return last
    if (!createIfMissing) return undefined
    const nextEpoch = last ? last.epoch + 1 : 0
    const tableName = this.actionEpochTableName(nextEpoch)
    this.createActionEpochTable(tableName)
    const meta: ActionEpochMeta = {
      epoch: nextEpoch,
      firstSeq: 0,
      lastSeq: 0,
      rowCount: 0,
      tableName,
      sealed: 0,
    }
    this.saveActionEpoch(meta)
    this.actionEpochs.push(meta)
    return meta
  }

  /** Rotate the current action epoch (only meaningful when `actionGcMode === 'epoch-drop'`). */
  async rotateActionEpoch(): Promise<number> {
    await this.ensureInitialized()
    if (this.actionGcMode !== 'epoch-drop') {
      throw new ValidationError('rotateActionEpoch requires actionGcMode: "epoch-drop"', [
        { field: 'actionGcMode', message: 'Expected "epoch-drop"' },
      ])
    }
    this.ensureActionEpochsLoaded()
    const current = this.actionEpochs[this.actionEpochs.length - 1]
    if (current && !current.sealed) {
      current.sealed = 1
      this.saveActionEpoch(current)
    }
    const next = this.activeActionEpoch(true)!
    return next.epoch
  }

  /**
   * Drop all sealed action epochs whose `lastSeq <= cutoffSeq` using `DROP TABLE`
   * (0 billed GC row writes in Cloudflare DO SQLite).
   */
  async dropActionEpochsBefore(
    cutoffSeq: number
  ): Promise<{ droppedEpochs: number; droppedRows: number; billedDeletes: 0 }> {
    await this.ensureInitialized()
    if (this.actionGcMode !== 'epoch-drop') {
      return { droppedEpochs: 0, droppedRows: 0, billedDeletes: 0 }
    }
    this.ensureActionEpochsLoaded()
    let droppedEpochs = 0
    let droppedRows = 0
    const remaining: ActionEpochMeta[] = []
    this.runTx(() => {
      for (const meta of this.actionEpochs) {
        if (meta.sealed === 1 && meta.lastSeq <= cutoffSeq) {
          // Validate table name strictly before DDL
          if (/^_(?:actions|action_blocks)_e\d+$/.test(meta.tableName)) {
            this.sql.exec(`DROP TABLE IF EXISTS ${meta.tableName}`)
          }
          this.sql.exec('DELETE FROM _action_epochs WHERE epoch = ?', meta.epoch)
          droppedEpochs++
          droppedRows += meta.rowCount
        } else {
          remaining.push(meta)
        }
      }
    })
    this.actionEpochs = remaining
    if (droppedEpochs > 0) {
      const droppedTables = new Set(
        [...this.actionBlockById.values()]
          .filter((v) => !remaining.some((m) => m.tableName === v.table))
          .map((v) => v.table)
      )
      for (const [id, loc] of this.actionBlockById) {
        if (droppedTables.has(loc.table)) this.actionBlockById.delete(id)
      }
    }
    return { droppedEpochs, droppedRows, billedDeletes: 0 }
  }

  private ensureActionSeqLoaded(): void {
    if (this.actionSeqLoaded) return
    if (this.actionGcMode === 'epoch-drop') {
      this.ensureActionEpochsLoaded()
      let maxSeq = 0
      let maxBlock = 0
      for (const meta of this.actionEpochs) {
        if (meta.lastSeq > maxSeq) maxSeq = meta.lastSeq
        if (this.useColumnarActions) {
          try {
            const rows = [
              ...this.sql.exec(
                `SELECT COALESCE(MAX(block_id), 0) AS m FROM ${meta.tableName}`
              ),
            ]
            const m = Number(rows[0]?.['m'] ?? 0)
            if (m > maxBlock) maxBlock = m
          } catch {
            // table may be empty
          }
        }
      }
      this.nextActionSeq = maxSeq
      this.actionBlockSeq = maxBlock
      this.actionBlockSeqLoaded = true
    } else if (this.actionGcMode === 'ring' && !this.useColumnarActions) {
      try {
        const rows = [...this.sql.exec('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM _action_ring')]
        this.nextActionSeq = Number(rows[0]?.['max_seq'] ?? 0)
      } catch {
        this.nextActionSeq = 0
      }
    } else if (this.useColumnarActions) {
      let maxSeq = 0
      let maxBlock = 0
      try {
        for (const row of this.sql.exec('SELECT block_id, zone_map FROM _action_blocks')) {
          const bid = row['block_id'] as number
          if (bid > maxBlock) maxBlock = bid
          const zm = JSON.parse(row['zone_map'] as string) as { maxSeq?: number; rowCount?: number }
          if (typeof zm.maxSeq === 'number' && zm.maxSeq > maxSeq) maxSeq = zm.maxSeq
        }
      } catch {
        // empty
      }
      this.nextActionSeq = maxSeq
      this.actionBlockSeq = maxBlock
      this.actionBlockSeqLoaded = true
    } else if (!this.legacyActionsTable) {
      try {
        const rows = [...this.sql.exec('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM actions')]
        this.nextActionSeq = Number(rows[0]?.['max_seq'] ?? 0)
      } catch {
        this.nextActionSeq = 0
      }
    }
    this.actionSeqLoaded = true
  }

  private allocActionSeq(): number {
    this.ensureActionSeqLoaded()
    return ++this.nextActionSeq
  }

  private readActionBlockRaw(table: string, blockId: number): ActionColumnarBlock | null {
    const rows = [
      ...this.sql.exec(`SELECT columns_blob FROM ${table} WHERE block_id = ?`, blockId),
    ]
    if (rows.length === 0) return null
    const cols = decodeActionColumns(rows[0]!['columns_blob'], ACTION_COLUMNS)
    return {
      id: cols.id ?? [],
      verb: cols.verb ?? [],
      subject: cols.subject ?? [],
      object: cols.object ?? [],
      status: cols.status ?? [],
      createdAt: cols.createdAt ?? [],
      completedAt: cols.completedAt ?? [],
      data: cols.data ?? [],
    }
  }

  private writeActionBlock(
    table: string,
    blockId: number,
    block: ActionColumnarBlock,
    minSeq: number,
    maxSeq: number
  ): void {
    const zm: ActionZoneMap & { minSeq: number; maxSeq: number } = {
      ...computeActionZoneMap(block),
      minSeq,
      maxSeq,
    }
    const blob = encodeActionBlock(block)
    this.store(
      `action block "${table}:${blockId}"`,
      `INSERT INTO ${table} (block_id, row_count, zone_map, columns_blob)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(block_id) DO UPDATE SET
         row_count = excluded.row_count,
         zone_map = excluded.zone_map,
         columns_blob = excluded.columns_blob`,
      blockId,
      block.id.length,
      JSON.stringify(zm),
      blob
    )
  }

  private appendColumnarActionsToTable(
    table: string,
    items: Array<{
      seq: number
      id: string
      verb: string
      subject: string | null
      object: string | null
      data: string | null
      status: string
      createdAt: number
      completedAt: number | null
    }>
  ): Array<{ id: string; table: string; blockId: number }> {
    const assignments: Array<{ id: string; table: string; blockId: number }> = []
    let idx = 0

    // Locate tail block (only for non-empty tables)
    const tailRows = [
      ...this.sql.exec(
        this.useColumnarActionRing
          ? `SELECT block_id, row_count, zone_map FROM ${table}`
          : `SELECT block_id, row_count, zone_map FROM ${table} ORDER BY block_id DESC LIMIT 1`
      ),
    ]
    let tailMeta: { blockId: number; rowCount: number; minSeq: number; maxSeq: number } | undefined
    if (tailRows.length > 0) {
      let best = tailRows[0]!
      let bestMax = (JSON.parse(best['zone_map'] as string) as { maxSeq?: number }).maxSeq ?? 0
      for (let i = 1; i < tailRows.length; i++) {
        const m = (JSON.parse(tailRows[i]!['zone_map'] as string) as { maxSeq?: number }).maxSeq ?? 0
        if (m >= bestMax) {
          best = tailRows[i]!
          bestMax = m
        }
      }
      const zm = JSON.parse(best['zone_map'] as string) as { minSeq?: number; maxSeq?: number }
      tailMeta = {
        blockId: best['block_id'] as number,
        rowCount: best['row_count'] as number,
        minSeq: zm.minSeq ?? bestMax,
        maxSeq: zm.maxSeq ?? bestMax,
      }
    }

    if (tailMeta && tailMeta.rowCount < this.blockRows && idx < items.length) {
      const tail = this.readActionBlockRaw(table, tailMeta.blockId) ?? emptyActionBlock()
      let maxSeq = tailMeta.maxSeq
      while (tail.id.length < this.blockRows && idx < items.length) {
        const item = items[idx++]!
        tail.id.push(item.id)
        tail.verb.push(item.verb)
        tail.subject.push(item.subject)
        tail.object.push(item.object)
        tail.status.push(item.status)
        tail.createdAt.push(item.createdAt)
        tail.completedAt.push(item.completedAt)
        tail.data.push(item.data)
        if (item.seq > maxSeq) maxSeq = item.seq
        assignments.push({ id: item.id, table, blockId: tailMeta.blockId })
      }
      this.writeActionBlock(table, tailMeta.blockId, tail, tailMeta.minSeq, maxSeq)
    }

    while (idx < items.length) {
      const rawBlockId = ++this.actionBlockSeq
      const blockId = this.useColumnarActionRing ? rawBlockId % this.maxRingBlocks : rawBlockId
      const block = emptyActionBlock()
      let minSeq = Infinity
      let maxSeq = -Infinity
      while (block.id.length < this.blockRows && idx < items.length) {
        const item = items[idx++]!
        block.id.push(item.id)
        block.verb.push(item.verb)
        block.subject.push(item.subject)
        block.object.push(item.object)
        block.status.push(item.status)
        block.createdAt.push(item.createdAt)
        block.completedAt.push(item.completedAt)
        block.data.push(item.data)
        if (item.seq < minSeq) minSeq = item.seq
        if (item.seq > maxSeq) maxSeq = item.seq
        assignments.push({ id: item.id, table, blockId })
      }
      this.writeActionBlock(table, blockId, block, minSeq, maxSeq)
    }

    return assignments
  }

  private actionTables(): string[] {
    if (this.actionGcMode === 'epoch-drop') {
      this.ensureActionEpochsLoaded()
      return this.actionEpochs.map((e) => e.tableName)
    }
    if (this.actionGcMode === 'ring' && !this.useColumnarActions) return ['_action_ring']
    if (this.useColumnarActions) return ['_action_blocks']
    return [DEFAULT_ACTIONS_TABLE]
  }

  private appendActionsInternal<T>(
    entries: Array<{
      id: string
      verb: string
      subject?: string | undefined
      object?: string | undefined
      data?: T | undefined
      encodedData: string | null
      now: number
    }>
  ): void {
    if (entries.length === 0) return
    const prevSeq = this.nextActionSeq
    const prevBlockSeq = this.actionBlockSeq
    const pendingLocs: Array<{ id: string; table: string; blockId: number }> = []

    try {
      if (this.actionGcMode === 'epoch-drop') {
        this.ensureActionSeqLoaded()
        let idx = 0
        while (idx < entries.length) {
          let meta = this.activeActionEpoch(true)!
          if (meta.rowCount >= this.actionEpochRows) {
            meta.sealed = 1
            this.saveActionEpoch(meta)
            meta = this.activeActionEpoch(true)!
          }
          const room = this.actionEpochRows - meta.rowCount
          const slice = entries.slice(idx, idx + room)
          idx += slice.length
          const prepared = slice.map((e) => ({
            ...e,
            seq: this.allocActionSeq(),
            subject: e.subject ?? null,
            object: e.object ?? null,
            data: e.encodedData,
            status: ActionStatus.COMPLETED,
            createdAt: e.now,
            completedAt: e.now,
          }))
          if (this.useColumnarActions) {
            pendingLocs.push(...this.appendColumnarActionsToTable(meta.tableName, prepared))
          } else {
            for (const p of prepared) {
              this.store(
                `action "${p.verb}"`,
                `INSERT INTO ${meta.tableName} (seq, id, verb, subject, object, data, status, created_at, completed_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                p.seq,
                p.id,
                p.verb,
                p.subject,
                p.object,
                p.data,
                p.status,
                p.createdAt,
                p.completedAt
              )
            }
          }
          if (meta.firstSeq === 0) meta.firstSeq = prepared[0]!.seq
          meta.lastSeq = prepared[prepared.length - 1]!.seq
          meta.rowCount += prepared.length
          this.saveActionEpoch(meta)
        }
      } else if (this.useColumnarActions) {
        this.ensureActionSeqLoaded()
        const prepared = entries.map((e) => ({
          ...e,
          seq: this.allocActionSeq(),
          subject: e.subject ?? null,
          object: e.object ?? null,
          data: e.encodedData,
          status: ActionStatus.COMPLETED,
          createdAt: e.now,
          completedAt: e.now,
        }))
        pendingLocs.push(...this.appendColumnarActionsToTable('_action_blocks', prepared))
      } else if (this.actionGcMode === 'ring') {
        this.ensureActionSeqLoaded()
        for (const e of entries) {
          const seq = this.allocActionSeq()
          const slot = (seq - 1) % this.actionRingCapacity
          this.store(
            `action "${e.verb}"`,
            `INSERT OR REPLACE INTO _action_ring (slot, seq, id, verb, subject, object, data, status, created_at, completed_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            slot,
            seq,
            e.id,
            e.verb,
            e.subject ?? null,
            e.object ?? null,
            e.encodedData,
            ActionStatus.COMPLETED,
            e.now,
            e.now
          )
        }
      } else if (this.legacyActionsTable) {
        for (const e of entries) {
          this.store(
            `action "${e.verb}"`,
            `INSERT INTO actions (id, verb, subject, object, data, status, created_at, completed_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            e.id,
            e.verb,
            e.subject ?? null,
            e.object ?? null,
            e.encodedData,
            ActionStatus.COMPLETED,
            e.now,
            e.now
          )
        }
      } else {
        this.ensureActionSeqLoaded()
        for (const e of entries) {
          const seq = this.allocActionSeq()
          this.store(
            `action "${e.verb}"`,
            `INSERT INTO actions (id, verb, subject, object, data, status, created_at, completed_at, seq)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            e.id,
            e.verb,
            e.subject ?? null,
            e.object ?? null,
            e.encodedData,
            ActionStatus.COMPLETED,
            e.now,
            e.now,
            seq
          )
        }
      }
      for (const loc of pendingLocs) {
        this.actionBlockById.set(loc.id, { table: loc.table, blockId: loc.blockId })
      }
    } catch (err) {
      this.nextActionSeq = prevSeq
      this.actionBlockSeq = prevBlockSeq
      throw err
    }
  }

  /**
   * Columnar-aware filtered & projected scan over actions.
   * Uses block zone maps to skip non-matching blocks and decodes only requested columns.
   */
  async scanActions(options: ActionScanOptions = {}): Promise<Partial<Action<unknown>>[]> {
    await this.ensureInitialized()
    const statuses = options.status
      ? [
          ...new Set(
            [options.status].flat().flatMap((s) => storedActionStatuses(actionStatusOf(s)))
          ),
        ]
      : undefined
    const requestedCols: ActionColumn[] =
      options.columns && options.columns.length > 0 ? [...options.columns] : [...ACTION_COLUMNS]
    const filterCols = new Set<ActionColumn>(requestedCols)
    if (options.verb !== undefined) filterCols.add('verb')
    if (options.subject !== undefined) filterCols.add('subject')
    if (options.object !== undefined) filterCols.add('object')
    if (statuses !== undefined) filterCols.add('status')
    if (options.createdAfter !== undefined || options.createdBefore !== undefined) {
      filterCols.add('createdAt')
    }
    const colsToDecode = [...filterCols]
    const reqSet = new Set<ActionColumn>(requestedCols)

    const limit = effectiveLimit(options.limit)
    const offset = options.offset ?? 0
    const end = offset + limit
    const results: Partial<Action<unknown>>[] = []

    if (this.useColumnarActions) {
      const statusSet = statuses ? new Set(statuses) : undefined
      // Phase 1: zone-map pruning across tables without reading columns_blob
      const candidates: Array<{ table: string; blockId: number; minSeq: number }> = []
      for (const table of this.actionTables()) {
        for (const row of this.sql.exec(`SELECT block_id, zone_map FROM ${table} ORDER BY block_id`)) {
          const zm = JSON.parse(row['zone_map'] as string) as ActionZoneMap & { minSeq?: number }
          if (
            !actionZoneMapMatches(zm, {
              verb: options.verb,
              subject: options.subject,
              object: options.object,
              statuses,
              createdAfter: options.createdAfter,
              createdBefore: options.createdBefore,
            })
          ) {
            continue
          }
          candidates.push({
            table,
            blockId: row['block_id'] as number,
            minSeq: zm.minSeq ?? (row['block_id'] as number),
          })
        }
      }
      if (this.useColumnarActionRing) {
        candidates.sort((a, b) => a.minSeq - b.minSeq)
      }

      // Phase 2: load blobs only for matching blocks & decode only needed columns
      let skipped = 0
      for (const c of candidates) {
        if (results.length >= limit) break
        const rows = [
          ...this.sql.exec(`SELECT columns_blob FROM ${c.table} WHERE block_id = ?`, c.blockId),
        ]
        if (rows.length === 0) continue
        const cols = decodeActionColumns(rows[0]!['columns_blob'], colsToDecode)
        const count =
          cols.id?.length ??
          cols.verb?.length ??
          cols.subject?.length ??
          cols.object?.length ??
          cols.status?.length ??
          cols.createdAt?.length ??
          cols.completedAt?.length ??
          cols.data?.length ??
          0
        for (let i = 0; i < count; i++) {
          if (options.verb !== undefined && cols.verb![i] !== options.verb) continue
          if (options.subject !== undefined && cols.subject![i] !== options.subject) continue
          if (options.object !== undefined && cols.object![i] !== options.object) continue
          if (statusSet !== undefined && !statusSet.has(cols.status![i]!)) continue
          if (options.createdAfter !== undefined && cols.createdAt![i]! < options.createdAfter)
            continue
          if (options.createdBefore !== undefined && cols.createdAt![i]! > options.createdBefore)
            continue
          if (skipped < offset) {
            skipped++
            continue
          }
          const item: Partial<Action<unknown>> = {}
          if (reqSet.has('id')) item.id = cols.id![i]!
          if (reqSet.has('verb')) item.verb = cols.verb![i]!
          if (reqSet.has('subject')) item.subject = cols.subject![i] ?? undefined
          if (reqSet.has('object')) item.object = cols.object![i] ?? undefined
          if (reqSet.has('status')) Object.assign(item, normalizeActionStatus(cols.status![i]))
          if (reqSet.has('createdAt')) item.createdAt = new Date(cols.createdAt![i]!)
          if (reqSet.has('completedAt')) {
            item.completedAt =
              cols.completedAt![i] == null ? undefined : new Date(cols.completedAt![i]!)
          }
          if (reqSet.has('data')) {
            item.data = cols.data![i] == null ? undefined : JSON.parse(cols.data![i]!)
          }
          results.push(item)
          if (results.length >= limit) break
        }
      }
      return results
    }

    // Fallback for row/packed/ring/epoch-drop non-columnar modes
    const listOpts: ActionOptions = {}
    if (options.verb !== undefined) listOpts.verb = options.verb
    if (options.subject !== undefined) listOpts.subject = options.subject
    if (options.object !== undefined) listOpts.object = options.object
    if (options.status !== undefined) {
      listOpts.status = Array.isArray(options.status)
        ? options.status.map(actionStatusOf)
        : actionStatusOf(options.status)
    }
    const all = await this.listActions(listOpts)
    for (const a of all) {
      if (options.createdAfter !== undefined && a.createdAt.getTime() < options.createdAfter)
        continue
      if (options.createdBefore !== undefined && a.createdAt.getTime() > options.createdBefore)
        continue
      const item: Partial<Action<unknown>> = {}
      if (reqSet.has('id')) item.id = a.id
      if (reqSet.has('verb')) item.verb = a.verb
      if (reqSet.has('subject')) item.subject = a.subject
      if (reqSet.has('object')) item.object = a.object
      if (reqSet.has('status')) item.status = a.status
      if (reqSet.has('createdAt')) item.createdAt = a.createdAt
      if (reqSet.has('completedAt')) item.completedAt = a.completedAt
      if (reqSet.has('data')) item.data = a.data
      results.push(item)
      if (results.length >= end) break
    }
    return results.slice(offset, end)
  }

  private *iterAllActions(filter?: {
    verb?: string | undefined
    subject?: string | undefined
    object?: string | undefined
    both?: string | undefined
    statuses?: string[] | undefined
  }): Iterable<Action<unknown>> {
    const statusSet = filter?.statuses ? new Set(filter.statuses) : undefined
    if (this.useColumnarActions) {
      const candidates: Array<{ table: string; blockId: number; minSeq: number }> = []
      for (const table of this.actionTables()) {
        for (const row of this.sql.exec(`SELECT block_id, zone_map FROM ${table} ORDER BY block_id`)) {
          const zm = JSON.parse(row['zone_map'] as string) as ActionZoneMap & { minSeq?: number }
          if (filter?.both === undefined) {
            if (
              !actionZoneMapMatches(zm, {
                verb: filter?.verb,
                subject: filter?.subject,
                object: filter?.object,
                statuses: filter?.statuses,
              })
            ) {
              continue
            }
          } else {
            const matchSubj = actionZoneMapMatches(zm, {
              verb: filter?.verb,
              subject: filter.both,
              statuses: filter?.statuses,
            })
            const matchObj = actionZoneMapMatches(zm, {
              verb: filter?.verb,
              object: filter.both,
              statuses: filter?.statuses,
            })
            if (!matchSubj && !matchObj) continue
          }
          candidates.push({
            table,
            blockId: row['block_id'] as number,
            minSeq: zm.minSeq ?? (row['block_id'] as number),
          })
        }
      }
      if (this.useColumnarActionRing) {
        candidates.sort((a, b) => a.minSeq - b.minSeq)
      }
      for (const c of candidates) {
        const rows = [
          ...this.sql.exec(`SELECT columns_blob FROM ${c.table} WHERE block_id = ?`, c.blockId),
        ]
        if (rows.length === 0) continue
        // Decode metadata columns first; decode `data` only if at least one row matches
        const meta = decodeActionColumns(rows[0]!['columns_blob'], [
          'id',
          'verb',
          'subject',
          'object',
          'status',
          'createdAt',
          'completedAt',
        ])
        const matchingIndices: number[] = []
        const n = meta.id!.length
        for (let i = 0; i < n; i++) {
          if (filter?.verb !== undefined && meta.verb![i] !== filter.verb) continue
          if (filter?.both !== undefined) {
            if (meta.subject![i] !== filter.both && meta.object![i] !== filter.both) continue
          } else {
            if (filter?.subject !== undefined && meta.subject![i] !== filter.subject) continue
            if (filter?.object !== undefined && meta.object![i] !== filter.object) continue
          }
          if (statusSet !== undefined && !statusSet.has(meta.status![i]!)) continue
          matchingIndices.push(i)
        }
        if (matchingIndices.length === 0) continue
        const dataCol = decodeActionColumns(rows[0]!['columns_blob'], ['data']).data!
        for (const i of matchingIndices) {
          yield actionRowFromColumns({ ...meta, data: dataCol }, i)
        }
      }
      return
    }

    for (const table of this.actionTables()) {
      let sql = `SELECT * FROM ${table} WHERE 1=1`
      const params: unknown[] = []
      if (filter?.verb) {
        sql += ' AND verb = ?'
        params.push(filter.verb)
      }
      if (filter?.both !== undefined) {
        sql += ' AND (subject = ? OR object = ?)'
        params.push(filter.both, filter.both)
      } else {
        if (filter?.subject) {
          sql += ' AND subject = ?'
          params.push(filter.subject)
        }
        if (filter?.object) {
          sql += ' AND object = ?'
          params.push(filter.object)
        }
      }
      if (filter?.statuses && filter.statuses.length > 0) {
        sql += ` AND status IN (${filter.statuses.map(() => '?').join(', ')})`
        params.push(...filter.statuses)
      }
      sql += table === DEFAULT_ACTIONS_TABLE ? ` ORDER BY ${this.actionSeqCol}` : ' ORDER BY seq'
      for (const row of this.sql.exec(sql, ...params)) {
        yield actionFromRow<unknown>(row)
      }
    }
  }

  private filterActionsInMemory<T>(
    items: Iterable<Action<unknown>>,
    options: ListOptions = {}
  ): Action<T>[] {
    const { where = {}, orderBy, order, limit, offset } = options
    const fields = Object.getOwnPropertyNames(where).map((key): [string, unknown] => {
      validateWhereField(key)
      return [key, where[key]]
    })
    validateListOptions(options)
    const count = effectiveLimit(limit)
    const start = offset ?? 0
    const end = start + count
    let collected: Action<T>[] = []
    if (!(end > start)) return collected
    for (const item of items) {
      if (fields.length > 0 && !actionMatchesWhere(item.data, fields)) continue
      collected.push(item as Action<T>)
      if (!orderBy && collected.length >= end) break
      if (orderBy && collected.length >= 2 * end)
        collected = sortByField(collected, orderBy, order).slice(0, end)
    }
    return (orderBy ? sortByField(collected, orderBy, order) : collected).slice(start, end)
  }

  async perform<T>(verb: string, subject?: string, object?: string, data?: T): Promise<Action<T>> {
    await this.ensureInitialized()

    const id = crypto.randomUUID()
    const now = Date.now()
    const record = `action "${verb}"`
    const encodedData = data === undefined ? null : this.encode(record, data)

    this.runTx(() => {
      this.appendActionsInternal([{ id, verb, subject, object, data, encodedData, now }])
    })

    return {
      id,
      verb,
      subject,
      object,
      data,
      status: ActionStatus.COMPLETED,
      createdAt: new Date(now),
      completedAt: new Date(now),
    }
  }

  async getAction<T>(id: string): Promise<Action<T> | null> {
    await this.ensureInitialized()

    if (this.useColumnarActions) {
      const loc = this.actionBlockById.get(id)
      if (loc) {
        const block = this.readActionBlockRaw(loc.table, loc.blockId)
        if (block) {
          const i = block.id.indexOf(id)
          if (i >= 0) return actionRowFromColumns(block, i) as Action<T>
        }
      }
      // Cold wake: scan `id` column only until matched
      for (const table of this.actionTables()) {
        for (const row of this.sql.exec(`SELECT block_id, columns_blob FROM ${table}`)) {
          const idCol = decodeActionColumns(row['columns_blob'], ['id']).id ?? []
          const i = idCol.indexOf(id)
          if (i >= 0) {
            const blockId = row['block_id'] as number
            this.actionBlockById.set(id, { table, blockId })
            const block = decodeActionColumns(row['columns_blob'], ACTION_COLUMNS)
            return actionRowFromColumns(block, i) as Action<T>
          }
        }
      }
      return null
    }

    if (this.actionGcMode === 'ring' || this.actionGcMode === 'epoch-drop') {
      for (const table of this.actionTables()) {
        const rows = [...this.sql.exec(`SELECT * FROM ${table} WHERE id = ?`, id)]
        if (rows[0]) return actionFromRow<T>(rows[0])
      }
      return null
    }

    const rows = [...this.sql.exec('SELECT * FROM actions WHERE id = ?', id)]
    return rows[0] ? actionFromRow<T>(rows[0]) : null
  }

  async listActions<T>(options?: ActionOptions): Promise<Action<T>[]> {
    await this.ensureInitialized()

    const statuses = options?.status
      ? [...new Set([options.status].flat().flatMap(storedActionStatuses))]
      : undefined

    if (this.useColumnarActions || this.actionGcMode !== 'table') {
      return this.filterActionsInMemory<T>(
        this.iterAllActions({
          verb: options?.verb,
          subject: options?.subject,
          object: options?.object,
          statuses,
        }),
        options
      )
    }

    let sql = 'SELECT * FROM actions WHERE 1=1'
    const params: unknown[] = []

    if (options?.verb) {
      sql += ' AND verb = ?'
      params.push(options.verb)
    }

    if (options?.subject) {
      sql += ' AND subject = ?'
      params.push(options.subject)
    }

    if (options?.object) {
      sql += ' AND object = ?'
      params.push(options.object)
    }

    if (statuses) {
      sql += ` AND status IN (${statuses.map(() => '?').join(', ')})`
      params.push(...statuses)
    }

    // Match the memory provider's insertion order, including timestamp ties.
    sql += ` ORDER BY ${this.actionSeqCol}`
    return this.readSelected(sql, params, actionFromRow<T>, options)
  }

  async deleteAction(id: string): Promise<boolean> {
    await this.ensureInitialized()

    if (this.useColumnarActions) {
      let deleted = false
      this.runTx(() => {
        const loc = this.actionBlockById.get(id)
        const tablesToCheck = loc
          ? [{ table: loc.table, blockId: loc.blockId }]
          : this.actionTables().flatMap((table) =>
              [...this.sql.exec(`SELECT block_id FROM ${table}`)].map((r) => ({
                table,
                blockId: r['block_id'] as number,
              }))
            )
        for (const target of tablesToCheck) {
          const block = this.readActionBlockRaw(target.table, target.blockId)
          if (!block) continue
          const i = block.id.indexOf(id)
          if (i < 0) continue
          const zmRows = [
            ...this.sql.exec(
              `SELECT zone_map FROM ${target.table} WHERE block_id = ?`,
              target.blockId
            ),
          ]
          const zm = zmRows[0]
            ? (JSON.parse(zmRows[0]['zone_map'] as string) as { minSeq?: number; maxSeq?: number })
            : {}
          block.id.splice(i, 1)
          block.verb.splice(i, 1)
          block.subject.splice(i, 1)
          block.object.splice(i, 1)
          block.status.splice(i, 1)
          block.createdAt.splice(i, 1)
          block.completedAt.splice(i, 1)
          block.data.splice(i, 1)
          if (block.id.length === 0) {
            this.sql.exec(`DELETE FROM ${target.table} WHERE block_id = ?`, target.blockId)
          } else {
            this.writeActionBlock(
              target.table,
              target.blockId,
              block,
              zm.minSeq ?? 0,
              zm.maxSeq ?? 0
            )
          }
          deleted = true
          break
        }
      })
      if (deleted) this.actionBlockById.delete(id)
      return deleted
    }

    if (this.actionGcMode !== 'table') {
      for (const table of this.actionTables()) {
        const result = this.sql.exec(`DELETE FROM ${table} WHERE id = ?`, id)
        if (result.rowsWritten > 0) return true
      }
      return false
    }

    const result = this.sql.exec('DELETE FROM actions WHERE id = ?', id)
    return result.rowsWritten > 0
  }

  // ==================== Graph Traversal ====================

  async related<T>(
    id: string,
    verb?: string,
    direction: Direction = 'out',
    options?: ListOptions
  ): Promise<Thing<T>[]> {
    const validDirection = validateDirection(direction)
    await this.ensureInitialized()

    if (
      this.usePackedThings ||
      this.useColumnarThings ||
      this.useColumnarActions ||
      this.actionGcMode !== 'table'
    ) {
      const seenIds = new Set<string>()
      const orderedIds: string[] = []
      const collect = (target?: string) => {
        if (target && !seenIds.has(target)) {
          seenIds.add(target)
          orderedIds.push(target)
        }
      }
      if (validDirection === 'out') {
        for (const a of this.iterAllActions({ subject: id, verb })) collect(a.object)
      } else if (validDirection === 'in') {
        for (const a of this.iterAllActions({ object: id, verb })) collect(a.subject)
      } else {
        for (const a of this.iterAllActions({ both: id, verb })) {
          if (a.subject === id) collect(a.object)
          if (a.object === id) collect(a.subject)
        }
      }

      const byId = this.usePackedThings
        ? this.readPackedThingsByIds<T>(orderedIds)
        : new Map<string, Thing<T>>(
            orderedIds
              .map((tid) => [tid, this.readThing<T>(tid)] as const)
              .filter((e): e is [string, Thing<T>] => e[1] !== null)
          )

      const where = options?.where ?? {}
      const fields = Object.getOwnPropertyNames(where).map((key): [string, unknown] => {
        validateWhereField(key)
        return [key, where[key]]
      })
      validateListOptions(options)
      const count = effectiveLimit(options?.limit)
      const start = options?.offset ?? 0
      const end = start + count
      let items: Thing<T>[] = []
      for (const tid of orderedIds) {
        const thing = byId.get(tid)
        if (!thing) continue
        if (fields.length > 0 && !fields.every((f) => hasValue(thing.data, f))) continue
        items.push(thing)
      }
      return (
        options?.orderBy ? sortByField(items, options.orderBy, options.order) : items
      ).slice(start, end)
    }

    const params: unknown[] = []
    const seqCol = this.actionSeqCol
    const ends = (end: string, other: string) => {
      params.push(id, ...(verb ? [verb] : []))
      return `SELECT ${end} AS id, ${seqCol} AS edge FROM actions WHERE ${other} = ?${
        verb ? ' AND verb = ?' : ''
      }`
    }
    const edges = [
      ...(validDirection === 'in' ? [] : [ends('object', 'subject')]),
      ...(validDirection === 'out' ? [] : [ends('subject', 'object')]),
    ].join(' UNION ALL ')

    // Each thing once, in the order of its first edge
    return this.readSelected(
      `SELECT things.* FROM (${edges}) AS edges JOIN things ON things.id = edges.id
       GROUP BY things.id ORDER BY MIN(edges.edge)`,
      params,
      thingFromRow<T>,
      options
    )
  }

  async edges<T>(
    id: string,
    verb?: string,
    direction: Direction = 'out',
    options?: ListOptions
  ): Promise<Action<T>[]> {
    const validDirection = validateDirection(direction)
    await this.ensureInitialized()

    if (this.useColumnarActions || this.actionGcMode !== 'table') {
      const iter =
        validDirection === 'out'
          ? this.iterAllActions({ subject: id, verb })
          : validDirection === 'in'
            ? this.iterAllActions({ object: id, verb })
            : this.iterAllActions({ both: id, verb })
      return this.filterActionsInMemory<T>(iter, options)
    }

    let sql: string
    const params: unknown[] = []

    if (validDirection === 'out') {
      sql = 'SELECT * FROM actions WHERE subject = ?'
      params.push(id)
    } else if (validDirection === 'in') {
      sql = 'SELECT * FROM actions WHERE object = ?'
      params.push(id)
    } else {
      sql = 'SELECT * FROM actions WHERE (subject = ? OR object = ?)'
      params.push(id, id)
    }

    if (verb) {
      sql += ' AND verb = ?'
      params.push(verb)
    }

    sql += ` ORDER BY ${this.actionSeqCol}`
    return this.readSelected(sql, params, actionFromRow<T>, options)
  }

  // ==================== Export ====================

  async exportPage(
    kind: 'things',
    after?: number,
    filter?: ExportFilter
  ): Promise<ExportPage<Thing<unknown>>>
  async exportPage(kind: 'actions', after?: number): Promise<ExportPage<Action<unknown>>>
  async exportPage(
    kind: 'things' | 'actions',
    after = 0,
    filter?: ExportFilter
  ): Promise<ExportPage<Thing<unknown> | Action<unknown>>> {
    await this.ensureInitialized()

    validateExportKind(kind, filter)
    if (kind === 'things' && (this.usePackedThings || this.useColumnarThings)) {
      const where = filter?.where ?? {}
      const fields = Object.getOwnPropertyNames(where).map((key): [string, unknown] => {
        validateWhereField(key)
        return [key, where[key]]
      })
      for (const [, value] of fields) {
        if (typeof value === 'number' ? !Number.isFinite(value) : !isStorable(value))
          return { items: [] }
      }
      const text = filter?.query?.toLowerCase()
      const matched: Array<{ seq: number; thing: Thing<unknown>; dataLen: number }> = []
      if (this.usePackedThings) {
        for (const { noun, entry } of this.iterPackedThings(filter?.noun)) {
          if (entry[1] <= after) continue
          const str = JSON.stringify(entry[4])
          if (text !== undefined && !str.toLowerCase().includes(text)) continue
          if (fields.length > 0 && !fields.every((f) => hasValue(entry[4], f))) continue
          matched.push({ seq: entry[1], thing: this.entryToThing(noun, entry), dataLen: str.length })
        }
      } else {
        for (const row of this.iterColumnarThings(filter?.noun)) {
          if (row.seq <= after) continue
          if (text !== undefined && !row.dataStr.toLowerCase().includes(text)) continue
          const data = JSON.parse(row.dataStr)
          if (fields.length > 0 && !fields.every((f) => hasValue(data, f))) continue
          matched.push({
            seq: row.seq,
            thing: {
              id: row.id,
              noun: row.noun,
              data,
              createdAt: new Date(row.createdAt),
              updatedAt: new Date(row.updatedAt),
            },
            dataLen: row.dataStr.length,
          })
        }
      }
      matched.sort((a, b) => a.seq - b.seq)
      const items: Thing<unknown>[] = []
      let size = 0
      for (const m of matched) {
        items.push(m.thing)
        size += m.dataLen
        if (items.length === MAX_LIMIT || size >= EXPORT_PAGE_SIZE) {
          return { items, next: m.seq }
        }
      }
      return { items }
    }

    if (kind === 'actions' && (this.useColumnarActions || this.actionGcMode !== 'table')) {
      const items: Action<unknown>[] = []
      let size = 0
      let seq = 0
      for (const a of this.iterAllActions()) {
        seq++
        if (seq <= after) continue
        items.push(a)
        size += a.data === undefined ? 0 : JSON.stringify(a.data).length
        if (items.length === MAX_LIMIT || size >= EXPORT_PAGE_SIZE) {
          return { items, next: seq }
        }
      }
      return { items }
    }

    const conditions = thingConditions(filter ?? {})
    if (!conditions) return { items: [] }
    const table = kind === 'things' ? 'things' : 'actions'
    const decode = kind === 'things' ? thingFromRow : actionFromRow
    const items: (Thing<unknown> | Action<unknown>)[] = []
    let size = 0
    const seqCol = table === 'things' ? this.thingSeqCol : this.actionSeqCol
    const rows =
      seqCol !== 'rowid'
        ? [...this.matchingRows(table, conditions, after, Infinity, false)].sort(
            (a, b) => Number(a['position'] ?? 0) - Number(b['position'] ?? 0)
          )
        : this.matchingRows(table, conditions, after, MAX_LIMIT)
    // A seq/rowid stays with its row, so deleting other rows does not move the next page
    for (const row of rows) {
      items.push(decode(row))
      size += (row['data'] as string | null)?.length ?? 0
      if (items.length === MAX_LIMIT || size >= EXPORT_PAGE_SIZE)
        return { items, next: row['position'] as number }
    }
    return { items }
  }

  // ==================== Batch Operations ====================

  async createMany<T>(noun: string, items: T[]): Promise<Thing<T>[]> {
    if (items.length > MAX_BATCH_SIZE) {
      throw new ValidationError(`Batch size ${items.length} exceeds maximum of ${MAX_BATCH_SIZE}`, [
        { field: 'items', message: `Batch size exceeds maximum of ${MAX_BATCH_SIZE}` },
      ])
    }

    if (items.length === 0) return []
    await this.ensureInitialized()

    const now = Date.now()
    const results: Thing<T>[] = []

    if (this.usePackedThings) {
      const prevSeq = this.nextThingSeq
      const entries: PackedThingEntry[] = []
      const ids: string[] = []
      for (const [index, item] of items.entries()) {
        const record = `item ${index}`
        const thingId = crypto.randomUUID()
        const encoded = this.encode(record, item)
        const seq = this.allocThingSeq()
        entries.push([thingId, seq, now, now, JSON.parse(encoded)])
        ids.push(thingId)
        results.push({ id: thingId, noun, data: item, createdAt: new Date(now), updatedAt: new Date(now) })
      }
      try {
        this.runTx(() => {
          this.writePackedUpserts(noun, entries)
        })
        for (const id of ids) this.thingNounById.set(id, noun)
      } catch (err) {
        this.nextThingSeq = prevSeq
        throw err
      }
      return results
    }

    if (this.useColumnarThings) {
      const prevSeq = this.nextThingSeq
      const prevBlock = this.nextThingBlockId
      const prepared: Array<{ id: string; seq: number; createdAt: number; updatedAt: number; encoded: string }> = []
      for (const [index, item] of items.entries()) {
        const record = `item ${index}`
        const thingId = crypto.randomUUID()
        const encoded = this.encode(record, item)
        const seq = this.allocThingSeq()
        prepared.push({ id: thingId, seq, createdAt: now, updatedAt: now, encoded })
        results.push({ id: thingId, noun, data: item, createdAt: new Date(now), updatedAt: new Date(now) })
      }
      try {
        let assigned: Array<{ id: string; blockId: number }> = []
        this.runTx(() => {
          assigned = this.appendColumnarThings(noun, prepared)
        })
        for (const a of assigned) {
          this.thingNounById.set(a.id, noun)
          this.thingBlockById.set(a.id, { noun, blockId: a.blockId })
        }
      } catch (err) {
        this.nextThingSeq = prevSeq
        this.nextThingBlockId = prevBlock
        throw err
      }
      return results
    }

    // All or nothing: a throw inside rolls the batch back
    const prevSeq = this.nextThingSeq
    const addedIds: string[] = []
    try {
      this.storage.transactionSync(() => {
        for (const [index, item] of items.entries()) {
          const record = `item ${index}`
          const thingId = crypto.randomUUID()
          const encoded = this.encode(record, item)
          if (this.legacyThingsTable) {
            this.store(
              record,
              `INSERT INTO things (id, noun, data, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?)`,
              thingId,
              noun,
              encoded,
              now,
              now
            )
          } else {
            const seq = this.allocThingSeq()
            this.store(
              record,
              `INSERT INTO things (id, noun, data, created_at, updated_at, seq)
               VALUES (?, ?, ?, ?, ?, ?)`,
              thingId,
              noun,
              encoded,
              now,
              now,
              seq
            )
            addedIds.push(thingId)
          }
          results.push({
            id: thingId,
            noun,
            data: item,
            createdAt: new Date(now),
            updatedAt: new Date(now),
          })
        }
      })
      for (const id of addedIds) this.thingNounById.set(id, noun)
    } catch (err) {
      this.nextThingSeq = prevSeq
      throw err
    }

    return results
  }

  async updateMany<T>(updates: Array<{ id: string; data: Partial<T> }>): Promise<Thing<T>[]> {
    if (updates.length > MAX_BATCH_SIZE) {
      throw new ValidationError(
        `Batch size ${updates.length} exceeds maximum of ${MAX_BATCH_SIZE}`,
        [{ field: 'items', message: `Batch size exceeds maximum of ${MAX_BATCH_SIZE}` }]
      )
    }

    if (updates.length === 0) return []
    await this.ensureInitialized()

    if (this.usePackedThings) {
      const results: Thing<T>[] = []
      this.runTx(() => {
        const uniqueIds = [...new Set(updates.map((u) => u.id))]
        const rawMap = this.readPackedEntriesByIds(uniqueIds)
        const existingMap = new Map<string, Thing<T>>()
        const seqById = new Map<string, number>()
        for (const [id, { noun, entry }] of rawMap) {
          existingMap.set(id, this.entryToThing<T>(noun, entry))
          seqById.set(id, entry[1])
        }
        const upsertsByNoun = new Map<string, Map<string, PackedThingEntry>>()
        for (const { id, data } of updates) {
          const existing = existingMap.get(id)
          if (!existing) throw new NotFoundError('Thing', id)
          const now = updateTime(existing)
          const updated = { ...existing.data, ...data } as T
          const encoded = this.encode(`thing "${id}"`, updated)
          const next: Thing<T> = { ...existing, data: updated, updatedAt: new Date(now) }
          existingMap.set(id, next)
          results.push(next)
          let byId = upsertsByNoun.get(existing.noun)
          if (!byId) {
            byId = new Map()
            upsertsByNoun.set(existing.noun, byId)
          }
          byId.set(id, [id, seqById.get(id)!, existing.createdAt.getTime(), now, JSON.parse(encoded)])
        }
        for (const [noun, byId] of upsertsByNoun) {
          this.writePackedUpserts(noun, [...byId.values()])
        }
      })
      return results
    }

    if (this.useColumnarThings) {
      const results: Thing<T>[] = []
      this.runTx(() => {
        const touched = new Map<string, { noun: string; blockId: number; block: ThingColumnarBlock; dirty: boolean }>()
        const existingMap = new Map<string, { noun: string; blockId: number; idx: number; thing: Thing<T> }>()
        for (const { id, data } of updates) {
          let rec = existingMap.get(id)
          if (!rec) {
            const found = this.readColumnarThing<T>(id)
            if (!found) throw new NotFoundError('Thing', id)
            const key = `${found.noun}\0${found.blockId}`
            let t = touched.get(key)
            if (!t) {
              t = {
                noun: found.noun,
                blockId: found.blockId,
                block: this.readThingBlock(found.noun, found.blockId),
                dirty: false,
              }
              touched.set(key, t)
            }
            const idx = t.block.id.indexOf(id)
            rec = { noun: found.noun, blockId: found.blockId, idx, thing: found.thing }
            existingMap.set(id, rec)
          }
          const now = updateTime(rec.thing)
          const updated = { ...rec.thing.data, ...data } as T
          const encoded = this.encode(`thing "${id}"`, updated)
          const next: Thing<T> = { ...rec.thing, data: updated, updatedAt: new Date(now) }
          rec.thing = next
          const t = touched.get(`${rec.noun}\0${rec.blockId}`)!
          t.block.data[rec.idx] = encoded
          t.block.updatedAt[rec.idx] = now
          t.dirty = true
          results.push(next)
        }
        for (const t of touched.values()) {
          if (t.dirty) this.writeThingBlock(t.noun, t.blockId, t.block)
        }
      })
      return results
    }

    const results: Thing<T>[] = []
    const SELECT_CHUNK = PARAM_CHUNK
    const UPDATE_CHUNK = 18 // 5 bind params per row (2 in data CASE, 2 in updated_at CASE, 1 in IN)

    // All or nothing: a throw inside rolls the batch back
    this.storage.transactionSync(() => {
      const uniqueIds = [...new Set(updates.map((u) => u.id))]
      const existingById = new Map<string, Thing<T>>()

      if (this.legacyThingsTable) {
        for (let i = 0; i < uniqueIds.length; i += SELECT_CHUNK) {
          const chunk = uniqueIds.slice(i, i + SELECT_CHUNK)
          const placeholders = chunk.map(() => '?').join(', ')
          for (const row of this.sql.exec(
            `SELECT * FROM things WHERE id IN (${placeholders})`,
            ...chunk
          )) {
            const thing = thingFromRow<T>(row)
            existingById.set(thing.id, thing)
          }
        }
      } else {
        const idsByNoun = new Map<string, string[]>()
        for (const id of uniqueIds) {
          const noun = this.resolveThingNoun(id)
          if (noun === undefined) continue
          let list = idsByNoun.get(noun)
          if (!list) {
            list = []
            idsByNoun.set(noun, list)
          }
          list.push(id)
        }
        for (const [noun, nIds] of idsByNoun) {
          for (let i = 0; i < nIds.length; i += SELECT_CHUNK - 1) {
            const chunk = nIds.slice(i, i + SELECT_CHUNK - 1)
            const placeholders = chunk.map(() => '?').join(', ')
            for (const row of this.sql.exec(
              `SELECT * FROM things WHERE noun = ? AND id IN (${placeholders})`,
              noun,
              ...chunk
            )) {
              const thing = thingFromRow<T>(row)
              existingById.set(thing.id, thing)
            }
          }
        }
      }

      const finalById = new Map<string, { noun: string; encoded: string; updatedAt: number }>()
      for (const { id, data } of updates) {
        const existing = existingById.get(id)
        if (!existing) throw new NotFoundError('Thing', id)
        const now = updateTime(existing)
        const updated = { ...existing.data, ...data } as T
        const encoded = this.encode(`thing "${id}"`, updated)
        const next: Thing<T> = {
          ...existing,
          data: updated,
          updatedAt: new Date(now),
        }
        existingById.set(id, next)
        finalById.set(id, { noun: existing.noun, encoded, updatedAt: now })
        results.push(next)
      }

      if (this.legacyThingsTable) {
        const entries = [...finalById.entries()]
        for (let i = 0; i < entries.length; i += UPDATE_CHUNK) {
          const chunk = entries.slice(i, i + UPDATE_CHUNK)
          if (chunk.length === 1) {
            const [id, { encoded, updatedAt }] = chunk[0]!
            this.store(
              `thing "${id}"`,
              `UPDATE things SET data = ?, updated_at = ? WHERE id = ?`,
              encoded,
              updatedAt,
              id
            )
            continue
          }
          const dataCases = chunk.map(() => 'WHEN ? THEN ?').join(' ')
          const updatedCases = chunk.map(() => 'WHEN ? THEN ?').join(' ')
          const inPlaceholders = chunk.map(() => '?').join(', ')
          const params: unknown[] = []
          for (const [id, { encoded }] of chunk) params.push(id, encoded)
          for (const [id, { updatedAt }] of chunk) params.push(id, updatedAt)
          for (const [id] of chunk) params.push(id)
          this.store(
            `batch update (${chunk.length} things)`,
            `UPDATE things SET data = CASE id ${dataCases} END, updated_at = CASE id ${updatedCases} END WHERE id IN (${inPlaceholders})`,
            ...params
          )
        }
      } else {
        const byNoun = new Map<string, Array<[string, { encoded: string; updatedAt: number }]>>()
        for (const [id, val] of finalById) {
          let list = byNoun.get(val.noun)
          if (!list) {
            list = []
            byNoun.set(val.noun, list)
          }
          list.push([id, { encoded: val.encoded, updatedAt: val.updatedAt }])
        }
        for (const [noun, entries] of byNoun) {
          for (let i = 0; i < entries.length; i += UPDATE_CHUNK) {
            const chunk = entries.slice(i, i + UPDATE_CHUNK)
            if (chunk.length === 1) {
              const [id, { encoded, updatedAt }] = chunk[0]!
              this.store(
                `thing "${id}"`,
                `UPDATE things SET data = ?, updated_at = ? WHERE noun = ? AND id = ?`,
                encoded,
                updatedAt,
                noun,
                id
              )
              continue
            }
            const dataCases = chunk.map(() => 'WHEN ? THEN ?').join(' ')
            const updatedCases = chunk.map(() => 'WHEN ? THEN ?').join(' ')
            const inPlaceholders = chunk.map(() => '?').join(', ')
            const params: unknown[] = []
            for (const [id, { encoded }] of chunk) params.push(id, encoded)
            for (const [id, { updatedAt }] of chunk) params.push(id, updatedAt)
            params.push(noun)
            for (const [id] of chunk) params.push(id)
            this.store(
              `batch update (${chunk.length} things)`,
              `UPDATE things SET data = CASE id ${dataCases} END, updated_at = CASE id ${updatedCases} END WHERE noun = ? AND id IN (${inPlaceholders})`,
              ...params
            )
          }
        }
      }
    })

    return results
  }

  async deleteMany(ids: string[]): Promise<boolean[]> {
    if (ids.length > MAX_BATCH_SIZE) {
      throw new ValidationError(`Batch size ${ids.length} exceeds maximum of ${MAX_BATCH_SIZE}`, [
        { field: 'ids', message: `Batch size exceeds maximum of ${MAX_BATCH_SIZE}` },
      ])
    }

    if (ids.length === 0) return []
    await this.ensureInitialized()

    if (this.usePackedThings) {
      const results: boolean[] = []
      const deletedIds: string[] = []
      this.runTx(() => {
        const uniqueIds = [...new Set(ids)]
        const existingMap = this.readPackedThingsByIds(uniqueIds)
        const deletesByNoun = new Map<string, string[]>()
        const seen = new Set<string>()
        for (const id of ids) {
          const existing = existingMap.get(id)
          if (existing && !seen.has(id)) {
            seen.add(id)
            this.creationTimes.deleted(id, existing.createdAt)
            let list = deletesByNoun.get(existing.noun)
            if (!list) {
              list = []
              deletesByNoun.set(existing.noun, list)
            }
            list.push(id)
            deletedIds.push(id)
            results.push(true)
          } else {
            results.push(false)
          }
        }
        for (const [noun, list] of deletesByNoun) {
          this.writePackedUpserts(noun, [], list)
        }
      })
      for (const id of deletedIds) this.thingNounById.delete(id)
      return results
    }

    if (this.useColumnarThings) {
      const results: boolean[] = []
      const deletedIds: string[] = []
      this.runTx(() => {
        const seen = new Set<string>()
        const touched = new Map<string, { noun: string; blockId: number; block: ThingColumnarBlock }>()
        for (const id of ids) {
          if (seen.has(id)) {
            results.push(false)
            continue
          }
          const found = this.readColumnarThing(id)
          if (!found) {
            results.push(false)
            continue
          }
          seen.add(id)
          this.creationTimes.deleted(id, found.thing.createdAt)
          const key = `${found.noun}\0${found.blockId}`
          let t = touched.get(key)
          if (!t) {
            t = {
              noun: found.noun,
              blockId: found.blockId,
              block: this.readThingBlock(found.noun, found.blockId),
            }
            touched.set(key, t)
          }
          const idx = t.block.id.indexOf(id)
          if (idx >= 0) {
            t.block.id.splice(idx, 1)
            t.block.seq.splice(idx, 1)
            t.block.createdAt.splice(idx, 1)
            t.block.updatedAt.splice(idx, 1)
            t.block.data.splice(idx, 1)
          }
          deletedIds.push(id)
          results.push(true)
        }
        for (const t of touched.values()) {
          if (t.block.id.length === 0) {
            this.sql.exec(
              'DELETE FROM _thing_blocks WHERE noun = ? AND block_id = ?',
              t.noun,
              t.blockId
            )
            this.thingBlockDirCache.set(
              t.noun,
              this.getThingBlockDir(t.noun).filter((b) => b !== t.blockId)
            )
          } else {
            this.writeThingBlock(t.noun, t.blockId, t.block)
          }
        }
      })
      for (const id of deletedIds) {
        this.thingNounById.delete(id)
        this.thingBlockById.delete(id)
      }
      return results
    }

    const results: boolean[] = []
    const CHUNK = PARAM_CHUNK
    const deletedIds: string[] = []

    // All or nothing: a throw inside rolls the batch back
    this.storage.transactionSync(() => {
      const uniqueIds = [...new Set(ids)]
      const existingMeta = new Map<string, { noun: string; createdAt: number }>()
      if (this.legacyThingsTable) {
        for (let i = 0; i < uniqueIds.length; i += CHUNK) {
          const chunk = uniqueIds.slice(i, i + CHUNK)
          const placeholders = chunk.map(() => '?').join(', ')
          for (const row of this.sql.exec(
            `SELECT id, noun, created_at FROM things WHERE id IN (${placeholders})`,
            ...chunk
          )) {
            existingMeta.set(row['id'] as string, {
              noun: row['noun'] as string,
              createdAt: row['created_at'] as number,
            })
          }
        }
      } else {
        const idsByNoun = new Map<string, string[]>()
        for (const id of uniqueIds) {
          const noun = this.resolveThingNoun(id)
          if (noun === undefined) continue
          let list = idsByNoun.get(noun)
          if (!list) {
            list = []
            idsByNoun.set(noun, list)
          }
          list.push(id)
        }
        for (const [noun, nIds] of idsByNoun) {
          for (let i = 0; i < nIds.length; i += CHUNK - 1) {
            const chunk = nIds.slice(i, i + CHUNK - 1)
            const placeholders = chunk.map(() => '?').join(', ')
            for (const row of this.sql.exec(
              `SELECT id, noun, created_at FROM things WHERE noun = ? AND id IN (${placeholders})`,
              noun,
              ...chunk
            )) {
              existingMeta.set(row['id'] as string, {
                noun: row['noun'] as string,
                createdAt: row['created_at'] as number,
              })
            }
          }
        }
      }

      const toDeleteByNoun = new Map<string, string[]>()
      const toDeleteLegacy: string[] = []
      const seen = new Set<string>()
      for (const id of ids) {
        const meta = existingMeta.get(id)
        if (meta !== undefined && !seen.has(id)) {
          seen.add(id)
          this.creationTimes.deleted(id, new Date(meta.createdAt))
          if (this.legacyThingsTable) {
            toDeleteLegacy.push(id)
          } else {
            let list = toDeleteByNoun.get(meta.noun)
            if (!list) {
              list = []
              toDeleteByNoun.set(meta.noun, list)
            }
            list.push(id)
          }
          deletedIds.push(id)
          results.push(true)
        } else {
          results.push(false)
        }
      }

      if (this.legacyThingsTable) {
        for (let i = 0; i < toDeleteLegacy.length; i += CHUNK) {
          const chunk = toDeleteLegacy.slice(i, i + CHUNK)
          const placeholders = chunk.map(() => '?').join(', ')
          this.sql.exec(`DELETE FROM things WHERE id IN (${placeholders})`, ...chunk)
        }
      } else {
        for (const [noun, nIds] of toDeleteByNoun) {
          for (let i = 0; i < nIds.length; i += CHUNK - 1) {
            const chunk = nIds.slice(i, i + CHUNK - 1)
            const placeholders = chunk.map(() => '?').join(', ')
            this.sql.exec(
              `DELETE FROM things WHERE noun = ? AND id IN (${placeholders})`,
              noun,
              ...chunk
            )
          }
        }
      }
    })

    for (const id of deletedIds) this.thingNounById.delete(id)
    return results
  }

  async performMany<T>(
    actions: Array<{ verb: string; subject?: string; object?: string; data?: T }>
  ): Promise<Action<T>[]> {
    if (actions.length > MAX_BATCH_SIZE) {
      throw new ValidationError(
        `Batch size ${actions.length} exceeds maximum of ${MAX_BATCH_SIZE}`,
        [{ field: 'actions', message: `Batch size exceeds maximum of ${MAX_BATCH_SIZE}` }]
      )
    }

    if (actions.length === 0) return []
    await this.ensureInitialized()

    const now = Date.now()
    const results: Action<T>[] = []
    const entries: Array<{
      id: string
      verb: string
      subject?: string | undefined
      object?: string | undefined
      data?: T | undefined
      encodedData: string | null
      now: number
    }> = []

    // All or nothing: a throw inside rolls the batch back
    this.storage.transactionSync(() => {
      for (const [index, action] of actions.entries()) {
        const record = `action ${index}`
        const id = crypto.randomUUID()
        const encodedData = action.data === undefined ? null : this.encode(record, action.data)
        entries.push({
          id,
          verb: action.verb,
          subject: action.subject,
          object: action.object,
          data: action.data,
          encodedData,
          now,
        })
        results.push({
          id,
          verb: action.verb,
          subject: action.subject,
          object: action.object,
          data: action.data,
          status: ActionStatus.COMPLETED,
          createdAt: new Date(now),
          completedAt: new Date(now),
        })
      }
      this.appendActionsInternal(entries)
    })

    return results
  }

  async close(): Promise<void> {
    // No-op for Durable Objects (SQLite persists automatically)
  }
}

/**
 * Forward a request to the granted namespace's Durable Object.
 *
 * Access is checked on every call. The caller may repeat its namespace in the `ns`
 * parameter, as NSClient does, but any other value is refused.
 */
export async function fetchNamespace(
  request: Request,
  env: Pick<Env, 'NS'>,
  grant: NamespaceGrant
): Promise<Response> {
  let namespace: string
  try {
    namespace = await bindNamespace(grant)()
    for (const requested of new URL(request.url).searchParams.getAll('ns'))
      checkNamespace(namespace, requested)
  } catch (error) {
    const { body, status } = errorToResponse(error)
    return Response.json(body, { status })
  }
  return env.NS.get(env.NS.idFromName(namespace)).fetch(request)
}

/**
 * Serves the single namespace in the NS_NAMESPACE variable. It does not authenticate
 * callers, so expose it only to trusted ones. A host with several tenants authenticates
 * each caller and passes that caller's grant to {@link fetchNamespace}.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return fetchNamespace(request, env, { namespace: env.NS_NAMESPACE as string })
  },
}
