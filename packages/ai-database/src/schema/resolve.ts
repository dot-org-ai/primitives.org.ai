/**
 * Reference Resolution Functions
 *
 * Contains forward/backward resolution functions for relationships,
 * context resolution, and entity hydration.
 *
 * @packageDocumentation
 */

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
 * Check if a string looks like an entity ID (UUID format or type-prefixed)
 */
export function isEntityId(value: string): boolean {
  // UUID pattern
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (uuidPattern.test(value)) return true
  // Type-prefixed ID pattern (e.g., "post-123")
  if (/^[a-z]+-[a-z0-9-]+$/i.test(value)) return true
  return false
}

/**
 * Infer the entity type from a field name using schema relationships
 */
export function inferTypeFromField(
  fieldName: string,
  entity: ParsedEntity,
  schema: ParsedSchema
): string | undefined {
  // First check if field is a relation in the current entity
  const field = entity.fields.get(fieldName)
  if (field?.isRelation && field.relatedType) {
    return field.relatedType
  }

  // Check for camelCase field name that might match a type (e.g., "occupation" -> "Occupation")
  const capitalizedName = fieldName.charAt(0).toUpperCase() + fieldName.slice(1)
  if (schema.entities.has(capitalizedName)) {
    return capitalizedName
  }

  return undefined
}

/**
 * Resolve a context path like "task.occupation.industry.name" against an entity
 *
 * This traverses relationships and fetches related entities as needed.
 */
export async function resolveContextPath(
  path: string,
  entity: Record<string, unknown>,
  currentTypeName: string,
  schema: ParsedSchema,
  provider: DBProvider
): Promise<unknown> {
  const parts = path.split('.')
  let current: unknown = entity
  let currentType = schema.entities.get(currentTypeName)

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!
    if (current == null || typeof current !== 'object') return undefined

    const record = current as Record<string, unknown>
    const value = record[part]

    // If it's a string that looks like an entity ID, try to fetch the entity
    if (typeof value === 'string' && isEntityId(value) && currentType) {
      const typeName = inferTypeFromField(part, currentType, schema)
      if (typeName) {
        const fetched = await provider.get(typeName, value)
        if (fetched) {
          current = fetched
          currentType = schema.entities.get(typeName)
          continue
        }
      }
    }

    current = value

    // Update currentType for next iteration if we have a valid field reference
    if (currentType) {
      const nextTypeName = inferTypeFromField(part, currentType, schema)
      if (nextTypeName) {
        currentType = schema.entities.get(nextTypeName)
      }
    }
  }

  return current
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
  const pattern = /\{([^}]+)\}/g
  let resolved = instructions

  // Find all matches first to avoid issues with modifying string during iteration
  const matches = [...instructions.matchAll(pattern)]

  for (const match of matches) {
    const path = match[1]!
    const value = await resolveContextPath(path, entity, typeName, schema, provider)
    resolved = resolved.replace(match[0], String(value ?? ''))
  }

  return resolved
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
  let generatedData: Record<string, unknown> = {}
  const hint = spec.generatedText || spec.prompt || spec.field
  const parentType = contextData['$type'] as string | undefined
  const parentId = contextData['$id'] as string | undefined

  // Try AI generation first if available
  if (generateEntityWithAI && parentType) {
    try {
      const aiData = await generateEntityWithAI(
        spec.type,
        hint,
        {
          parent: parentType,
          parentData: contextData,
          ...(parentId !== undefined ? { parentId } : {}),
        },
        schema
      )
      if (aiData && Object.keys(aiData).length > 0) {
        // Resolve any nested pending relations (from generateEntity)
        generatedData = await resolveNestedPending(aiData, targetEntity, schema, provider)
      }
    } catch {
      // AI generation failed - fall through to placeholder generation
    }
  }

  // If AI generation didn't produce data, fall back to placeholder generation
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
        } else if (field.type === 'number') {
          generatedData[fieldName] = 0
        } else if (field.type === 'boolean') {
          generatedData[fieldName] = false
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

async function inverseRows(
  provider: DBProvider,
  target: ParsedEntity,
  backref: string,
  type: string,
  id: string
) {
  const rows = await provider.list(target.name, { where: { [backref]: id } })
  const members = target.fields.get(backref)?.unionTypes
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
        Object.defineProperty(hydrated, name, { enumerable: true, configurable: true, get: load })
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
    Object.defineProperty(hydrated, name, {
      enumerable: true,
      configurable: true,
      async get() {
        if (!backward) {
          if (!field.isArray) return null
          const rows = await (await resolveProvider()).related(entity.name, id, name)
          return rows
            .map((row) => {
              const type = edgeType(row, types)
              return type ? hydrateRelated(row, type, !!union) : null
            })
            .filter((row) => row !== null)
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
              for (const candidate of await provider.list(type)) {
                const from = (candidate['$id'] || candidate['id']) as string
                const rows = await provider.related(type, from, link)
                const matches = rows.some(
                  (row) =>
                    (row['$id'] || row['id']) === id && edgeType(row, targets) === entity.name
                )
                if (matches) return hydrateRelated(candidate, target.name, !!union)
              }
            }
          }
        }
        return field.isArray ? results : null
      },
    })
  }
  return hydrated
}
