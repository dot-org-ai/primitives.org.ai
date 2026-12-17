/**
 * Definition Caches
 *
 * Provides caching for noun and verb definitions derived from the schema.
 * These caches are used by the Nouns and Verbs APIs.
 */

import type { ParsedSchema, Noun, Verb, EntitySchema, NounProperty } from '../types.js'
import { Verbs } from '../types.js'
import { inferNoun, getTypeMeta } from '../linguistic.js'

/**
 * Result of building definition caches
 */
export interface DefinitionCaches {
  /** Map of entity name to Noun definition */
  nounDefinitions: Map<string, Noun>
  /** Map of verb action to Verb definition */
  verbDefinitions: Map<string, Verb>
}

/**
 * Build noun and verb definition caches from a parsed schema
 *
 * @param parsedSchema - The parsed database schema
 * @returns Caches for noun and verb definitions
 */
export function buildDefinitionCaches(parsedSchema: ParsedSchema): DefinitionCaches {
  // Noun definitions cache - inferred from schema entity names
  const nounDefinitions = new Map<string, Noun>()
  for (const [entityName] of parsedSchema.entities) {
    const noun = inferNoun(entityName)
    nounDefinitions.set(entityName, noun)
  }

  // Verb definitions cache - populated from standard Verbs
  const verbDefinitions = new Map<string, Verb>(Object.entries(Verbs).map(([k, v]) => [k, v]))

  return { nounDefinitions, verbDefinitions }
}

/**
 * Create a Noun record from a type name and optional schema
 *
 * @internal Used by DB() to auto-populate Noun records
 */
export function createNounRecord(
  typeName: string,
  schema?: EntitySchema,
  nounDef?: Partial<Noun>
): Record<string, unknown> {
  const meta = getTypeMeta(typeName)
  const inferred = inferNoun(typeName)

  return {
    name: typeName,
    singular: nounDef?.singular ?? meta.singular,
    plural: nounDef?.plural ?? meta.plural,
    slug: meta.slug,
    slugPlural: meta.slugPlural,
    description: nounDef?.description,
    properties: nounDef?.properties ?? (schema ? schemaToProperties(schema) : undefined),
    relationships: nounDef?.relationships,
    actions: nounDef?.actions ?? inferred.actions,
    events: nounDef?.events ?? inferred.events,
    metadata: nounDef?.metadata,
  }
}

/**
 * Convert EntitySchema to NounProperty format
 */
function schemaToProperties(schema: EntitySchema): Record<string, NounProperty> {
  const properties: Record<string, NounProperty> = {}

  for (const [name, def] of Object.entries(schema)) {
    // Skip metadata fields (prefixed with $) like $context, $instructions
    if (name.startsWith('$')) continue

    // Skip if definition is invalid (null, undefined)
    if (!def) continue

    const defStr = Array.isArray(def) ? def[0] : def
    const isOptional = defStr.endsWith('?')
    const isArray = defStr.endsWith('[]') || Array.isArray(def)
    const baseType = defStr.replace(/[?[\]]/g, '').split('.')[0]!

    properties[name] = {
      type: baseType,
      optional: isOptional,
      array: isArray,
    }
  }

  return properties
}
