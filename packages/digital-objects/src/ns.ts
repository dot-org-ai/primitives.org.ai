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

/**
 * NS - Namespace Durable Object
 */
export class NS implements DigitalObjectsProvider {
  private storage: DurableObjectStorage
  private sql: SqlStorage
  private initialized = false
  private creationTimes = new CreationTimes()

  // Caches for noun and verb definitions to reduce database lookups
  private nounCache = new Map<string, Noun>()
  private verbCache = new Map<string, Verb>()

  constructor(ctx: DurableObjectState, _env: Env) {
    this.storage = ctx.storage
    this.sql = ctx.storage.sql
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) return

    // Create tables
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS nouns (
        name TEXT PRIMARY KEY,
        singular TEXT NOT NULL,
        plural TEXT NOT NULL,
        slug TEXT NOT NULL,
        description TEXT,
        schema TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS verbs (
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
      );

      CREATE TABLE IF NOT EXISTS things (
        id TEXT PRIMARY KEY,
        noun TEXT NOT NULL,
        data TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_things_noun ON things(noun);

      CREATE TABLE IF NOT EXISTS actions (
        id TEXT PRIMARY KEY,
        verb TEXT NOT NULL,
        subject TEXT,
        object TEXT,
        data TEXT,
        status TEXT NOT NULL DEFAULT 'completed',
        created_at INTEGER NOT NULL,
        completed_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_actions_verb ON actions(verb);
      CREATE INDEX IF NOT EXISTS idx_actions_subject_verb ON actions(subject, verb);
      CREATE INDEX IF NOT EXISTS idx_actions_object_verb ON actions(object, verb);
      CREATE INDEX IF NOT EXISTS idx_actions_status ON actions(status);
    `)

    // Earlier versions made the table without these. They name the columns that they write, so they
    // can still use it. Null means that the verb was stored by one of them.
    const columns = new Set(
      [...this.sql.exec("SELECT name FROM pragma_table_info('verbs')")].map(({ name }) => name)
    )
    for (const column of ['frame TEXT', 'source TEXT', 'canonical INTEGER'])
      if (!columns.has(column.split(' ')[0]!))
        this.sql.exec(`ALTER TABLE verbs ADD COLUMN ${column}`)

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
    this.store(
      record,
      `INSERT INTO things (id, noun, data, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      thingId,
      noun,
      this.encode(record, data),
      now,
      now
    )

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
    const rows = [...this.sql.exec('SELECT * FROM things WHERE id = ?', id)]
    if (rows.length === 0) return null

    const row = rows[0] as Record<string, unknown>
    return {
      id: row['id'] as string,
      noun: row['noun'] as string,
      data: JSON.parse(row['data'] as string) as T,
      createdAt: new Date(row['created_at'] as number),
      updatedAt: new Date(row['updated_at'] as number),
    }
  }

  async list<T>(noun: string, options?: ListOptions): Promise<Thing<T>[]> {
    await this.ensureInitialized()
    return this.select<T>({ noun, where: options?.where }, options)
  }

  /** The things that meet a filter, in order, from the offset to the limit */
  private select<T>(filter: ExportFilter, options?: ListOptions): Thing<T>[] {
    const conditions = thingConditions(filter)
    validateListOptions(options)
    if (!conditions) return []
    const orderBy = options?.orderBy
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
      sql += ` ORDER BY readable, CASE WHEN ${READABLE} THEN json_extract(data, '$.${orderBy}') END ${nulls}, rowid`
    } else {
      sql += ' ORDER BY rowid'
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
      let skip = start
      for (const row of this.matchingRows('things', conditions, 0, end))
        if (skip-- <= 0) things.push(thingFromRow<T>(row))
      return things
    }
    for (const row of this.matchingRows('things', conditions)) {
      things.push(thingFromRow<T>(row))
      // Keep no more in memory than the answer can need
      if (things.length >= 2 * end) things = sortByField(things, orderBy, order).slice(0, end)
    }
    return sortByField(things, orderBy, order).slice(start, end)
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
    count = Infinity
  ): Iterable<Record<string, unknown>> {
    let read: number
    let wanted: number
    do {
      // SQL has to know how many to give, because a cursor always looks for one more. It
      // continues after the last row when some of them did not match.
      read = 0
      wanted = count
      for (const row of this.sql.exec(
        `SELECT rowid AS position, * FROM ${table} WHERE rowid > ? AND ${sql} ORDER BY rowid LIMIT ?`,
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
    const conditions = thingConditions({ noun, where: where as Record<string, unknown> })
    if (!conditions) return []
    const things: Thing<T>[] = []
    let size = 0
    for (const row of this.sql.exec(
      `SELECT * FROM things WHERE ${conditions.sql} ORDER BY rowid`,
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
    this.store(
      record,
      `UPDATE things SET data = ?, updated_at = ? WHERE id = ?`,
      this.encode(record, updated),
      now,
      id
    )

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

    // One statement, so a failure leaves the old thing
    const existing = this.readThing(id)
    if (existing) this.creationTimes.deleted(id, existing.createdAt)
    const now = this.creationTimes.next(id)
    const record = `thing "${id}"`
    this.store(
      record,
      `INSERT INTO things (id, noun, data, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET noun = excluded.noun, data = excluded.data,
         created_at = excluded.created_at, updated_at = excluded.updated_at`,
      id,
      noun,
      this.encode(record, data),
      now,
      now
    )

    return { id, noun, data, createdAt: new Date(now), updatedAt: new Date(now) }
  }

  async delete(id: string): Promise<boolean> {
    await this.ensureInitialized()

    return this.removeThing(id)
  }

  /** Synchronous, so that a transaction can call it. */
  private removeThing(id: string): boolean {
    const thing = this.readThing(id)
    if (!thing) return false
    this.creationTimes.deleted(id, thing.createdAt)
    return this.sql.exec('DELETE FROM things WHERE id = ?', id).rowsWritten > 0
  }

  async search<T>(query: string, options?: ThingSearchOptions): Promise<Thing<T>[]> {
    await this.ensureInitialized()

    return this.select<T>({ query, noun: options?.noun, where: options?.where }, options)
  }

  // ==================== Actions ====================

  async perform<T>(verb: string, subject?: string, object?: string, data?: T): Promise<Action<T>> {
    await this.ensureInitialized()

    const id = crypto.randomUUID()
    const now = Date.now()

    const record = `action "${verb}"`
    this.store(
      record,
      `INSERT INTO actions (id, verb, subject, object, data, status, created_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      verb,
      subject ?? null,
      object ?? null,
      data === undefined ? null : this.encode(record, data),
      ActionStatus.COMPLETED,
      now,
      now
    )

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

    const rows = [...this.sql.exec('SELECT * FROM actions WHERE id = ?', id)]
    return rows[0] ? actionFromRow<T>(rows[0]) : null
  }

  async listActions<T>(options?: ActionOptions): Promise<Action<T>[]> {
    await this.ensureInitialized()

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

    if (options?.status) {
      const statuses = [...new Set([options.status].flat().flatMap(storedActionStatuses))]
      sql += ` AND status IN (${statuses.map(() => '?').join(', ')})`
      params.push(...statuses)
    }

    // Match the memory provider's insertion order, including timestamp ties.
    sql += ' ORDER BY rowid'
    return this.readSelected(sql, params, actionFromRow<T>, options)
  }

  async deleteAction(id: string): Promise<boolean> {
    await this.ensureInitialized()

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

    const params: unknown[] = []
    const ends = (end: string, other: string) => {
      params.push(id, ...(verb ? [verb] : []))
      return `SELECT ${end} AS id, rowid AS edge FROM actions WHERE ${other} = ?${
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

    sql += ' ORDER BY rowid'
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
    const conditions = thingConditions(filter ?? {})
    if (!conditions) return { items: [] }
    const table = kind === 'things' ? 'things' : 'actions'
    const decode = kind === 'things' ? thingFromRow : actionFromRow
    const items: (Thing<unknown> | Action<unknown>)[] = []
    let size = 0
    // A rowid stays with its row, so deleting other rows does not move the next page
    for (const row of this.matchingRows(table, conditions, after, MAX_LIMIT)) {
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

    await this.ensureInitialized()

    const now = Date.now()
    const results: Thing<T>[] = []

    // All or nothing: a throw inside rolls the batch back
    this.storage.transactionSync(() => {
      for (const [index, item] of items.entries()) {
        const record = `item ${index}`
        const thingId = crypto.randomUUID()
        this.store(
          record,
          `INSERT INTO things (id, noun, data, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
          thingId,
          noun,
          this.encode(record, item),
          now,
          now
        )
        results.push({
          id: thingId,
          noun,
          data: item,
          createdAt: new Date(now),
          updatedAt: new Date(now),
        })
      }
    })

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

    const results: Thing<T>[] = []
    const SELECT_CHUNK = 90
    const UPDATE_CHUNK = 18 // 5 bind params per row (2 in data CASE, 2 in updated_at CASE, 1 in IN)

    // All or nothing: a throw inside rolls the batch back
    this.storage.transactionSync(() => {
      const uniqueIds = [...new Set(updates.map((u) => u.id))]
      const existingById = new Map<string, Thing<T>>()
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

      const finalById = new Map<string, { encoded: string; updatedAt: number }>()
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
        finalById.set(id, { encoded, updatedAt: now })
        results.push(next)
      }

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

    const results: boolean[] = []
    const CHUNK = 90

    // All or nothing: a throw inside rolls the batch back
    this.storage.transactionSync(() => {
      const uniqueIds = [...new Set(ids)]
      const existingCreatedAt = new Map<string, number>()
      for (let i = 0; i < uniqueIds.length; i += CHUNK) {
        const chunk = uniqueIds.slice(i, i + CHUNK)
        const placeholders = chunk.map(() => '?').join(', ')
        for (const row of this.sql.exec(
          `SELECT id, created_at FROM things WHERE id IN (${placeholders})`,
          ...chunk
        )) {
          existingCreatedAt.set(row['id'] as string, row['created_at'] as number)
        }
      }

      const toDelete: string[] = []
      const seen = new Set<string>()
      for (const id of ids) {
        const createdAt = existingCreatedAt.get(id)
        if (createdAt !== undefined && !seen.has(id)) {
          seen.add(id)
          this.creationTimes.deleted(id, new Date(createdAt))
          toDelete.push(id)
          results.push(true)
        } else {
          results.push(false)
        }
      }

      for (let i = 0; i < toDelete.length; i += CHUNK) {
        const chunk = toDelete.slice(i, i + CHUNK)
        const placeholders = chunk.map(() => '?').join(', ')
        this.sql.exec(`DELETE FROM things WHERE id IN (${placeholders})`, ...chunk)
      }
    })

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

    await this.ensureInitialized()

    const now = Date.now()
    const results: Action<T>[] = []

    // All or nothing: a throw inside rolls the batch back
    this.storage.transactionSync(() => {
      for (const [index, action] of actions.entries()) {
        const record = `action ${index}`
        const id = crypto.randomUUID()
        this.store(
          record,
          `INSERT INTO actions (id, verb, subject, object, data, status, created_at, completed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          action.verb,
          action.subject ?? null,
          action.object ?? null,
          action.data === undefined ? null : this.encode(record, action.data),
          ActionStatus.COMPLETED,
          now,
          now
        )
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
