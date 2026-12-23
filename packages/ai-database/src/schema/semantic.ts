/**
 * Semantic Search and Matching
 *
 * Finds or creates the records that a new record refers to: backward fuzzy (<~), forward fuzzy (~>)
 * and the reference specifications of a draft.
 *
 * @packageDocumentation
 */

import type { ParsedEntity, ParsedSchema, EntitySchema } from '../types.js'

import type { DBProvider } from './provider.js'
import { hasSemanticSearch } from './provider.js'
import { matchedType, typeOfGivenId, typesOfGivenIds } from '../dataloader.js'
import { findExact, readHint } from './exact-match.js'
import { isPromptField, resolveNestedPending } from './resolve.js'
import { refuseRequiredCycle } from './required-cycle.js'
import {
  generateContextAwareValue,
  generateEntity,
  getAIGenerationConfig,
  markPlaceholders,
} from './cascade.js'
import { searchUnionTypes, createProviderSearcher, type UnionMatch } from './union-fallback.js'
import { findBestMatchAcrossTypes } from './search-utils.js'
import type { PendingRelation } from './entity-operations.js'
import type { AIGenerationConfig, ReferenceSpec } from './types.js'

/**
 * Safely extract the fuzzy threshold from entity schema
 *
 * Checks for the `$fuzzyThreshold` metadata property in the entity schema
 * and returns its value if valid, otherwise returns the default of 0.75.
 *
 * @param entity - The parsed entity definition
 * @returns The fuzzy matching threshold (0-1), defaults to 0.75
 */
export function getFuzzyThreshold(entity: ParsedEntity): number {
  const schema = entity.schema as EntitySchema | undefined
  if (schema && '$fuzzyThreshold' in schema) {
    const threshold = schema['$fuzzyThreshold']
    if (typeof threshold === 'number') {
      return threshold
    }
  }
  return 0.75
}

/** The records equal to the hint, of the first type that has one or of `all` types */
async function findEqual(
  types: string[],
  hint: unknown,
  schema: ParsedSchema,
  provider: DBProvider,
  all = false
): Promise<Array<{ id: string; type: string; score?: number }>> {
  const text = readHint(hint)
  const found: Array<{ id: string; type: string }> = []
  for (const type of text ? types : []) {
    for (const id of await findExact(type, text!, schema, provider)) found.push({ id, type })
    if (found.length > 0 && !all) break
  }
  return found
}

// =============================================================================
// Backward Fuzzy Resolution
// =============================================================================

/**
 * Resolve backward fuzzy (<~) fields by searching for existing records. This never creates one.
 *
 * It searches for `<field>Hint`, or else for the prompt of the field, and leaves a field without
 * either empty. A list searches for each of its hints and takes every match, best first. A single
 * field takes the best match of the first type in the union that has one.
 *
 * Without semantic search, only a record with a name equal to a hint matches, see findExact(). The
 * prompt and the threshold are not used. A list takes every such record of each hint, in the order of
 * the hints.
 *
 * @param data - The input data including hint fields
 * @param entity - The parsed entity definition
 * @param schema - The parsed schema
 * @param provider - The database provider
 * @returns The resolved data with backward fuzzy fields populated with matched entity IDs
 */
export async function resolveBackwardFuzzy(
  data: Record<string, unknown>,
  entity: ParsedEntity,
  schema: ParsedSchema,
  provider: DBProvider
): Promise<Record<string, unknown>> {
  const resolved = { ...data }
  const threshold = getFuzzyThreshold(entity)
  const searcher = hasSemanticSearch(provider) ? createProviderSearcher(provider) : undefined

  for (const [fieldName, field] of entity.fields) {
    if (field.operator !== '<~' || field.direction !== 'backward') continue
    // Skip if value already provided
    if (resolved[fieldName] !== undefined && resolved[fieldName] !== null) continue

    const hints = [data[`${fieldName}Hint`]].flat()
    const declared = field.unionTypes ?? [field.relatedType!]
    const types = declared.filter((type) => schema.entities.has(type))

    const found = new Map<string, UnionMatch>()
    const add = (match: UnionMatch) => {
      const key = JSON.stringify([match.$type, match.$id])
      if (match.$score > (found.get(key)?.$score ?? -Infinity)) found.set(key, match)
    }
    if (searcher) {
      const texts = hints.filter((hint) => hint && typeof hint === 'string')
      const queries = (texts.length > 0 ? texts : [field.prompt].filter(Boolean)) as string[]
      for (const query of queries) {
        const { matches } = await searchUnionTypes(types, query, {
          mode: field.isArray ? 'parallel' : 'ordered',
          returnAll: true,
          threshold,
          limit: field.isArray ? 10 : 1,
          searcher,
          onError: 'throw',
        })
        matches.forEach(add)
      }
    } else {
      for (const hint of hints) {
        const equal = await findEqual(types, hint, schema, provider, field.isArray)
        for (const { id, type } of equal) add({ $id: id, $type: type, $score: 1 })
      }
    }
    const matches = [...found.values()].sort((a, b) => b.$score - a.$score)
    const [best] = matches
    if (!best) continue

    resolved[fieldName] = field.isArray ? matches.map((match) => match.$id) : best.$id
    if (!field.unionTypes) continue

    if (field.isArray) {
      resolved[`${fieldName}$matchedTypes`] = matches.map((match) => match.$type)
      if (searcher) resolved[`${fieldName}$scores`] = matches.map((match) => match.$score)
    } else {
      resolved[`${fieldName}$matchedType`] = best.$type
      if (searcher) resolved[`${fieldName}$score`] = best.$score
    }
    resolved[`${fieldName}$searchOrder`] = declared
    const used = field.isArray ? matches : [best]
    if (used.some((match) => match.$type !== declared[0])) {
      resolved[`${fieldName}$fallbackUsed`] = true
    }
  }

  return resolved
}

// =============================================================================
// Forward Fuzzy Resolution
// =============================================================================

/**
 * The most similar record of any of the types. The first type wins a tie.
 *
 * Without semantic search, it is the oldest record with a name equal to `hint`, of the first
 * type that has one. `text` is the hint or else a prompt or generated text, which is not looked for.
 */
async function findMatch(
  types: string[],
  hint: unknown,
  text: string | undefined,
  fieldName: string,
  threshold: number,
  schema: ParsedSchema,
  provider: DBProvider
): Promise<{ id: string; type: string; score?: number } | null> {
  if (hasSemanticSearch(provider)) {
    const query = text || fieldName
    const best = await findBestMatchAcrossTypes(types, query, {
      threshold,
      limit: 3,
      schema,
      provider,
    })
    return best && { id: best.match.$id, type: best.type, score: best.match.$score }
  }
  return (await findEqual(types, hint, schema, provider))[0] ?? null
}

/**
 * Resolve forward fuzzy (~>) fields to an existing record, or else to a new one
 *
 * With semantic search, the most similar record above the threshold ($fuzzyThreshold, or that of the
 * field) is linked. Without it, only a record with a name equal to the hint is linked, and the
 * threshold does not apply. If there is none, a record is generated.
 *
 * @param typeName - The type of entity being created
 * @param data - The input data including hint fields
 * @param entity - The parsed entity definition
 * @param schema - The parsed schema
 * @param provider - The database provider
 * @param parentId - Pre-generated ID of the parent entity for backward refs
 * @returns Object with resolved data and pending relations for array fields
 */
export async function resolveForwardFuzzy(
  typeName: string,
  data: Record<string, unknown>,
  entity: ParsedEntity,
  schema: ParsedSchema,
  provider: DBProvider,
  parentId: string,
  generation?: AIGenerationConfig
): Promise<{
  data: Record<string, unknown>
  pendingRelations: PendingRelation[]
}> {
  const resolved = { ...data }
  const pendingRelations: PendingRelation[] = []
  const defaultThreshold = getFuzzyThreshold(entity)
  const get = provider.get.bind(provider)

  for (const [fieldName, field] of entity.fields) {
    if (field.operator === '~>' && field.direction === 'forward') {
      // Skip if value already provided (e.g., resolved by draft/resolve pipeline)
      if (resolved[fieldName] !== undefined && resolved[fieldName] !== null) {
        if (field.isArray && Array.isArray(resolved[fieldName])) {
          // Array field - create relationships with matched type metadata
          const types: Array<string | null> = []
          const ids = resolved[fieldName] as string[]
          const found = await typesOfGivenIds(field, ids, get, {
            known: (index) => matchedType(resolved, fieldName, field.unionTypes!, index),
          })
          for (const [index, targetId] of ids.entries()) {
            const type = found[index]
            const targetType = type ?? field.relatedType!
            pendingRelations.push({ fieldName, targetType, targetId, matchedType: targetType })
            // Reads look for the type of a record that did not exist yet
            types.push(type ?? null)
          }
          if (field.unionTypes) resolved[`${fieldName}$matchedTypes`] = types
        } else if (typeof resolved[fieldName] === 'string') {
          // Single field - create relationship with matched type metadata
          const targetId = resolved[fieldName] as string
          const type = await typeOfGivenId(resolved, fieldName, field, targetId, get)
          if (field.unionTypes) {
            if (type) resolved[`${fieldName}$matchedType`] = type
            else delete resolved[`${fieldName}$matchedType`]
          }
          const targetType = type ?? field.relatedType!
          const score = resolved[`${fieldName}$score`] as number | undefined
          pendingRelations.push({
            fieldName,
            targetType,
            targetId,
            ...(score !== undefined ? { similarity: score } : {}),
            matchedType: targetType,
          })
        }
        continue
      }

      // Get the hint field value - uses fieldNameHint convention
      const hintKey = `${fieldName}Hint`
      const hintValue = data[hintKey]
      const text = (typeof hintValue === 'string' ? hintValue : undefined) || field.prompt

      // Get threshold - field-level overrides entity-level
      const threshold = field.threshold ?? defaultThreshold

      // Get all types to search (union types or just the single related type)
      const typesToSearch = field.unionTypes || [field.relatedType!]

      if (field.isArray) {
        // Array fuzzy field - can contain both matched and generated
        const hints = Array.isArray(hintValue) ? hintValue : [hintValue].filter(Boolean)
        const resultIds: string[] = []
        const matchedTypes: string[] = []

        for (const hint of hints) {
          const hintStr = String(hint || fieldName)
          let matched = false

          // Look for an existing record across all union types
          const match = await findMatch(
            typesToSearch,
            hint,
            hintStr,
            fieldName,
            threshold,
            schema,
            provider
          )
          if (match) {
            // A record that an earlier hint found is linked already
            const isLinked = resultIds.some(
              (id, index) => id === match.id && matchedTypes[index] === match.type
            )
            if (isLinked) continue
            resultIds.push(match.id)
            matchedTypes.push(match.type)
            pendingRelations.push({
              fieldName,
              targetType: match.type,
              targetId: match.id,
              ...(match.score !== undefined && { similarity: match.score }),
              matchedType: match.type,
            })
            matched = true
          }

          // Generate if no match found - use first type in union
          if (!matched) {
            const generateType = typesToSearch[0]!
            const generated = await generateEntity(
              generateType,
              hintStr,
              { parent: typeName, parentData: data, parentId },
              schema,
              0,
              generation
            )

            // Resolve any pending nested relations
            const relatedEntity = schema.entities.get(generateType)
            if (relatedEntity) {
              const resolvedGenerated = await resolveNestedPending(
                generated,
                relatedEntity,
                schema,
                provider
              )
              const created = await provider.create(generateType, undefined, {
                ...resolvedGenerated,
                $generated: true,
                $generatedBy: parentId,
                $sourceField: fieldName,
              })
              resultIds.push(created['$id'] as string)
              matchedTypes.push(generateType)
              pendingRelations.push({
                fieldName,
                targetType: generateType,
                targetId: created['$id'] as string,
                matchedType: generateType,
              })
            }
          }
        }

        resolved[fieldName] = resultIds
        // Store matched types for array fields
        if (matchedTypes.length > 0) {
          resolved[`${fieldName}$matchedTypes`] = matchedTypes
        }
      } else {
        // Single fuzzy field
        let matched = false

        // Look for an existing record across all union types
        const match = await findMatch(
          typesToSearch,
          hintValue,
          text,
          fieldName,
          threshold,
          schema,
          provider
        )
        if (match) {
          resolved[fieldName] = match.id
          resolved[`${fieldName}$matched`] = true
          if (match.score !== undefined) resolved[`${fieldName}$score`] = match.score
          resolved[`${fieldName}$matchedType`] = match.type
          pendingRelations.push({
            fieldName,
            targetType: match.type,
            targetId: match.id,
            ...(match.score !== undefined && { similarity: match.score }),
            matchedType: match.type,
          })
          matched = true
        }

        // Generate if no match found - use first type in union
        if (!matched) {
          const generateType = typesToSearch[0]!
          const generated = await generateEntity(
            generateType,
            text || fieldName,
            { parent: typeName, parentData: data, parentId },
            schema,
            0,
            generation
          )

          // Resolve any pending nested relations
          const relatedEntity = schema.entities.get(generateType)
          if (relatedEntity) {
            const resolvedGenerated = await resolveNestedPending(
              generated,
              relatedEntity,
              schema,
              provider
            )
            const created = await provider.create(generateType, undefined, {
              ...resolvedGenerated,
              $generated: true,
              $generatedBy: parentId,
              $sourceField: fieldName,
            })
            resolved[fieldName] = created['$id']
            resolved[`${fieldName}$matchedType`] = generateType
            pendingRelations.push({
              fieldName,
              targetType: generateType,
              targetId: created['$id'] as string,
              matchedType: generateType,
            })
          }
        }
      }
    }
  }

  return { data: resolved, pendingRelations }
}

// =============================================================================
// Reference Specifications of a Draft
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
  generation?: AIGenerationConfig
): Promise<string | null> {
  const targetEntity = schema.entities.get(spec.type)
  if (!targetEntity) {
    throw new Error(`Unknown target type: ${spec.type}`)
  }

  if (spec.matchMode === 'fuzzy') {
    const match = await findMatch(
      spec.unionTypes ?? [spec.type],
      spec.hint,
      spec.generatedText || spec.prompt,
      spec.field,
      spec.threshold ?? 0.75,
      schema,
      provider
    )
    if (match) {
      // Set metadata on contextData so it's available in the resolved entity
      contextData[`${spec.field}$matched`] = true
      if (match.score !== undefined) contextData[`${spec.field}$score`] = match.score
      contextData[`${spec.field}$matchedType`] = match.type
      return match.id
    }
  }

  // Create a new entity
  refuseRequiredCycle(spec.type, schema)
  let generatedData: Record<string, unknown> = {}
  const useModel = (generation ?? getAIGenerationConfig()).enabled
  if (useModel) {
    const generated = await generateEntity(
      spec.type,
      spec.prompt,
      { parent: String(contextData['$type'] ?? ''), parentData: contextData },
      schema,
      0,
      generation
    )
    generatedData = await resolveNestedPending(generated, targetEntity, schema, provider)
  }

  // Build context for generation from contextData
  const genCtxParts: string[] = []
  // Include $instructions of the record that refers to this one
  if (spec.sourceInstructions) {
    genCtxParts.push(spec.sourceInstructions)
  }
  // Include target entity's $instructions
  const tgtInstructions = targetEntity.schema?.['$instructions']
  if (typeof tgtInstructions === 'string') {
    genCtxParts.push(tgtInstructions)
  }
  // Include spec prompt
  if (spec.prompt) {
    genCtxParts.push(spec.prompt)
  }
  for (const [key, value] of Object.entries(contextData)) {
    if (!key.startsWith('$') && !key.startsWith('_') && typeof value === 'string' && value) {
      genCtxParts.push(`${key}: ${value}`)
    }
  }
  const genCtx = genCtxParts.filter(Boolean).join(' | ')

  // With generation off, fill the target entity's fields with placeholder values
  for (const [fieldName, field] of useModel ? [] : targetEntity.fields) {
    if (!field.isRelation) {
      const isPrompt = isPromptField(field)
      // Generate both required fields and optional prompt fields
      if (!field.isOptional || isPrompt) {
        const value =
          field.type === 'string' || isPrompt
            ? generateContextAwareValue(
                fieldName,
                spec.type,
                genCtx,
                isPrompt ? field.type : undefined
              )
            : field.type === 'number'
            ? 0
            : field.type === 'boolean'
            ? false
            : undefined
        if (value === undefined) continue
        generatedData[fieldName] = field.isArray ? [value] : value
        markPlaceholders(generatedData, [fieldName])
      }
    } else if (field.isRelation && field.operator === '->' && !field.isArray && !field.isOptional) {
      // Recursively resolve nested forward exact relations
      const nestedSpec: ReferenceSpec = {
        field: fieldName,
        operator: '->',
        type: field.relatedType!,
        matchMode: 'exact',
        resolved: false,
        ...(field.prompt !== undefined && { prompt: field.prompt }),
      }
      const nestedId = await resolveReferenceSpec(
        nestedSpec,
        generatedData,
        schema,
        provider,
        generation
      )
      if (nestedId) {
        generatedData[fieldName] = nestedId
      }
    }
  }

  const created = await provider.create(spec.type, undefined, {
    ...generatedData,
    $generated: true,
    $generatedBy:
      (contextData['$id'] as string) ||
      (spec.matchMode === 'fuzzy' ? 'fuzzy-resolution' : 'reference-resolution'),
    $sourceField: spec.field,
  })
  return created['$id'] as string
}

/**
 * Resolve the specifications of a list to entity IDs. A record that several find is there once. For
 * a union, `$matchedTypes` says which type each ID is of.
 */
export async function resolveReferenceList(
  specs: ReferenceSpec[],
  contextData: Record<string, unknown>,
  schema: ParsedSchema,
  provider: DBProvider,
  generation?: AIGenerationConfig,
  onResolved?: (id: string) => void
): Promise<string[]> {
  const found = new Set<string>()
  const ids: string[] = []
  const types: string[] = []
  for (const spec of specs) {
    const typeKey = `${spec.field}$matchedType`
    const id = await resolveReferenceSpec(spec, contextData, schema, provider, generation)
    // Without a match, a record of the first type was created
    const type = (contextData[typeKey] as string | undefined) ?? spec.type
    if (spec.unionTypes) delete contextData[typeKey]
    if (!id) continue
    // Records of two types in a union can have the same id
    const key = JSON.stringify([type, id])
    if (found.has(key)) continue
    found.add(key)
    ids.push(id)
    types.push(type)
    if (spec.unionTypes) contextData[`${typeKey}s`] = types
    onResolved?.(id)
  }
  return ids
}
