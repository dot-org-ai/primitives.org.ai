/**
 * Entity Operations Factory
 *
 * Contains the createEntityOperations<T>() function that creates typed CRUD operations
 * for database entities. This includes get, list, find, create, update, upsert, delete,
 * search, forEach, draft, and resolve operations.
 *
 * @packageDocumentation
 */

import { sha256 } from '../content-hash.js'
import type { ParsedEntity, ParsedSchema } from '../types.js'

import type {
  DraftOptions,
  ResolveOptions,
  ListOptions,
  SearchOptions,
  SemanticSearchOptions,
  HybridSearchOptions,
  ReferenceSpec,
  Draft,
  Resolved,
} from './types.js'

import type { DBProvider, SemanticSearchResult, HybridSearchResult } from './provider.js'
import {
  providerFor,
  hasSemanticSearch,
  hasHybridSearch,
  hasTransactionSupport,
} from './provider.js'
import { MAX_ID_LENGTH, validateListOptions, validateSearchOptions } from '../validation.js'
import { hydrateEntity, isPromptField } from './resolve.js'
import {
  generateAIFields,
  generateContextAwareValue,
  generateNaturalLanguageContent,
  getAIGenerationConfig,
  dropDraftText,
  markPlaceholders,
} from './cascade.js'
import { readHint } from './exact-match.js'
import { generateId, recordWrites } from './recorded-writes.js'
import { relationsOfGivenIds } from './union-types.js'
import { existing, rememberReads } from './follow-ids.js'
import { withReferenceIds } from './reference-ids.js'
import { updateEntity, upsertEntity } from './upsert.js'
import {
  resolveBackwardFuzzy,
  resolveReferenceList,
  resolveReferenceSpec,
  getFuzzyThreshold,
} from './semantic.js'
import {
  isNotFoundError,
  isEntityExistsError,
  wrapDatabaseError,
  DatabaseError,
  CapabilityNotSupportedError,
  ValidationError,
} from '../errors.js'
import { sortByField } from '../sort-order.js'

// =============================================================================
// Helper Functions
// =============================================================================

// Keep $matchedType and $matchedTypes, which identify union members on later reads.
const METADATA_SUFFIXES = ['$score', '$fallbackUsed', '$searchedTypes']

/**
 * Check if a key is a metadata field that should be excluded from entity data
 */
function isMetadataField(key: string): boolean {
  if (key.startsWith('$')) return true
  return METADATA_SUFFIXES.some((suffix) => key.endsWith(suffix))
}

/**
 * Remove metadata fields from entity data
 */
function cleanEntityData(data: Record<string, unknown>): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(data)) {
    if (!isMetadataField(key)) {
      cleaned[key] = value
    }
  }
  return cleaned
}

/**
 * Apply where filters to a list of records
 */
function applyWhereFilter<T extends Record<string, unknown>>(
  records: T[],
  where: Record<string, unknown>
): T[] {
  return records.filter((record) =>
    Object.entries(where).every(([key, value]) => record[key] === value)
  )
}

/** Sort and page records as a provider in memory does */
function applyListOptions(
  records: Array<Record<string, unknown>>,
  { orderBy, order, offset = 0, limit = Infinity }: ListOptions = {}
): Array<Record<string, unknown>> {
  validateListOptions({ limit, offset, orderBy, order })
  const sorted = orderBy ? sortByField(records, orderBy, order) : records
  return sorted.slice(offset, offset + limit)
}

/** Records with the text in one of the fields, with the options applied. `$all` means `defaults`. */
function searchRecords(
  records: Array<Record<string, unknown>>,
  query: string,
  defaults: string[],
  options: SearchOptions | undefined,
  describe: (record: Record<string, unknown>) => Record<string, unknown>
): Array<Record<string, unknown>> {
  validateSearchOptions(options)
  if (options?.minScore) {
    const message = 'Invalid minScore: a search of Noun, Verb and Edge gives no scores'
    throw new ValidationError(message, 'Input', 'minScore', options.minScore)
  }
  const fields = options?.fields?.flatMap((name) => (name === '$all' ? defaults : name)) ?? defaults
  const text = query.toLowerCase()
  const matches = applyWhereFilter(records, options?.where ?? {})
    .map(describe)
    .filter((record) =>
      fields.some((name) =>
        String(record[name] ?? '')
          .toLowerCase()
          .includes(text)
      )
    )
  return applyListOptions(matches, options)
}

/** The answer of `onError` if the read fails */
async function withFallback(
  options: ListOptions | undefined,
  read: () => Promise<Array<Record<string, unknown>>>
): Promise<Array<Record<string, unknown>>> {
  try {
    return await read()
  } catch (error) {
    if (!options?.onError) throw error
    const fallback = options.onError(error instanceof Error ? error : new Error(String(error)))
    return (fallback ?? []) as Record<string, unknown>[]
  }
}

// =============================================================================
// Entity Operations Configuration Type
// =============================================================================

/**
 * Configuration for creating entity operations
 */
export interface EntityOperationsConfig {
  /** The type name for the entity */
  typeName: string
  /** The parsed entity definition */
  entity: ParsedEntity
  /** The full parsed schema */
  schema: ParsedSchema
}

// =============================================================================
// Entity Operations Interface
// =============================================================================

/**
 * Operations available on each entity type
 */
export interface EntityOperations<T> {
  get(id: string): Promise<T | null>
  list(options?: ListOptions): Promise<T[]>
  find(where: Partial<T>): Promise<T[]>
  search(query: string, options?: SearchOptions): Promise<T[]>
  create(data: Omit<T, '$id' | '$type'>): Promise<T>
  create(id: string, data: Omit<T, '$id' | '$type'>): Promise<T>
  update(id: string, data: Partial<Omit<T, '$id' | '$type'>>): Promise<T>
  upsert(id: string, data: Omit<T, '$id' | '$type'>): Promise<T>
  delete(id: string): Promise<boolean>
  forEach(callback: (entity: T) => void | Promise<void>): Promise<void>
  forEach(options: ListOptions, callback: (entity: T) => void | Promise<void>): Promise<void>
  semanticSearch?(
    query: string,
    options?: SemanticSearchOptions
  ): Promise<Array<T & { $score: number }>>
  hybridSearch?(
    query: string,
    options?: HybridSearchOptions
  ): Promise<
    Array<T & { $rrfScore: number; $ftsRank: number; $semanticRank: number; $score: number }>
  >
  draft?(data: Partial<Omit<T, '$id' | '$type'>>, options?: DraftOptions): Promise<Draft<T>>
  resolve?(draft: Draft<T>, options?: ResolveOptions): Promise<Resolved<T>>
}

// =============================================================================
// Entity Operations Factory
// =============================================================================

/** Operations that work directly against the bound provider. Creation, drafting
 * and resolution depend on the calling factory's generation policy. */
export function storedEntityOperations<T>(
  typeName: string,
  entity: ParsedEntity,
  resolveProvider: () => Promise<DBProvider>,
  hydrate: (row: Record<string, unknown>) => Record<string, unknown>,
  options: { startSingle?: boolean } = {}
): Required<Omit<EntityOperations<T>, 'create' | 'draft' | 'resolve'>> {
  return {
    async get(id: string): Promise<T | null> {
      const provider = await resolveProvider()
      const result = await provider.get(typeName, id)
      if (!result) return null
      return hydrate(result) as T
    },

    async list(options?: ListOptions): Promise<T[]> {
      try {
        const provider = await resolveProvider()
        const results = await provider.list(typeName, options)
        return results.map((row) => hydrate(row) as T)
      } catch (error) {
        // Handle error with callback if provided
        if (options?.onError) {
          const wrappedError = error instanceof Error ? error : new Error(String(error))
          const fallback = options.onError(wrappedError)
          return (fallback ?? []) as T[]
        }
        // Suppress errors if requested
        if (options?.suppressErrors) {
          return []
        }
        throw error
      }
    },

    async find(where: Partial<T>): Promise<T[]> {
      const provider = await resolveProvider()
      const results = await provider.list(typeName, {
        where: where as Record<string, unknown>,
      })
      return results.map((row) => hydrate(row) as T)
    },

    async search(query: string, options?: SearchOptions): Promise<T[]> {
      const provider = await resolveProvider()
      const results = await provider.search(typeName, query, options)
      return results.map((row) => hydrate(row) as T)
    },

    async update(id: string, data: Partial<Omit<T, '$id' | '$type'>>): Promise<T> {
      try {
        const provider = await resolveProvider()
        const stored = withReferenceIds(entity, data as Record<string, unknown>)
        return hydrate(await updateEntity(provider, typeName, id, stored, entity, options)) as T
      } catch (error) {
        if (error instanceof DatabaseError) throw error
        throw wrapDatabaseError(error, 'update', typeName, id)
      }
    },

    async upsert(id: string, data: Omit<T, '$id' | '$type'>): Promise<T> {
      try {
        const provider = await resolveProvider()
        const stored = withReferenceIds(entity, data)
        return hydrate(await upsertEntity(provider, typeName, id, stored, entity, options)) as T
      } catch (error) {
        if (error instanceof DatabaseError) throw error
        throw wrapDatabaseError(error, 'upsert', typeName, id)
      }
    },

    async delete(id: string): Promise<boolean> {
      try {
        const provider = await resolveProvider()
        return await provider.delete(typeName, id)
      } catch (error) {
        if (error instanceof DatabaseError) throw error
        throw wrapDatabaseError(error, 'delete', typeName, id)
      }
    },

    async forEach(
      optionsOrCallback: ListOptions | ((entity: T) => void | Promise<void>),
      maybeCallback?: (entity: T) => void | Promise<void>
    ): Promise<void> {
      const options = typeof optionsOrCallback === 'function' ? undefined : optionsOrCallback
      const callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback!

      const items = await this.list(options)
      for (const item of items) {
        await callback(item)
      }
    },

    async semanticSearch(
      query: string,
      options?: SemanticSearchOptions
    ): Promise<Array<T & { $score: number }>> {
      const provider = await resolveProvider()
      if (!hasSemanticSearch(provider)) {
        throw new CapabilityNotSupportedError(
          'hasSemanticSearch',
          `Semantic search is not supported by the current provider. ` +
            `The provider does not implement the semanticSearch method required for vector similarity search.`,
          `Use the regular search() method instead, which performs basic text matching.`
        )
      }
      const results = await provider.semanticSearch(typeName, query, options)
      return results.map((row) => hydrate(row) as T & SemanticSearchResult)
    },

    async hybridSearch(
      query: string,
      options?: HybridSearchOptions
    ): Promise<
      Array<T & { $rrfScore: number; $ftsRank: number; $semanticRank: number; $score: number }>
    > {
      const provider = await resolveProvider()
      if (!hasHybridSearch(provider)) {
        throw new CapabilityNotSupportedError(
          'hasHybridSearch',
          `Hybrid search is not supported by the current provider. ` +
            `The provider does not implement the hybridSearch method required for combined FTS and vector search.`,
          `Use the regular search() method instead, which performs basic text matching.`
        )
      }
      const results = await provider.hybridSearch(typeName, query, options)
      return results.map((row) => hydrate(row) as T & HybridSearchResult)
    },
  }
}

export interface PendingRelation {
  fieldName: string
  targetType: string
  targetId: string
  similarity?: number
  matchedType?: string
  /** The caller gave the id, and nobody has looked if it has a record. Without one there is no relation. */
  isUnchecked?: boolean
}

type Edge = { from: string; name: string; to: string; fromId: string; toId: string }

const EDGE_KEYS = ['from', 'name', 'to', 'fromId', 'toId'] as const

export const isSameEdge = (stored: Record<string, unknown>, edge: Edge): boolean =>
  EDGE_KEYS.every((key) => stored[key] === edge[key])

/** For a relation that has no Edge with the usual ID, because another relation comes to the same */
const otherEdgeId = ({ from, name, to, fromId, toId }: Edge) =>
  // The IDs of writeRelations() start with a letter. Types and fields have no hyphen, and the length
  // says where the ID of the entity ends, so no other relation comes to this text.
  [`_${from}`, name, fromId.length, fromId, to, toId].join('-')

/** Every ID that writeRelations() can have given to the Edge of a relation */
export async function edgeIdsOf(edge: Edge): Promise<string[]> {
  const parts = [edge.from, edge.name, edge.fromId, edge.toId]
  const ids = new Set<string>()
  for (const text of [parts.join('-'), parts.join('_'), otherEdgeId(edge)]) {
    ids.add(await shortened(text, edge)).add(text)
  }
  return [...ids]
}

/**
 * Both creation paths write through the selected provider or transaction.
 *
 * Keep each path's existing Edge IDs so retries find the same records. Two relations can come to the
 * same ID, because it has no target type and its parts can hold the separator. The later one gets
 * an ID that only it can have. An ID that would be too long is a hash, unless the Edge is stored under
 * the long one, as by an earlier version.
 */
export async function writeRelations(
  target: Pick<DBProvider, 'create' | 'get' | 'relate'>,
  typeName: string,
  entityId: string,
  exact: PendingRelation[],
  fuzzy: PendingRelation[],
  edgeSeparator: '-' | '_'
) {
  const unchecked = [...exact, ...fuzzy]
    .filter(({ isUnchecked }) => isUnchecked)
    .map((relation) => ({ type: relation.targetType, id: relation.targetId, relation }))
  // Now, because the record can refer to itself
  const found = await existing(unchecked, rememberReads({ get: target.get.bind(target) }))
  const relations = new Set(found.map(({ relation }) => relation))
  const hasTarget = (relation: PendingRelation) => !relation.isUnchecked || relations.has(relation)

  for (const { fieldName, targetType, targetId } of exact.filter(hasTarget)) {
    await target.relate(typeName, entityId, fieldName, targetType, targetId)
  }

  type StoredEdge = { [K in keyof Edge]?: unknown }
  const known = new Map<string, StoredEdge>()

  /** A union can name the wrong type, so another type only counts if both have a record */
  async function isSameRelation(stored: StoredEdge, edge: Edge) {
    const keys = ['from', 'name', 'fromId', 'toId'] as const
    if (keys.some((key) => stored[key] != null && stored[key] !== edge[key])) return false
    if (typeof stored.to !== 'string' || stored.to === edge.to) return true
    return !(await target.get(stored.to, edge.toId)) || !(await target.get(edge.to, edge.toId))
  }

  /** False if the ID belongs to the Edge of another relation */
  async function writeEdge(edgeId: string, edge: Edge): Promise<boolean> {
    let existing = known.get(edgeId)
    if (!existing) {
      try {
        await target.create('Edge', edgeId, edge)
        known.set(edgeId, edge)
        return true
      } catch (error) {
        if (!isEntityExistsError(error)) throw wrapDatabaseError(error, 'create', 'Edge', edgeId)
      }
      existing = (await target.get('Edge', edgeId)) ?? {}
      known.set(edgeId, existing)
    }
    return isSameRelation(existing, edge)
  }

  async function readLongId(edgeId: string): Promise<StoredEdge | null> {
    try {
      return await target.get('Edge', edgeId)
    } catch (error) {
      // Most providers refuse such an ID, so they cannot have the Edge
      if (error instanceof ValidationError) return null
      throw wrapDatabaseError(error, 'get', 'Edge', edgeId)
    }
  }

  for (const relation of fuzzy.filter(hasTarget)) {
    const { fieldName, targetType, targetId, isUnchecked: _, ...metadata } = relation
    await target.relate(typeName, entityId, fieldName, targetType, targetId, {
      matchMode: 'fuzzy',
      ...metadata,
    })

    const edge = {
      from: typeName,
      name: fieldName,
      to: targetType,
      direction: 'forward',
      matchMode: 'fuzzy',
      similarity: metadata.similarity,
      matchedType: metadata.matchedType,
      fromId: entityId,
      toId: targetId,
    }
    const fullId = [typeName, fieldName, entityId, targetId].join(edgeSeparator)
    const edgeId = await shortened(fullId, edge)
    if (edgeId !== fullId && !known.has(edgeId)) {
      const old = await readLongId(fullId)
      if (old && (await isSameRelation(old, edge))) {
        known.set(edgeId, old)
        continue
      }
    }
    if (await writeEdge(edgeId, edge)) continue
    await writeEdge(await shortened(otherEdgeId(edge), edge), edge)
  }
}

/**
 * An Edge ID that fits, and is the same for each retry. The IDs of the records stay in it if they are
 * short, because undo recognizes a new Edge by them. Other Edge IDs have more hyphens or none.
 */
async function shortened(edgeId: string, { fromId, toId }: { fromId: string; toId: string }) {
  if (edgeId.length <= MAX_ID_LENGTH) return edgeId
  return ['Edge', await sha256(edgeId), ...[fromId, toId].filter((id) => id.length <= 64)].join('-')
}

/**
 * Create typed CRUD operations for a database entity
 *
 * This function creates the full set of operations for working with a specific
 * entity type in the database, including:
 * - get/list/find for reading
 * - create/update/upsert/delete for writing
 * - search/semanticSearch/hybridSearch for querying
 * - forEach for iteration
 * - draft/resolve for two-phase entity creation
 *
 * @param typeName - The type name for the entity
 * @param entity - The parsed entity definition
 * @param schema - The full parsed schema
 * @returns EntityOperations<T> with all available methods
 */
export function createEntityOperations<T>(
  typeName: string,
  entity: ParsedEntity,
  schema: ParsedSchema
): EntityOperations<T> {
  const resolveProvider = providerFor(schema)
  const hydrate = (row: Record<string, unknown>) =>
    hydrateEntity(row, entity, schema, resolveProvider)
  async function resolveDraft(
    draft: Draft<T>,
    options?: ResolveOptions,
    store?: DBProvider
  ): Promise<Resolved<T>> {
    // Draft<T> interface requires $phase: 'draft', so we can access it directly
    if (draft.$phase !== 'draft') {
      throw new Error('Cannot resolve entity: not a draft (missing $phase: "draft")')
    }

    const { provider: recorded, undo } = recordWrites(store ?? (await resolveProvider()))
    const resolved: Record<string, unknown> = { ...draft, $type: typeName }
    const errors: Array<{ field: string; error: string }> = []

    delete resolved['$refs']
    resolved['$phase'] = 'resolved'

    const refs = draft.$refs

    for (const [fieldName, refSpec] of Object.entries(refs)) {
      const { provider, undo: undoField } = recordWrites(recorded)
      try {
        if (Array.isArray(refSpec)) {
          resolved[fieldName] = await resolveReferenceList(
            refSpec,
            resolved,
            schema,
            provider,
            undefined,
            (id) => options?.onResolved?.(fieldName, id)
          )
        } else {
          const resolvedId = await resolveReferenceSpec(refSpec, resolved, schema, provider)
          if (resolvedId) {
            resolved[fieldName] = resolvedId
            options?.onResolved?.(fieldName, resolvedId)
          }
        }
      } catch (err) {
        if (options?.onError !== 'skip') throw await undo(err)
        const failure = await undoField(err)
        const errorMsg = failure instanceof Error ? failure.message : String(failure)
        errors.push({ field: fieldName, error: errorMsg })
      }
    }

    if (errors.length > 0 || options?.onError === 'skip') {
      // resolved is typed as Record<string, unknown>, so we can assign $errors directly
      resolved['$errors'] = errors
    }

    return resolved as Resolved<T>
  }

  return {
    ...storedEntityOperations<T>(typeName, entity, resolveProvider, hydrate, { startSingle: true }),

    async create(
      idOrData: string | Omit<T, '$id' | '$type'>,
      maybeData?: Omit<T, '$id' | '$type'>,
      maybeOptions?: unknown
    ): Promise<T> {
      const options: unknown = typeof idOrData === 'string' ? maybeOptions : maybeData
      if ((options as { maxGenerated?: unknown } | null | undefined)?.maxGenerated !== undefined) {
        throw new TypeError(
          'create() of createEntityOperations() has no maxGenerated. Use the create() of DB()'
        )
      }
      let entityId = typeof idOrData === 'string' ? idOrData : ''
      const given = typeof idOrData === 'string' ? maybeData! : idOrData

      try {
        const data = withReferenceIds(entity, given) as typeof given
        // Referenced entities are created outside the transaction, so that they can be searched
        const { provider, undo } = recordWrites(await resolveProvider())
        entityId ||= generateId(provider)

        // Use transaction if provider supports it, to ensure atomicity of cascade
        const useTransaction = hasTransactionSupport(provider)
        const txn = useTransaction ? await provider.beginTransaction() : null
        // The target for write operations: transaction if available, otherwise provider directly
        const writeTarget = txn ?? provider

        try {
          const draft = await this.draft!(data, { _skipPromptlessRefs: true })
          Object.assign(draft, { $id: entityId, $type: typeName })
          if (getAIGenerationConfig().enabled) {
            dropDraftText(draft, data as Record<string, unknown>, entity)
          }
          const resolved: Record<string, unknown> = await resolveDraft(draft, undefined, provider)

          // Collect edge metadata before stripping resolution markers from the row.
          const exact: PendingRelation[] = []
          const fuzzy: PendingRelation[] = []
          for (const [fieldName, ref] of Object.entries(draft.$refs)) {
            const value = resolved[fieldName]
            if (!value) continue
            const ids = Array.isArray(value) ? value : [value]
            for (const [i, targetId] of ids.entries()) {
              const spec = Array.isArray(ref) ? ref[i] ?? ref[0] : ref
              if (!spec || typeof targetId !== 'string') continue
              if (spec.matchMode === 'exact') {
                exact.push({ fieldName, targetType: spec.type, targetId })
                continue
              }
              const matchedTypes = resolved[`${fieldName}$matchedTypes`] as string[] | undefined
              const matchedType = (matchedTypes?.[i] ?? resolved[`${fieldName}$matchedType`]) as
                | string
                | undefined
              const similarity = resolved[`${fieldName}$score`] as number | undefined
              fuzzy.push({
                fieldName,
                targetType: matchedType || spec.type,
                targetId,
                ...(similarity !== undefined && { similarity }),
                ...(matchedType !== undefined && { matchedType }),
              })
            }
          }

          // draft() has no reference for a field that has its ids already
          for (const [fieldName, field] of entity.fields) {
            if (field.direction !== 'forward' || draft.$refs[fieldName]) continue
            if (field.operator !== '->' && field.operator !== '~>') continue
            const relations = await relationsOfGivenIds(
              resolved,
              fieldName,
              field,
              provider.get.bind(provider)
            )
            ;(field.operator === '->' ? exact : fuzzy).push(...relations)
          }

          const backward = await resolveBackwardFuzzy(
            cleanEntityData(resolved),
            entity,
            schema,
            provider
          )
          markPlaceholders(backward, (resolved['$placeholderFields'] as string[]) ?? [])
          const finalData = await generateAIFields(backward, typeName, entity, schema, provider)
          const result = await writeTarget.create(typeName, entityId, finalData)
          await writeRelations(writeTarget, typeName, entityId, exact, fuzzy, '_')

          // Commit the transaction if we used one
          if (txn) await txn.commit()

          return hydrate(result) as T
        } catch (innerError) {
          // Rollback on any error if we have a transaction
          if (txn) {
            try {
              await txn.rollback()
            } catch {
              // Ignore rollback errors
            }
          }
          throw await undo(innerError)
        }
      } catch (error) {
        // Wrap provider errors with context
        if (error instanceof DatabaseError) throw error
        throw wrapDatabaseError(error, 'create', typeName, entityId)
      }
    },

    async draft(
      data: Partial<Omit<T, '$id' | '$type'>>,
      options?: DraftOptions
    ): Promise<Draft<T>> {
      const draftData: Record<string, unknown> = {
        ...withReferenceIds(entity, data as Record<string, unknown>),
        $phase: 'draft',
      }
      const refs: Record<string, ReferenceSpec | ReferenceSpec[]> = {}

      // Get the raw schema to detect prompt fields and source instructions
      const rawSchema = entity.schema || {}
      const sourceInstructions = rawSchema['$instructions'] as string | undefined
      const hasContextDependencies =
        Array.isArray(rawSchema['$context']) && rawSchema['$context'].length > 0

      for (const [fieldName, field] of entity.fields) {
        if (draftData[fieldName] !== undefined && draftData[fieldName] !== null) {
          continue
        }

        if (field.operator && field.relatedType) {
          // Skip optional relation fields - they shouldn't auto-generate
          if (field.isOptional) continue

          // Skip backward references - they're resolved lazily via hydrateEntity
          // Backward refs find entities that reference US, not entities we create
          if (field.operator === '<-' || field.operator === '<~') continue

          // Relationship field with operator
          const matchMode = field.matchMode ?? (field.operator.includes('~') ? 'fuzzy' : 'exact')

          if (field.isArray) {
            // Get hint value for array fuzzy matching (e.g., categoriesHint for categories field)
            const hintKey = `${fieldName}Hint`
            const hintValue = (data as Record<string, unknown>)[hintKey]

            // Get fuzzy threshold from entity schema
            const threshold = field.threshold ?? getFuzzyThreshold(entity)

            // If hint is an array, create one ref spec per hint item
            // Skip promptless fields only when _skipPromptlessRefs is set (internal create() without cascade)
            const shouldSkipPromptless = options?._skipPromptlessRefs && !field.prompt
            const hints = Array.isArray(hintValue)
              ? hintValue
              : hintValue
              ? [hintValue]
              : shouldSkipPromptless
              ? []
              : [
                  generateNaturalLanguageContent(
                    fieldName,
                    field.prompt,
                    field.relatedType,
                    data as Record<string, unknown>
                  ),
                ]

            const refSpecs: ReferenceSpec[] = hints.map((hint: unknown) => {
              const generatedText = String(hint)
              const given = hintValue ? readHint(hint) : undefined
              const spec: ReferenceSpec = {
                field: fieldName,
                operator: field.operator!,
                type: field.relatedType!,
                matchMode,
                resolved: false,
                ...(field.unionTypes !== undefined && { unionTypes: field.unionTypes }),
                ...(field.prompt !== undefined && { prompt: field.prompt }),
                ...(given !== undefined && { hint: given }),
                ...(generatedText !== undefined && { generatedText }),
                ...(sourceInstructions !== undefined && { sourceInstructions }),
                ...(threshold !== undefined && { threshold }),
              }
              return spec
            })

            // Store the combined generated text for the draft display
            draftData[fieldName] = hints.map(String).join(', ')
            refs[fieldName] = refSpecs

            if (options?.stream && options.onChunk) {
              for (const spec of refSpecs) {
                if (spec.generatedText) {
                  options.onChunk(spec.generatedText)
                }
              }
            }
          } else {
            // Get hint value for fuzzy matching (e.g., contentHint for content field)
            const hintKey = `${fieldName}Hint`
            const hintValue = (data as Record<string, unknown>)[hintKey] as string | undefined

            // Get fuzzy threshold from entity schema
            const threshold = field.threshold ?? getFuzzyThreshold(entity)

            // Use hint if available, otherwise generate natural language content
            const generatedText =
              hintValue ||
              generateNaturalLanguageContent(
                fieldName,
                field.prompt,
                field.relatedType,
                data as Record<string, unknown>
              )
            draftData[fieldName] = generatedText
            const given = readHint(hintValue)

            const spec: ReferenceSpec = {
              field: fieldName,
              operator: field.operator,
              type: field.relatedType,
              matchMode,
              resolved: false,
              ...(field.unionTypes !== undefined && { unionTypes: field.unionTypes }),
              ...(field.prompt !== undefined && { prompt: field.prompt }),
              ...(given !== undefined && { hint: given }),
              ...(generatedText !== undefined && { generatedText }),
              ...(sourceInstructions !== undefined && { sourceInstructions }),
              ...(threshold !== undefined && { threshold }),
            }
            refs[fieldName] = spec

            if (options?.stream && options.onChunk) {
              options.onChunk(generatedText)
            }
          }
        } else if (!field.isRelation) {
          // Non-relationship field - check if it's a prompt field
          const isPrompt = isPromptField(field)

          if (isPrompt && !hasContextDependencies) {
            // Generate content for prompt field using the type as the prompt
            // NOTE: Skip generation when entity has $context dependencies, as those fields
            // need the pre-fetched context to generate properly (done in generateAIFields)
            const generatedText = generateContextAwareValue(
              fieldName,
              typeName,
              field.type,
              field.type,
              data as Record<string, unknown>
            )
            draftData[fieldName] = generatedText
            markPlaceholders(draftData, [fieldName])

            if (options?.stream && options.onChunk) {
              options.onChunk(generatedText)
            }
          }
        }
      }

      draftData['$refs'] = refs
      return draftData as Draft<T>
    },

    resolve: (draft: Draft<T>, options?: ResolveOptions) => resolveDraft(draft, options),
  }
}

// =============================================================================
// Edge Entity Operations Factory
// =============================================================================

/**
 * Create specialized operations for the Edge entity type
 *
 * Edge entities are auto-generated from schema relationships and have
 * restricted write operations (no manual create/update/delete).
 *
 * @param schemaEdgeRecords - Edge records derived from the schema
 * @param getProvider - Function to get the database provider
 * @returns EntityOperations for Edge type
 */
/**
 * Create specialized operations for the Noun entity type
 *
 * Noun entities are auto-generated from schema entity types and have
 * restricted write operations (no manual create/update/delete).
 *
 * @param nounRecords - Noun records derived from the schema entity types
 * @returns EntityOperations for Noun type
 */
export function createNounEntityOperations(
  nounRecords: Array<Record<string, unknown>>
): EntityOperations<Record<string, unknown>> {
  const addNounMetadata = (n: Record<string, unknown>) => ({
    ...n,
    $id: n['$id'] || n['name'],
    $type: 'Noun',
  })

  return {
    async get(id: string) {
      const noun = nounRecords.find((n) => n['name'] === id || n['$id'] === id)
      return noun ? addNounMetadata(noun) : null
    },

    async list(options?: ListOptions) {
      let results = [...nounRecords]
      if (options?.where) {
        results = applyWhereFilter(results, options.where)
      }
      return applyListOptions(results.map(addNounMetadata), options)
    },

    async find(where: Record<string, unknown>) {
      return applyWhereFilter([...nounRecords], where).map(addNounMetadata)
    },

    async search(query: string, options?: SearchOptions) {
      const fields = ['name', 'singular', 'plural', 'description']
      return searchRecords(nounRecords, query, fields, options, addNounMetadata)
    },

    async create() {
      throw new Error('Cannot manually create Noun records - they are auto-generated from schema')
    },

    async update() {
      throw new Error('Cannot manually update Noun records - they are auto-generated from schema')
    },

    async upsert() {
      throw new Error('Cannot manually upsert Noun records - they are auto-generated from schema')
    },

    async delete() {
      throw new Error('Cannot manually delete Noun records - they are auto-generated from schema')
    },

    async forEach(
      optionsOrCallback: ListOptions | ((entity: Record<string, unknown>) => void | Promise<void>),
      maybeCallback?: (entity: Record<string, unknown>) => void | Promise<void>
    ) {
      const options = typeof optionsOrCallback === 'function' ? undefined : optionsOrCallback
      const callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback!
      for (const item of await this.list(options)) {
        await callback(item)
      }
    },

    async semanticSearch() {
      return []
    },

    async hybridSearch() {
      return []
    },
  }
}

/**
 * Create specialized operations for the Verb entity type
 *
 * Verb entities are the standard verb definitions (create, update, delete, etc.)
 * and any custom verbs defined through the verbs API.
 *
 * @param verbRecords - Verb records with conjugation forms
 * @returns EntityOperations for Verb type
 */
export function createVerbEntityOperations(
  verbRecords: Array<Record<string, unknown>>
): EntityOperations<Record<string, unknown>> {
  const addVerbMetadata = (v: Record<string, unknown>) => ({
    ...v,
    $id: v['$id'] || v['action'],
    $type: 'Verb',
  })

  return {
    async get(id: string) {
      return verbRecords.find((v) => v['action'] === id || v['$id'] === id) ?? null
    },

    async list(options?: ListOptions) {
      let results = [...verbRecords]
      if (options?.where) {
        results = applyWhereFilter(results, options.where)
      }
      return applyListOptions(results.map(addVerbMetadata), options)
    },

    async find(where: Record<string, unknown>) {
      return applyWhereFilter([...verbRecords], where).map(addVerbMetadata)
    },

    async search(query: string, options?: SearchOptions) {
      const fields = ['action', 'actor', 'activity', 'description']
      return searchRecords(verbRecords, query, fields, options, addVerbMetadata)
    },

    async create() {
      throw new Error('Cannot manually create Verb records - use verbs.define() instead')
    },

    async update() {
      throw new Error('Cannot manually update Verb records - use verbs.define() instead')
    },

    async upsert() {
      throw new Error('Cannot manually upsert Verb records - use verbs.define() instead')
    },

    async delete() {
      throw new Error('Cannot manually delete Verb records')
    },

    async forEach(
      optionsOrCallback: ListOptions | ((entity: Record<string, unknown>) => void | Promise<void>),
      maybeCallback?: (entity: Record<string, unknown>) => void | Promise<void>
    ) {
      const options = typeof optionsOrCallback === 'function' ? undefined : optionsOrCallback
      const callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback!
      for (const item of await this.list(options)) {
        await callback(item)
      }
    },

    async semanticSearch() {
      return []
    },

    async hybridSearch() {
      return []
    },
  }
}

export function createEdgeEntityOperations(
  schemaEdgeRecords: Array<Record<string, unknown>>,
  getProvider: () => Promise<DBProvider>
): EntityOperations<Record<string, unknown>> {
  const addEdgeMetadata = (e: Record<string, unknown>) => ({
    ...e,
    $id: e['$id'] || `${e['from']}:${e['name']}`,
    $type: 'Edge',
  })

  /**
   * Get runtime edges from the provider.
   * Returns empty array for not-found errors (Edge table may not exist yet).
   */
  async function getRuntimeEdges(
    suppressErrors?: boolean
  ): Promise<Array<Record<string, unknown>>> {
    try {
      const provider = await getProvider()
      return await provider.list('Edge')
    } catch (error) {
      if (isNotFoundError(error) || suppressErrors) {
        return []
      }
      throw wrapDatabaseError(error, 'list', 'Edge')
    }
  }

  /**
   * Merge schema edges with runtime edges, preferring runtime versions.
   */
  async function getAllEdges(suppressErrors?: boolean): Promise<Array<Record<string, unknown>>> {
    const runtimeEdges = await getRuntimeEdges(suppressErrors)
    const runtimeEdgeKeys = new Set(runtimeEdges.map((e) => `${e['from']}:${e['name']}`))

    const filteredSchemaEdges = schemaEdgeRecords.filter((e) => {
      const key = `${e['from']}:${e['name']}`
      const hasRuntimeVersion = runtimeEdgeKeys.has(key)
      // Exclude schema edges that have runtime versions (unless it's a fuzzy match override)
      return !hasRuntimeVersion || (hasRuntimeVersion && e['matchMode'] !== 'fuzzy')
    })

    return [...filteredSchemaEdges, ...runtimeEdges]
  }

  return {
    async get(id: string) {
      const runtimeEdges = await getRuntimeEdges()
      const runtimeMatch = runtimeEdges.find(
        (e) => e['$id'] === id || `${e['from']}:${e['name']}` === id
      )
      if (runtimeMatch) return { ...runtimeMatch, $type: 'Edge' }
      const edge = schemaEdgeRecords.find((e) => `${e['from']}:${e['name']}` === id)
      return edge ? addEdgeMetadata(edge) : null
    },

    async list(options?: ListOptions) {
      applyListOptions([], options) // Its errors are those of the caller, not of the provider
      return withFallback(options, async () => {
        const edges = await getAllEdges(options?.suppressErrors)
        const results = options?.where ? applyWhereFilter(edges, options.where) : edges
        return applyListOptions(results.map(addEdgeMetadata), options)
      })
    },

    async find(where: Record<string, unknown>) {
      return applyWhereFilter(await getAllEdges(), where).map(addEdgeMetadata)
    },

    async search(query: string, options?: SearchOptions) {
      const search = (edges: Array<Record<string, unknown>>) =>
        searchRecords(edges, query, ['from', 'name', 'to'], options, addEdgeMetadata)
      search([]) // Its errors are those of the caller, not of the provider
      return withFallback(options, async () => search(await getAllEdges(options?.suppressErrors)))
    },

    async create() {
      throw new Error('Cannot manually create Edge records - they are auto-generated')
    },

    async update() {
      throw new Error('Cannot manually update Edge records - they are auto-generated')
    },

    async upsert() {
      throw new Error('Cannot manually upsert Edge records - they are auto-generated')
    },

    async delete() {
      throw new Error('Cannot manually delete Edge records - they are auto-generated')
    },

    async forEach(
      optionsOrCallback: ListOptions | ((entity: Record<string, unknown>) => void | Promise<void>),
      maybeCallback?: (entity: Record<string, unknown>) => void | Promise<void>
    ) {
      const options = typeof optionsOrCallback === 'function' ? undefined : optionsOrCallback
      const callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback!
      for (const item of await this.list(options)) {
        await callback(item)
      }
    },

    async semanticSearch() {
      return []
    },

    async hybridSearch() {
      return []
    },
  }
}
