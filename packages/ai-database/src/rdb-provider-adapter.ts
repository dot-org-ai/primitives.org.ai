/**
 * RDB Provider Adapter
 *
 * Adapts RDB's DBProvider interface to ai-database's DBProvider interface.
 *
 * The key interface mismatch addressed:
 * - ai-database search(): (type: string, query: string, options?: SearchOptions) => Promise<Record[]>
 * - RDB search(): (type: string, filter: Filter, options?: SearchOptions) => Promise<Entity[]>
 *
 * This adapter:
 * 1. Matches search text itself. RDB compiles its `$regex` filter to the REGEXP operator, which
 *    SQLite has no function for
 * 2. Reads page by page, because RDB returns at most 100 rows unless asked for more
 * 3. Normalizes RDB entities (id/type) to ai-database format ($id/$type)
 *
 * @example
 * ```ts
 * import { RDB } from '@dotdo/rdb'
 * import { RDBProviderAdapter } from 'ai-database'
 * import { DB, setProvider } from 'ai-database'
 *
 * // Create RDB instance (Cloudflare D1/DO SQLite)
 * const rdb = new RDB(sqlStorage)
 *
 * // Wrap with adapter for ai-database compatibility
 * const adapter = new RDBProviderAdapter(rdb)
 * setProvider(adapter)
 *
 * // Now use ai-database's schema-first API
 * const { db } = DB({
 *   User: { name: 'string', email: 'string' },
 *   Post: { title: 'string', author: '->User' }
 * })
 *
 * // search() works with string queries (the adapter matches the text)
 * const results = await db.Post.search('TypeScript')
 * ```
 *
 * @packageDocumentation
 */

import type { DBProvider } from './schema/provider.js'
import type { ListOptions, SearchOptions } from './schema/types.js'
import { mergeEntity } from './merge-entity.js'
import { rejectPrototypeKeys, validateOrder, validatePaging } from './validation.js'

/**
 * RDB Entity interface (from @dotdo/rdb)
 *
 * This is a simplified version of the interface for adapter use.
 * The actual RDB Entity uses id/type at the top level.
 */
interface RDBEntity {
  id: string
  type: string
  [key: string]: unknown
}

/**
 * RDB DBProvider interface (from @dotdo/rdb)
 *
 * Simplified interface for adapter compatibility.
 */
interface RDBProvider {
  get(type: string, id: string): Promise<RDBEntity | null>
  list(
    type: string,
    options?: { limit?: number; offset?: number; orderBy?: string; order?: 'asc' | 'desc' }
  ): Promise<RDBEntity[]>
  create(type: string, data: Record<string, unknown>, id?: string): Promise<RDBEntity>
  update(type: string, id: string, data: Record<string, unknown>): Promise<RDBEntity>
  delete(type: string, id: string): Promise<void>
  relate(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string,
    metadata?: Record<string, unknown>
  ): Promise<void>
  unrelate(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string
  ): Promise<void>
  related(
    type: string,
    id: string,
    relation: string,
    options?: { direction?: 'outgoing' | 'incoming' | 'both'; limit?: number; offset?: number }
  ): Promise<RDBEntity[]>
}

/**
 * Normalizes an RDB entity to ai-database format
 *
 * RDB uses: { id: 'xxx', type: 'User', name: 'John', _created_at: '...', _updated_at: '...' }
 * ai-database uses: { $id: 'xxx', $type: 'User', name: 'John', createdAt: '...', updatedAt: '...' }
 */
function normalizeEntity(entity: RDBEntity): Record<string, unknown> {
  const { id, type, _created_at: createdAt, _updated_at: updatedAt, ...rest } = entity
  return { ...rest, $id: id, $type: type, createdAt, updatedAt }
}

type Entity = Record<string, unknown>

const PAGE_SIZE = 1000

/** RDB binds one SQL parameter per related entity, and Durable Objects allow 100 per statement */
const RELATED_PAGE_SIZE = 100

/** Set by the provider, so not part of the text that search() matches by default */
const METADATA_FIELDS = new Set(['$id', '$type', 'createdAt', 'updatedAt'])

function matchesWhere(entity: Entity, where: Entity = {}): boolean {
  return Object.entries(where).every(([field, value]) => entity[field] === value)
}

function containsText(entity: Entity, text: string, fields?: string[]): boolean {
  const searched = fields?.length
    ? fields.filter((field) => Object.hasOwn(entity, field))
    : Object.keys(entity).filter((field) => !METADATA_FIELDS.has(field))
  return searched.some((field) => {
    const value = entity[field]
    const content = typeof value === 'string' ? value : JSON.stringify(value) ?? ''
    return content.toLowerCase().includes(text)
  })
}

function sortBy(entities: Entity[], field: string, order: ListOptions['order']): Entity[] {
  const direction = order === 'desc' ? -1 : 1
  return entities.sort((a, b) => {
    const left = a[field] as string | number | null | undefined
    const right = b[field] as string | number | null | undefined
    if (left === right) return 0
    if (left == null) return direction
    if (right == null) return -direction
    return left < right ? -direction : left > right ? direction : 0
  })
}

function paginate(entities: Entity[], { offset = 0, limit }: ListOptions = {}): Entity[] {
  return entities.slice(offset, limit === undefined ? undefined : offset + limit)
}

/**
 * RDB Provider Adapter
 *
 * Wraps an RDB DBProvider to make it compatible with ai-database's DBProvider interface.
 *
 * Filtering, searching and sorting happen here, over every row of the type. Only a list() without
 * `where` and `orderBy` reads just the rows it returns.
 */
export class RDBProviderAdapter implements DBProvider {
  private rdb: RDBProvider

  /**
   * Create a new RDBProviderAdapter
   *
   * @param rdb - An RDB DBProvider instance (from RDB class or D1Provider/DOProvider)
   */
  constructor(rdb: RDBProvider) {
    this.rdb = rdb
  }

  /**
   * Get an entity by type and ID
   */
  async get(type: string, id: string): Promise<Record<string, unknown> | null> {
    const entity = await this.rdb.get(type, id)
    return entity ? normalizeEntity(entity) : null
  }

  /** Read every entity of a type. Ordering by id keeps the pages from overlapping. */
  private async all(type: string): Promise<Entity[]> {
    const entities = new Map<string, Entity>()
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const page = await this.rdb.list(type, {
        limit: PAGE_SIZE,
        offset,
        orderBy: 'id',
        order: 'asc',
      })
      for (const entity of page) entities.set(entity.id, normalizeEntity(entity))
      if (page.length < PAGE_SIZE) return [...entities.values()]
    }
  }

  /**
   * List entities of a type, ordered by id unless `orderBy` is given
   */
  async list(type: string, options: ListOptions = {}): Promise<Record<string, unknown>[]> {
    validatePaging(options)
    validateOrder(options.order)
    const { where, orderBy, order, limit = Infinity, offset = 0 } = options
    if (!where && !orderBy && limit !== Infinity) {
      const page = await this.rdb.list(type, { limit, offset, orderBy: 'id', order: 'asc' })
      return page.map(normalizeEntity)
    }

    const entities = (await this.all(type)).filter((entity) => matchesWhere(entity, where))
    if (orderBy) sortBy(entities, orderBy, order)
    return paginate(entities, options)
  }

  /**
   * Find entities whose text contains `query`, ignoring case
   *
   * Looks at every field, or only at `options.fields`.
   */
  async search(
    type: string,
    query: string,
    options: SearchOptions = {}
  ): Promise<Record<string, unknown>[]> {
    validatePaging(options)
    validateOrder(options.order)
    const text = query.toLowerCase()
    const { where, orderBy, order, fields } = options
    const entities = (await this.all(type)).filter(
      (entity) => matchesWhere(entity, where) && containsText(entity, text, fields)
    )
    if (orderBy) sortBy(entities, orderBy, order)
    return paginate(entities, options)
  }

  /**
   * Create a new entity
   */
  async create(
    type: string,
    id: string | undefined,
    data: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    rejectPrototypeKeys(data)
    const entity = await this.rdb.create(type, data, id)
    return normalizeEntity(entity)
  }

  /**
   * Update an existing entity
   */
  async update(
    type: string,
    id: string,
    data: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    rejectPrototypeKeys(data)
    const entity = await this.rdb.update(type, id, data)
    // RDB stores JSON, which has no undefined, but returns the fields it was given
    return mergeEntity(normalizeEntity(entity), {})
  }

  /**
   * Delete an entity
   *
   * @returns true if deleted, false if entity didn't exist
   */
  async delete(type: string, id: string): Promise<boolean> {
    if (!(await this.rdb.get(type, id))) return false
    await this.rdb.delete(type, id)
    return true
  }

  /**
   * Get related entities
   */
  async related(type: string, id: string, relation: string): Promise<Record<string, unknown>[]> {
    const entities = new Map<string, Entity>()
    for (let offset = 0; ; offset += RELATED_PAGE_SIZE) {
      const page = await this.rdb.related(type, id, relation, {
        direction: 'outgoing',
        limit: RELATED_PAGE_SIZE,
        offset,
      })
      // A short page can be a full one whose targets were partly deleted, so only an empty one ends
      if (page.length === 0) return [...entities.values()]
      for (const entity of page) entities.set(entity.id, normalizeEntity(entity))
    }
  }

  /**
   * Create a relationship between entities
   */
  async relate(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string,
    metadata?: { matchMode?: 'exact' | 'fuzzy'; similarity?: number; matchedType?: string }
  ): Promise<void> {
    rejectPrototypeKeys(metadata, 'metadata')
    await this.rdb.relate(fromType, fromId, relation, toType, toId, metadata)
  }

  /**
   * Remove a relationship between entities
   */
  async unrelate(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string
  ): Promise<void> {
    await this.rdb.unrelate(fromType, fromId, relation, toType, toId)
  }
}

/**
 * Create an RDBProviderAdapter from an RDB instance
 *
 * @param rdb - An RDB DBProvider instance
 * @returns Adapted provider compatible with ai-database
 *
 * @example
 * ```ts
 * import { RDB } from '@dotdo/rdb'
 * import { createRDBAdapter, setProvider } from 'ai-database'
 *
 * const rdb = new RDB(sqlStorage)
 * const adapter = createRDBAdapter(rdb)
 * setProvider(adapter)
 * ```
 */
export function createRDBAdapter(rdb: RDBProvider): DBProvider {
  return new RDBProviderAdapter(rdb)
}
