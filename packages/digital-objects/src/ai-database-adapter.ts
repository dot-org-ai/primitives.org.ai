/**
 * ai-database Adapter
 *
 * Wraps a DigitalObjectsProvider to provide the ai-database DBProvider interface.
 * This enables ai-database to use digital-objects as its storage backend.
 */

import { ConflictError } from './errors.js'
import type { DigitalObjectsProvider, Thing, ListOptions as DOListOptions } from './types.js'

// These types match ai-database's DBProvider interface
export interface ListOptions {
  limit?: number
  offset?: number
  where?: Record<string, unknown>
  orderBy?: string
  order?: 'asc' | 'desc'
}

export interface SearchOptions extends ListOptions {
  fields?: string[]
}

export interface SemanticSearchOptions extends SearchOptions {
  embedding?: number[]
  minScore?: number
}

export interface HybridSearchOptions extends SearchOptions {
  semanticWeight?: number
  ftsWeight?: number
  minScore?: number
}

/**
 * ai-database DBProvider interface (simplified)
 */
export interface DBProvider {
  // Entity operations
  get(type: string, id: string): Promise<Record<string, unknown> | null>
  list(type: string, options?: ListOptions): Promise<Record<string, unknown>[]>
  search(type: string, query: string, options?: SearchOptions): Promise<Record<string, unknown>[]>
  create(
    type: string,
    id: string | undefined,
    data: Record<string, unknown>
  ): Promise<Record<string, unknown>>
  update(type: string, id: string, data: Record<string, unknown>): Promise<Record<string, unknown>>
  delete(type: string, id: string): Promise<boolean>
  /** Remove an entity only if it is still the one that create() returned as `created` */
  undoCreate?(type: string, id: string, created: Record<string, unknown>): Promise<void>

  // Relation operations
  related(type: string, id: string, relation: string): Promise<Record<string, unknown>[]>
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
  hasRelation?(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string
  ): Promise<boolean>
}

/**
 * Convert Thing to entity format (with $id, $type)
 */
function thingToEntity<T>(
  thing: Thing<T>
): Record<string, unknown> & { $id: string; $type: string } {
  return {
    $id: thing.id,
    $type: thing.noun,
    ...thing.data,
  } as Record<string, unknown> & { $id: string; $type: string }
}

/**
 * Extract data from entity (remove $id, $type)
 */
function entityToData(entity: Record<string, unknown>): Record<string, unknown> {
  const { $id: _id, $type: _type, ...data } = entity
  return data
}

/**
 * Everything from the offset to the limit. Without a limit, a DBProvider returns all records,
 * but a DigitalObjectsProvider returns 100, and never more than 1,000 in one call.
 */
async function everyPage<Item extends { id: string }>(
  read: (page: { limit: number; offset: number }) => Promise<Item[]>,
  { limit = Infinity, offset = 0 }: { limit?: number; offset?: number } = {}
): Promise<Item[]> {
  const all: Item[] = []
  let first: string | undefined
  for (;;) {
    const size = Math.min(500, limit - all.length)
    const page = await read({ limit: size, offset: offset + all.length })
    if (first !== undefined && page[0]?.id === first)
      throw new Error('The provider ignores the offset. Update the NS Worker, if it is an NS.')
    first = page[0]?.id
    for (const item of page) all.push(item)
    if (page.length < size || all.length >= limit) return all
  }
}

function exists(type: string, id: string): Error {
  return new ConflictError(`create ${type}/${id}: Entity already exists`)
}

/**
 * Create a DBProvider adapter from a DigitalObjectsProvider
 */
export function createDBProviderAdapter(provider: DigitalObjectsProvider): DBProvider {
  const creating = new Set<string>()
  // Entities do not carry their creation time, so remember it for undoCreate()
  const createdAt = new WeakMap<object, number>()

  async function insert(type: string, data: Record<string, unknown>, id?: string) {
    const thing = await provider.create(type, entityToData(data), id)
    const entity = thingToEntity(thing)
    createdAt.set(entity, new Date(thing.createdAt).getTime())
    return entity
  }

  return {
    async get(type: string, id: string): Promise<Record<string, unknown> | null> {
      const thing = await provider.get(id)
      if (!thing || thing.noun !== type) return null
      return thingToEntity(thing)
    },

    async list(type: string, options?: ListOptions): Promise<Record<string, unknown>[]> {
      const things = await everyPage(
        (page) => provider.list(type, { ...options, ...page } as DOListOptions),
        options
      )
      return things.map(thingToEntity)
    },

    async search(
      type: string,
      query: string,
      options?: SearchOptions
    ): Promise<Record<string, unknown>[]> {
      const where = { ...options?.where }
      const things = await everyPage(
        (page) => provider.search(query, { ...options, ...page, where, noun: type }),
        options
      )
      // Not every provider knows the noun option
      return things.filter((t) => t.noun === type).map(thingToEntity)
    },

    async create(
      type: string,
      id: string | undefined,
      data: Record<string, unknown>
    ): Promise<Record<string, unknown>> {
      // Ensure noun is defined
      const existingNoun = await provider.getNoun(type)
      if (!existingNoun) {
        await provider.defineNoun({ name: type })
      }

      if (id === undefined) return insert(type, data)

      // Do not rely on every provider to reject a duplicate
      if (creating.has(id)) throw exists(type, id)
      creating.add(id)
      try {
        if (await provider.get(id)) throw exists(type, id)
        return await insert(type, data, id)
      } finally {
        creating.delete(id)
      }
    },

    async update(
      _type: string,
      id: string,
      data: Record<string, unknown>
    ): Promise<Record<string, unknown>> {
      const thing = await provider.update(id, entityToData(data))
      return thingToEntity(thing)
    },

    async delete(_type: string, id: string): Promise<boolean> {
      return provider.delete(id)
    },

    async undoCreate(type, id, created): Promise<void> {
      const thing = await provider.get(id)
      if (thing?.noun !== type) return
      if (new Date(thing.createdAt).getTime() === createdAt.get(created)) await provider.delete(id)
    },

    async related(type: string, id: string, relation: string): Promise<Record<string, unknown>[]> {
      // ai-database expects related entities of a specific type via a relation
      // digital-objects uses verb as the relation type
      const things = await everyPage((page) => provider.related(id, relation, 'both', page))
      // Filter by expected type
      return things.filter((t) => t.noun === type).map(thingToEntity)
    },

    async relate(
      _fromType: string,
      fromId: string,
      relation: string,
      _toType: string,
      toId: string,
      metadata?: { matchMode?: 'exact' | 'fuzzy'; similarity?: number; matchedType?: string }
    ): Promise<void> {
      // Ensure verb is defined
      const existingVerb = await provider.getVerb(relation)
      if (!existingVerb) {
        await provider.defineVerb({ name: relation })
      }

      await provider.perform(relation, fromId, toId, metadata)
    },

    async hasRelation(_fromType, fromId, relation, _toType, toId): Promise<boolean> {
      const actions = await provider.listActions({ verb: relation, subject: fromId, object: toId })
      return actions.length > 0
    },

    async unrelate(
      _fromType: string,
      fromId: string,
      relation: string,
      _toType: string,
      toId: string
    ): Promise<void> {
      // Find the action(s) matching this relation and delete them
      const actions = await everyPage((page) =>
        provider.listActions({ verb: relation, subject: fromId, object: toId, ...page })
      )

      // Delete all matching actions (for GDPR compliance)
      for (const action of actions) {
        await provider.deleteAction(action.id)
      }
    },
  }
}
