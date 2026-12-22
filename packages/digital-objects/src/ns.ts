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
  Noun,
  NounDefinition,
  Verb,
  VerbDefinition,
  Thing,
  Action,
  ActionStatusType,
  ListOptions,
  ActionOptions,
  ValidationOptions,
  Direction,
} from './types.js'
import {
  DEFAULT_LIMIT,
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
import { bindNamespace, checkNamespace, type NamespaceGrant } from './scope.js'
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

/**
 * Calculate effective limit with safety bounds
 */
function effectiveLimit(requestedLimit?: number): number {
  return Math.min(requestedLimit ?? DEFAULT_LIMIT, MAX_LIMIT)
}

/** SQL for `where`, to add to a query on things. Undefined if no stored value can match. */
function whereConditions(
  where: Record<string, unknown> | undefined
): { sql: string; params: unknown[] } | undefined {
  let sql = ''
  const params: unknown[] = []
  // Use Object.getOwnPropertyNames to also catch __proto__ which is not enumerable with Object.entries
  for (const key of Object.getOwnPropertyNames(where ?? {})) {
    // Validate field name to prevent JSON path traversal and prototype pollution
    validateWhereField(key)
    const value = where![key]
    const type = `json_type(data, '$.${key}')`
    // SQLite extracts true/false as 1/0 and both null and missing fields as NULL.
    if (value === undefined) {
      sql += ` AND ${type} IS NULL`
    } else if (value === null || typeof value === 'boolean') {
      sql += ` AND ${type} = ?`
      params.push(String(value))
    } else if (typeof value === 'string' || Number.isFinite(value)) {
      sql +=
        typeof value === 'string' ? ` AND ${type} = 'text'` : ` AND ${type} IN ('integer', 'real')`
      sql += ` AND json_extract(data, '$.${key}') = ?`
      params.push(value)
    } else {
      return undefined
    }
  }
  return { sql, params }
}

/** The `where` of a request for things */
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

// Whitelist of allowed orderBy fields for SQL injection prevention
const ALLOWED_ORDER_FIELDS = [
  'createdAt',
  'updatedAt',
  'id',
  'noun',
  'verb',
  'status',
  'name',
  'title',
]

/**
 * Validates an orderBy field name to prevent SQL injection.
 * Allows whitelisted fields or simple alphanumeric field names.
 */
function validateOrderByField(field: string): boolean {
  // Allow whitelisted fields
  if (ALLOWED_ORDER_FIELDS.includes(field)) return true
  // Only allow simple alphanumeric field names (letters, numbers, underscores)
  // Must start with a letter or underscore
  return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(field)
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

/**
 * Escapes LIKE pattern special characters (%, _, \) in a search query.
 * This prevents SQL LIKE wildcards from being interpreted as pattern characters.
 *
 * - % matches zero or more characters in LIKE
 * - _ matches exactly one character in LIKE
 * - \ is the escape character itself
 *
 * Example: "100%" becomes "100\%" to match literal "100%"
 */
function escapeLikePattern(query: string): string {
  return query.replace(/[%_\\]/g, '\\$&')
}

// Environment bindings
export interface Env {
  NS: DurableObjectNamespace
  /** The namespace that the default handler serves. It refuses requests when this is absent. */
  NS_NAMESPACE?: string
  STORAGE?: R2Bucket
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
        created_at INTEGER NOT NULL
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
      CREATE INDEX IF NOT EXISTS idx_actions_subject ON actions(subject);
      CREATE INDEX IF NOT EXISTS idx_actions_object ON actions(object);
      CREATE INDEX IF NOT EXISTS idx_actions_status ON actions(status);
    `)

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
        return Response.json(noun)
      }

      if (path.startsWith('/nouns/') && method === 'GET') {
        const name = decodeURIComponent(path.slice('/nouns/'.length))
        const noun = await this.getNoun(name)
        return noun ? Response.json(noun) : new Response('Not found', { status: 404 })
      }

      if (path === '/nouns' && method === 'GET') {
        const nouns = await this.listNouns()
        return Response.json(nouns)
      }

      if (path === '/verbs' && method === 'POST') {
        const rawBody = await request.json()
        const body = VerbDefinitionSchema.parse(rawBody)
        const verb = await this.defineVerb(body)
        return Response.json(verb)
      }

      if (path.startsWith('/verbs/') && method === 'GET') {
        const name = decodeURIComponent(path.slice('/verbs/'.length))
        const verb = await this.getVerb(name)
        return verb ? Response.json(verb) : new Response('Not found', { status: 404 })
      }

      if (path === '/verbs' && method === 'GET') {
        const verbs = await this.listVerbs()
        return Response.json(verbs)
      }

      if (path === '/things' && method === 'POST') {
        const rawBody = await request.json()
        const { noun, data, id } = CreateThingSchema.parse(rawBody)
        const thing = await this.create(noun, data, id)
        return Response.json(thing)
      }

      if (path.startsWith('/things/') && method === 'GET') {
        const id = decodeURIComponent(path.slice('/things/'.length))
        const thing = await this.get(id)
        return thing ? Response.json(thing) : new Response('Not found', { status: 404 })
      }

      if (path.startsWith('/things/') && method === 'PATCH') {
        const id = decodeURIComponent(path.slice('/things/'.length))
        const rawBody = await request.json()
        const { data } = UpdateThingSchema.parse(rawBody)
        const thing = await this.update(id, data)
        return Response.json(thing)
      }

      if (path.startsWith('/things/') && method === 'PUT') {
        const id = decodeURIComponent(path.slice('/things/'.length))
        const rawBody = (await request.json()) as object
        const { noun, data } = PutThingSchema.parse({ ...rawBody, id })
        const thing = await this.put(noun, data, id)
        return Response.json(thing)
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
        const options: ListOptions = {}
        const limit = url.searchParams.get('limit')
        const offset = url.searchParams.get('offset')
        const orderBy = url.searchParams.get('orderBy')
        const order = url.searchParams.get('order')
        if (limit) options.limit = parseInt(limit, 10)
        if (offset) options.offset = parseInt(offset, 10)
        if (orderBy) options.orderBy = orderBy
        if (order === 'asc' || order === 'desc') options.order = order
        options.where = whereFromUrl(url)
        const things = await this.list(noun, options)
        return Response.json(things)
      }

      if (path === '/search' && method === 'GET') {
        const query = url.searchParams.get('q') ?? ''
        const options: ListOptions = { where: whereFromUrl(url) }
        const limit = url.searchParams.get('limit')
        if (limit) options.limit = parseInt(limit, 10)
        const things = await this.search(query, options)
        return Response.json(things)
      }

      if (path === '/actions' && method === 'POST') {
        const rawBody = await request.json()
        const { verb, subject, object, data } = PerformActionSchema.parse(rawBody)
        const action = await this.perform(verb, subject, object, data)
        return Response.json(action)
      }

      if (path.startsWith('/actions/') && method === 'GET') {
        const id = decodeURIComponent(path.slice('/actions/'.length))
        const action = await this.getAction(id)
        return action ? Response.json(action) : new Response('Not found', { status: 404 })
      }

      if (path.startsWith('/actions/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/actions/'.length))
        const deleted = await this.deleteAction(id)
        return Response.json({ deleted })
      }

      if (path === '/actions' && method === 'GET') {
        const options: ActionOptions = {}
        const verb = url.searchParams.get('verb')
        const subject = url.searchParams.get('subject')
        const object = url.searchParams.get('object')
        const limit = url.searchParams.get('limit')
        const offset = url.searchParams.get('offset')
        const status = url.searchParams.get('status')
        if (verb) options.verb = verb
        if (subject) options.subject = subject
        if (object) options.object = object
        if (limit) options.limit = parseInt(limit, 10)
        if (offset) options.offset = parseInt(offset, 10)
        if (status) options.status = actionStatusParam(status)
        const actions = await this.listActions(options)
        return Response.json(actions)
      }

      if (path.startsWith('/edges/') && method === 'GET') {
        const id = decodeURIComponent(path.slice('/edges/'.length))
        const verb = url.searchParams.get('verb') ?? undefined
        const directionParam = url.searchParams.get('direction') ?? 'out'
        const direction = validateDirection(directionParam)
        const limit = url.searchParams.get('limit')
        const options: ListOptions = limit ? { limit: parseInt(limit, 10) } : {}
        const edges = await this.edges(id, verb, direction, options)
        return Response.json(edges)
      }

      if (path.startsWith('/related/') && method === 'GET') {
        const id = decodeURIComponent(path.slice('/related/'.length))
        const verb = url.searchParams.get('verb') ?? undefined
        const directionParam = url.searchParams.get('direction') ?? 'out'
        const direction = validateDirection(directionParam)
        const limit = url.searchParams.get('limit')
        const options: ListOptions = limit ? { limit: parseInt(limit, 10) } : {}
        const things = await this.related(id, verb, direction, options)
        return Response.json(things)
      }

      // Batch operations
      if (path === '/batch/things' && method === 'POST') {
        const rawBody = await request.json()
        const { noun, items } = BatchCreateThingsSchema.parse(rawBody)
        const things = await this.createMany(noun, items)
        return Response.json(things)
      }

      if (path === '/batch/things' && method === 'PATCH') {
        const rawBody = await request.json()
        const { updates } = BatchUpdateThingsSchema.parse(rawBody)
        const things = await this.updateMany(updates)
        return Response.json(things)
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
        return Response.json(results)
      }

      if (path.startsWith('/export/') && method === 'GET') {
        const kind = path.slice('/export/'.length)
        const after = Number(url.searchParams.get('after') ?? 0)
        if ((kind !== 'things' && kind !== 'actions') || !Number.isSafeInteger(after) || after < 0)
          throw new ValidationError('Export things or actions, after a position that NS returned', [
            { field: 'after', message: 'Invalid kind or position' },
          ])
        return Response.json(await this.exportPage(kind as 'things', after))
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

    this.sql.exec(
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
      description: row['description'] as string | undefined,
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
        description: r['description'] as string | undefined,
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

    // SVO co-design (aip-akqb): frame/source/canonical are part of the
    // Verb type shape, but the SQLite verbs table does not yet persist
    // them — values are returned and cached in-memory only. A future
    // migration will add `frame TEXT`, `source TEXT`, `canonical INTEGER`
    // columns. Until canonical Verb registries (verbs.org.ai,
    // process.org.ai, tasks.org.ai) publish, the registry is empty and
    // user-defined verbs default to source='domain', canonical=false.
    this.sql.exec(
      `INSERT OR REPLACE INTO verbs
       (name, action, act, activity, event, reverse_by, reverse_at, reverse_in, inverse, description, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      def.name,
      def.action ?? derived.action,
      def.act ?? derived.act,
      def.activity ?? derived.activity,
      def.event ?? derived.event,
      def.reverseBy ?? derived.reverseBy,
      derived.reverseAt,
      def.reverseIn ?? derived.reverseIn,
      def.inverse ?? null,
      def.description ?? null,
      now
    )

    const verb: Verb = {
      name: def.name,
      action: def.action ?? derived.action,
      act: def.act ?? derived.act,
      activity: def.activity ?? derived.activity,
      event: def.event ?? derived.event,
      reverseBy: def.reverseBy ?? derived.reverseBy,
      reverseAt: derived.reverseAt,
      reverseIn: def.reverseIn ?? derived.reverseIn,
      inverse: def.inverse,
      description: def.description,
      frame: def.frame,
      source: def.source ?? 'domain',
      canonical: def.canonical ?? false,
      createdAt: new Date(now),
    }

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

    const row = rows[0] as Record<string, unknown>
    const verb: Verb = {
      name: row['name'] as string,
      action: row['action'] as string,
      act: row['act'] as string,
      activity: row['activity'] as string,
      event: row['event'] as string,
      reverseBy: row['reverse_by'] as string | undefined,
      reverseAt: row['reverse_at'] as string | undefined,
      reverseIn: row['reverse_in'] as string | undefined,
      inverse: row['inverse'] as string | undefined,
      description: row['description'] as string | undefined,
      createdAt: new Date(row['created_at'] as number),
    }

    // Populate cache
    this.verbCache.set(name, verb)

    return verb
  }

  async listVerbs(): Promise<Verb[]> {
    await this.ensureInitialized()

    const rows = [...this.sql.exec('SELECT * FROM verbs')]
    return rows.map((row) => {
      const r = row as Record<string, unknown>
      return {
        name: r['name'] as string,
        action: r['action'] as string,
        act: r['act'] as string,
        activity: r['activity'] as string,
        event: r['event'] as string,
        reverseBy: r['reverse_by'] as string | undefined,
        reverseAt: r['reverse_at'] as string | undefined,
        reverseIn: r['reverse_in'] as string | undefined,
        inverse: r['inverse'] as string | undefined,
        description: r['description'] as string | undefined,
        createdAt: new Date(r['created_at'] as number),
      }
    })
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

    this.sql.exec(
      `INSERT INTO things (id, noun, data, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      thingId,
      noun,
      JSON.stringify(data),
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

  /**
   * Batch fetch multiple things by IDs in one query
   * More efficient than N individual get() calls (fixes N+1 query pattern)
   */
  private async getMany<T>(ids: string[]): Promise<Thing<T>[]> {
    if (ids.length === 0) return []

    await this.ensureInitialized()

    // One JSON parameter, because Durable Objects accept at most 100 parameters in a query
    const rows = [
      ...this.sql.exec(
        'SELECT * FROM things WHERE id IN (SELECT value FROM json_each(?))',
        JSON.stringify(ids)
      ),
    ]

    return rows.map((row) => {
      const r = row as Record<string, unknown>
      return {
        id: r['id'] as string,
        noun: r['noun'] as string,
        data: JSON.parse(r['data'] as string) as T,
        createdAt: new Date(r['created_at'] as number),
        updatedAt: new Date(r['updated_at'] as number),
      }
    })
  }

  async list<T>(noun: string, options?: ListOptions): Promise<Thing<T>[]> {
    await this.ensureInitialized()

    let sql = 'SELECT * FROM things WHERE noun = ?'
    const params: unknown[] = [noun]

    const where = whereConditions(options?.where)
    if (!where) return []
    sql += where.sql
    params.push(...where.params)

    if (options?.orderBy) {
      // Validate orderBy field to prevent SQL injection
      if (!validateOrderByField(options.orderBy)) {
        throw new Error(`Invalid orderBy field: ${options.orderBy}`)
      }
      sql += ` ORDER BY json_extract(data, '$.${options.orderBy}')`
      sql += options.order === 'desc' ? ' DESC' : ' ASC'
      sql += ', rowid'
    } else {
      sql += ' ORDER BY rowid'
    }

    // Apply limit with safety bounds
    const limit = effectiveLimit(options?.limit)
    sql += ` LIMIT ?`
    params.push(limit)

    if (options?.offset) {
      sql += ` OFFSET ?`
      params.push(options.offset)
    }

    const rows = [...this.sql.exec(sql, ...params)]
    const results = rows.map((row) => {
      const r = row as Record<string, unknown>
      return {
        id: r['id'] as string,
        noun: r['noun'] as string,
        data: JSON.parse(r['data'] as string) as T,
        createdAt: new Date(r['created_at'] as number),
        updatedAt: new Date(r['updated_at'] as number),
      }
    })

    return results
  }

  async find<T>(noun: string, where: Partial<T>): Promise<Thing<T>[]> {
    return this.list<T>(noun, { where: where as Record<string, unknown> })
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

    this.sql.exec(
      `UPDATE things SET data = ?, updated_at = ? WHERE id = ?`,
      JSON.stringify(updated),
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
    this.sql.exec(
      `INSERT INTO things (id, noun, data, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET noun = excluded.noun, data = excluded.data,
         created_at = excluded.created_at, updated_at = excluded.updated_at`,
      id,
      noun,
      JSON.stringify(data),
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

  async search<T>(query: string, options?: ListOptions): Promise<Thing<T>[]> {
    await this.ensureInitialized()

    // Escape LIKE wildcards (%, _, \) so they match literally
    const q = `%${escapeLikePattern(query.toLowerCase())}%`
    let sql = `SELECT * FROM things WHERE LOWER(data) LIKE ? ESCAPE '\\'`
    const params: unknown[] = [q]

    const where = whereConditions(options?.where)
    if (!where) return []
    sql += where.sql
    params.push(...where.params)

    // Apply limit with safety bounds
    const limit = effectiveLimit(options?.limit)
    sql += ` LIMIT ?`
    params.push(limit)

    const rows = [...this.sql.exec(sql, ...params)]
    return rows.map((row) => {
      const r = row as Record<string, unknown>
      return {
        id: r['id'] as string,
        noun: r['noun'] as string,
        data: JSON.parse(r['data'] as string) as T,
        createdAt: new Date(r['created_at'] as number),
        updatedAt: new Date(r['updated_at'] as number),
      }
    })
  }

  // ==================== Actions ====================

  async perform<T>(verb: string, subject?: string, object?: string, data?: T): Promise<Action<T>> {
    await this.ensureInitialized()

    const id = crypto.randomUUID()
    const now = Date.now()

    this.sql.exec(
      `INSERT INTO actions (id, verb, subject, object, data, status, created_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      verb,
      subject ?? null,
      object ?? null,
      data === undefined ? null : JSON.stringify(data),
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
      const statuses = [options.status].flat().flatMap(storedActionStatuses)
      sql += ` AND status IN (${statuses.map(() => '?').join(', ')})`
      params.push(...statuses)
    }

    // Match the memory provider's insertion order, including timestamp ties.
    sql += ' ORDER BY rowid LIMIT ? OFFSET ?'
    params.push(effectiveLimit(options?.limit), options?.offset ?? 0)

    const rows = [...this.sql.exec(sql, ...params)]
    return rows.map(actionFromRow<T>)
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
    // Several edges can lead to one thing or to a deleted one, so a small limit still reads the default
    const edgesList = await this.edges(id, verb, validDirection, {
      limit: Math.max(options?.limit ?? DEFAULT_LIMIT, DEFAULT_LIMIT),
    })
    const relatedIds = new Set<string>()

    for (const edge of edgesList) {
      if (direction === 'out' || direction === 'both') {
        if (edge.subject === id && edge.object) {
          relatedIds.add(edge.object)
        }
      }
      if (direction === 'in' || direction === 'both') {
        if (edge.object === id && edge.subject) {
          relatedIds.add(edge.subject)
        }
      }
    }

    // Use batch query instead of N individual get() calls (fixes N+1 pattern)
    let results = await this.getMany<T>([...relatedIds])

    // Apply limit with safety bounds
    const limit = effectiveLimit(options?.limit)
    results = results.slice(0, limit)

    return results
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

    // Apply limit with safety bounds
    const limit = effectiveLimit(options?.limit)
    sql += ' LIMIT ?'
    params.push(limit)

    const rows = [...this.sql.exec(sql, ...params)]
    return rows.map(actionFromRow<T>)
  }

  // ==================== Export ====================

  async exportPage(kind: 'things', after?: number): Promise<ExportPage<Thing<unknown>>>
  async exportPage(kind: 'actions', after?: number): Promise<ExportPage<Action<unknown>>>
  async exportPage(
    kind: 'things' | 'actions',
    after = 0
  ): Promise<ExportPage<Thing<unknown> | Action<unknown>>> {
    await this.ensureInitialized()

    const table = kind === 'things' ? 'things' : 'actions'
    const decode = kind === 'things' ? thingFromRow : actionFromRow
    const items: (Thing<unknown> | Action<unknown>)[] = []
    let size = 0
    // A rowid stays with its row, so deleting other rows does not move the next page
    for (const row of this.sql.exec(
      `SELECT rowid AS position, * FROM ${table} WHERE rowid > ? ORDER BY rowid LIMIT ?`,
      after,
      MAX_LIMIT
    )) {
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
      for (const item of items) {
        const thingId = crypto.randomUUID()
        this.sql.exec(
          `INSERT INTO things (id, noun, data, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
          thingId,
          noun,
          JSON.stringify(item),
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

    await this.ensureInitialized()

    const results: Thing<T>[] = []

    // All or nothing: a throw inside rolls the batch back
    this.storage.transactionSync(() => {
      for (const { id, data } of updates) {
        const existing = this.readThing<T>(id)
        if (!existing) throw new NotFoundError('Thing', id)
        const now = updateTime(existing)

        const updated = { ...existing.data, ...data } as T
        this.sql.exec(
          `UPDATE things SET data = ?, updated_at = ? WHERE id = ?`,
          JSON.stringify(updated),
          now,
          id
        )
        results.push({
          ...existing,
          data: updated,
          updatedAt: new Date(now),
        })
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

    await this.ensureInitialized()

    const results: boolean[] = []

    // All or nothing: a throw inside rolls the batch back
    this.storage.transactionSync(() => {
      for (const id of ids) {
        results.push(this.removeThing(id))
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
      for (const action of actions) {
        const id = crypto.randomUUID()
        this.sql.exec(
          `INSERT INTO actions (id, verb, subject, object, data, status, created_at, completed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          action.verb,
          action.subject ?? null,
          action.object ?? null,
          action.data === undefined ? null : JSON.stringify(action.data),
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
