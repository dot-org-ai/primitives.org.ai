/**
 * Reference Resolution Functions
 *
 * Contains forward/backward resolution functions for relationships,
 * context resolution, and entity hydration.
 *
 * @packageDocumentation
 */

import { refuseRequiredCycle } from './required-cycle.js'
import type { ParsedField, ParsedEntity, ParsedSchema } from '../types.js'

import type { DBProvider } from './provider.js'
import { hasSemanticSearch } from './provider.js'
import type { ReferenceSpec } from './types.js'
import { loadEntity, matchedType, lookupReference } from '../dataloader.js'
import { findBestMatchAcrossTypes } from './search-utils.js'

// =============================================================================
// Context Resolution - Template Variables and $instructions
// =============================================================================

/**
 * Resolve a context path like "task.occupation.industry.name" against an entity
 *
 * This traverses relationships and fetches related entities as needed. Only a
 * field declared as a relation is followed, so any ID format works and a scalar
 * keeps its value even when it matches a record.
 */
export async function resolveContextPath(
  path: string,
  entity: Record<string, unknown>,
  currentTypeName: string,
  schema: ParsedSchema,
  provider: DBProvider
): Promise<unknown> {
  let current: unknown = entity
  let currentType = schema.entities.get(currentTypeName)

  for (const part of path.split('.')) {
    if (current == null || typeof current !== 'object') return undefined

    const record = current as Record<string, unknown>
    const field = currentType?.fields.get(part)
    const relatedType = field?.isRelation ? field.relatedType : undefined
    current = record[part]

    if (relatedType && typeof current === 'string' && current) {
      const types = field?.unionTypes?.length ? field.unionTypes : [relatedType]
      const found = await lookupReference(
        current,
        types,
        matchedType(record, part, types),
        (type, id) => loadEntity(provider, type, id)
      )
      if (found) {
        current = found.row
        currentType = schema.entities.get(found.type)
        continue
      }
    }

    // Pre-fetched entities carry their own type, including those merged under a
    // key that the current entity does not declare.
    const loadedType = (current as Record<string, unknown> | null | undefined)?.['$type']
    const nextType = typeof loadedType === 'string' ? loadedType : relatedType
    currentType = nextType ? schema.entities.get(nextType) : undefined
  }

  return current
}

/** A resolved entity is written as its ID. */
function templateText(value: unknown): string {
  if (value !== null && typeof value === 'object' && '$id' in value) return String(value.$id)
  return String(value ?? '')
}

/**
 * Resolve template variables in $instructions
 *
 * Template variables use the syntax {path.to.field} where the path
 * can traverse relationships (e.g., {task.occupation.title})
 *
 * @param instructions - The instruction string with template variables
 * @param entity - The current entity data
 * @param typeName - The current entity type name
 * @param schema - The parsed schema
 * @param provider - The database provider for fetching related entities
 * @returns The instructions with all template variables resolved
 */
export async function resolveInstructions(
  instructions: string,
  entity: Record<string, unknown>,
  typeName: string,
  schema: ParsedSchema,
  provider: DBProvider
): Promise<string> {
  // Substitute in one pass, so text inserted for one variable is never read again
  let resolved = ''
  let end = 0

  for (const match of instructions.matchAll(/\{([^}]+)\}/g)) {
    const value = await resolveContextPath(match[1]!, entity, typeName, schema, provider)
    resolved += instructions.slice(end, match.index) + templateText(value)
    end = match.index + match[0].length
  }

  return resolved + instructions.slice(end)
}

/**
 * Find the field in the entity that references a given type
 */
function findFieldByRelatedType(
  entityDef: ParsedEntity,
  relatedType: string
): { fieldName: string; field: ParsedField } | undefined {
  for (const [fieldName, field] of entityDef.fields) {
    if (field.isRelation && field.relatedType === relatedType) {
      return { fieldName, field }
    }
  }
  return undefined
}

/**
 * Pre-fetch context dependencies declared in $context using dotted paths
 *
 * The $context field declares explicit context dependencies that should
 * be pre-fetched before generating AI fields. Supports dotted paths like
 * 'Startup.icp.industry' for deeply nested context fetching.
 *
 * Context paths can be:
 * - Simple type names: 'Startup' - finds field that references Startup type
 * - Dotted paths: 'Startup.icp.industry' - traverses relationships
 *
 * @param contextDeps - Array of context dependency paths (e.g., ['Startup', 'Startup.icp.industry'])
 * @param entity - The current entity data
 * @param typeName - The current entity type name
 * @param schema - The parsed schema
 * @param provider - The database provider for fetching related entities
 * @returns Map of context path to fetched entity data
 */
export async function prefetchContextPaths(
  contextDeps: string[],
  entity: Record<string, unknown>,
  typeName: string,
  schema: ParsedSchema,
  provider: DBProvider
): Promise<Map<string, Record<string, unknown>>> {
  const contextData = new Map<string, Record<string, unknown>>()
  const currentEntity = schema.entities.get(typeName)
  if (!currentEntity) return contextData

  // Track already fetched entities to avoid duplicate fetches
  // Key: "TypeName:entityId", Value: fetched entity data
  const fetchCache = new Map<string, Record<string, unknown>>()

  // Deduplicate context deps
  const uniqueDeps = [...new Set(contextDeps)]

  for (const dep of uniqueDeps) {
    // Parse the path - could be "Startup" or "Startup.icp.industry"
    const pathParts = dep.split('.')

    // Start from the current entity and traverse the path
    let currentData: Record<string, unknown> = entity
    let currentEntityDef = currentEntity
    let currentPath = ''

    for (let i = 0; i < pathParts.length; i++) {
      const part = pathParts[i]!
      // Try two approaches:
      // 1. Convert PascalCase type name to camelCase field name
      // 2. Find field by related type
      const camelCaseFieldName = part.charAt(0).toLowerCase() + part.slice(1)

      let fieldInfo: { fieldName: string; field: ParsedField } | undefined

      // First try exact field name match
      const directField = currentEntityDef.fields.get(camelCaseFieldName)
      if (directField?.isRelation && directField.relatedType) {
        fieldInfo = { fieldName: camelCaseFieldName, field: directField }
      }

      // If no direct match, try to find field by related type (e.g., 'Related' -> find field that points to Related)
      if (!fieldInfo) {
        fieldInfo = findFieldByRelatedType(currentEntityDef, part)
      }

      if (!fieldInfo) {
        // Path invalid - no field found
        break
      }

      const { fieldName, field } = fieldInfo
      currentPath = currentPath ? `${currentPath}.${fieldName}` : fieldName

      // Get the entity ID from current data
      const entityId = currentData[fieldName]
      if (typeof entityId !== 'string') {
        // Path invalid - no entity ID
        break
      }

      // Check cache first
      const cacheKey = `${field.relatedType}:${entityId}`
      let fetched = fetchCache.get(cacheKey)

      if (!fetched) {
        // Fetch the related entity
        const fetchedResult = await provider.get(field.relatedType!, entityId)
        if (fetchedResult) {
          fetched = fetchedResult
          fetchCache.set(cacheKey, fetched)
        }
      }

      if (!fetched) {
        // Path invalid - entity not found
        break
      }

      // Store the result with the actual field name path
      contextData.set(currentPath, fetched)

      // Update for next iteration
      currentData = fetched
      const nextEntityDef = schema.entities.get(field.relatedType!)
      if (!nextEntityDef) {
        // Path invalid - entity type not in schema
        break
      }
      currentEntityDef = nextEntityDef
    }
  }

  return contextData
}

/**
 * Pre-fetch context dependencies declared in $context
 *
 * The $context field declares explicit context dependencies that should
 * be pre-fetched before generating AI fields. This ensures all referenced
 * entities are available for template variable resolution.
 *
 * @param contextDeps - Array of context dependency types (e.g., ['Startup', 'ICP'])
 * @param entity - The current entity data
 * @param typeName - The current entity type name
 * @param schema - The parsed schema
 * @param provider - The database provider for fetching related entities
 * @returns Map of context name to fetched entity data
 */
export async function prefetchContext(
  contextDeps: string[],
  entity: Record<string, unknown>,
  typeName: string,
  schema: ParsedSchema,
  provider: DBProvider
): Promise<Map<string, Record<string, unknown>>> {
  // Use the new path-based implementation which handles both simple and dotted paths
  return prefetchContextPaths(contextDeps, entity, typeName, schema, provider)
}

/**
 * Check if a field type is a prompt (contains spaces, slashes, or question marks indicating AI generation).
 * Examples: 'Describe the product', 'low/medium/high', 'What is the severity?'
 */
export function isPromptField(field: ParsedField): boolean {
  return field.type.includes(' ') || field.type.includes('/') || field.type.includes('?')
}

// =============================================================================
// Nested Pending Resolution
// =============================================================================

/**
 * Resolve pending nested relations in generated data
 *
 * When generateEntity encounters nested -> relations, it stores them as
 * _pending_fieldName entries. This function creates those entities and
 * replaces the pending entries with actual IDs.
 */
export async function resolveNestedPending(
  data: Record<string, unknown>,
  entity: ParsedEntity,
  schema: ParsedSchema,
  provider: DBProvider
): Promise<Record<string, unknown>> {
  const resolved = { ...data }

  for (const key of Object.keys(resolved)) {
    if (key.startsWith('_pending_')) {
      const fieldName = key.replace('_pending_', '')
      const pending = resolved[key] as { type: string; data: Record<string, unknown> }
      delete resolved[key]

      // Get the related entity to resolve its nested pending relations too
      const relatedEntity = schema.entities.get(pending.type)
      if (relatedEntity) {
        const resolvedNested = await resolveNestedPending(
          pending.data,
          relatedEntity,
          schema,
          provider
        )
        const created = await provider.create(pending.type, undefined, resolvedNested)
        resolved[fieldName] = entity.fields.get(fieldName)?.isArray
          ? [created['$id']]
          : created['$id']
      }
    }
  }

  return resolved
}

// =============================================================================
// Reference Resolution
// =============================================================================

/**
 * Resolve a single reference specification to an entity ID
 *
 * For exact matches (-> and <-), creates new entities.
 * For fuzzy matches (~> and <~), searches for existing entities first.
 */
export async function resolveReferenceSpec(
  spec: ReferenceSpec,
  contextData: Record<string, unknown>,
  schema: ParsedSchema,
  provider: DBProvider,
  generateContextAwareValue: (
    fieldName: string,
    type: string,
    fullContext: string,
    hint: string | undefined,
    parentData: Record<string, unknown>
  ) => string,
  generateEntityWithAI?: (
    type: string,
    prompt: string | undefined,
    context: { parent: string; parentData: Record<string, unknown>; parentId?: string },
    schema: ParsedSchema
  ) => Promise<Record<string, unknown>>
): Promise<string | null> {
  const targetEntity = schema.entities.get(spec.type)
  if (!targetEntity) {
    throw new Error(`Unknown target type: ${spec.type}`)
  }

  if (spec.matchMode === 'fuzzy') {
    // For fuzzy references, try to find an existing entity first
    if (hasSemanticSearch(provider)) {
      const searchQuery = spec.generatedText || spec.prompt || spec.field
      // Use threshold from spec, or default to 0.75
      const threshold = spec.threshold ?? 0.75

      // Determine which types to search - all union types or just the primary type
      const typesToSearch =
        spec.unionTypes && spec.unionTypes.length > 0 ? spec.unionTypes : [spec.type]

      // Search all types and find the best match using shared utility
      const bestMatchResult = await findBestMatchAcrossTypes(typesToSearch, searchQuery, {
        threshold,
        limit: 5,
        schema,
        provider,
      })

      if (bestMatchResult) {
        // Update the matched entity with metadata
        await provider.update(bestMatchResult.type, bestMatchResult.match.$id, {
          $matchedType: bestMatchResult.type,
          $similarity: bestMatchResult.match.$score,
        })
        // Also set metadata on contextData for edge creation later
        contextData[`${spec.field}$matchedType`] = bestMatchResult.type
        contextData[`${spec.field}$score`] = bestMatchResult.match.$score
        return bestMatchResult.match.$id
      }
    }

    // If no match found for fuzzy, fall through to create
  }

  // Create a new entity
  refuseRequiredCycle(spec.type, schema)
  let generatedData: Record<string, unknown> = {}
  const hint = spec.generatedText || spec.prompt || spec.field
  const parentType = contextData['$type'] as string | undefined
  const parentId = contextData['$id'] as string | undefined

  // A failure rejects. With generation off, this returns marked placeholder values.
  if (generateEntityWithAI && parentType) {
    const generated = await generateEntityWithAI(
      spec.type,
      hint,
      {
        parent: parentType,
        parentData: contextData,
        ...(parentId !== undefined ? { parentId } : {}),
      },
      schema
    )
    // Resolve any nested pending relations (from generateEntity)
    generatedData = await resolveNestedPending(generated, targetEntity, schema, provider)
  }

  // Without a generator or a parent type to generate for, use placeholder values
  if (Object.keys(generatedData).length === 0) {
    // Build context for generation
    const parentContextFields: string[] = []
    for (const [key, value] of Object.entries(contextData)) {
      if (!key.startsWith('$') && !key.startsWith('_') && typeof value === 'string' && value) {
        parentContextFields.push(`${key}: ${value}`)
      }
    }

    // Include source entity's $instructions (parent context) and target entity's $instructions
    const sourceInstructions = spec.sourceInstructions
    const targetInstructions = targetEntity.schema?.['$instructions'] as string | undefined
    const contextParts: string[] = []
    // Source instructions first (parent context propagation)
    if (sourceInstructions) {
      contextParts.push(sourceInstructions)
    }
    // Then target instructions (child entity's own context)
    if (targetInstructions) {
      contextParts.push(targetInstructions)
    }
    if (hint) {
      contextParts.push(hint)
    }
    contextParts.push(...parentContextFields)
    const fullContext = contextParts.filter(Boolean).join(' | ')

    // Generate default values for the target entity's fields
    const placeholders: string[] = []
    for (const [fieldName, field] of targetEntity.fields) {
      if (!field.isRelation && !field.isOptional) {
        const isPrompt = isPromptField(field)

        if (field.type === 'string' || isPrompt) {
          // For prompt fields, use the type as additional context for generation
          const fieldHint = isPrompt ? field.type : hint
          generatedData[fieldName] = generateContextAwareValue(
            fieldName,
            spec.type,
            fullContext,
            fieldHint,
            contextData
          )
          placeholders.push(fieldName)
        } else if (field.type === 'number') {
          generatedData[fieldName] = 0
          placeholders.push(fieldName)
        } else if (field.type === 'boolean') {
          generatedData[fieldName] = false
          placeholders.push(fieldName)
        }
      } else if (
        field.isRelation &&
        field.operator === '->' &&
        !field.isArray &&
        !field.isOptional
      ) {
        // Recursively resolve nested forward exact relations
        const nestedSpec: ReferenceSpec = {
          field: fieldName,
          operator: '->',
          type: field.relatedType!,
          matchMode: 'exact',
          resolved: false,
          ...(field.prompt !== undefined ? { prompt: field.prompt } : {}),
        }
        const nestedId = await resolveReferenceSpec(
          nestedSpec,
          generatedData,
          schema,
          provider,
          generateContextAwareValue,
          generateEntityWithAI
        )
        if (nestedId) {
          generatedData[fieldName] = nestedId
        }
      }
    }
    if (placeholders.length > 0) generatedData['$placeholderFields'] = placeholders
  }

  // Use parent ID if available, otherwise use a descriptive string
  const created = await provider.create(spec.type, undefined, {
    ...generatedData,
    $generated: true,
    $generatedBy:
      parentId || (spec.matchMode === 'fuzzy' ? 'fuzzy-resolution' : 'reference-resolution'),
    $sourceField: spec.field,
  })
  return created['$id'] as string
}

// =============================================================================
// Entity Hydration
// =============================================================================

type Row = Record<string, unknown>
type ArrayItems = 'ids' | 'references'

/** Untyped edges inherit the declared target. A supplied type must match. */
function edgeType(row: Row, types: readonly string[]) {
  const type = row['$type'] ?? types[0]
  return typeof type === 'string' && types.includes(type) ? type : undefined
}

const PAGE_SIZE = 1000

const idOf = (row: Row | undefined) => row && (row['$id'] ?? row['id'])

/** Every record of a type once, without holding all of them unless the last one is reached */
async function* eachRecord(provider: DBProvider, type: string) {
  const seen = new Set<unknown>()
  let first: unknown
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const page = await provider.list(type, { limit: PAGE_SIZE, offset })
    // A provider that ignores the offset sends the same page again
    if (offset > 0 && idOf(page[0]) === first) break
    first = idOf(page[0])
    for (const row of page) {
      if (seen.has(idOf(row))) continue
      seen.add(idOf(row))
      yield row
    }
    if (page.length === PAGE_SIZE) continue
    // One page is a complete answer
    if (offset === 0) return
    break
  }
  // A record deleted between two pages moves a later one to a page that was read already
  for (const row of await provider.list(type)) if (!seen.has(idOf(row))) yield row
}

/**
 * The fields that store the ids of `entity` and name `field` as their back reference. A back
 * reference that the schema spells out holds only the types it declares.
 */
function linksBehind(schema: ParsedSchema, entity: ParsedEntity, field: ParsedField) {
  if (!field.backref) return []
  const isDeclared = (owner: ParsedEntity, name: string) => !owner.schema || name in owner.schema
  const types = field.unionTypes ?? [field.relatedType]
  const links: Array<{ target: ParsedEntity; link: string }> = []
  for (const target of schema.entities.values()) {
    const isType = types.includes(target.name)
    if (!isType && isDeclared(entity, field.name)) continue
    for (const [link, other] of target.fields) {
      const members = other.unionTypes ?? [other.relatedType]
      if (!other.isRelation || !members.includes(entity.name)) continue
      // A field that only stands for the other side stores nothing
      if (other.direction === 'backward' || !isDeclared(target, link)) continue
      if (other.backref === field.name || (isType && link === field.backref)) {
        links.push({ target, link })
      }
    }
  }
  return links
}

/** The records of `target` that have `id`, a record of `type`, in their field `backref` */
async function inverseRows(
  provider: DBProvider,
  target: ParsedEntity,
  backref: string,
  type: string,
  id: string
) {
  const field = target.fields.get(backref)
  const members = field?.unionTypes
  if (field?.isArray) {
    // Providers cannot filter by an item of a list, so try each record. Without a limit, list()
    // returns them all, and the provider pages as suits it best.
    const holds = (row: Row) => (key: unknown, index: number) =>
      key === id && (!members || (matchedType(row, backref, members, index) ?? type) === type)
    return (await provider.list(target.name)).filter((row) => {
      const ids = row[backref]
      return Array.isArray(ids) && ids.some(holds(row))
    })
  }
  const rows = await provider.list(target.name, { where: { [backref]: id } })
  if (!members) return rows

  // Every backref points at the same ID. A legacy row can only resolve to
  // another member if that type precedes this entity in declaration order.
  const recorded = (row: Row) => matchedType(row, backref, members)
  const index = members.indexOf(type)
  if (index < 0) return []
  let fallback = type
  if (index > 0 && rows.some((row) => !recorded(row))) {
    const found = await lookupReference(id, members.slice(0, index), undefined, (candidate, key) =>
      loadEntity(provider, candidate, key)
    )
    if (found) fallback = found.type
  }
  return rows.filter((row) => (recorded(row) ?? fallback) === type)
}

/** Lazy reads and batch projections return the same schema-bound relation rows. */
export function createRelationHydrator(
  schema: ParsedSchema,
  resolveProvider: () => Promise<DBProvider>,
  arrayItems: ArrayItems = 'references'
) {
  return (row: Row, type: string, union: boolean) => {
    const target = schema.entities.get(type)
    if (!target) return null
    const result = hydrateEntity(row, target, schema, resolveProvider, arrayItems)
    if (union || arrayItems === 'ids') result['$matchedType'] = type
    return result
  }
}

/** A promise whose work starts when it is first awaited, so that copying a record reads nothing */
function whenAwaited<T>(load: () => Promise<T>): Promise<T> {
  let result: Promise<T> | undefined
  // catch() and finally() of a promise call then()
  return Object.create(Promise.prototype, {
    then: {
      value: (...handlers: Parameters<Promise<T>['then']>) => (result ??= load()).then(...handlers),
    },
  }) as Promise<T>
}

// References behave like IDs until awaited. Keep their implementation details
// non-enumerable so spreading an entity does not start a read.
function reference(id: string, type: string, load: () => Promise<Row | null>) {
  return new Proxy(
    {},
    {
      get(_, key) {
        switch (key) {
          case 'then':
            return (resolve: (row: Row | null) => void, reject: (error: unknown) => void) =>
              load().then(resolve, reject)
          case '$id':
            return id
          case '$type':
            return type
          case 'match':
            return (pattern: RegExp) => id.match(pattern)
          case 'valueOf':
          case 'toString':
          case Symbol.toPrimitive:
            return () => id
          default:
            return undefined
        }
      },
    }
  )
}

/** Hydrate stored references lazily. DB arrays support awaiting individual
 * entries, while standalone entity operations expose the raw IDs until the
 * whole array is awaited. Both use the same provider and typed lookup. */
export function hydrateEntity(
  data: Row,
  entity: ParsedEntity,
  schema: ParsedSchema,
  resolveProvider: () => Promise<DBProvider>,
  arrayItems: ArrayItems = 'ids'
): Row {
  const hydrated = { ...data }
  const id = (data['$id'] || data['id']) as string
  const hydrateRelated = createRelationHydrator(schema, resolveProvider, arrayItems)

  for (const [name, field] of entity.fields) {
    if (!field.isRelation || !field.relatedType) continue
    const related = schema.entities.get(field.relatedType)
    if (!related) continue
    const backward = field.direction === 'backward'
    const union = field.unionTypes?.length ? field.unionTypes : undefined
    const types = union ?? [related.name]
    const stored = data[name]
    const member = (index?: number) => matchedType(data, name, types, index)

    const lookup = async (provider: DBProvider, key: string, index?: number) => {
      const found = await lookupReference(key, types, member(index), (type, id) =>
        loadEntity(provider, type, id)
      )
      return found ? hydrateRelated(found.row, found.type, !!union) : null
    }

    if (!field.isArray && stored && typeof stored === 'string') {
      hydrated[name] = reference(stored, member() ?? related.name, async () =>
        lookup(await resolveProvider(), stored)
      )
      continue
    }

    if (field.isArray && Array.isArray(stored) && (!backward || stored.length)) {
      const load = async () => {
        const provider = await resolveProvider()
        const results = await Promise.all(stored.map((key, i) => lookup(provider, key, i)))
        return results.filter((row) => row !== null)
      }
      if (backward) {
        Object.defineProperty(hydrated, name, {
          enumerable: true,
          configurable: true,
          get: () => whenAwaited(load),
        })
      } else {
        const entries =
          arrayItems === 'ids'
            ? stored.slice()
            : stored.map((key, i) =>
                reference(key, member(i) ?? related.name, async () =>
                  lookup(await resolveProvider(), key, i)
                )
              )
        hydrated[name] = Object.assign(entries, {
          $type: related.name,
          $isArrayRelation: true,
          then: (resolve: (rows: Row[]) => void, reject: (error: unknown) => void) =>
            load().then(resolve, reject),
        })
      }
      continue
    }

    // Without stored IDs, only exact inverse links and explicit forward
    // relation lists need a lookup. Fuzzy matches were resolved at creation.
    const find = async () => {
      if (!backward) {
        if (!field.isArray) return null
        const provider = await resolveProvider()
        const found = new Map<string, Row>()
        const add = (row: Row, type: string) => {
          const key = JSON.stringify([type, idOf(row)])
          if (!found.has(key)) found.set(key, hydrateRelated(row, type, !!union)!)
        }
        for (const row of await provider.related(entity.name, id, name)) {
          const type = edgeType(row, types)
          if (type && schema.entities.has(type)) add(row, type)
        }
        // The other side of `author: 'Author.posts'` stores the ids
        for (const { target, link } of linksBehind(schema, entity, field)) {
          const rows = await inverseRows(provider, target, link, entity.name, id)
          for (const row of rows) add(row, target.name)
        }
        return [...found.values()]
      }
      if (union && field.operator === '<~') return field.isArray ? [] : null
      const provider = await resolveProvider()
      const results: Row[] = []
      for (const type of types) {
        const target = schema.entities.get(type)
        if (!target) continue
        const inverse = [...target.fields].filter(
          ([, other]) =>
            other.isRelation &&
            (other.relatedType === entity.name || other.unionTypes?.includes(entity.name)) &&
            other.direction !== 'backward' &&
            other.isArray !== field.isArray
        )
        if (field.isArray) {
          const backref = field.backref || inverse[0]?.[0] || entity.name.toLowerCase()
          const rows = await inverseRows(provider, target, backref, entity.name, id)
          for (const row of rows) results.push(hydrateRelated(row, target.name, !!union)!)
        } else {
          for (const [link, forward] of inverse) {
            const targets = forward.unionTypes ?? [entity.name]
            // Providers cannot look up a link from its target, so try each record
            for await (const candidate of eachRecord(provider, type)) {
              const from = (candidate['$id'] || candidate['id']) as string
              const rows = await provider.related(type, from, link)
              const matches = rows.some(
                (row) => (row['$id'] || row['id']) === id && edgeType(row, targets) === entity.name
              )
              if (matches) return hydrateRelated(candidate, target.name, !!union)
            }
          }
        }
      }
      return field.isArray ? results : null
    }
    Object.defineProperty(hydrated, name, {
      enumerable: true,
      configurable: true,
      get: () => whenAwaited(find),
    })
  }
  return hydrated
}
