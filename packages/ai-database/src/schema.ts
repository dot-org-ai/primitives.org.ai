/**
 * Schema-first Database Definition
 *
 * Declarative schema with automatic bi-directional relationships.
 * Uses mdxld conventions for entity structure.
 *
 * @example
 * ```ts
 * const { db } = DB({
 *   Post: {
 *     title: 'string',
 *     author: 'Author.posts',     // one-to-many: Post.author -> Author, Author.posts -> Post[]
 *     tags: ['Tag.posts'],        // many-to-many: Post.tags -> Tag[], Tag.posts -> Post[]
 *   },
 *   Author: {
 *     name: 'string',
 *     // posts: Post[] auto-created from backref
 *   },
 *   Tag: {
 *     name: 'string',
 *     // posts: Post[] auto-created from backref
 *   }
 * })
 *
 * // Typed access
 * const post = await db.Post.get('123')
 * post.author  // Author (single)
 * post.tags    // Tag[] (array)
 * ```
 */

import type { MDXLD } from 'mdxld'
import {
  DBPromise,
  wrapEntityOperations,
  setSchemaRelationInfo,
  type ForEachOptions,
  type ForEachResult,
  type ForEachActionsAPI,
  type BatchLoadContext,
  type ForEachActionState,
} from './ai-promise-db.js'
import {
  cosineSimilarity,
  computeRRF,
  extractEmbeddableText,
  generateContentHash,
  type EmbeddingsConfig,
  type SemanticSearchOptions as SemanticOpts,
  type HybridSearchOptions as HybridOpts,
} from './semantic.js'
import {
  isDraft,
  extractRefs,
  hasFactoryFunction,
  isPlainObject,
  getSchemaMetadata,
} from './type-guards.js'

import { createEventBridge, type EventBridgeAPI } from './eventbridge.js'
export type { EventBridgeAPI } from './eventbridge.js'

import { loadEntity } from './dataloader.js'
import { logWarn } from './logger.js'

// =============================================================================
// Re-exports from modular files
// =============================================================================

// Re-export types from types.ts
export type {
  ThingFlat,
  ThingExpanded,
  PrimitiveType,
  FieldDefinition,
  EntitySchema,
  DatabaseSchema,
  ParsedField,
  ParsedEntity,
  ParsedSchema,
  Verb,
  Noun,
  NounProperty,
  NounRelationship,
  TypeMeta,
  // Graph Database Types
  EntityId,
  Thing,
  Relationship,
  // Query Types
  QueryOptions,
  ThingSearchOptions,
  CreateOptions,
  UpdateOptions,
  RelateOptions,
  // Event/Action/Artifact Types
  Event,
  ActionStatus,
  Action,
  ArtifactType,
  Artifact,
  // Options Types (Note: CreateEventOptions, CreateActionOptions defined locally below)
  StoreArtifactOptions,
  EventQueryOptions,
  ActionQueryOptions,
  // Client Interfaces
  DBClient,
  DBClientExtended,
  // Import with aliases to avoid conflict with local definitions
  CreateEventOptions as GraphCreateEventOptions,
  CreateActionOptions as GraphCreateActionOptions,
} from './types.js'

export { toExpanded, toFlat, Verbs, resolveUrl, resolveShortUrl, parseUrl } from './types.js'

// Re-export semantic types
export type { EmbeddingsConfig } from './semantic.js'

// Re-export from schema/ modules (only items not defined locally in this file)
export {
  // AI Generation configuration
  configureAIGeneration,
  getAIGenerationConfig,
  // Cascade functions
  setValueGenerator,
  getValueGenerator,
  resetValueGenerator,
  // Entity operations
  createEntityOperations,
  createEdgeEntityOperations,
  // Verb derivation
  FORWARD_TO_REVERSE,
  BIDIRECTIONAL_PAIRS,
  deriveReverseVerb,
  fieldNameToVerb,
  isPassiveVerb,
  registerVerbPair,
  registerBidirectionalPair,
  registerFieldVerb,
  // Provider type guards
  hasSemanticSearch,
  hasHybridSearch,
  hasEventsAPI,
  hasActionsAPI,
  hasArtifactsAPI,
  hasEmbeddingsConfig,
  // Schema versioning
  computeSchemaHash,
  getSchemaVersion,
  setSchemaVersion,
  hasSchemaChanged,
  // Schema diff
  diffSchemas,
  describeDiff,
  // Migrations
  defineMigration,
  runMigrations,
  getPendingMigrations,
  rollbackLastMigration,
  // Parse functions - delegated to schema/parse.ts
  parseOperator,
  parseField,
  parseSchema,
  isPrimitiveType,
} from './schema/index.js'

// Import generateAIFields and generateEntity directly from cascade.js to avoid potential circular dependency
import {
  generateAIFields,
  generateEntity as cascadeGenerateEntity,
  generateValue,
  generateChildSeeds,
  generateNaturalLanguageContent,
  DEFAULT_MAX_DEPTH,
} from './schema/cascade.js'

// Import entity operation factories for internal use
import {
  createEdgeEntityOperations,
  createNounEntityOperations,
  createVerbEntityOperations,
} from './schema/entity-operations.js'

// Import AIGenerationConfig type for local use (then re-exported below)
import type { AIGenerationConfig } from './schema/cascade.js'

export type {
  AIGenerationConfig,
  EntityOperationsConfig,
  GenerationDetails,
  SeedResult,
  // Schema versioning types
  SchemaVersionInfo,
  // Schema diff types
  FieldChange,
  PossibleRename,
  EntityDiff,
  SchemaDiff,
  // Migration types
  MigrationOperationType,
  AddEntityOperation,
  RemoveEntityOperation,
  AddFieldOperation,
  RemoveFieldOperation,
  RenameFieldOperation,
  ChangeTypeOperation,
  TransformDataOperation,
  MigrationOperation,
  Migration,
  MigrationResult,
  // Parse types - delegated to schema/types.ts
  OperatorParseResult,
  // Provider types - delegated to schema/provider.ts
  DBProvider,
  // NL query types - delegated to schema/types.ts
  NLQueryGenerator,
  NLQueryContext,
  NLQueryPlan,
  NLQueryResult,
  NLQueryFn,
} from './schema/index.js'

// Import type guards for internal use
import {
  hasSemanticSearch,
  hasHybridSearch,
  hasEventsAPI,
  hasActionsAPI,
  hasArtifactsAPI,
  hasEmbeddingsConfig,
  isPromptField,
} from './schema/index.js'

// Import extended provider types for type assertions
import type { DBProviderExtended, SemanticSearchResult } from './schema/index.js'

// findOrCreate gate seam (aip-jo1o.1/.2) — the decision core lives in ai-functions,
// the adapters/materializers in ./find-or-create.js. The schema `~>`/`<~` resolvers
// and the per-Noun verbs route their match-vs-mint DECISION through this seam.
import {
  createFindPorts,
  createLiveDBFindBackend,
  type EmbedFn,
  isLiveVectorAdapter,
  findOrCreate as gateFindOrCreate,
  findOrGenerate as gateFindOrGenerate,
  routeFuzzyRef,
  normalizeKey,
} from './find-or-create.js'
// The configured embedder feeds the live backend's `embed` tier (no default model).
import type { EmbeddingProvider, MatchingConfig } from './embedding.js'
import type {
  FindOrCreateBackend,
  FindOrCreateInput,
  FindOrGenerateInput,
  FindOrCreateOptions,
  FindOrGenerateOptions,
  FindOrCreateResult,
  FoundThing,
  FindPorts,
  GateMode,
  GenerationPolicy,
  RawHit,
  ThresholdBand,
  Verdict,
} from './find-or-create.js'

import {
  createEscalationsAPI,
  primaryText,
  recordEscalation,
  resolveFuzzyTarget,
  matchBand,
  similarityStatus,
} from './schema/fuzzy-gate.js'
import type { EscalationsAPI, JudgingConfig } from './schema/fuzzy-gate.js'
import type { Judge } from './adjudicate.js'

import { deriveKeyedId, keySlug, withNaturalKeys } from './natural-key.js'
import { hasIndexedStore, indexSpecsFromSchema } from './store-indexes.js'
import type { IndexedStore } from './store-indexes.js'

// Import parse functions for internal use (DB() factory needs parseSchema)
import { parseSchema, parseOperator, parseField, isPrimitiveType } from './schema/parse.js'

// Import extracted DB() helper modules
import { addSystemEntities, SYSTEM_ENTITY_NAMES } from './schema/system-entities.js'
import { buildDefinitionCaches } from './schema/definition-caches.js'
import {
  createEventsAPI,
  createActionsPublicAPI,
  createArtifactsAPI,
  createNounsAPI,
  createVerbsAPI,
} from './schema/sub-apis.js'

// Import module-level state setters for bridging state between schema.ts and schema/ modules
import { setProvider as setModuleProvider, type DBProvider } from './schema/provider.js'
import { setNLQueryGenerator as setModuleNLQueryGenerator } from './schema/nl-query.js'

// Import NL query types for internal use (re-exported via ./schema/index.js for public API)
import type {
  NLQueryGenerator,
  NLQueryContext,
  NLQueryPlan,
  NLQueryResult,
  NLQueryFn,
} from './schema/types.js'

// Import error handling utilities
import {
  isNotFoundError,
  isEntityExistsError,
  wrapDatabaseError,
  DatabaseError,
  CapabilityNotSupportedError,
} from './errors.js'

// Re-export linguistic utilities from linguistic.ts
export {
  conjugate,
  pluralize,
  singularize,
  inferNoun,
  createTypeMeta,
  getTypeMeta,
  Type,
  getVerbFields,
} from './linguistic.js'

// Import for internal use
import type {
  ThingFlat,
  ThingExpanded,
  PrimitiveType,
  FieldDefinition,
  EntitySchema,
  DatabaseSchema,
  ParsedField,
  ParsedEntity,
  ParsedSchema,
  SeedConfig,
  Verb,
  Noun,
  NounProperty,
  NounRelationship,
  TypeMeta,
} from './types.js'

import { Verbs } from './types.js'

import { inferNoun, getTypeMeta, conjugate } from './linguistic.js'

// =============================================================================
// Internal Type Definitions for Type Safety
// =============================================================================

/**
 * Result from semantic search with matched type info for union types
 * @internal
 */
interface SemanticMatchResult {
  id: string
  type: string
  score: number
}

/**
 * Schema metadata fields that can be present in raw EntitySchema
 * Used for type-safe access to $fuzzyThreshold and other schema metadata
 * These are $ prefixed fields that are not FieldDefinitions
 * @internal
 */
interface SchemaMetadata {
  $fuzzyThreshold?: number
  /**
   * Lower edge of the `~>` marginal band for this type as a target: a best match
   * in `[$judgeFloor, threshold)` escalates instead of minting (schema/fuzzy-gate.ts).
   */
  $judgeFloor?: number
  /** The type's natural key: one field or several, in order (natural-key.ts). */
  $key?: string | readonly string[]
  $instructions?: string
  /**
   * The Noun's generation policy (aip-jo1o.2). `'never'` forbids minting fabricated
   * reality (CREATE escalates); `'auto'`/`'review'` permit generation. Defaults to
   * `'auto'` when absent. Read from the raw entity schema, mirroring `$fuzzyThreshold`.
   */
  $generation?: GenerationPolicy
}

/**
 * Hydrated entity with optional matched type info for union type tracking
 * @internal
 */
interface HydratedEntityWithMatchedType extends Record<string, unknown> {
  $matchedType?: string
  $matchedTypes?: string[]
}

/**
 * Dynamic provider import result type for fs provider
 * @internal
 */
interface FsProviderModule {
  createFsProvider: (options: { root: string }) => DBProvider
}

/**
 * Dynamic provider import result type for sqlite provider
 * @internal
 */
interface SqliteProviderModule {
  createSqliteProvider: (options: { url: string }) => Promise<DBProvider>
}

/**
 * Dynamic provider import result type for clickhouse provider
 * @internal
 */
interface ClickhouseProviderModule {
  createClickhouseProvider: (options: { mode: string; url: string }) => Promise<DBProvider>
}

// Note: EntityOperationsMap type removed - using inline type with explanation below

/**
 * Create a Noun definition with type inference
 *
 * @example
 * ```ts
 * const Post = defineNoun({
 *   singular: 'post',
 *   plural: 'posts',
 *   description: 'A blog post',
 *   properties: {
 *     title: { type: 'string', description: 'Post title' },
 *     content: { type: 'markdown' },
 *   },
 *   relationships: {
 *     author: { type: 'Author', backref: 'posts' },
 *   },
 * })
 * ```
 */
export function defineNoun<T extends Noun>(noun: T): T {
  return noun
}

/**
 * Create a Verb definition with type inference
 *
 * @example
 * ```ts
 * const publish = defineVerb({
 *   action: 'publish',
 *   actor: 'publisher',
 *   act: 'publishes',
 *   activity: 'publishing',
 *   result: 'publication',
 *   reverse: { at: 'publishedAt', by: 'publishedBy' },
 *   inverse: 'unpublish',
 * })
 * ```
 */
export function defineVerb<T extends Verb>(verb: T): T {
  return verb
}

/**
 * Convert a Noun to an EntitySchema for use with DB()
 *
 * @example
 * ```ts
 * const postNoun = defineNoun({
 *   singular: 'post',
 *   plural: 'posts',
 *   properties: { title: { type: 'string' } },
 *   relationships: { author: { type: 'Author', backref: 'posts' } },
 * })
 *
 * const db = DB({
 *   Post: nounToSchema(postNoun),
 * })
 * ```
 */
export function nounToSchema(noun: Noun): EntitySchema {
  const schema: EntitySchema = {}

  // Add properties
  if (noun.properties) {
    for (const [name, prop] of Object.entries(noun.properties)) {
      let type = prop.type
      if (prop.array) type = `${type}[]`
      if (prop.optional) type = `${type}?`
      schema[name] = type
    }
  }

  // Add relationships
  if (noun.relationships) {
    for (const [name, rel] of Object.entries(noun.relationships)) {
      const baseType = rel.type.replace('[]', '')
      const isArray = rel.type.endsWith('[]')

      if (rel.backref) {
        schema[name] = isArray ? [`${baseType}.${rel.backref}`] : `${baseType}.${rel.backref}`
      } else {
        schema[name] = rel.type
      }
    }
  }

  return schema
}

// =============================================================================
// Built-in Schema Types - Self-Describing Database
// =============================================================================

/**
 * Built-in Thing schema - base type for all entities
 *
 * Every entity instance is a Thing with a relationship to its Noun.
 * This creates a complete graph: Thing.type -> Noun.things
 *
 * @example
 * ```ts
 * // Every post instance:
 * post.$type   // 'Post' (string)
 * post.type    // -> Noun('Post') (relationship)
 *
 * // From Noun, get all instances:
 * const postNoun = await db.Noun.get('Post')
 * const allPosts = await postNoun.things  // -> Post[]
 * ```
 */
export const ThingSchema: EntitySchema = {
  // Every Thing has a type that links to its Noun
  type: 'Noun.things', // Thing.type -> Noun, Noun.things -> Thing[]
}

/**
 * Built-in Noun schema for storing type definitions
 *
 * Every Type/Collection automatically gets a Noun record stored in the database.
 * This enables introspection and self-describing schemas.
 *
 * @example
 * ```ts
 * // When you define:
 * const db = DB({ Post: { title: 'string' } })
 *
 * // The database auto-creates:
 * // db.Noun.get('Post') => { singular: 'post', plural: 'posts', ... }
 *
 * // Query all types:
 * const types = await db.Noun.list()
 *
 * // Get all instances of a type:
 * const postNoun = await db.Noun.get('Post')
 * const allPosts = await postNoun.things
 *
 * // Listen for new types:
 * on.Noun.created(noun => console.log(`New type: ${noun.name}`))
 * ```
 */
export const NounSchema: EntitySchema = {
  // Identity
  name: 'string', // 'Post', 'BlogPost'
  singular: 'string', // 'post', 'blog post'
  plural: 'string', // 'posts', 'blog posts'
  slug: 'string', // 'post', 'blog-post'
  slugPlural: 'string', // 'posts', 'blog-posts'
  description: 'string?', // Human description

  // Schema
  properties: 'json?', // Property definitions
  relationships: 'json?', // Relationship definitions

  // Behavior
  actions: 'json?', // Available actions (verbs)
  events: 'json?', // Event types

  // Metadata
  metadata: 'json?', // Additional metadata

  // Relationships - auto-created by bi-directional system
  // things: Thing[]        // All instances of this type (backref from Thing.type)
}

/**
 * Built-in Verb schema for storing action definitions
 */
export const VerbSchema: EntitySchema = {
  action: 'string', // 'create', 'publish'
  actor: 'string?', // 'creator', 'publisher'
  act: 'string?', // 'creates', 'publishes'
  activity: 'string?', // 'creating', 'publishing'
  result: 'string?', // 'creation', 'publication'
  reverse: 'json?', // { at, by, in, for }
  inverse: 'string?', // 'delete', 'unpublish'
  description: 'string?',
}

/**
 * Built-in Edge schema for relationships between types
 *
 * Every relationship in a schema creates an Edge record.
 * This enables graph queries across the type system.
 *
 * @example
 * ```ts
 * // Post.author -> Author creates:
 * // Edge { from: 'Post', name: 'author', to: 'Author', backref: 'posts', cardinality: 'many-to-one' }
 *
 * // Query the graph:
 * const edges = await db.Edge.find({ to: 'Author' })
 * // => [{ from: 'Post', name: 'author' }, { from: 'Comment', name: 'author' }]
 *
 * // What types reference Author?
 * const referencing = edges.map(e => e.from)  // ['Post', 'Comment']
 * ```
 */
export const EdgeSchema: EntitySchema = {
  from: 'string', // Source type: 'Post'
  name: 'string', // Field name: 'author'
  to: 'string', // Target type: 'Author'
  backref: 'string?', // Inverse field: 'posts'
  cardinality: 'string', // 'one-to-one', 'one-to-many', 'many-to-one', 'many-to-many'
  direction: 'string', // 'forward' | 'backward'
  matchMode: 'string?', // 'exact' | 'fuzzy'
  required: 'boolean?', // Is this relationship required?
  description: 'string?', // Human description
}

/**
 * System types that are auto-created in every database
 *
 * The graph structure:
 * - Thing.type -> Noun (every instance links to its type)
 * - Noun.things -> Thing[] (every type has its instances)
 * - Edge connects Nouns (relationships between types)
 * - Verb describes actions on Nouns
 */
export const SystemSchema: DatabaseSchema = {
  Thing: ThingSchema,
  Noun: NounSchema,
  Verb: VerbSchema,
  Edge: EdgeSchema,
}

/**
 * Create Edge records from schema relationships
 *
 * @internal Used by DB() to auto-populate Edge records
 *
 * For backward edges (direction === 'backward'), the from/to are inverted:
 * - Forward: from = typeName, to = relatedType
 * - Backward: from = relatedType, to = typeName
 *
 * This enables proper graph traversal where backward edges represent
 * "pointing to" relationships (e.g., Post.comments -> Comments that point TO Post)
 */
export function createEdgeRecords(
  typeName: string,
  schema: EntitySchema,
  parsedEntity: ParsedEntity
): Array<Record<string, unknown>> {
  const edges: Array<Record<string, unknown>> = []

  for (const [fieldName, field] of parsedEntity.fields) {
    if (field.isRelation && field.relatedType) {
      const direction = field.direction ?? 'forward'
      const matchMode = field.matchMode ?? 'exact'

      // For backward edges, invert from/to and adjust cardinality
      const isBackward = direction === 'backward'
      const from = isBackward ? field.relatedType : typeName
      const to = isBackward ? typeName : field.relatedType

      // Cardinality from the perspective of the field definition
      // - Array with backref = many-to-many (Post.tags <-> Tag.posts)
      // - Array without backref = one-to-many (one source points to many targets)
      // - Single = many-to-one (many sources point to one target)
      // The 'one-to-one' case is rare and typically requires explicit constraint
      let cardinality: string
      if (field.isArray) {
        cardinality = field.backref ? 'many-to-many' : 'one-to-many'
      } else {
        // Single reference: by default many-to-one (many posts -> one author)
        cardinality = 'many-to-one'
      }

      edges.push({
        from,
        name: fieldName,
        to,
        backref: field.backref,
        cardinality,
        direction,
        matchMode,
      })
    }
  }

  return edges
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
    const baseType = defStr.replace(/[\?\[\]]/g, '').split('.')[0]!

    properties[name] = {
      type: baseType,
      optional: isOptional,
      array: isArray,
    }
  }

  return properties
}

// =============================================================================
// Schema Parsing
// =============================================================================

// =============================================================================
// Two-Phase Draft/Resolve Types
// =============================================================================

/**
 * Reference specification for unresolved relationships in a draft
 */
export interface ReferenceSpec {
  /** Field name on the entity */
  field: string
  /** The relationship operator: ->, ~>, <-, <~ */
  operator: '->' | '~>' | '<-' | '<~'
  /** Target entity type */
  type: string
  /** Match mode for resolving */
  matchMode: 'exact' | 'fuzzy'
  /** Whether this reference is resolved */
  resolved: boolean
  /** Natural language prompt for generation */
  prompt?: string
  /** Generated natural language text (before resolution) */
  generatedText?: string
  /** Instructions from the source entity's $instructions metadata */
  sourceInstructions?: string
  /** Fuzzy match threshold */
  threshold?: number
  /** Union types for polymorphic references */
  unionTypes?: string[]
}

/**
 * Draft entity with unresolved references
 *
 * A draft is an entity that has been generated but whose relationships
 * have not yet been resolved to actual entity IDs. This allows:
 * - Streaming draft content to users before relationships are resolved
 * - Batch resolution of multiple references for efficiency
 * - Draft-only mode for preview/editing before final creation
 */
export interface Draft<T> {
  /** Phase marker indicating this is a draft */
  $phase: 'draft'
  /** Unresolved reference specifications */
  $refs: Record<string, ReferenceSpec | ReferenceSpec[]>
  /** Entity data with natural language placeholders for references */
  [key: string]: unknown
}

/**
 * Resolved entity after resolution phase
 */
export interface Resolved<T> {
  /** Phase marker indicating this has been resolved */
  $phase: 'resolved'
  /** Any errors that occurred during resolution */
  $errors?: Array<{ field: string; error: string }>
  /** Entity data with resolved reference IDs */
  [key: string]: unknown
}

/**
 * Options for the draft() method
 */
export interface DraftOptions {
  /** Enable streaming of draft content */
  stream?: boolean
  /** Callback for streaming chunks */
  onChunk?: (chunk: string) => void
}

/**
 * Options for the resolve() method
 */
export interface ResolveOptions {
  /** How to handle resolution errors */
  onError?: 'throw' | 'skip'
  /** Callback when a reference is resolved */
  onResolved?: (fieldName: string, entityId: string) => void
}

/**
 * Progress tracking for cascade generation
 */
export interface CascadeProgress {
  /** Current phase of cascade generation */
  phase: 'generating' | 'complete' | 'error'
  /** Type currently being generated */
  currentType?: string
  /** Current recursion depth */
  currentDepth: number
  /** Alias for currentDepth for convenience */
  depth: number
  /** Total number of entities created during cascade */
  totalEntitiesCreated: number
  /** List of types that have been generated */
  typesGenerated: string[]
}

/**
 * Options for cascade generation
 */
export interface CascadeOptions {
  /** Enable cascade generation through relationships */
  cascade?: boolean
  /** Maximum depth for cascade recursion (default: 3) */
  maxDepth?: number
  /** Limit cascade to specific types */
  cascadeTypes?: string[]
  /** Progress callback for tracking cascade generation */
  onProgress?: (progress: CascadeProgress) => void
  /** Error callback for handling cascade errors */
  onError?: (error: Error, context: { type: string; depth: number }) => void
  /** Stop cascade on first error */
  stopOnError?: boolean
}

/**
 * Options for the create() method
 */
export interface CreateEntityOptions extends CascadeOptions {
  /** Only create a draft, don't resolve references */
  draftOnly?: boolean
}

// =============================================================================
// Parse Functions - Delegated to schema/parse.ts
// =============================================================================
// NOTE: OperatorParseResult interface is imported from ./schema/types.js via the re-exports
// NOTE: parseOperator, parseField, isPrimitiveType, parseSchema are imported from ./schema/parse.js
// These are re-exported via ./schema/index.js for the public API

// =============================================================================
// Type Generation (for TypeScript inference)
// =============================================================================

/**
 * Map field type to TypeScript type
 */
type FieldToTS<T extends string> = T extends 'string'
  ? string
  : T extends 'number'
  ? number
  : T extends 'boolean'
  ? boolean
  : T extends 'date' | 'datetime'
  ? Date
  : T extends 'json'
  ? Record<string, unknown>
  : T extends 'markdown'
  ? string
  : T extends 'url'
  ? string
  : unknown

/**
 * Parse a union string like 'A | B | C' into a union type
 */
type ParseUnion<T extends string> = T extends `${infer A} | ${infer B}` ? A | ParseUnion<B> : T

/**
 * Infer the TypeScript type for a single field string value, given the full schema
 */
type InferFieldValue<TSchema extends DatabaseSchema, V extends string> =
  // Forward exact ref: '->Entity'
  V extends `->${infer Target}`
    ? Target extends keyof TSchema
      ? InferEntity<TSchema, Target>
      : string
    : // Backward exact ref: '<-Entity'
    V extends `<-${infer Target}`
    ? Target extends keyof TSchema
      ? InferEntity<TSchema, Target>
      : string
    : // Forward fuzzy ref: '~>Entity'
    V extends `~>${infer Target}`
    ? Target extends keyof TSchema
      ? InferEntity<TSchema, Target>
      : string
    : // Backward fuzzy ref: '<~Entity'
    V extends `<~${infer Target}`
    ? Target extends keyof TSchema
      ? InferEntity<TSchema, Target>
      : string
    : // Dotted relation: 'Entity.field'
    V extends `${infer Type}.${string}`
    ? Type extends keyof TSchema
      ? InferEntity<TSchema, Type>
      : unknown
    : // Array suffix: 'Type[]'
    V extends `${infer Type}[]`
    ? Type extends keyof TSchema
      ? InferEntity<TSchema, Type>[]
      : FieldToTS<Type>[]
    : // Optional suffix: 'Type?'
    V extends `${infer Type}?`
    ? FieldToTS<Type> | undefined
    : // Union string: 'A | B | C'
    V extends `${string} | ${string}`
    ? ParseUnion<V>
    : // Plain field type
      FieldToTS<V>

/**
 * Infer entity type from schema definition
 */
export type InferEntity<TSchema extends DatabaseSchema, TEntity extends keyof TSchema> = {
  $id: string
  $type: TEntity
} & {
  [K in keyof TSchema[TEntity]]: TSchema[TEntity][K] extends readonly [infer Inner extends string] // Tuple types like ['string'] or ['->Entity']
    ? InferFieldValue<TSchema, Inner> extends infer R
      ? R[]
      : never
    : TSchema[TEntity][K] extends [infer Inner extends string]
    ? InferFieldValue<TSchema, Inner> extends infer R
      ? R[]
      : never
    : // String field definitions
    TSchema[TEntity][K] extends string
    ? InferFieldValue<TSchema, TSchema[TEntity][K]>
    : unknown
}

// =============================================================================
// Typed Operations
// =============================================================================

/**
 * Operations available on each entity type
 */
export interface EntityOperations<T> {
  /** Get an entity by ID */
  get(id: string): Promise<T | null>

  /** List all entities */
  list(options?: ListOptions): Promise<T[]>

  /** Find entities matching criteria */
  find(where: Partial<T>): Promise<T[]>

  /** Search entities */
  search(query: string, options?: SearchOptions): Promise<T[]>

  /** Create a new entity */
  create(data: Omit<T, '$id' | '$type'>): Promise<T>
  create(id: string, data: Omit<T, '$id' | '$type'>): Promise<T>

  /** Update an entity */
  update(id: string, data: Partial<Omit<T, '$id' | '$type'>>): Promise<T>

  /** Upsert an entity */
  upsert(id: string, data: Omit<T, '$id' | '$type'>): Promise<T>

  /** Delete an entity */
  delete(id: string): Promise<boolean>

  /** Iterate over entities */
  forEach(callback: (entity: T) => void | Promise<void>): Promise<void>
  forEach(options: ListOptions, callback: (entity: T) => void | Promise<void>): Promise<void>

  /** Semantic search */
  semanticSearch?(
    query: string,
    options?: SemanticSearchOptions
  ): Promise<Array<T & { $score: number }>>

  /** Hybrid search */
  hybridSearch?(
    query: string,
    options?: HybridSearchOptions
  ): Promise<
    Array<T & { $rrfScore: number; $ftsRank: number; $semanticRank: number; $score: number }>
  >

  /** Create draft entity */
  draft?(data: Partial<Omit<T, '$id' | '$type'>>, options?: DraftOptions): Promise<Draft<T>>

  /** Resolve draft entity */
  resolve?(draft: Draft<T>, options?: ResolveOptions): Promise<Resolved<T>>
}

/**
 * Operations with promise pipelining support
 *
 * Query methods return DBPromise for chainable operations:
 * - `.map()` with batch optimization
 * - `.filter()`, `.sort()`, `.limit()`
 * - Property access tracking for projections
 *
 * @example
 * ```ts
 * // Chain without await
 * const leads = db.Lead.list()
 * const qualified = await leads
 *   .filter(l => l.score > 80)
 *   .map(l => ({ name: l.name, company: l.company }))
 *
 * // Batch relationship loading
 * const orders = await db.Order.list().map(o => ({
 *   order: o,
 *   customer: o.customer,  // Batch loaded!
 * }))
 * ```
 */
export interface PipelineEntityOperations<T> {
  /** Get an entity by ID */
  get(id: string): DBPromise<T | null>

  /** List all entities */
  list(options?: ListOptions): DBPromise<T[]>

  /** Find entities matching criteria */
  find(where: Partial<T>): DBPromise<T[]>

  /** Search entities */
  search(query: string, options?: SearchOptions): DBPromise<T[]>

  /** Get first matching entity */
  first(): DBPromise<T | null>

  /** Create a new entity */
  create(data: Omit<T, '$id' | '$type'>, options?: CreateEntityOptions): Promise<T | Draft<T>>
  create(
    id: string,
    data: Omit<T, '$id' | '$type'>,
    options?: CreateEntityOptions
  ): Promise<T | Draft<T>>

  /**
   * Create a draft entity with natural language placeholders for references
   *
   * The draft phase generates entity content but leaves relationship fields
   * as natural language descriptions that will be resolved later.
   *
   * @example
   * ```ts
   * const draft = await db.Startup.draft({ name: 'Acme' })
   * // draft.idea contains natural language like "A revolutionary SaaS idea"
   * // draft.$refs.idea contains reference spec for resolution
   * ```
   */
  draft(data: Partial<Omit<T, '$id' | '$type'>>, options?: DraftOptions): Promise<Draft<T>>

  /**
   * Resolve a draft entity by converting natural language references to entity IDs
   *
   * The resolve phase creates or matches related entities and replaces
   * natural language placeholders with actual entity IDs.
   *
   * @example
   * ```ts
   * const draft = await db.Startup.draft({ name: 'Acme' })
   * const resolved = await db.Startup.resolve(draft)
   * // resolved.idea is now an actual entity ID
   * ```
   */
  resolve(draft: Draft<T>, options?: ResolveOptions): Promise<Resolved<T>>

  /** Update an entity */
  update(id: string, data: Partial<Omit<T, '$id' | '$type'>>): Promise<T>

  /** Upsert an entity */
  upsert(id: string, data: Omit<T, '$id' | '$type'>): Promise<T>

  /** Delete an entity */
  delete(id: string): Promise<boolean>

  /**
   * Process each entity with concurrency control, progress tracking, and error handling
   *
   * Designed for large-scale operations like AI generations or workflows.
   *
   * @example
   * ```ts
   * // Simple iteration
   * await db.Lead.forEach(lead => console.log(lead.name))
   *
   * // With AI and concurrency
   * const result = await db.Lead.forEach(async lead => {
   *   const analysis = await ai`analyze ${lead}`
   *   await db.Lead.update(lead.$id, { analysis })
   * }, {
   *   concurrency: 10,
   *   onProgress: p => console.log(`${p.completed}/${p.total}`),
   * })
   *
   * // With error handling
   * await db.Order.forEach(async order => {
   *   await sendInvoice(order)
   * }, {
   *   maxRetries: 3,
   *   onError: (err, order) => err.code === 'RATE_LIMIT' ? 'retry' : 'continue',
   * })
   * ```
   */
  forEach<U>(
    callback: (entity: T, index: number) => U | Promise<U>,
    options?: ForEachOptions<T>
  ): Promise<ForEachResult>

  /**
   * Semantic search using embedding similarity
   *
   * @example
   * ```ts
   * const results = await db.Document.semanticSearch('deep learning neural networks')
   * // Returns documents with $score field sorted by similarity
   * ```
   */
  semanticSearch(
    query: string,
    options?: SemanticSearchOptions
  ): Promise<Array<T & { $score: number }>>

  /**
   * Hybrid search combining FTS and semantic search with RRF scoring
   *
   * @example
   * ```ts
   * const results = await db.Post.hybridSearch('React useState')
   * // Returns posts with $rrfScore, $ftsRank, $semanticRank fields
   * ```
   */
  hybridSearch(
    query: string,
    options?: HybridSearchOptions
  ): Promise<
    Array<T & { $rrfScore: number; $ftsRank: number; $semanticRank: number; $score: number }>
  >
}

export interface ListOptions {
  where?: Record<string, unknown>
  orderBy?: string
  order?: 'asc' | 'desc'
  limit?: number
  offset?: number
  /**
   * Suppress errors and return empty array instead of throwing.
   * Useful for graceful degradation when the database is unavailable.
   */
  suppressErrors?: boolean
  /**
   * Error handler callback. If provided, errors are passed to this callback
   * instead of being thrown. The callback can return a fallback value.
   */
  onError?: (error: Error) => unknown[] | void
}

export interface SearchOptions extends ListOptions {
  fields?: string[]
  minScore?: number
}

/**
 * Options for semantic search
 */
export interface SemanticSearchOptions {
  /** Minimum similarity score (0-1) */
  minScore?: number
  /** Maximum number of results */
  limit?: number
}

/**
 * Options for hybrid search (FTS + semantic)
 */
export interface HybridSearchOptions {
  /** Minimum similarity score for semantic results */
  minScore?: number
  /** Maximum number of results */
  limit?: number
  /** Offset for pagination */
  offset?: number
  /** RRF k parameter (default: 60) */
  rrfK?: number
  /** Weight for FTS results (default: 0.5) */
  ftsWeight?: number
  /** Weight for semantic results (default: 0.5) */
  semanticWeight?: number
}

/**
 * Embedding configuration for a specific entity type
 */
export interface EmbeddingTypeConfig {
  /** Fields to embed (defaults to text/markdown fields) */
  fields?: string[]
}

// EmbeddingsConfig is imported from semantic.ts

/**
 * DB Options for configuring embeddings and other settings
 */
export interface DBOptions {
  /** Embedding configuration per type */
  embeddings?: EmbeddingsConfig
  /**
   * Database provider instance or factory function.
   * When provided, this provider is used instead of the global provider.
   * This enables dependency injection for testing and isolated DB instances.
   *
   * @example
   * ```ts
   * // Direct provider instance
   * const db = DB(schema, { provider: myProvider })
   *
   * // Lazy factory function (created on first use)
   * const db = DB(schema, { provider: () => createMyProvider() })
   * ```
   */
  provider?: DBProvider | (() => DBProvider) | (() => Promise<DBProvider>)
  /**
   * AI generation configuration.
   * When provided, these settings are used instead of the global aiConfig.
   * This enables dependency injection for testing and isolated DB instances.
   *
   * @example
   * ```ts
   * const db = DB(schema, {
   *   aiGeneration: {
   *     model: 'gpt-4',
   *     enabled: true,
   *     onGenerate: (details) => console.log('Generated:', details)
   *   }
   * })
   * ```
   */
  aiGeneration?: Partial<AIGenerationConfig>
  /**
   * Find-or-create similarity thresholds, for every type and per target type.
   * A type's own `$fuzzyThreshold` / `$judgeFloor` win over these; these win
   * over the embedding provider's calibrated, model-specific defaults.
   *
   * @example
   * ```ts
   * DB(schema, { matching: { find: 0.86, judgeFloor: 0.78, types: { Verb: { find: 0.9 } } } })
   * ```
   */
  matching?: MatchingConfig
  /**
   * The judge for `~>` resolution: shown the proposal and the top k
   * candidates, it decides same / none / unsure where the gate would
   * otherwise escalate for want of adjudication (an uncalibrated embedder,
   * or a best match in the judge band). Guardrails and the budget go in
   * `judging`; every judged resolution writes a Decision record through the
   * provider. See src/adjudicate.ts for the standalone resolver.
   */
  judge?: Judge
  /** Guardrails and budget for {@link judge}. */
  judging?: Omit<JudgingConfig, 'judge'>
  /**
   * The embedding provider find-or-create uses. On a provider that embeds
   * (memory, TSV) it is installed there unless that provider already has one;
   * on a live vector adapter (Postgres, ClickHouse, DO) it embeds the query for
   * the vector tier and each minted record. With none, no embedding call is
   * made anywhere and matching is by exact key and normalised name.
   */
  embeddingProvider?: EmbeddingProvider
}

// =============================================================================
// Database Client Type
// =============================================================================
// NOTE: NLQueryResult and NLQueryFn types are imported from ./schema/types.js
// and re-exported via ./schema/index.js for the public API

/**
 * Typed database client based on schema
 *
 * Entity operations return DBPromise for chainable queries:
 * ```ts
 * const { db } = DB({ Lead: { name: 'string', company: 'Company.leads' } })
 *
 * // Chain without await
 * const leads = db.Lead.list()
 * const qualified = await leads.filter(l => l.score > 80)
 *
 * // Batch relationship loading
 * const withCompanies = await leads.map(l => ({
 *   lead: l,
 *   company: l.company,  // Batch loaded!
 * }))
 * ```
 */
/**
 * Extract a Noun's `$generation` policy from its raw schema literal (aip-jo1o.2).
 * Absent/non-literal → `'auto'` (the default open-generation policy).
 */
export type ExtractGenerationPolicy<TEntitySchema> = TEntitySchema extends {
  $generation: infer P
}
  ? P extends GenerationPolicy
    ? P
    : 'auto'
  : 'auto'

/**
 * The net-new semantic-identity verbs the per-Noun proxy gains (aip-jo1o.2),
 * type-gated by the Noun's `$generation` policy. `findOrCreate` is always present;
 * `generate` / `findOrGenerate` are present only when the policy is not `'never'`
 * (a Noun with a real-world referent must never be fabricated). The existing
 * `find(where)` / `create` / `get` / `list` / `search` / `upsert` come from
 * {@link PipelineEntityOperations}; these are additive.
 */
export type SemanticIdentityVerbs<
  T extends Record<string, unknown>,
  TGen extends GenerationPolicy
> = {
  /** find ?? create — gate-routed (link reuses the canonical, mint persists). */
  findOrCreate(input: {
    text: string
    key?: string
    mode?: GateMode
    data: Omit<T, '$id' | '$type'>
    closedPool?: boolean
    provenance?: string
    onEscalate?: 'throw' | 'mint' | 'skip'
  }): Promise<FindOrCreateResult>
} & (TGen extends 'never'
  ? Record<never, never>
  : {
      /** LLM-author then persist a new entity from a seed. */
      generate(seed: Partial<Omit<T, '$id' | '$type'>>): Promise<T>
      /** find ?? generate — CREATE authors the entity via the LLM. */
      findOrGenerate(input: {
        text: string
        key?: string
        mode?: GateMode
        seed: Partial<Omit<T, '$id' | '$type'>>
        closedPool?: boolean
        provenance?: string
        onEscalate?: 'throw' | 'mint' | 'skip'
      }): Promise<FindOrCreateResult>
    })

export type TypedDB<TSchema extends DatabaseSchema> = {
  [K in keyof TSchema]: PipelineEntityOperations<InferEntity<TSchema, K>> &
    SemanticIdentityVerbs<
      InferEntity<TSchema, K> & Record<string, unknown>,
      ExtractGenerationPolicy<TSchema[K]>
    > &
    NLQueryFn<InferEntity<TSchema, K>>
} & {
  /** The parsed schema */
  readonly $schema: ParsedSchema

  /** Get any entity by URL */
  get(url: string): Promise<unknown>

  /** Search across all entities */
  search(query: string, options?: SearchOptions): Promise<unknown[]>

  /** Count entities of a type */
  count(type: string, where?: Record<string, unknown>): Promise<number>

  /** Iterate over entities with a callback */
  forEach(
    options: { type: string; where?: Record<string, unknown>; concurrency?: number },
    callback: (entity: unknown) => void | Promise<void>
  ): Promise<void>

  /** Set entity data by ID (creates or replaces) */
  set(type: string, id: string, data: Record<string, unknown>): Promise<unknown>

  /** Generate entities using AI */
  generate(options: GenerateOptions): Promise<unknown | { id: string }>

  /**
   * Natural language query across all types
   *
   * @example
   * ```ts
   * const results = await db`what orders are pending for customers in california?`
   * const results = await db`show me joe's recent activity`
   * const results = await db`what changed in the last hour?`
   * ```
   */
  ask: NLQueryFn

  /**
   * Global semantic search across all entity types
   *
   * @example
   * ```ts
   * const results = await db.semanticSearch('artificial intelligence')
   * // Returns results from all types with $type and $score fields
   * ```
   */
  semanticSearch(
    query: string,
    options?: SemanticSearchOptions
  ): Promise<Array<{ $id: string; $type: string; $score: number; [key: string]: unknown }>>

  /**
   * Subscribe to database events (draft, resolve, create, update, delete)
   *
   * @example
   * ```ts
   * db.on('draft', (entity) => console.log('Draft created:', entity.$type))
   * db.on('resolve', (entity) => console.log('Entity resolved:', entity.$type))
   * db.on('Post.created', (event) => console.log('Post created'))
   * ```
   */
  on(event: string, handler: (data: unknown) => void): () => void
}

/**
 * Options for AI-powered entity generation
 */
export interface GenerateOptions {
  type: string
  count?: number
  data?: Record<string, unknown>
  mode?: 'sync' | 'background'
}

// =============================================================================
// Events API (Actor-Event-Object-Result pattern)
// =============================================================================

/**
 * Actor data - who performed the action
 *
 * @example
 * ```ts
 * const actorData: ActorData = {
 *   name: 'John Doe',
 *   email: 'john@example.com',
 *   org: 'Acme Corp',
 *   role: 'admin',
 * }
 * ```
 */
export interface ActorData {
  /** Actor's display name */
  name?: string
  /** Actor's email */
  email?: string
  /** Actor's organization */
  org?: string
  /** Actor's role or access level */
  role?: string
  /** Additional actor metadata */
  [key: string]: unknown
}

/**
 * Event data structure - Actor-Event-Object-Result pattern
 *
 * Following ActivityStreams semantics:
 * - Actor: Who did it (user, system, agent)
 * - Event: What happened (created, updated, published)
 * - Object: What it was done to (the entity)
 * - Result: What was the outcome (optional)
 *
 * @example
 * ```ts
 * const event: DBEvent = {
 *   id: '01HGXYZ...',
 *   actor: 'user:john',
 *   actorData: { name: 'John Doe', email: 'john@example.com' },
 *   event: 'Post.published',
 *   object: 'https://example.com/Post/hello-world',
 *   objectData: { title: 'Hello World' },
 *   result: 'https://example.com/Publication/123',
 *   resultData: { url: 'https://blog.example.com/hello-world' },
 *   timestamp: new Date(),
 * }
 * ```
 */
export interface DBEvent {
  /** Unique event ID (ULID recommended) */
  id: string
  /** Actor identifier (user:id, system, agent:name) */
  actor: string
  /** Actor metadata */
  actorData?: ActorData
  /** Event type (Entity.action format, e.g., Post.created) */
  event: string
  /** Object URL/identifier that was acted upon */
  object?: string
  /** Object data snapshot at time of event */
  objectData?: Record<string, unknown>
  /** Result URL/identifier (outcome of the action) */
  result?: string
  /** Result data */
  resultData?: Record<string, unknown>
  /** Additional metadata */
  meta?: Record<string, unknown>
  /** When the event occurred */
  timestamp: Date

  // Legacy compatibility (deprecated)
  /** @deprecated Use 'event' instead */
  type?: string
  /** @deprecated Use 'objectData' instead */
  data?: unknown
  /** @deprecated Use 'object' instead */
  url?: string
}

/**
 * Options for creating an event
 */
export interface CreateEventOptions {
  /** Actor identifier */
  actor: string
  /** Actor metadata */
  actorData?: ActorData
  /** Event type */
  event: string
  /** Object URL/identifier */
  object?: string
  /** Object data */
  objectData?: Record<string, unknown>
  /** Result URL/identifier */
  result?: string
  /** Result data */
  resultData?: Record<string, unknown>
  /** Additional metadata */
  meta?: Record<string, unknown>
}

/**
 * Events API for subscribing to and emitting events
 */
export interface EventsAPI {
  /** Subscribe to events matching a pattern */
  on(pattern: string, handler: (event: DBEvent) => void | Promise<void>): () => void

  /** Emit an event using Actor-Event-Object-Result pattern */
  emit(options: CreateEventOptions): Promise<DBEvent>

  /** Emit a simple event (legacy compatibility) */
  emit(type: string, data: unknown): Promise<DBEvent>

  /** List events with optional filters */
  list(options?: {
    event?: string
    actor?: string
    object?: string
    since?: Date
    until?: Date
    limit?: number
    /** @deprecated Use 'event' instead */
    type?: string
  }): Promise<DBEvent[]>

  /** Replay events through a handler */
  replay(options: {
    event?: string
    actor?: string
    since?: Date
    handler: (event: DBEvent) => void | Promise<void>
    /** @deprecated Use 'event' instead */
    type?: string
  }): Promise<void>
}

// =============================================================================
// Actions API (Linguistic Verb Pattern)
// =============================================================================

/**
 * Action data structure for durable execution
 *
 * Uses linguistic verb conjugations for semantic clarity:
 * - act: Present tense 3rd person (creates, publishes)
 * - action: Base verb form (create, publish)
 * - activity: Gerund/progressive (creating, publishing)
 *
 * @example
 * ```ts
 * const action: DBAction = {
 *   id: '01HGXYZ...',
 *   actor: 'user:john',
 *   actorData: { name: 'John Doe' },
 *   // Verb conjugations
 *   act: 'generates',        // Present tense: "system generates posts"
 *   action: 'generate',      // Base form for lookups
 *   activity: 'generating',  // Progressive: "currently generating posts"
 *   // Target
 *   object: 'Post',
 *   objectData: { count: 100 },
 *   // Status
 *   status: 'active',
 *   progress: 50,
 *   total: 100,
 *   // Result
 *   result: { created: 50 },
 *   timestamp: new Date(),
 * }
 * ```
 */
export interface DBAction {
  /** Unique action ID (ULID recommended) */
  id: string

  /** Actor identifier (user:id, system, agent:name) */
  actor: string
  /** Actor metadata */
  actorData?: ActorData

  /** Present tense 3rd person verb (creates, publishes, generates) */
  act: string
  /** Base verb form - imperative (create, publish, generate) */
  action: string
  /** Gerund/progressive form (creating, publishing, generating) */
  activity: string

  /** Object being acted upon (type name or URL) */
  object?: string
  /** Object data/parameters for the action */
  objectData?: Record<string, unknown>

  /** Action status */
  status: 'pending' | 'active' | 'completed' | 'failed' | 'cancelled'

  /** Current progress count */
  progress?: number
  /** Total items to process */
  total?: number

  /** Result data on completion */
  result?: Record<string, unknown>
  /** Error message on failure */
  error?: string

  /** Additional metadata */
  meta?: Record<string, unknown>

  /** When the action was created */
  createdAt: Date
  /** When the action started executing */
  startedAt?: Date
  /** When the action completed/failed */
  completedAt?: Date

  // Legacy compatibility (deprecated)
  /** @deprecated Use 'action' instead */
  type?: string
  /** @deprecated Use 'objectData' instead */
  data?: unknown
}

/**
 * Options for creating an action
 */
export interface CreateActionOptions {
  /** Actor identifier */
  actor: string
  /** Actor metadata */
  actorData?: ActorData
  /** Base verb (will auto-conjugate to act/activity) */
  action: string
  /** Object being acted upon */
  object?: string
  /** Object data/parameters */
  objectData?: Record<string, unknown>
  /** Total items for progress tracking */
  total?: number
  /** Additional metadata */
  meta?: Record<string, unknown>

  // Legacy compatibility
  /** @deprecated Use 'action' instead */
  type?: string
  /** @deprecated Use 'objectData' instead */
  data?: unknown
}

/**
 * Actions API for durable execution tracking
 *
 * @example
 * ```ts
 * // Create an action with verb conjugation
 * const action = await actions.create({
 *   actor: 'system',
 *   action: 'generate',  // auto-conjugates to act='generates', activity='generating'
 *   object: 'Post',
 *   objectData: { count: 100 },
 *   total: 100,
 * })
 *
 * // Update progress
 * await actions.update(action.id, { progress: 50 })
 *
 * // Complete with result
 * await actions.update(action.id, {
 *   status: 'completed',
 *   result: { created: 100 },
 * })
 * ```
 */
export interface ActionsAPI {
  /** Create a new action (auto-conjugates verb forms) */
  create(options: CreateActionOptions): Promise<DBAction>

  /** Create with legacy format (deprecated) */
  create(data: { type: string; data: unknown; total?: number }): Promise<DBAction>

  /** Get an action by ID */
  get(id: string): Promise<DBAction | null>

  /** Update action progress/status */
  update(
    id: string,
    updates: Partial<Pick<DBAction, 'status' | 'progress' | 'result' | 'error'>>
  ): Promise<DBAction>

  /** List actions with optional filters */
  list(options?: {
    status?: DBAction['status']
    action?: string
    actor?: string
    object?: string
    since?: Date
    until?: Date
    limit?: number
    /** @deprecated Use 'action' instead */
    type?: string
  }): Promise<DBAction[]>

  /** Retry a failed action */
  retry(id: string): Promise<DBAction>

  /** Cancel a pending/active action */
  cancel(id: string): Promise<void>

  /** Conjugate a verb to get all forms */
  conjugate(action: string): Verb
}

// =============================================================================
// Artifacts API
// =============================================================================

/**
 * Artifact data structure for cached content
 */
export interface DBArtifact {
  url: string
  type: string
  sourceHash: string
  content: unknown
  metadata?: Record<string, unknown>
  createdAt: Date
}

/**
 * Artifacts API for cached embeddings and computed content
 */
export interface ArtifactsAPI {
  /** Get an artifact by URL and type */
  get(url: string, type: string): Promise<DBArtifact | null>

  /** Set an artifact */
  set(
    url: string,
    type: string,
    data: { content: unknown; sourceHash: string; metadata?: Record<string, unknown> }
  ): Promise<void>

  /** Delete an artifact */
  delete(url: string, type?: string): Promise<void>

  /** List artifacts for a URL */
  list(url: string): Promise<DBArtifact[]>
}

// =============================================================================
// Nouns API
// =============================================================================

/**
 * Nouns API for type introspection
 */
export interface NounsAPI {
  /** Get a noun definition by type name */
  get(name: string): Promise<Noun | null>

  /** List all noun definitions */
  list(): Promise<Noun[]>

  /** Define a new noun */
  define(noun: Noun): Promise<void>
}

// =============================================================================
// Verbs API
// =============================================================================

/**
 * Verbs API for action introspection
 */
export interface VerbsAPI {
  /** Get a verb definition by action name */
  get(action: string): Verb | null

  /** List all verb definitions */
  list(): Verb[]

  /** Define a new verb */
  define(verb: Verb): void

  /** Conjugate a verb from base form */
  conjugate(action: string): Verb
}

// =============================================================================
// DB Result Type
// =============================================================================

/**
 * Result of DB() factory - supports both direct and destructured usage
 *
 * @example
 * ```ts
 * // Direct usage - everything on one object
 * const db = DB(schema)
 * db.User.create(...)      // entity operations
 * db.events.on(...)        // events API
 * db.actions.create(...)   // actions API
 *
 * // Destructured usage - cleaner separation
 * const { db, events, actions } = DB(schema)
 * db.User.create(...)      // just entity ops
 * events.on(...)           // separate events
 * ```
 */
export type DBResult<TSchema extends DatabaseSchema> = TypedDB<TSchema> & {
  /** Self-reference for destructuring - same as the parent object but cleaner semantically */
  db: TypedDB<TSchema>

  /** Event subscription and emission */
  events: EventsAPI

  /** Durable action execution */
  actions: ActionsAPI

  /** Cached embeddings and computed content */
  artifacts: ArtifactsAPI

  /** Type introspection */
  nouns: NounsAPI

  /** Action introspection */
  verbs: VerbsAPI

  /** EventBridge for Cloudflare Queues integration */
  eventBridge: EventBridgeAPI

  /**
   * Find-or-create escalations: `~>` proposals the gate quarantined (left
   * unresolved, nothing minted), listed for review.
   */
  escalations: EscalationsAPI
}

// =============================================================================
// Natural Language Query Implementation
// =============================================================================
// NOTE: NLQueryGenerator, NLQueryContext, NLQueryPlan types are imported from ./schema/types.js
// and re-exported via ./schema/index.js for the public API
// The functions below maintain local state and bridge to the module state in schema/nl-query.ts

let nlQueryGenerator: NLQueryGenerator | null = null

/**
 * Set the AI generator for natural language queries
 *
 * @example
 * ```ts
 * import { generate } from 'ai-functions'
 *
 * setNLQueryGenerator(async (prompt, context) => {
 *   return generate({
 *     prompt: `Given this schema: ${JSON.stringify(context.types)}
 *              Answer this question: ${prompt}
 *              Return a query plan as JSON.`,
 *     schema: NLQueryPlanSchema
 *   })
 * })
 * ```
 */
export function setNLQueryGenerator(generator: NLQueryGenerator): void {
  nlQueryGenerator = generator
  // Bridge to schema/nl-query.ts module state so extracted modules share the same generator
  setModuleNLQueryGenerator(generator as import('./schema/types.js').NLQueryGenerator)
}

/**
 * Get the currently configured NL query generator
 */
export function getNLQueryGenerator(): NLQueryGenerator | null {
  return nlQueryGenerator
}

/**
 * Build schema context for NL queries
 */
export function buildNLQueryContext(schema: ParsedSchema, targetType?: string): NLQueryContext {
  const types: NLQueryContext['types'] = []

  for (const [name, entity] of schema.entities) {
    const fields: string[] = []
    const relationships: NLQueryContext['types'][0]['relationships'] = []

    for (const [fieldName, field] of entity.fields) {
      if (field.isRelation && field.relatedType) {
        relationships.push({
          name: fieldName,
          to: field.relatedType,
          cardinality: field.isArray ? 'many' : 'one',
        })
      } else {
        fields.push(fieldName)
      }
    }

    const meta = getTypeMeta(name)
    types.push({
      name,
      singular: meta.singular,
      plural: meta.plural,
      fields,
      relationships,
    })
  }

  return { types, ...(targetType !== undefined && { targetType }) }
}

/**
 * Execute a natural language query
 */
export async function executeNLQuery<T>(
  question: string,
  schema: ParsedSchema,
  targetType?: string
): Promise<NLQueryResult<T>> {
  // Import applyFilters for MongoDB-style filter support
  const { applyFilters } = await import('./schema/nl-query-generator.js')

  // If no AI generator configured, fall back to search
  if (!nlQueryGenerator) {
    const provider = await providerFor(schema)
    const results: T[] = []

    // Simple heuristic for common "list all" patterns in fallback mode
    const lowerQuestion = question.toLowerCase().trim()
    const isListAllQuery =
      /^(show|list|get|find|display)\s+(all|every|the)?\s*/i.test(lowerQuestion) ||
      lowerQuestion === '' ||
      /\ball\b/i.test(lowerQuestion)

    if (targetType) {
      if (isListAllQuery) {
        const listResults = await provider.list(targetType)
        results.push(...(listResults as T[]))
      } else {
        const searchResults = await provider.search(targetType, question)
        results.push(...(searchResults as T[]))
      }
    } else {
      for (const [typeName] of schema.entities) {
        if (isListAllQuery) {
          const listResults = await provider.list(typeName)
          results.push(...(listResults as T[]))
        } else {
          const searchResults = await provider.search(typeName, question)
          results.push(...(searchResults as T[]))
        }
      }
    }

    return {
      interpretation: `Search for "${question}"`,
      confidence: 0.5,
      results,
      explanation: 'Fallback to keyword search (no AI generator configured)',
    }
  }

  // Build context and get AI-generated query plan
  const context = buildNLQueryContext(schema, targetType)
  const plan = await nlQueryGenerator(question, context)

  // Execute the plan
  const provider = await providerFor(schema)
  let results: T[] = []

  for (const typeName of plan.types) {
    let typeResults: Record<string, unknown>[]

    if (plan.search) {
      typeResults = await provider.search(typeName, plan.search)
    } else {
      typeResults = await provider.list(typeName)
    }

    // Apply MongoDB-style filters in memory
    if (plan.filters && Object.keys(plan.filters).length > 0) {
      typeResults = applyFilters(typeResults, plan.filters)
    }

    results.push(...(typeResults as T[]))
  }

  return {
    interpretation: plan.interpretation,
    confidence: plan.confidence,
    results,
    query: JSON.stringify({ types: plan.types, filters: plan.filters, search: plan.search }),
  }
}

/**
 * Create a natural language query function for a specific type
 */
export function createNLQueryFn<T>(schema: ParsedSchema, typeName?: string): NLQueryFn<T> {
  return async (strings: TemplateStringsArray, ...values: unknown[]) => {
    // Interpolate the template
    const question = strings.reduce((acc, str, i) => {
      return acc + str + (values[i] !== undefined ? String(values[i]) : '')
    }, '')

    return executeNLQuery<T>(question, schema, typeName)
  }
}

// =============================================================================
// Provider Interface - Delegated to schema/provider.ts
// =============================================================================
// NOTE: DBProvider interface is imported from ./schema/provider.js for internal use
// and re-exported via ./schema/index.js for the public API

// =============================================================================
// Provider Resolution
// =============================================================================

let globalProvider: DBProvider | null = null
let providerPromise: Promise<DBProvider> | null = null

/** File count threshold for suggesting ClickHouse upgrade */
const FILE_COUNT_THRESHOLD = 10_000

/**
 * Set the global database provider
 */
export function setProvider(provider: DBProvider): void {
  globalProvider = provider
  providerPromise = null
  // Bridge to schema/provider.ts module state so extracted modules share the same provider
  setModuleProvider(provider as import('./schema/provider.js').DBProvider)
}

/**
 * Parsed DATABASE_URL
 */
interface ParsedDatabaseUrl {
  provider: 'fs' | 'sqlite' | 'clickhouse' | 'memory'
  /** Content root directory */
  root: string
  /** Remote URL for Turso/ClickHouse HTTP */
  remoteUrl?: string
}

/**
 * Parse DATABASE_URL into provider type and paths
 *
 * Local storage (all use .db/ folder):
 * - `./content` → fs (default)
 * - `sqlite://./content` → sqlite stored in ./content/.db/index.sqlite
 * - `chdb://./content` → clickhouse stored in ./content/.db/clickhouse/
 *
 * Remote:
 * - `libsql://your-db.turso.io` → Turso SQLite
 * - `clickhouse://host:8123` → ClickHouse HTTP
 * - `:memory:` → in-memory
 */
function parseDatabaseUrl(url: string): ParsedDatabaseUrl {
  if (!url) return { provider: 'fs', root: './content' }

  // In-memory
  if (url === ':memory:') {
    return { provider: 'memory', root: '' }
  }

  // Remote Turso
  if (url.startsWith('libsql://') || url.includes('.turso.io')) {
    return { provider: 'sqlite', root: '', remoteUrl: url }
  }

  // Remote ClickHouse
  if (url.startsWith('clickhouse://') && url.includes(':')) {
    // clickhouse://host:port/db
    return { provider: 'clickhouse', root: '', remoteUrl: url.replace('clickhouse://', 'https://') }
  }

  // Local SQLite: sqlite://./content → ./content/.db/index.sqlite
  if (url.startsWith('sqlite://')) {
    const root = url.replace('sqlite://', '') || './content'
    return { provider: 'sqlite', root }
  }

  // Local ClickHouse (chDB): chdb://./content → ./content/.db/clickhouse/
  if (url.startsWith('chdb://')) {
    const root = url.replace('chdb://', '') || './content'
    return { provider: 'clickhouse', root }
  }

  // Default: filesystem
  return { provider: 'fs', root: url }
}

/**
 * Resolve provider from DATABASE_URL environment variable
 *
 * @example
 * ```bash
 * # Filesystem (default) - stores in ./content with .db/ metadata
 * DATABASE_URL=./content
 *
 * # Local SQLite - stores in ./content/.db/index.sqlite
 * DATABASE_URL=sqlite://./content
 *
 * # Remote Turso
 * DATABASE_URL=libsql://your-db.turso.io
 *
 * # Local ClickHouse (chDB) - stores in ./content/.db/clickhouse/
 * DATABASE_URL=chdb://./content
 *
 * # Remote ClickHouse
 * DATABASE_URL=clickhouse://localhost:8123
 *
 * # In-memory (testing)
 * DATABASE_URL=:memory:
 * ```
 */
/**
 * The provider a schema's operations use: the one passed to
 * `DB(schema, { provider })` when there is one, else the global provider
 * (setProvider / DATABASE_URL), looked up on every call as before.
 */
async function providerFor(schema: ParsedSchema): Promise<DBProvider> {
  const own = (schema as ParsedSchema & { providerResolver?: () => Promise<DBProvider> })
    .providerResolver
  const provider = await (own ? own() : resolveProvider())
  if (hasIndexedStore(provider)) await declareSchemaIndexes(provider, schema)
  return provider
}

/** Schemas whose $key / $index declarations a store has already been given. */
const declaredIndexes = new WeakMap<object, Map<ParsedSchema, Promise<void>>>()

/** Give a store the schema's declared keys and indexed fields, once per store and schema. */
function declareSchemaIndexes(
  provider: DBProvider & IndexedStore,
  schema: ParsedSchema
): Promise<void> {
  let bySchema = declaredIndexes.get(provider)
  if (!bySchema) declaredIndexes.set(provider, (bySchema = new Map()))
  let done = bySchema.get(schema)
  if (!done) {
    const specs = indexSpecsFromSchema(schema.entities)
    done = specs.length ? provider.declareIndexes(specs) : Promise.resolve()
    bySchema.set(schema, done)
  }
  return done
}

async function resolveProvider(): Promise<DBProvider> {
  if (globalProvider) return globalProvider

  if (providerPromise) return providerPromise

  providerPromise = (async () => {
    const databaseUrl =
      (typeof process !== 'undefined' && process.env?.['DATABASE_URL']) || './content'

    const parsed = parseDatabaseUrl(databaseUrl)

    switch (parsed.provider) {
      case 'memory': {
        const { createMemoryProvider } = await import('./memory-provider.js')
        globalProvider = createMemoryProvider()
        break
      }

      case 'fs': {
        try {
          // Dynamic import with runtime validation using type guard
          const fsModule = await import('@mdxdb/fs')
          if (!hasFactoryFunction(fsModule, 'createFsProvider')) {
            throw new Error('@mdxdb/fs does not export createFsProvider')
          }
          globalProvider = fsModule.createFsProvider({ root: parsed.root }) as DBProvider

          // Check file count and warn if approaching threshold
          checkFileCountThreshold(parsed.root)
        } catch (err) {
          console.warn('@mdxdb/fs not available, falling back to memory provider')
          const { createMemoryProvider } = await import('./memory-provider.js')
          globalProvider = createMemoryProvider()
        }
        break
      }

      case 'sqlite': {
        try {
          // Dynamic import with runtime validation using type guard
          const sqliteModule = await import('@mdxdb/sqlite')
          if (!hasFactoryFunction(sqliteModule, 'createSqliteProvider')) {
            throw new Error('@mdxdb/sqlite does not export createSqliteProvider')
          }

          if (parsed.remoteUrl) {
            // Remote Turso
            globalProvider = (await sqliteModule.createSqliteProvider({
              url: parsed.remoteUrl,
            })) as DBProvider
          } else {
            // Local SQLite in .db folder
            const dbPath = `${parsed.root}/.db/index.sqlite`
            globalProvider = (await sqliteModule.createSqliteProvider({
              url: `file:${dbPath}`,
            })) as DBProvider
          }
        } catch (err) {
          console.warn('@mdxdb/sqlite not available, falling back to memory provider')
          const { createMemoryProvider } = await import('./memory-provider.js')
          globalProvider = createMemoryProvider()
        }
        break
      }

      case 'clickhouse': {
        try {
          // Dynamic import with runtime validation using type guard
          const chModule = await import('@mdxdb/clickhouse')
          if (!hasFactoryFunction(chModule, 'createClickhouseProvider')) {
            throw new Error('@mdxdb/clickhouse does not export createClickhouseProvider')
          }

          if (parsed.remoteUrl) {
            // Remote ClickHouse
            globalProvider = (await chModule.createClickhouseProvider({
              mode: 'http',
              url: parsed.remoteUrl,
            })) as DBProvider
          } else {
            // Local chDB in .db folder
            const dbPath = `${parsed.root}/.db/clickhouse`
            globalProvider = (await chModule.createClickhouseProvider({
              mode: 'chdb',
              url: dbPath,
            })) as DBProvider
          }
        } catch (err) {
          console.warn('@mdxdb/clickhouse not available, falling back to memory provider')
          const { createMemoryProvider } = await import('./memory-provider.js')
          globalProvider = createMemoryProvider()
        }
        break
      }

      default: {
        const { createMemoryProvider } = await import('./memory-provider.js')
        globalProvider = createMemoryProvider()
      }
    }

    return globalProvider!
  })()

  return providerPromise
}

/**
 * Check file count and warn if approaching threshold
 */
async function checkFileCountThreshold(root: string): Promise<void> {
  try {
    const fs = await import('node:fs/promises')
    const path = await import('node:path')

    async function countFiles(dir: string): Promise<number> {
      let count = 0
      try {
        const entries = await fs.readdir(dir, { withFileTypes: true })
        for (const entry of entries) {
          if (entry.name.startsWith('.')) continue
          if (entry.isDirectory()) {
            count += await countFiles(path.join(dir, entry.name))
          } else if (entry.name.endsWith('.mdx') || entry.name.endsWith('.md')) {
            count++
          }
        }
      } catch {
        // Directory doesn't exist yet
      }
      return count
    }

    const count = await countFiles(root)
    if (count > FILE_COUNT_THRESHOLD) {
      console.warn(
        `\n⚠️  You have ${count.toLocaleString()} MDX files. ` +
          `Consider upgrading to ClickHouse for better performance:\n` +
          `   DATABASE_URL=chdb://./data/clickhouse\n`
      )
    }
  } catch {
    // Ignore errors in file counting
  }
}

// =============================================================================
// DB Factory
// =============================================================================

/**
 * Create a typed database from a schema definition
 *
 * Supports both direct usage and destructuring for flexibility:
 *
 * @example Direct usage - everything on one object
 * ```ts
 * const db = DB({
 *   Post: { title: 'string', author: 'Author.posts' },
 *   Author: { name: 'string' },
 * })
 *
 * // Entity operations
 * const post = await db.Post.create({ title: 'Hello' })
 *
 * // Events, actions, etc. are also available directly
 * db.events.on('Post.created', (event) => console.log(event))
 * db.actions.create({ type: 'generate', data: {} })
 * ```
 *
 * @example Destructured usage - cleaner separation
 * ```ts
 * const { db, events, actions, artifacts, nouns, verbs } = DB({
 *   Post: { title: 'string', author: 'Author.posts' },
 *   Author: { name: 'string' },
 * })
 *
 * // CRUD operations on db
 * const post = await db.Post.create({ title: 'Hello' })
 * await db.Post.update(post.$id, { title: 'Updated' })
 *
 * // Separate events API
 * events.on('Post.created', (event) => console.log(event))
 *
 * // Separate actions API
 * const action = await actions.create({ type: 'generate', data: {} })
 * ```
 */
export function DB<TSchema extends DatabaseSchema>(
  schema: TSchema,
  options?: DBOptions
): DBResult<TSchema> {
  const parsedSchema = parseSchema(schema)

  // Validate union types - ensure all union type references point to existing types
  // This is done here rather than in parseSchema() to allow parseSchema() to be used
  // for pure parsing tests without requiring all union types to be defined
  for (const [entityName, entity] of parsedSchema.entities) {
    for (const [fieldName, field] of entity.fields) {
      if (field.isRelation && field.operator && field.unionTypes && field.unionTypes.length > 0) {
        for (const unionType of field.unionTypes) {
          if (unionType === entityName) continue // Skip self-references
          if (!parsedSchema.entities.has(unionType)) {
            throw new Error(
              `Invalid schema: ${entityName}.${fieldName} references non-existent type '${unionType}'`
            )
          }
        }
      }
    }
  }

  // Build and set schema relation info for batch loading
  // Maps entityType -> fieldName -> relatedType
  const relationInfo = new Map<string, Map<string, string>>()
  for (const [entityName, entity] of parsedSchema.entities) {
    const fieldRelations = new Map<string, string>()
    for (const [fieldName, field] of entity.fields) {
      if (field.isRelation && field.relatedType) {
        fieldRelations.set(fieldName, field.relatedType)
      }
    }
    if (fieldRelations.size > 0) {
      relationInfo.set(entityName, fieldRelations)
    }
  }
  setSchemaRelationInfo(relationInfo)

  // Add system entities to the parsed schema (Noun, Verb, Edge)
  addSystemEntities(parsedSchema)

  // Create local getProvider function for dependency injection
  // If options.provider is provided, use it; otherwise fall back to global resolveProvider()
  let cachedProvider: DBProvider | null = null
  let localProviderPromise: Promise<DBProvider> | null = null

  async function getProvider(): Promise<DBProvider> {
    // Return cached provider if available
    if (cachedProvider) return cachedProvider

    // Return pending promise if resolution is in progress
    if (localProviderPromise) return localProviderPromise

    // Check if options.provider is provided (dependency injection)
    if (options?.provider) {
      localProviderPromise = (async () => {
        const providerOption = options.provider!
        if (typeof providerOption === 'function') {
          // It's a factory function - call it
          const result = providerOption()
          // Handle both sync and async factory functions
          cachedProvider = result instanceof Promise ? await result : result
        } else {
          // It's a direct provider instance
          cachedProvider = providerOption
        }
        return cachedProvider
      })()
      return localProviderPromise
    }

    // Fall back to global resolveProvider()
    localProviderPromise = resolveProvider().then((p) => {
      cachedProvider = p
      return p
    })
    return localProviderPromise
  }

  // An explicitly passed provider is the one every operation uses (create,
  // get, list, search, relationships, cascade, escalations), not only the
  // DB-level helpers.
  if (options?.provider) {
    ;(
      parsedSchema as ParsedSchema & { providerResolver?: () => Promise<DBProvider> }
    ).providerResolver = getProvider
  }

  // Matching thresholds and the gate's embedder travel with the parsed schema,
  // which every resolver already receives.
  if (options?.matching) {
    ;(parsedSchema as ParsedSchema & { matching?: MatchingConfig }).matching = options.matching
  }
  if (options?.judge) {
    ;(parsedSchema as ParsedSchema & { judging?: JudgingConfig }).judging = {
      ...options.judging,
      judge: options.judge,
    }
  }
  if (options?.embeddingProvider) {
    const embedder = options.embeddingProvider
    ;(parsedSchema as ParsedSchema & { embedder?: EmbeddingProvider }).embedder = embedder
    getProvider()
      .then((provider) => {
        const settable = provider as DBProvider & {
          setEmbeddingProvider?: (p: EmbeddingProvider) => void
        }
        if (
          typeof settable.setEmbeddingProvider === 'function' &&
          similarityStatus(provider).source !== 'provider'
        ) {
          settable.setEmbeddingProvider(embedder)
        }
      })
      .catch(() => {
        // Provider resolution errors surface on first use.
      })
  }

  // Configure provider with embeddings settings if provided
  if (options?.embeddings) {
    const embeddingsConfig = options.embeddings
    getProvider()
      .then((provider) => {
        if (hasEmbeddingsConfig(provider)) {
          provider.setEmbeddingsConfig(embeddingsConfig)
        } else {
          // Warn that embeddings configuration was provided but provider doesn't support it
          logWarn(
            'Embeddings configuration provided but current provider does not support semantic search. ' +
              'Embeddings will not be generated. Use a provider with embedding support (e.g., createMemoryProvider()).'
          )
        }
      })
      .catch((error) => {
        console.error('Failed to configure embeddings on provider:', error)
      })
  }

  // Collect all edge records from the schema (user-defined entities only)
  const allEdgeRecords: Array<Record<string, unknown>> = []
  for (const [entityName, entity] of parsedSchema.entities) {
    if (!SYSTEM_ENTITY_NAMES.has(entityName)) {
      const edgeRecords = createEdgeRecords(entityName, schema[entityName] ?? {}, entity)
      allEdgeRecords.push(...edgeRecords)
    }
  }

  // Collect all noun records from the schema (user-defined entities only)
  const allNounRecords: Array<Record<string, unknown>> = []
  for (const [entityName] of parsedSchema.entities) {
    if (!SYSTEM_ENTITY_NAMES.has(entityName)) {
      const nounRecord = createNounRecord(entityName, schema[entityName])
      allNounRecords.push(nounRecord)
    }
  }

  // Collect all verb records from the standard verbs
  const allVerbRecords: Array<Record<string, unknown>> = Object.values(Verbs).map((verb) => ({
    ...verb,
    $id: verb.action,
    $type: 'Verb',
  }))

  // Create Actions API early so it can be injected into entity operations
  const actionsAPI = {
    async create(options: CreateActionOptions | { type: string; data: unknown; total?: number }) {
      const provider = await getProvider()
      if (hasActionsAPI(provider)) {
        return provider.createAction(options)
      }
      throw new Error('Provider does not support actions')
    },
    async get(id: string) {
      const provider = await getProvider()
      if (hasActionsAPI(provider)) {
        return provider.getAction(id)
      }
      return null
    },
    async update(
      id: string,
      updates: Partial<Pick<DBAction, 'status' | 'progress' | 'result' | 'error'>>
    ) {
      const provider = await getProvider()
      if (hasActionsAPI(provider)) {
        return provider.updateAction(id, updates)
      }
      throw new Error('Provider does not support actions')
    },
  }

  // Create ForEachActionsAPI adapter for wrapEntityOperations
  const forEachActionsAPI: ForEachActionsAPI = {
    async create(data: { type: string; data: unknown; total?: number }) {
      const result = await actionsAPI.create(data)
      return { id: result.id }
    },
    async get(id: string) {
      return actionsAPI.get(id) as Promise<ForEachActionState | null>
    },
    async update(id: string, updates: Partial<ForEachActionState>) {
      // Filter to only the properties that actionsAPI.update accepts
      const filteredUpdates: Partial<Pick<DBAction, 'status' | 'progress' | 'result' | 'error'>> =
        {}
      if (updates.status !== undefined) filteredUpdates.status = updates.status
      if (updates.progress !== undefined) filteredUpdates.progress = updates.progress
      return actionsAPI.update(id, filteredUpdates)
    },
  }

  // Create entity operations for each type with promise pipelining
  // NOTE: Using Record<string, unknown> here because entity operations types vary by schema.
  // The actual types are determined at runtime and enforced via wrapEntityOperations.
  // Attempts to use stricter types conflict with wrapEntityOperations return type.
  const entityOperations: Record<string, unknown> = {}

  // Internal event emitter for draft/resolve events (defined early for use in entity operations)
  const eventHandlersForOps = new Map<string, Set<(data: unknown) => void>>()

  function emitInternalEventForOps(eventType: string, data: unknown): void {
    const handlers = eventHandlersForOps.get(eventType)
    if (handlers) {
      const snapshot = [...handlers]
      for (const handler of snapshot) {
        try {
          handler(data)
        } catch (e) {
          console.error(`Error in event handler for ${eventType}:`, e)
        }
      }
    }
  }

  /**
   * Make entity operations callable as a tagged template literal.
   * This allows both: db.Lead.get('id') and db.Lead`natural language query`
   */
  function makeCallableEntityOps(
    ops: Record<string, unknown>,
    entityName: string
  ): Record<string, unknown> {
    const nlQueryFn = createNLQueryFn(parsedSchema, entityName)
    const callableOps = function (strings: TemplateStringsArray, ...values: unknown[]) {
      return nlQueryFn(strings, ...values)
    }
    Object.assign(callableOps, ops)
    return callableOps as unknown as Record<string, unknown>
  }

  // Batch loading of nested relations in .map() reads this database's provider
  // and this schema's relation fields, not the global ones.
  const loadContext: BatchLoadContext = {
    provider: () => providerFor(parsedSchema),
    relations: relationInfo,
  }

  for (const [entityName, entity] of parsedSchema.entities) {
    if (entityName === 'Edge') {
      // Special handling for Edge entity - query from in-memory edge records + runtime edges
      const edgeOps = createEdgeEntityOperations(allEdgeRecords, () => providerFor(parsedSchema))
      entityOperations[entityName] = makeCallableEntityOps(
        wrapEntityOperations(entityName, edgeOps, forEachActionsAPI, loadContext) as unknown as Record<
          string,
          unknown
        >,
        entityName
      )
    } else if (entityName === 'Noun') {
      // Noun entity - auto-generated from schema entity types
      const nounOps = createNounEntityOperations(allNounRecords)
      entityOperations[entityName] = makeCallableEntityOps(
        wrapEntityOperations(entityName, nounOps, forEachActionsAPI, loadContext) as unknown as Record<
          string,
          unknown
        >,
        entityName
      )
    } else if (entityName === 'Verb') {
      // Verb entity - standard verbs with conjugation forms
      const verbOps = createVerbEntityOperations(allVerbRecords)
      entityOperations[entityName] = makeCallableEntityOps(
        wrapEntityOperations(entityName, verbOps, forEachActionsAPI, loadContext) as unknown as Record<
          string,
          unknown
        >,
        entityName
      )
    } else {
      const baseOps = createEntityOperations(entityName, entity, parsedSchema)
      // Wrap with DBPromise for chainable queries, inject actions for forEach persistence
      const wrappedOps = wrapEntityOperations(entityName, baseOps, forEachActionsAPI, loadContext)

      // Add draft and resolve with event emission
      const draftFn = async (
        data: Record<string, unknown>,
        options?: DraftOptions
      ): Promise<unknown> => {
        // baseOps.draft is defined in createEntityOperations
        if (!baseOps.draft) {
          throw new Error(`Draft method not available for ${entityName}`)
        }
        const draft = await baseOps.draft(data, options)
        // Draft objects are always Record<string, unknown> - safe to set $type
        if (draft && typeof draft === 'object' && !Array.isArray(draft)) {
          const draftRecord = draft as Record<string, unknown>
          draftRecord['$type'] = entityName
        }
        emitInternalEventForOps('draft', draft)
        return draft
      }
      wrappedOps.draft = draftFn

      const resolveFn = async (draft: unknown, options?: ResolveOptions): Promise<unknown> => {
        // baseOps.resolve is defined in createEntityOperations
        if (!baseOps.resolve) {
          throw new Error(`Resolve method not available for ${entityName}`)
        }
        // Draft<T> is always a Record with $phase - this cast is safe after validation
        const resolved = await baseOps.resolve(draft as Draft<Record<string, unknown>>, options)
        if (resolved && typeof resolved === 'object' && !Array.isArray(resolved)) {
          const resolvedRecord = resolved as Record<string, unknown>
          resolvedRecord['$type'] = entityName
        }
        emitInternalEventForOps('resolve', resolved)
        return resolved
      }
      wrappedOps.resolve = resolveFn

      // Update create to support draftOnly option and wire through draft/resolve
      const originalCreate = wrappedOps.create
      wrappedOps.create = async (...args: unknown[]): Promise<unknown> => {
        // Parse arguments - can be (data, options?) or (id, data, options?)
        // Type assertions here are necessary because variadic args are typed as unknown[]
        let data: Record<string, unknown>
        let options: CreateEntityOptions | undefined

        if (typeof args[0] === 'string') {
          // (id, data, options?) - args[1] is the data object
          data = isPlainObject(args[1]) ? args[1] : {}
          options = isPlainObject(args[2]) ? (args[2] as CreateEntityOptions) : undefined
        } else {
          // (data, options?) - args[0] is the data object
          data = isPlainObject(args[0]) ? args[0] : {}
          // Check if second arg is options (has option-like properties)
          options = isPlainObject(args[1]) ? (args[1] as CreateEntityOptions) : undefined
        }

        if (options?.draftOnly) {
          const draft = await draftFn(data)
          return draft
        }

        // Pre-generate entity ID so it's available during resolve phase
        // This allows generated child entities to reference the parent via $generatedBy.
        // A type with a declared natural key ($key) gets its keyed id instead.
        const keyedId =
          typeof args[0] === 'string'
            ? null
            : deriveKeyedId(entityName, entity.schema?.['$key'], data)
        const preGeneratedId =
          typeof args[0] === 'string' ? args[0] : keyedId ?? crypto.randomUUID()

        // The keyed record already exists: find, don't mint. Skip draft/resolve
        // (which would generate references) and let create() return it.
        if (keyedId && (await (await getProvider()).get(entityName, keyedId))) {
          return (originalCreate as (...a: unknown[]) => Promise<unknown>).call(
            wrappedOps,
            keyedId,
            data,
            { ...options, _preResolved: true }
          )
        }

        // Run draft phase first - draftFn returns an object with draft properties and emits 'draft' event
        const draftResult = await draftFn(data)
        const draft = isPlainObject(draftResult) ? draftResult : {}
        // Inject $id into draft so resolve can pass it as context to resolveReferenceSpec
        draft['$id'] = preGeneratedId

        // Always strip array forward relation refs from the draft phase.
        // When cascade is enabled, cascadeGenerate handles array relations with proper
        // depth control and cascadeTypes filtering. When cascade is not enabled,
        // array relations should not be auto-generated.
        const draftRefs = draft['$refs'] as Record<string, unknown> | undefined
        if (draftRefs) {
          for (const [refFieldName, refSpec] of Object.entries(draftRefs)) {
            if (Array.isArray(refSpec)) {
              delete draftRefs[refFieldName]
              draft[refFieldName] = undefined
            }
          }
        }

        // Then resolve - resolveFn emits 'resolve' event
        const resolveResult = await resolveFn(draft)
        const resolved = isPlainObject(resolveResult) ? resolveResult : {}
        // Create the final entity (without phase markers)
        const finalData = { ...resolved }
        delete finalData['$phase']
        delete finalData['$refs']
        delete finalData['$errors']
        delete finalData['$type']

        // Call originalCreate with the resolved data using the pre-generated ID
        // Pass _preResolved flag to skip internal draft/resolve in entity-operations.create()
        // Type assertion to Function is necessary for dynamic method call with spread args
        return (originalCreate as (...a: unknown[]) => Promise<unknown>).call(
          wrappedOps,
          preGeneratedId,
          finalData,
          { ...options, _preResolved: true }
        )
      }

      // Add seed method if entity has seed configuration
      if (entity.seedConfig) {
        const seedConfig = entity.seedConfig
        ;(wrappedOps as unknown as Record<string, unknown>)['seed'] = async (): Promise<{
          count: number
        }> => {
          const { loadSeedData } = await import('./schema/seed.js')
          const records = await loadSeedData(seedConfig)
          const provider = await getProvider()

          for (const record of records) {
            const { $id, ...data } = record
            // Upsert: check if exists, then update or create
            const existing = await provider.get(entityName, $id)
            if (existing) {
              await provider.update(entityName, $id, data as Record<string, unknown>)
            } else {
              await provider.create(entityName, $id, data as Record<string, unknown>)
            }
          }

          return { count: records.length }
        }
      }

      // ---------------------------------------------------------------------
      // Semantic-identity verbs (aip-jo1o.2): findOrCreate / generate /
      // findOrGenerate, attached alongside create/get/list/search/upsert. The
      // match-vs-mint DECISION delegates to the committed gate core (collect →
      // decide) via the live `createFindPorts` adapter over the DBProvider; the
      // generatable verbs honor the Noun's `$generation` policy (default 'auto').
      // ---------------------------------------------------------------------
      {
        const nounMeta = entity.schema as SchemaMetadata | undefined
        const generationPolicy: GenerationPolicy = nounMeta?.$generation ?? 'auto'
        const nounMode: GateMode = 'symmetric-collapse'

        // Build the live FindPorts over the resolved provider. `createDBFindBackend`
        // capability-selects the OPTIMIZED pg+ch backend (pgvector/CH ANN + ILIKE
        // keyword tier + embed-on-write) when the provider is a live vector adapter
        // (aip-jo1o.3), else the generic semanticSearch/list() fallback.
        const buildGateContext = async (): Promise<{
          backend: FindOrCreateBackend
          ports: FindPorts
        }> => {
          const keyOf = keyLookupFor(parsedSchema)
          const base = await getProvider()
          const provider = withNaturalKeys(base, keyOf)
          const backend = createDBFindBackend(provider, keyOf, gateEmbedderFor(parsedSchema))
          const band = matchBand(parsedSchema, [entityName], undefined, similarityStatus(base))
          const ports = createFindPorts(backend, { thresholds: () => band })
          return { backend, ports }
        }

        const findOrCreateVerb = async (input: {
          text: string
          key?: string
          mode?: GateMode
          data: Record<string, unknown>
          closedPool?: boolean
          provenance?: string
          onEscalate?: 'throw' | 'mint' | 'skip'
        }): Promise<FindOrCreateResult> => {
          const { backend, ports } = await buildGateContext()
          // The exact tier matches on the declared natural key when the data has it.
          const key = input.key ?? deriveKeyedId(entityName, nounMeta?.['$key'], input.data)
          const focInput: FindOrCreateInput = {
            noun: entityName,
            mode: input.mode ?? nounMode,
            text: input.text,
            data: input.data,
            ...(key !== undefined && key !== null ? { key } : {}),
            ...(input.closedPool !== undefined ? { closedPool: input.closedPool } : {}),
            ...(input.provenance !== undefined ? { provenance: input.provenance } : {}),
          }
          const opts: FindOrCreateOptions = {
            ports,
            backend,
            ...(input.onEscalate !== undefined ? { onEscalate: input.onEscalate } : {}),
          }
          return gateFindOrCreate(focInput, opts)
        }
        ;(wrappedOps as unknown as Record<string, unknown>)['findOrCreate'] = findOrCreateVerb

        // The shared CREATE-by-generation materializer: author via the cascade
        // generator, then persist. Used by both `generate` and `findOrGenerate`.
        const authorEntity = async (
          seed: Record<string, unknown>,
          noun: string
        ): Promise<Record<string, unknown>> => {
          const prompt =
            typeof seed['name'] === 'string'
              ? (seed['name'] as string)
              : typeof seed['title'] === 'string'
              ? (seed['title'] as string)
              : noun
          const generated = await generateEntity(
            noun,
            prompt,
            { parent: noun, parentData: seed },
            parsedSchema
          )
          // Seed fields win over generated defaults (explicit author intent).
          return { ...generated, ...seed }
        }

        // Generatable verbs are present at runtime only when policy !== 'never';
        // the type-gate (GeneratableVerbs) hides them at the type level too.
        if (generationPolicy !== 'never') {
          const generateVerb = async (seed: Record<string, unknown>): Promise<FoundThing> => {
            const provider = await getProvider()
            const authored = await authorEntity(seed, entityName)
            const created = await provider.create(entityName, undefined, authored)
            return created as FoundThing
          }
          ;(wrappedOps as unknown as Record<string, unknown>)['generate'] = generateVerb
        }

        const findOrGenerateVerb = async (input: {
          text: string
          key?: string
          mode?: GateMode
          seed: Record<string, unknown>
          closedPool?: boolean
          provenance?: string
          onEscalate?: 'throw' | 'mint' | 'skip'
        }): Promise<FindOrCreateResult> => {
          const { backend, ports } = await buildGateContext()
          const fogInput: FindOrGenerateInput = {
            noun: entityName,
            mode: input.mode ?? nounMode,
            text: input.text,
            seed: input.seed,
            generation: generationPolicy,
            ...(input.key !== undefined ? { key: input.key } : {}),
            ...(input.closedPool !== undefined ? { closedPool: input.closedPool } : {}),
            ...(input.provenance !== undefined ? { provenance: input.provenance } : {}),
          }
          const opts: FindOrGenerateOptions = {
            ports,
            backend,
            generate: authorEntity,
            ...(input.onEscalate !== undefined ? { onEscalate: input.onEscalate } : {}),
          }
          return gateFindOrGenerate(fogInput, opts)
        }
        // findOrGenerate is bound at runtime on every Noun: on a 'never' Noun a
        // CREATE verdict becomes ESCALATE inside the gate (generation: 'never'),
        // so it throws rather than fabricating reality. The type-gate
        // (GeneratableVerbs) hides it from the typed surface of 'never' Nouns.
        ;(wrappedOps as unknown as Record<string, unknown>)['findOrGenerate'] = findOrGenerateVerb
      }

      entityOperations[entityName] = makeCallableEntityOps(
        wrappedOps as unknown as Record<string, unknown>,
        entityName
      )
    }
  }

  // Build noun and verb definition caches
  const { nounDefinitions, verbDefinitions } = buildDefinitionCaches(parsedSchema)

  // Use the event handlers defined earlier for entity operations
  function onInternal(eventType: string, handler: (data: unknown) => void): () => void {
    if (!eventHandlersForOps.has(eventType)) {
      eventHandlersForOps.set(eventType, new Set())
    }
    eventHandlersForOps.get(eventType)!.add(handler)
    return () => {
      eventHandlersForOps.get(eventType)?.delete(handler)
    }
  }

  // Create the typed DB object
  const db = {
    $schema: parsedSchema,

    async get(url: string) {
      const provider = await getProvider()
      const parsed = parseUrl(url)
      return provider.get(parsed.type, parsed.id)
    },

    async search(query: string, options?: SearchOptions) {
      const provider = await getProvider()
      const results: unknown[] = []
      for (const [typeName] of parsedSchema.entities) {
        const typeResults = await provider.search(typeName, query, options)
        results.push(...typeResults)
      }
      return results
    },

    async semanticSearch(query: string, options?: SemanticSearchOptions) {
      const provider = await getProvider()

      if (!hasSemanticSearch(provider)) {
        throw new CapabilityNotSupportedError(
          'hasSemanticSearch',
          `Semantic search is not supported by the current provider. ` +
            `The provider does not implement the semanticSearch method required for vector similarity search.`,
          `Use the regular search() method instead, which performs basic text matching.`
        )
      }

      const results: Array<{ $id: string; $type: string; $score: number; [key: string]: unknown }> =
        []

      for (const [typeName] of parsedSchema.entities) {
        const typeResults = await provider.semanticSearch(typeName, query, options)
        results.push(...typeResults)
      }

      // Sort by score across all types
      results.sort((a, b) => b.$score - a.$score)

      // Apply limit if specified
      const limit = options?.limit ?? results.length
      return results.slice(0, limit)
    },

    async count(type: string, where?: Record<string, unknown>) {
      const provider = await getProvider()
      const results = await provider.list(type, where ? { where } : undefined)
      return results.length
    },

    async forEach(
      options: { type: string; where?: Record<string, unknown>; concurrency?: number },
      callback: (entity: unknown) => void | Promise<void>
    ) {
      const provider = await getProvider()
      const results = await provider.list(
        options.type,
        options.where ? { where: options.where } : undefined
      )
      const concurrency = options.concurrency ?? 1

      if (concurrency === 1) {
        for (const entity of results) {
          await callback(entity)
        }
      } else {
        // Process in batches with concurrency
        const { Semaphore } = await import('./memory-provider.js')
        const semaphore = new Semaphore(concurrency)
        await semaphore.map(results, callback as (item: Record<string, unknown>) => Promise<void>)
      }
    },

    async set(type: string, id: string, data: Record<string, unknown>) {
      const provider = await getProvider()
      const existing = await provider.get(type, id)
      if (existing) {
        // Replace entirely (not merge)
        return provider.update(type, id, data)
      }
      return provider.create(type, id, data)
    },

    async generate(options: GenerateOptions) {
      // Placeholder - actual AI generation would be implemented here
      // For now, just create with provided data
      const provider = await getProvider()
      if (options.mode === 'background') {
        // Return action ID for tracking
        const { createMemoryProvider } = await import('./memory-provider.js')
        const memProvider = provider as ReturnType<typeof createMemoryProvider>
        if ('createAction' in memProvider) {
          return memProvider.createAction({
            type: 'generate',
            data: options,
            total: options.count ?? 1,
          })
        }
      }
      // Sync mode - create single entity
      return provider.create(options.type, undefined, options.data ?? {})
    },

    ask: createNLQueryFn(parsedSchema),

    on: onInternal,

    ...entityOperations,
  } as TypedDB<TSchema>

  // Create sub-APIs using extracted factory functions
  const events = createEventsAPI(getProvider)
  const actions = createActionsPublicAPI(getProvider)
  const artifacts = createArtifactsAPI(getProvider)
  const escalations = createEscalationsAPI(getProvider)
  const nouns = createNounsAPI(nounDefinitions)
  const verbs = createVerbsAPI(verbDefinitions)
  const eventBridge = createEventBridge()

  // Return combined object that supports both direct usage and destructuring
  // db.User.create() works, db.events.on() works
  // const { db, events } = DB(...) also works
  return Object.assign(db, {
    db, // self-reference for destructuring
    events,
    actions,
    artifacts,
    nouns,
    verbs,
    eventBridge,
    escalations,
  }) as DBResult<TSchema>
}

/**
 * Parse a URL into type and id
 */
function parseUrl(url: string): { type: string; id: string } {
  // Handle full URLs
  if (url.includes('://')) {
    const parsed = new URL(url)
    const parts = parsed.pathname.split('/').filter(Boolean)
    return {
      type: parts[0] || '',
      id: parts.slice(1).join('/'),
    }
  }

  // Handle type/id format
  if (url.includes('/')) {
    const parts = url.split('/')
    return {
      type: parts[0]!,
      id: parts.slice(1).join('/'),
    }
  }

  // Just id
  return { type: '', id: url }
}

// =============================================================================
// Forward Exact Resolution - Auto-generate related entities
// =============================================================================

/**
 * Generate an entity based on its type and context
 *
 * For testing, generates deterministic content based on the prompt and type.
 * In production, this would integrate with AI generation.
 *
 * @param type - The type of entity to generate
 * @param prompt - Optional prompt for generation context
 * @param context - Parent context information (parent type name, parentData, and optional parentId)
 * @param schema - The parsed schema
 */
async function generateEntity(
  type: string,
  prompt: string | undefined,
  context: { parent: string; parentData: Record<string, unknown>; parentId?: string },
  schema: ParsedSchema
): Promise<Record<string, unknown>> {
  const entity = schema.entities.get(type)
  if (!entity) throw new Error(`Unknown type: ${type}`)

  // Gather context for generation
  const parentEntity = schema.entities.get(context.parent)
  // EntitySchema is Record<string, FieldDefinition | unknown> - safe to treat as Record
  const parentSchema = parentEntity?.schema ?? {}
  // Use type guard helper to safely extract schema metadata
  const instructions = getSchemaMetadata<string>(
    parentSchema as Record<string, unknown>,
    '$instructions'
  )
  const schemaContext = getSchemaMetadata<string>(
    parentSchema as Record<string, unknown>,
    '$context'
  )

  // Extract relevant parent data for context (excluding metadata fields)
  const parentContextFields: string[] = []
  for (const [key, value] of Object.entries(context.parentData)) {
    if (!key.startsWith('$') && !key.startsWith('_') && typeof value === 'string' && value) {
      parentContextFields.push(`${key}: ${value}`)
    }
  }

  // Build context string for generation
  const contextParts: string[] = []
  if (prompt && prompt.trim()) {
    contextParts.push(prompt)
  }
  if (instructions) {
    contextParts.push(instructions)
  }
  if (schemaContext) {
    contextParts.push(schemaContext)
  }
  if (parentContextFields.length > 0) {
    contextParts.push(parentContextFields.join(', '))
  }

  const fullContext = contextParts.join(' | ')

  const data: Record<string, unknown> = {}
  for (const [fieldName, field] of entity.fields) {
    if (!field.isRelation) {
      if (field.type === 'string') {
        // Generate context-aware content
        data[fieldName] = await generateValue(fieldName, type, fullContext, prompt)
      } else if (field.isArray && field.type === 'string') {
        // Generate array of strings
        data[fieldName] = [await generateValue(fieldName, type, fullContext, prompt)]
      }
    } else if (field.operator === '<-' && field.direction === 'backward') {
      // Backward relation to parent - set the parent's ID if this entity's
      // related type matches the parent type
      if (field.relatedType === context.parent && context.parentId) {
        // Store the parent ID directly - this is a reference back to the parent
        data[fieldName] = context.parentId
      }
    } else if (field.operator === '->' && field.direction === 'forward') {
      // Recursively generate nested forward exact relations
      // This handles cases like Person.bio -> Bio (single relations, not arrays)
      // Array relations are handled by resolveForwardExact or cascadeGenerate
      if (!field.isOptional && !field.isArray) {
        const nestedGenerated = await generateEntity(
          field.relatedType!,
          field.prompt,
          { parent: type, parentData: data },
          schema
        )
        // We need to create the nested entity too, but we can't do that here
        // because we don't have access to the provider yet.
        // This will be handled by resolveForwardExact when it calls us
        data[`_pending_${fieldName}`] = { type: field.relatedType!, data: nestedGenerated }
      }
    }
  }
  return data
}

/**
 * Resolve forward exact (->) fields by auto-generating related entities
 *
 * When creating an entity with a -> field, if no value is provided,
 * we auto-generate the related entity and link it.
 *
 * Returns resolved data and pending relationships that need to be created
 * after the parent entity is created (for array fields).
 *
 * @param parentId - Pre-generated ID of the parent entity, so generated children
 *                   can set backward references to it
 */
async function resolveForwardExact(
  typeName: string,
  data: Record<string, unknown>,
  entity: ParsedEntity,
  schema: ParsedSchema,
  provider: DBProvider,
  parentId: string,
  resolveOptions?: { skipArrayGeneration?: boolean }
): Promise<{
  data: Record<string, unknown>
  pendingRelations: Array<{ fieldName: string; targetType: string; targetId: string }>
}> {
  const resolved = { ...data }
  const pendingRelations: Array<{ fieldName: string; targetType: string; targetId: string }> = []

  /**
   * For union types, find which type an entity ID belongs to
   */
  async function findEntityType(id: string, types: string[]): Promise<string | null> {
    for (const type of types) {
      const entity = await provider.get(type, id)
      if (entity) return type
    }
    return null
  }

  for (const [fieldName, field] of entity.fields) {
    if (field.operator === '->' && field.direction === 'forward') {
      // Get all possible types (union types or just the single related type)
      const possibleTypes = field.unionTypes || [field.relatedType!]

      // Skip if value already provided
      if (resolved[fieldName] !== undefined && resolved[fieldName] !== null) {
        // If value is provided for array field, we still need to create relationships
        if (field.isArray && Array.isArray(resolved[fieldName])) {
          const ids = resolved[fieldName] as string[]
          const matchedTypes: string[] = []
          for (const targetId of ids) {
            // For union types, determine the actual type of each ID
            const actualType = field.unionTypes
              ? (await findEntityType(targetId, possibleTypes)) || field.relatedType!
              : field.relatedType!
            pendingRelations.push({ fieldName, targetType: actualType, targetId })
            matchedTypes.push(actualType)
          }
          // Store matched types for union type arrays
          if (field.unionTypes && matchedTypes.length > 0) {
            resolved[`${fieldName}$matchedTypes`] = matchedTypes
          }
        } else if (!field.isArray) {
          // Single value provided - for union types, determine the actual type
          const providedId = resolved[fieldName] as string
          if (field.unionTypes) {
            const actualType = await findEntityType(providedId, possibleTypes)
            if (actualType) {
              resolved[`${fieldName}$matchedType`] = actualType
            }
          }
        }
        continue
      }

      // Skip optional fields - they shouldn't auto-generate
      if (field.isOptional) continue

      if (field.isArray) {
        // When cascade is enabled, skip array generation - cascadeGenerate will handle it
        // with proper depth control
        if (resolveOptions?.skipArrayGeneration) continue

        // Forward array relation - check if we should auto-generate
        const relatedEntity = schema.entities.get(field.relatedType!)
        if (!relatedEntity) continue

        // Check if related entity has a backward ref to this type (symmetric relationship)
        let hasBackwardRef = false
        for (const [, relField] of relatedEntity.fields) {
          if (
            relField.isRelation &&
            relField.relatedType === typeName &&
            relField.direction === 'backward'
          ) {
            hasBackwardRef = true
            break
          }
        }

        // Check if related entity has required non-relation fields
        let hasRequiredScalarFields = false
        for (const [, relField] of relatedEntity.fields) {
          if (!relField.isRelation && !relField.isOptional) {
            hasRequiredScalarFields = true
            break
          }
        }

        // Decide whether to auto-generate:
        // - If there's a symmetric backward ref AND required scalars, skip (prevents duplicates)
        // - Otherwise, generate if the related entity can be meaningfully generated
        // - For union types, be more lenient to allow polymorphic generation
        const shouldSkip = hasBackwardRef && hasRequiredScalarFields
        const canGenerate =
          !shouldSkip &&
          (hasBackwardRef || // Symmetric ref without required scalars
            field.prompt || // Has a generation prompt
            field.unionTypes || // Union types should generate from first type
            !hasRequiredScalarFields) // No required fields to worry about

        if (!canGenerate) continue

        // For union types, use first type for generation
        const generateType = field.relatedType!
        // One child per seed the generator proposes for this field (zero included)
        const seeds = await generateChildSeeds({
          parentType: typeName,
          fieldName,
          relatedType: generateType,
          prompt: field.prompt,
          parentData: data,
          schema,
        })
        const childIds: string[] = []
        for (const seed of seeds) {
          const generated = await cascadeGenerateEntity(
            generateType,
            field.prompt,
            { parent: typeName, parentData: data, parentId },
            schema,
            0,
            undefined,
            seed
          )

          // Resolve any pending nested relations in the generated data
          const resolvedGenerated = await resolveNestedPending(
            generated,
            relatedEntity,
            schema,
            provider
          )
          const created = await provider.create(generateType, undefined, resolvedGenerated)
          childIds.push(created['$id'] as string)

          // Queue relationship creation for after parent entity is created
          pendingRelations.push({
            fieldName,
            targetType: generateType,
            targetId: created['$id'] as string,
          })
        }
        resolved[fieldName] = childIds

        // Store matched type for union types
        if (field.unionTypes) {
          resolved[`${fieldName}$matchedTypes`] = childIds.map(() => generateType)
        }
      } else {
        // Single non-optional forward relation - generate the related entity
        // For union types, use first type for generation
        const generateType = field.relatedType!
        const generated = await generateEntity(
          generateType,
          field.prompt,
          { parent: typeName, parentData: data, parentId },
          schema
        )

        // Resolve any pending nested relations in the generated data
        const relatedEntity = schema.entities.get(generateType)
        if (relatedEntity) {
          const resolvedGenerated = await resolveNestedPending(
            generated,
            relatedEntity,
            schema,
            provider
          )
          const created = await provider.create(generateType, undefined, resolvedGenerated)
          resolved[fieldName] = created['$id']
          // Mark this forward ref as auto-generated so hydrateEntity knows to create a proxy
          resolved[`${fieldName}$autoGenerated`] = true

          // Store matched type for union types
          if (field.unionTypes) {
            resolved[`${fieldName}$matchedType`] = generateType
          }
        }
      }
    }
  }
  return { data: resolved, pendingRelations }
}

/**
 * Recursively generate related entities through cascade relationships
 *
 * This function traverses -> and ~> array relationships and generates
 * child entities at each level, respecting depth limits and type filters.
 *
 * @param entity - The parent entity data
 * @param entityDef - The parsed entity definition
 * @param schema - The parsed schema
 * @param provider - The database provider
 * @param options - Cascade options including maxDepth and type filters
 * @param depth - Current recursion depth
 * @param progress - Progress tracking object (mutated)
 */
async function cascadeGenerate(
  entity: Record<string, unknown>,
  entityDef: ParsedEntity,
  schema: ParsedSchema,
  provider: DBProvider,
  options: CascadeOptions,
  depth: number,
  progress: CascadeProgress
): Promise<void> {
  const maxDepth = options.maxDepth ?? 3

  // Hard safety cap to prevent infinite recursion with circular schemas
  const effectiveMax = Math.min(maxDepth, DEFAULT_MAX_DEPTH)

  // Stop if we've reached max depth
  if (depth >= effectiveMax) return

  // Report progress at this depth (even if no relations to process)
  progress.currentDepth = depth
  progress.depth = depth
  options.onProgress?.({ ...progress, phase: 'generating' })

  const entityId = (entity['$id'] || entity['id']) as string

  for (const [fieldName, field] of entityDef.fields) {
    // Only cascade through forward relationships (-> or ~>) that are arrays
    // or single references that haven't been populated yet
    const isForwardRelation = field.operator === '->' || field.operator === '~>'
    const isGeneratableRelation = isForwardRelation && field.relatedType

    if (!isGeneratableRelation) continue

    // Check if this type should be cascaded (if cascadeTypes filter is set)
    if (options.cascadeTypes && !options.cascadeTypes.includes(field.relatedType!)) {
      continue
    }

    // Report progress for this type
    progress.currentDepth = depth
    progress.depth = depth
    if (field.relatedType !== undefined) {
      progress.currentType = field.relatedType
    }
    options.onProgress?.({ ...progress, phase: 'generating' })

    try {
      const relatedEntityDef = schema.entities.get(field.relatedType!)
      if (!relatedEntityDef) continue

      // Check if field already has values (from existing resolution)
      const existingValue = entity[fieldName]
      if (existingValue && Array.isArray(existingValue) && existingValue.length > 0) {
        // Already has values, cascade into each child
        for (const childId of existingValue) {
          const childData = await provider.get(field.relatedType!, childId as string)
          if (childData) {
            await cascadeGenerate(
              childData,
              relatedEntityDef,
              schema,
              provider,
              options,
              depth + 1,
              progress
            )
          }
        }
        continue
      } else if (existingValue && typeof existingValue === 'string') {
        // Single reference already populated, cascade into it
        const childData = await provider.get(field.relatedType!, existingValue)
        if (childData) {
          await cascadeGenerate(
            childData,
            relatedEntityDef,
            schema,
            provider,
            options,
            depth + 1,
            progress
          )
        }
        continue
      }

      // `~>` is find-or-create, not create: route it through the same gate as
      // direct create, so a cascade links an existing record instead of minting
      // a duplicate, and escalates instead of minting on uncertainty.
      if (field.operator === '~>') {
        await cascadeResolveFuzzy(
          entity,
          entityDef,
          fieldName,
          field,
          schema,
          provider,
          options,
          depth,
          progress
        )
        continue
      }

      // Generate new related entities
      if (field.isArray) {
        // One child per seed the generator proposes for this field (zero included)
        const seeds = await generateChildSeeds({
          parentType: entityDef.name,
          fieldName,
          relatedType: field.relatedType!,
          prompt: field.prompt,
          parentData: entity,
          schema,
        })

        for (const seed of seeds) {
          const generated = await cascadeGenerateEntity(
            field.relatedType!,
            field.prompt,
            { parent: entityDef.name, parentData: entity, parentId: entityId },
            schema,
            0,
            undefined,
            seed
          )

          const created = await provider.create(field.relatedType!, undefined, generated)

          // Update the parent entity with the new relation
          const existingIds = (entity[fieldName] as string[]) || []
          const newIds = [...existingIds, created['$id'] as string]
          await provider.update(entityDef.name, entityId, { [fieldName]: newIds })
          entity[fieldName] = newIds

          // Create relationship
          await provider.relate(
            entityDef.name,
            entityId,
            fieldName,
            field.relatedType!,
            created['$id'] as string
          )

          progress.totalEntitiesCreated++
          if (!progress.typesGenerated.includes(field.relatedType!)) {
            progress.typesGenerated.push(field.relatedType!)
          }

          // Recursively cascade into the new child
          await cascadeGenerate(
            created,
            relatedEntityDef,
            schema,
            provider,
            options,
            depth + 1,
            progress
          )
        }
      } else {
        // Generate single related entity using AI-enabled generation
        const generated = await cascadeGenerateEntity(
          field.relatedType!,
          field.prompt,
          { parent: entityDef.name, parentData: entity, parentId: entityId },
          schema
        )

        const created = await provider.create(field.relatedType!, undefined, generated)

        // Update the parent entity with the new relation
        await provider.update(entityDef.name, entityId, { [fieldName]: created['$id'] })
        entity[fieldName] = created['$id']

        progress.totalEntitiesCreated++
        if (!progress.typesGenerated.includes(field.relatedType!)) {
          progress.typesGenerated.push(field.relatedType!)
        }

        // Recursively cascade into the new child
        await cascadeGenerate(
          created,
          relatedEntityDef,
          schema,
          provider,
          options,
          depth + 1,
          progress
        )
      }
    } catch (error) {
      options.onError?.(error as Error, { type: field.relatedType!, depth })
      if (options.stopOnError) throw error
    }
  }
}

/** Look up each type's declared natural key (`$key`) in a parsed schema. */
function keyLookupFor(schema: ParsedSchema): (type: string) => unknown {
  return (type) => schema.entities.get(type)?.schema?.['$key']
}

/**
 * Resolve one unpopulated `~>` field during a cascade through the find-or-create
 * gate. The generator proposes a candidate (its name is the text the find ladder
 * searches with); the gate then decides:
 *
 * - `link` — the field points at the existing record, which is not re-cascaded
 * - `mint` — the candidate is persisted and the cascade descends into it
 * - `quarantine` — nothing is minted, the field stays unresolved, and the
 *   escalation is recorded (see {@link recordEscalation})
 */
async function cascadeResolveFuzzy(
  entity: Record<string, unknown>,
  entityDef: ParsedEntity,
  fieldName: string,
  field: ParsedField,
  schema: ParsedSchema,
  provider: DBProvider,
  options: CascadeOptions,
  depth: number,
  progress: CascadeProgress
): Promise<void> {
  // Escalated on an earlier pass: it stays unresolved until someone decides it.
  if (entity[`${fieldName}$escalated`]) return
  const generateType = (field.unionTypes || [field.relatedType!])[0]!
  if (!schema.entities.get(generateType)) return

  // An array `~>` proposes one candidate per seed; a single `~>` proposes one.
  const seeds = field.isArray
    ? await generateChildSeeds({
        parentType: entityDef.name,
        fieldName,
        relatedType: generateType,
        prompt: field.prompt,
        parentData: entity,
        schema,
      })
    : [undefined]
  for (const seed of seeds) {
    await cascadeResolveFuzzyProposal(
      entity,
      entityDef,
      fieldName,
      field,
      schema,
      provider,
      options,
      depth,
      progress,
      seed
    )
  }
}

/** Generate one `~>` proposal and resolve it through the gate (see {@link cascadeResolveFuzzy}). */
async function cascadeResolveFuzzyProposal(
  entity: Record<string, unknown>,
  entityDef: ParsedEntity,
  fieldName: string,
  field: ParsedField,
  schema: ParsedSchema,
  provider: DBProvider,
  options: CascadeOptions,
  depth: number,
  progress: CascadeProgress,
  seed: Record<string, unknown> | undefined
): Promise<void> {
  const entityId = (entity['$id'] || entity['id']) as string
  const typesToSearch = field.unionTypes || [field.relatedType!]
  const generateType = typesToSearch[0]!
  const relatedEntityDef = schema.entities.get(generateType)!
  const threshold =
    field.threshold ?? (entityDef.schema as SchemaMetadata | undefined)?.$fuzzyThreshold

  const proposal = await cascadeGenerateEntity(
    generateType,
    field.prompt,
    { parent: entityDef.name, parentData: entity, parentId: entityId },
    schema,
    0,
    undefined,
    seed
  )
  const text = primaryText(proposal) ?? field.prompt ?? fieldName
  // A declared natural key on the target: its keyed id is the first exact probe.
  const keyed = deriveKeyedId(generateType, relatedEntityDef.schema?.['$key'], proposal)

  const { verdict, match, candidates } = await resolveFuzzyTarget({
    provider,
    schema,
    typesToSearch,
    text,
    ...(threshold !== undefined ? { threshold } : {}),
    ...(keyed ? { exactIds: new Map([[generateType, keyed]]) } : {}),
    exactName: primaryText(proposal) !== undefined,
    subject: {
      proposal,
      context: {
        proposedFor: `${entityDef.name}.${fieldName}`,
        ...(field.prompt ? { prompt: field.prompt } : {}),
      },
      source: `${keySlug(entityDef.name)}:${entityId}`,
    },
  })

  if (verdict.kind === 'quarantine') {
    await recordEscalation(provider, {
      noun: generateType,
      operator: '~>',
      fromType: entityDef.name,
      fromId: entityId,
      field: fieldName,
      text,
      proposal: Object.fromEntries(
        Object.entries(proposal).filter(([k]) => !k.startsWith('_pending_'))
      ),
      candidates,
      verdict,
    })
    await provider.update(entityDef.name, entityId, { [`${fieldName}$escalated`]: true })
    entity[`${fieldName}$escalated`] = true
    return
  }

  let targetId: string
  let targetType: string
  let created: Record<string, unknown> | null = null
  if (verdict.kind === 'link' && match) {
    targetId = match.id
    targetType = match.type
  } else {
    const resolvedProposal = await resolveNestedPending(
      proposal,
      relatedEntityDef,
      schema,
      provider
    )
    created = await provider.create(generateType, undefined, {
      ...resolvedProposal,
      $generated: true,
      $generatedBy: entityId,
      $sourceField: fieldName,
    })
    targetId = created['$id'] as string
    targetType = generateType
    progress.totalEntitiesCreated++
    if (!progress.typesGenerated.includes(generateType)) progress.typesGenerated.push(generateType)
  }

  const value = field.isArray
    ? [...((entity[fieldName] as string[] | undefined) ?? []), targetId]
    : targetId
  await provider.update(entityDef.name, entityId, { [fieldName]: value })
  entity[fieldName] = value
  await provider.relate(entityDef.name, entityId, fieldName, targetType, targetId, {
    matchMode: 'fuzzy',
    ...(match ? { similarity: match.score } : {}),
  })

  // Descend into a freshly minted record only; a linked record already exists.
  if (created) {
    await cascadeGenerate(created, relatedEntityDef, schema, provider, options, depth + 1, progress)
  }
}

// =============================================================================
// findOrCreate gate adapter (aip-jo1o.1/.2/.3) — DBProvider → FindOrCreateBackend
// =============================================================================

/** The embedder `DB(schema, { embeddingProvider })` attached to the parsed schema. */
function gateEmbedderFor(schema: ParsedSchema): EmbeddingProvider | undefined {
  return (schema as ParsedSchema & { embedder?: EmbeddingProvider }).embedder
}

/**
 * The embedding socket the live backend's `embed` tier rides. Every call goes
 * to the configured embedder; with none, it returns an empty vector (the
 * vector tier then finds nothing and minting skips embed-on-write), so no
 * network call can happen. The gate mode is not applied as a text prefix:
 * prefixes are model-specific, so they belong to the embedder.
 */
function embedFnFor(embedder: EmbeddingProvider | undefined): EmbedFn {
  if (!embedder) return async () => []
  return async (text: string) => (await embedder.embedTexts([text])).embeddings[0] ?? []
}

/**
 * Adapt a {@link DBProvider} to the {@link FindOrCreateBackend} the gate adapter
 * (`createFindPorts`) drives, capability-selecting the backend (aip-jo1o.3):
 *
 *  - When the resolved provider is a live Tier-4 vector adapter (pg+pgvector / CH —
 *    detected via {@link isLiveVectorAdapter}: a `vectorSearch` method AND an
 *    advertised `vectorSearch` capability), we return the OPTIMIZED
 *    {@link createLiveDBFindBackend}: an indexed/server-narrowed exact tier, an
 *    ILIKE-keyword lexical tier, a pgvector/CH ANN vector tier (over the real
 *    `embeddings` table), and embed-on-write minting via the ai-functions
 *    embeddings socket.
 *  - Otherwise (in-memory / fs / sqlite providers) we fall back to the GENERIC
 *    backend below: it rides the provider's `semanticSearch` (when present) and an
 *    O(n) `list()` exact scan. The decision core is identical either way.
 */
function createDBFindBackend(
  provider: DBProvider,
  keyOf: (type: string) => unknown = () => undefined,
  embedder?: EmbeddingProvider
): FindOrCreateBackend {
  if (isLiveVectorAdapter(provider)) {
    return createLiveDBFindBackend({ adapter: provider, embed: embedFnFor(embedder), keyOf })
  }
  return createGenericDBFindBackend(provider, keyOf)
}

/**
 * The generic fallback {@link FindOrCreateBackend} for providers WITHOUT a live
 * Tier-4 vector adapter. The `exact` tier does a normalized name/key lookup over
 * `list()`; the `vector` tier is unused by the resolvers (they pre-rank and hand
 * the candidate to `routeFuzzyGate`). This is the pre-aip-jo1o.3 behavior, retained
 * for in-memory / fs / sqlite providers.
 */
function createGenericDBFindBackend(
  provider: DBProvider,
  keyOf: (type: string) => unknown
): FindOrCreateBackend {
  function normalizedPrimary(row: Record<string, unknown>): string {
    const primary = row['name'] ?? row['title'] ?? row['code'] ?? row['key']
    return typeof primary === 'string' ? normalizeKey(primary) : ''
  }
  return {
    async exactLookup(noun, key) {
      // A type with a declared natural key: the key is the record id (natural-key.ts).
      if (keyOf(noun) !== undefined && (await provider.get(noun, key).catch(() => null))) {
        return key
      }
      // O(n) scan over the type — the in-memory/fs providers have no key index.
      // aip-jo1o.3 replaces this with an indexed normalized-key lookup.
      const rows = await provider.list(noun)
      const hit = rows.find(
        (r) =>
          normalizedPrimary(r) === key ||
          (typeof r['key'] === 'string' && normalizeKey(r['key']) === key)
      )
      return hit ? (hit['$id'] as string) : null
    },
    async lexicalSearch() {
      // The FTS tier is folded into the provider's hybrid `semanticSearch`; a
      // dedicated lexical tier lands with the live backend (aip-jo1o.3).
      return []
    },
    async vectorSearch(noun, _embedding, _mode, limit): Promise<readonly RawHit[]> {
      // The embedding is produced inside `semanticSearch`; we never embed here.
      // This branch is unused by the resolvers (they pre-rank the candidate and
      // hand it to `routeFuzzyGate`); it backs the per-Noun verbs' query path.
      if (!hasSemanticSearch(provider)) return []
      void noun
      void limit
      return []
    },
    async embed() {
      // No standalone embed step — the provider embeds inside semanticSearch.
      return []
    },
    async create(noun, data) {
      const created = await provider.create(noun, undefined, data)
      return created as FoundThing
    },
    async get(noun, id) {
      const row = await provider.get(noun, id)
      return row ? (row as FoundThing) : null
    },
  }
}

/**
 * The calibrated band the schema operators run the gate with: `autoLink ===
 * judgeFloor === threshold` makes the gate's decision exactly `score >= threshold
 * → link, else mint`, preserving the historical `$score >= threshold` cutoff while
 * routing the decision through the committed `decide()` core (no ad-hoc compare).
 */
function gateBandFor(threshold: number): ThresholdBand {
  return { autoLink: threshold, judgeFloor: threshold }
}

/**
 * The match-vs-mint DECISION seam for the `~>`/`<~` resolvers (aip-jo1o.1). The
 * resolvers do the union-aware semantic search (which carries the matched-type /
 * fallback / score metadata), then hand the single best ranked candidate here; the
 * decision (link | mint | quarantine) comes from the committed gate core via
 * {@link routeFuzzyRef}, so the declarative operators and the imperative verbs share
 * one decision policy.
 *
 * - `candidate === null` → greenfield → the gate mints (or quarantines a closed pool).
 * - `candidate` present → a `vector`-tier hit at `candidate.score`; the gate links it
 *   iff `score >= threshold`.
 */
async function routeFuzzyGate(
  candidate: { id: string; score: number } | null,
  threshold: number,
  operator: '~>' | '<~',
  noun: string,
  closedPool: boolean
): Promise<Verdict> {
  const band = gateBandFor(threshold)
  const ports: FindPorts = {
    async exact() {
      return null
    },
    async lexical() {
      return []
    },
    async vector() {
      return candidate ? [{ id: candidate.id, score: candidate.score, exact: false }] : []
    },
    thresholds() {
      return band
    },
  }
  return routeFuzzyRef(
    { text: noun, noun, operator, ...(closedPool ? { closedPool: true } : {}) },
    ports
  )
}

/**
 * Resolve backward fuzzy (<~) fields by using semantic search to find existing entities
 *
 * The <~ operator differs from <- in that it uses semantic/fuzzy matching:
 * - Uses AI/embedding-based similarity to find the best match from existing entities
 * - Does NOT generate new entities - only grounds to existing reference data
 * - Uses hint fields (e.g., categoryHint for category field) to guide matching
 *
 * The match-vs-mint DECISION delegates to the committed gate core via
 * {@link routeFuzzyGate} (aip-jo1o.1): `link` grounds to the matched id; `mint` /
 * `quarantine` leave the field unresolved (`<~` never generates).
 *
 * @param typeName - The type of entity being created
 * @param data - The input data including hint fields
 * @param entity - The parsed entity definition
 * @param schema - The parsed schema
 * @param provider - The database provider (must support semanticSearch)
 * @returns The resolved data with backward fuzzy fields populated with matched entity IDs
 */
async function resolveBackwardFuzzy(
  typeName: string,
  data: Record<string, unknown>,
  entity: ParsedEntity,
  schema: ParsedSchema,
  provider: DBProvider
): Promise<Record<string, unknown>> {
  const resolved = { ...data }
  // Type-safe access to schema metadata with default fallback
  const schemaWithMeta = entity.schema as SchemaMetadata | undefined
  const status = similarityStatus(provider)
  // With no embedder there is nothing to ground on by meaning.
  if (status.source === 'none') return resolved
  const thresholdFor = (types: readonly string[]): number =>
    // Uncalibrated (null band): <~ grounds nothing by similarity.
    matchBand(schema, types, schemaWithMeta?.$fuzzyThreshold, status)?.autoLink ??
    Number.POSITIVE_INFINITY

  /**
   * Search all union types in parallel and return matches
   */
  async function searchUnionTypes(
    types: string[],
    searchQuery: string,
    threshold: number,
    limit: number
  ): Promise<SemanticMatchResult[]> {
    if (!hasSemanticSearch(provider)) return []

    // Search all types in parallel
    const allMatches = await Promise.all(
      types.map(async (type) => {
        const matches = await provider.semanticSearch(type, searchQuery, {
          minScore: threshold,
          limit,
        })
        return matches.map((m): SemanticMatchResult => ({ id: m.$id, type, score: m.$score }))
      })
    )

    // Flatten and sort by score (best first)
    return allMatches.flat().sort((a, b) => b.score - a.score)
  }

  for (const [fieldName, field] of entity.fields) {
    if (field.operator === '<~' && field.direction === 'backward') {
      // Skip if value already provided
      if (resolved[fieldName] !== undefined && resolved[fieldName] !== null) {
        continue
      }

      // Get the hint field value - uses fieldNameHint convention
      const hintKey = `${fieldName}Hint`
      const searchQuery = (data[hintKey] as string) || field.prompt || ''

      // Skip if no search query available (optional fields without hint)
      if (!searchQuery) {
        continue
      }

      // Get all types to search (union types or just the single related type)
      const typesToSearch = field.unionTypes || [field.relatedType!]
      const threshold = thresholdFor(typesToSearch)

      // Check if provider supports semantic search
      if (hasSemanticSearch(provider)) {
        if (field.unionTypes && field.unionTypes.length > 0) {
          // Union type - search all types
          const matches = await searchUnionTypes(
            typesToSearch,
            searchQuery,
            threshold,
            field.isArray ? 10 : 1
          )

          if (matches.length > 0) {
            if (field.isArray) {
              // For array fields, return all matches above threshold
              const validMatches = matches.filter((m) => m.score >= threshold)
              resolved[fieldName] = validMatches.map((m) => m.id)
              resolved[`${fieldName}$matchedTypes`] = validMatches.map((m) => m.type)
              resolved[`${fieldName}$scores`] = validMatches.map((m) => m.score)
              resolved[`${fieldName}$searchOrder`] = typesToSearch
              // Check if any match came from a non-first type (fallback)
              const firstType = typesToSearch[0]
              const fallbackUsed = validMatches.some((m) => m.type !== firstType)
              if (fallbackUsed) {
                resolved[`${fieldName}$fallbackUsed`] = true
              }
            } else {
              // For single fields, return the best match — but the keep-or-drop
              // DECISION is the committed gate core's, not an ad-hoc score compare.
              const firstMatch = matches[0]
              const verdict = await routeFuzzyGate(
                firstMatch ? { id: firstMatch.id, score: firstMatch.score } : null,
                threshold,
                '<~',
                firstMatch?.type ?? typesToSearch[0]!,
                false
              )
              // <~ grounds only on `link`; `mint`/`quarantine` leave it unresolved.
              if (firstMatch && verdict.kind === 'link') {
                resolved[fieldName] = firstMatch.id
                resolved[`${fieldName}$matchedType`] = firstMatch.type
                resolved[`${fieldName}$score`] = firstMatch.score
                resolved[`${fieldName}$searchOrder`] = typesToSearch
                // Fallback is triggered if the matched type is not the first type in the union
                const firstType = typesToSearch[0]
                if (firstMatch.type !== firstType) {
                  resolved[`${fieldName}$fallbackUsed`] = true
                }
              }
            }
          }
        } else {
          // Non-union type - use standard search
          const matches = await provider.semanticSearch(field.relatedType!, searchQuery, {
            minScore: threshold,
            limit: field.isArray ? 10 : 1,
          })

          if (matches.length > 0) {
            if (field.isArray) {
              // For array fields, return all matches above threshold
              // SemanticSearchResult has $id and $score properties
              resolved[fieldName] = matches.filter((m) => m.$score >= threshold).map((m) => m.$id)
            } else {
              // For single fields, return the best match — keep-or-drop via the gate.
              const firstMatch = matches[0]
              const verdict = await routeFuzzyGate(
                firstMatch ? { id: firstMatch.$id, score: firstMatch.$score } : null,
                threshold,
                '<~',
                field.relatedType!,
                false
              )
              if (firstMatch && verdict.kind === 'link') {
                resolved[fieldName] = firstMatch.$id
              }
            }
          }
        }
      }
      // Note: <~ typically doesn't generate - it grounds to existing data
      // If no match found and field is optional, leave as undefined
    }
  }

  return resolved
}

/**
 * Resolve forward fuzzy (~>) fields via semantic search then generation
 *
 * The ~> operator differs from -> in that it first attempts semantic search:
 * - Searches existing entities via embedding similarity
 * - If a match is found above threshold, reuses the existing entity
 * - If no match is found, generates a new entity
 * - Respects configurable similarity threshold ($fuzzyThreshold or field-level)
 *
 * @param typeName - The type of entity being created
 * @param data - The input data including hint fields
 * @param entity - The parsed entity definition
 * @param schema - The parsed schema
 * @param provider - The database provider (must support semanticSearch)
 * @param parentId - Pre-generated ID of the parent entity for backward refs
 * @returns Object with resolved data and pending relations for array fields
 */
async function resolveForwardFuzzy(
  typeName: string,
  data: Record<string, unknown>,
  entity: ParsedEntity,
  schema: ParsedSchema,
  provider: DBProvider,
  parentId: string
): Promise<{
  data: Record<string, unknown>
  pendingRelations: Array<{
    fieldName: string
    targetType: string
    targetId: string
    similarity?: number
    matchedType?: string
  }>
}> {
  const resolved = { ...data }
  const pendingRelations: Array<{
    fieldName: string
    targetType: string
    targetId: string
    similarity?: number
    matchedType?: string
  }> = []
  // Type-safe access to schema metadata with default fallback
  const schemaWithMeta = entity.schema as SchemaMetadata | undefined
  const defaultThreshold = schemaWithMeta?.$fuzzyThreshold

  for (const [fieldName, field] of entity.fields) {
    if (field.operator === '~>' && field.direction === 'forward') {
      // Already escalated by the draft/resolve pipeline: stay unresolved.
      if (resolved[`${fieldName}$escalated`]) continue

      // Skip if value already provided (e.g., resolved by draft/resolve pipeline)
      if (resolved[fieldName] !== undefined && resolved[fieldName] !== null) {
        if (field.isArray && Array.isArray(resolved[fieldName])) {
          // Array field - create relationships with matched type metadata
          const ids = resolved[fieldName] as string[]
          const matchedTypes = resolved[`${fieldName}$matchedTypes`] as string[] | undefined
          for (let i = 0; i < ids.length; i++) {
            const targetType = matchedTypes?.[i] || field.relatedType!
            pendingRelations.push({
              fieldName,
              targetType,
              targetId: ids[i]!,
              matchedType: targetType,
            })
          }
        } else if (typeof resolved[fieldName] === 'string') {
          // Single field - create relationship with matched type metadata
          const targetId = resolved[fieldName] as string
          const matchedType = (resolved[`${fieldName}$matchedType`] as string) || field.relatedType!
          const score = resolved[`${fieldName}$score`] as number | undefined
          pendingRelations.push({
            fieldName,
            targetType: matchedType,
            targetId,
            ...(score !== undefined ? { similarity: score } : {}),
            matchedType,
          })
        }
        continue
      }

      // Get the hint field value - uses fieldNameHint convention
      const hintKey = `${fieldName}Hint`
      const hintValue = data[hintKey]
      const searchQuery =
        (typeof hintValue === 'string' ? hintValue : undefined) || field.prompt || fieldName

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

          // The find ladder + the committed gate core decide link | mint | quarantine.
          const { verdict, match, candidates } = await resolveFuzzyTarget({
            provider,
            schema,
            typesToSearch,
            text: hintStr,
            ...(threshold !== undefined ? { threshold } : {}),
          })
          if (verdict.kind === 'quarantine') {
            // Never auto-mint on uncertainty: leave this hint unresolved, record it.
            await recordEscalation(provider, {
              noun: typesToSearch[0]!,
              operator: '~>',
              fromType: typeName,
              fromId: parentId,
              field: fieldName,
              text: hintStr,
              candidates,
              verdict,
            })
            continue
          }
          if (match && verdict.kind === 'link') {
            resultIds.push(match.id)
            matchedTypes.push(match.type)
            pendingRelations.push({
              fieldName,
              targetType: match.type,
              targetId: match.id,
              similarity: match.score,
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
              schema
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

        // The find ladder + the committed gate core decide link | mint | quarantine.
        const { verdict, match, candidates } = await resolveFuzzyTarget({
          provider,
          schema,
          typesToSearch,
          text: searchQuery,
          ...(threshold !== undefined ? { threshold } : {}),
        })
        if (verdict.kind === 'quarantine') {
          // Never auto-mint on uncertainty: leave the field unresolved, record it.
          await recordEscalation(provider, {
            noun: typesToSearch[0]!,
            operator: '~>',
            fromType: typeName,
            fromId: parentId,
            field: fieldName,
            text: searchQuery,
            candidates,
            verdict,
          })
          resolved[`${fieldName}$escalated`] = true
          continue
        }
        if (match && verdict.kind === 'link') {
          resolved[fieldName] = match.id
          resolved[`${fieldName}$matched`] = true
          resolved[`${fieldName}$score`] = match.score
          resolved[`${fieldName}$matchedType`] = match.type
          pendingRelations.push({
            fieldName,
            targetType: match.type,
            targetId: match.id,
            similarity: match.score,
            matchedType: match.type,
          })
          matched = true
        }

        // Generate if no match found - use first type in union
        if (!matched) {
          const generateType = typesToSearch[0]!
          const generated = await generateEntity(
            generateType,
            searchQuery, // Use searchQuery which prioritizes hint over field.prompt
            { parent: typeName, parentData: data, parentId },
            schema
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

/**
 * Resolve pending nested relations in generated data
 *
 * When generateEntity encounters nested -> relations, it stores them as
 * _pending_fieldName entries. This function creates those entities and
 * replaces the pending entries with actual IDs.
 */
async function resolveNestedPending(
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

      // Get the field definition to check if it's an array
      const field = entity.fields.get(fieldName)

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
        // Set as array or single value based on field definition
        resolved[fieldName] = field?.isArray ? [created['$id']] : created['$id']
      }
    }
  }

  return resolved
}

// =============================================================================
// Two-Phase Draft/Resolve Helper Functions
// =============================================================================

/**
 * Resolve a single reference specification to an entity ID
 *
 * For exact matches (-> and <-), creates new entities.
 * For fuzzy matches (~> and <~), searches for existing entities first.
 */
async function resolveReferenceSpec(
  spec: ReferenceSpec,
  contextData: Record<string, unknown>,
  schema: ParsedSchema,
  provider: DBProvider
): Promise<string | null> {
  const targetEntity = schema.entities.get(spec.type)
  if (!targetEntity) {
    throw new Error(`Unknown target type: ${spec.type}`)
  }

  if (spec.matchMode === 'fuzzy') {
    // Fuzzy references are find-or-create: the find ladder + the committed gate
    // core decide link | mint | quarantine.
    const searchQuery = spec.generatedText || spec.prompt || spec.field
    const typesToSearch = spec.unionTypes || [spec.type]
    const { verdict, match, candidates } = await resolveFuzzyTarget({
      provider,
      schema,
      typesToSearch,
      text: searchQuery,
      ...(spec.threshold !== undefined ? { threshold: spec.threshold } : {}),
    })
    if (verdict.kind === 'link' && match) {
      // Set metadata on contextData so it's available in the resolved entity
      contextData[`${spec.field}$matched`] = true
      contextData[`${spec.field}$score`] = match.score
      contextData[`${spec.field}$matchedType`] = match.type
      return match.id
    }
    if (verdict.kind === 'quarantine') {
      // Never auto-mint on uncertainty: record the escalation, leave it unresolved.
      await recordEscalation(provider, {
        noun: typesToSearch[0]!,
        operator: '~>',
        fromType: typeof contextData['$type'] === 'string' ? contextData['$type'] : '',
        fromId: typeof contextData['$id'] === 'string' ? contextData['$id'] : '',
        field: spec.field,
        text: searchQuery,
        candidates,
        verdict,
      })
      contextData[`${spec.field}$escalated`] = true
      return null
    }
    // mint: fall through to create
  }

  // Create a new entity
  const generatedData: Record<string, unknown> = {}

  // Build context for generation from contextData
  const genCtxParts: string[] = []
  // Include $instructions from source entity schema (injected during resolve)
  if (typeof contextData['$instructions'] === 'string') {
    genCtxParts.push(contextData['$instructions'])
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

  // Generate default values for the target entity's fields
  for (const [fieldName, field] of targetEntity.fields) {
    if (!field.isRelation) {
      const isPrompt = isPromptField(field)
      // Generate both required fields and optional prompt fields
      if (!field.isOptional || isPrompt) {
        if (field.type === 'string' || isPrompt) {
          const fldHint = isPrompt ? field.type : undefined
          generatedData[fieldName] = await generateValue(fieldName, spec.type, genCtx, fldHint)
        } else if (field.type === 'number') {
          generatedData[fieldName] = 0
        } else if (field.type === 'boolean') {
          generatedData[fieldName] = false
        }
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
      const nestedId = await resolveReferenceSpec(nestedSpec, generatedData, schema, provider)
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
 * Create operations for a single entity type
 */
function createEntityOperations<T>(
  typeName: string,
  entity: ParsedEntity,
  schema: ParsedSchema
): EntityOperations<T> {
  return {
    async get(id: string): Promise<T | null> {
      const provider = await providerFor(schema)
      const result = await provider.get(typeName, id)
      if (!result) return null
      return hydrateEntity(result, entity, schema) as T
    },

    async list(options?: ListOptions): Promise<T[]> {
      try {
        const provider = await providerFor(schema)
        const results = await provider.list(typeName, options)
        return Promise.all(results.map((r) => hydrateEntity(r, entity, schema) as T))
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
      const provider = await providerFor(schema)
      // Partial<T> is a subset of Record<string, unknown> - safe cast for provider API
      const results = await provider.list(typeName, {
        where: where as Record<string, unknown>,
      })
      // hydrateEntity returns Record<string, unknown>, cast to T for type-safe API
      return Promise.all(results.map((r) => hydrateEntity(r, entity, schema) as T))
    },

    async search(query: string, options?: SearchOptions): Promise<T[]> {
      const provider = await providerFor(schema)
      const results = await provider.search(typeName, query, options)
      return Promise.all(results.map((r) => hydrateEntity(r, entity, schema) as T))
    },

    async create(
      idOrData: string | Omit<T, '$id' | '$type'>,
      maybeDataOrOptions?: Omit<T, '$id' | '$type'> | CreateEntityOptions,
      maybeOptions?: CreateEntityOptions
    ): Promise<T> {
      // Generated records honour declared natural keys ($key): find, never a duplicate.
      const provider = withNaturalKeys(await providerFor(schema), keyLookupFor(schema))

      // Parse arguments: support both (data, options) and (id, data, options) signatures
      // Type assertions are necessary here because T extends Record<string, unknown>
      // but TypeScript can't infer this from the Omit<T, ...> type
      let providedId: string | undefined
      let data: Record<string, unknown>
      let options: CreateEntityOptions | undefined

      if (typeof idOrData === 'string') {
        // First arg is ID - maybeDataOrOptions must be the data object
        providedId = idOrData
        // Safe cast: maybeDataOrOptions is Omit<T, '$id' | '$type'> which extends Record
        data = (maybeDataOrOptions ?? {}) as Record<string, unknown>
        options = maybeOptions
      } else {
        // First arg is data - safe cast since idOrData is Omit<T, '$id' | '$type'>
        providedId = undefined
        data = idOrData as Record<string, unknown>
        // Check if second arg is options by detecting option-specific properties
        if (
          maybeDataOrOptions &&
          typeof maybeDataOrOptions === 'object' &&
          ('cascade' in maybeDataOrOptions ||
            'maxDepth' in maybeDataOrOptions ||
            'onProgress' in maybeDataOrOptions ||
            'onError' in maybeDataOrOptions ||
            'draftOnly' in maybeDataOrOptions ||
            'cascadeTypes' in maybeDataOrOptions ||
            'stopOnError' in maybeDataOrOptions)
        ) {
          options = maybeDataOrOptions as CreateEntityOptions
        }
      }

      // Pre-generate entity ID so child entities can reference us. A type with a
      // declared natural key ($key) gets the id derived from the type and key.
      const keyedId = deriveKeyedId(typeName, entity.schema?.['$key'], data)
      const entityId = providedId || keyedId || crypto.randomUUID()

      // The keyed record already exists: return it (find, never a duplicate),
      // cascading into it when asked so a rerun fills only what is missing.
      if (keyedId && entityId === keyedId) {
        const existing = await provider.get(typeName, keyedId)
        if (existing) {
          if (options?.cascade) {
            const progress: CascadeProgress = {
              phase: 'generating',
              currentDepth: 0,
              depth: 0,
              currentType: typeName,
              totalEntitiesCreated: 0,
              typesGenerated: [],
            }
            options.onProgress?.({ ...progress })
            try {
              await cascadeGenerate(existing, entity, schema, provider, options, 0, progress)
              progress.phase = 'complete'
              options.onProgress?.({ ...progress })
            } catch (error) {
              progress.phase = 'error'
              options.onProgress?.({ ...progress })
              if (options.stopOnError) throw error
            }
          }
          return hydrateEntity(existing, entity, schema) as T
        }
      }

      // Resolve forward exact (->) fields by auto-generating related entities
      // Pass the entityId so generated children can set backward references
      // When cascade is enabled, skip auto-generation for array fields - cascadeGenerate will handle them
      const { data: resolvedData, pendingRelations } = await resolveForwardExact(
        typeName,
        data,
        entity,
        schema,
        provider,
        entityId,
        { skipArrayGeneration: true }
      )

      // Resolve forward fuzzy (~>) fields by semantic search then generation
      const { data: fuzzyResolvedData, pendingRelations: fuzzyPendingRelations } =
        await resolveForwardFuzzy(typeName, resolvedData, entity, schema, provider, entityId)

      // Resolve backward fuzzy (<~) fields by semantic search against existing entities
      const backwardResolvedData = await resolveBackwardFuzzy(
        typeName,
        fuzzyResolvedData,
        entity,
        schema,
        provider
      )

      // Generate AI fields for entities with $context dependencies
      // This handles prompt fields like 'string (compelling title)' that need context
      const finalData = await generateAIFields(
        backwardResolvedData,
        typeName,
        entity,
        schema,
        provider
      )

      let result: Record<string, unknown>
      try {
        result = await provider.create(typeName, entityId, finalData)
      } catch (error) {
        if (error instanceof DatabaseError) throw error
        throw wrapDatabaseError(error, 'create', typeName, entityId)
      }

      // Create relationships for array fields (exact)
      for (const rel of pendingRelations) {
        await provider.relate(typeName, entityId, rel.fieldName, rel.targetType, rel.targetId)
      }

      // Create relationships for fuzzy fields with metadata
      // Track created Edge IDs to avoid duplicates
      const createdEdgeIds = new Set<string>()
      for (const rel of fuzzyPendingRelations) {
        await provider.relate(typeName, entityId, rel.fieldName, rel.targetType, rel.targetId, {
          matchMode: 'fuzzy',
          ...(rel.similarity !== undefined && { similarity: rel.similarity }),
        })

        // Also create an Edge entity to store the fuzzy match metadata
        // Use a unique ID based on the relationship
        const edgeId = `${typeName}-${rel.fieldName}-${entityId}-${rel.targetId}`
        if (!createdEdgeIds.has(edgeId)) {
          createdEdgeIds.add(edgeId)
          try {
            await provider.create('Edge', edgeId, {
              from: typeName,
              name: rel.fieldName,
              to: rel.targetType,
              direction: 'forward',
              matchMode: 'fuzzy',
              similarity: rel.similarity,
              matchedType: rel.matchedType,
              fromId: entityId,
              toId: rel.targetId,
            })
          } catch (error) {
            // Only ignore actual duplicate key errors, propagate other errors
            if (!isEntityExistsError(error)) {
              throw wrapDatabaseError(error, 'create', 'Edge', edgeId)
            }
          }
        }
      }

      // If cascade is enabled, recursively generate related entities
      if (options?.cascade) {
        const progress: CascadeProgress = {
          phase: 'generating',
          currentDepth: 0,
          depth: 0,
          currentType: typeName,
          totalEntitiesCreated: 1, // Count the root entity
          typesGenerated: [typeName],
        }

        // Report initial progress
        options.onProgress?.({ ...progress })

        try {
          await cascadeGenerate(result, entity, schema, provider, options, 0, progress)

          // Report completion
          progress.phase = 'complete'
          options.onProgress?.({ ...progress })
        } catch (error) {
          progress.phase = 'error'
          options.onProgress?.({ ...progress })
          if (options.stopOnError) throw error
        }
      }

      return hydrateEntity(result, entity, schema) as T
    },

    async update(id: string, data: Partial<Omit<T, '$id' | '$type'>>): Promise<T> {
      try {
        const provider = await providerFor(schema)
        // Partial<Omit<T, ...>> is a subset of Record<string, unknown> - safe cast for provider API
        const result = await provider.update(typeName, id, data as Record<string, unknown>)
        return hydrateEntity(result, entity, schema) as T
      } catch (error) {
        if (error instanceof DatabaseError) throw error
        throw wrapDatabaseError(error, 'update', typeName, id)
      }
    },

    async upsert(id: string, data: Omit<T, '$id' | '$type'>): Promise<T> {
      try {
        const provider = await providerFor(schema)
        const existing = await provider.get(typeName, id)
        // Omit<T, ...> is a subset of Record<string, unknown> - safe cast for provider API
        if (existing) {
          const result = await provider.update(typeName, id, data as Record<string, unknown>)
          return hydrateEntity(result, entity, schema) as T
        }
        const result = await provider.create(typeName, id, data as Record<string, unknown>)
        return hydrateEntity(result, entity, schema) as T
      } catch (error) {
        if (error instanceof DatabaseError) throw error
        throw wrapDatabaseError(error, 'upsert', typeName, id)
      }
    },

    async delete(id: string): Promise<boolean> {
      try {
        const provider = await providerFor(schema)
        const result = await provider.delete(typeName, id)
        return result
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
      const provider = await providerFor(schema)
      if (!hasSemanticSearch(provider)) {
        throw new CapabilityNotSupportedError(
          'hasSemanticSearch',
          `Semantic search is not supported by the current provider. ` +
            `The provider does not implement the semanticSearch method required for vector similarity search.`,
          `Use the regular search() method instead, which performs basic text matching.`
        )
      }
      const results = await provider.semanticSearch(typeName, query, options)
      return Promise.all(
        results.map(
          (r) =>
            ({
              ...hydrateEntity(r, entity, schema),
              $score: r.$score,
            } as T & { $score: number })
        )
      )
    },

    async hybridSearch(
      query: string,
      options?: HybridSearchOptions
    ): Promise<
      Array<T & { $rrfScore: number; $ftsRank: number; $semanticRank: number; $score: number }>
    > {
      const provider = await providerFor(schema)
      if (!hasHybridSearch(provider)) {
        throw new CapabilityNotSupportedError(
          'hasHybridSearch',
          `Hybrid search is not supported by the current provider. ` +
            `The provider does not implement the hybridSearch method required for combined FTS and vector search.`,
          `Use the regular search() method instead, which performs basic text matching.`
        )
      }
      const results = await provider.hybridSearch(typeName, query, options)
      return Promise.all(
        results.map(
          (r) =>
            ({
              ...hydrateEntity(r, entity, schema),
              $rrfScore: r.$rrfScore,
              $ftsRank: r.$ftsRank,
              $semanticRank: r.$semanticRank,
              $score: r.$score,
            } as T & {
              $rrfScore: number
              $ftsRank: number
              $semanticRank: number
              $score: number
            })
        )
      )
    },

    async draft(
      data: Partial<Omit<T, '$id' | '$type'>>,
      options?: DraftOptions
    ): Promise<Draft<T>> {
      const draftData: Record<string, unknown> = { ...data, $phase: 'draft' }
      const refs: Record<string, ReferenceSpec | ReferenceSpec[]> = {}

      // Process each field that has a relationship operator
      for (const [fieldName, field] of entity.fields) {
        // Skip if value already provided
        if (draftData[fieldName] !== undefined && draftData[fieldName] !== null) {
          continue
        }

        // Handle non-relation prompt fields (like 'Write a detailed article')
        if (!field.isRelation) {
          const isPrompt = isPromptField(field)
          if (isPrompt) {
            // Build context for generation
            const ctxParts: string[] = []
            const entitySchemaForCtx = entity.schema as Record<string, unknown> | undefined
            if (entitySchemaForCtx?.['$instructions']) {
              ctxParts.push(entitySchemaForCtx['$instructions'] as string)
            }
            for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
              if (!k.startsWith('$') && !k.startsWith('_') && typeof v === 'string' && v) {
                ctxParts.push(`${k}: ${v}`)
              }
            }
            const draftCtx = ctxParts.filter(Boolean).join(' | ')
            const generatedText = await generateValue(fieldName, typeName, draftCtx, field.type)
            draftData[fieldName] = generatedText
            if (options?.stream && options.onChunk) {
              options.onChunk(generatedText)
            }
          }
          continue
        }

        // Only process fields with relationship operators
        if (field.operator && field.relatedType) {
          // Skip optional relation fields - they shouldn't auto-generate
          if (field.isOptional) continue

          // Skip backward references - they are resolved lazily via hydrateEntity
          if (field.operator === '<-' || field.operator === '<~') continue

          const matchMode = field.matchMode ?? (field.operator.includes('~') ? 'fuzzy' : 'exact')

          // data is Partial<Omit<T, ...>> which extends Record<string, unknown>
          // The cast is safe because we're accessing arbitrary properties
          const dataRecord = data as Record<string, unknown>

          // Get fuzzy threshold: field-level overrides entity-level
          const entitySchemaRaw = entity.schema as Record<string, unknown> | undefined
          const entityThreshold =
            entitySchemaRaw && '$fuzzyThreshold' in entitySchemaRaw
              ? (entitySchemaRaw['$fuzzyThreshold'] as number)
              : undefined
          const threshold = field.threshold ?? entityThreshold

          if (field.isArray) {
            // Array relationship - check for hint values
            const hintKey = `${fieldName}Hint`
            const hintValue = dataRecord[hintKey]
            const hints = Array.isArray(hintValue)
              ? hintValue
              : hintValue
              ? [hintValue]
              : [
                  generateNaturalLanguageContent(
                    fieldName,
                    field.prompt,
                    field.relatedType,
                    dataRecord
                  ),
                ]

            const refSpecs: ReferenceSpec[] = hints.map((hint: unknown) => {
              const generatedText = String(hint)
              return {
                field: fieldName,
                operator: field.operator!,
                type: field.relatedType,
                matchMode,
                resolved: false,
                ...(field.unionTypes !== undefined && { unionTypes: field.unionTypes }),
                ...(field.prompt !== undefined && { prompt: field.prompt }),
                ...(generatedText !== undefined && { generatedText }),
                ...(threshold !== undefined && { threshold }),
              } as ReferenceSpec
            })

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
            // Single relationship - check for hint values
            const hintKey = `${fieldName}Hint`
            const hintValue = dataRecord[hintKey] as string | undefined
            const generatedText =
              hintValue ||
              generateNaturalLanguageContent(fieldName, field.prompt, field.relatedType, dataRecord)
            draftData[fieldName] = generatedText

            refs[fieldName] = {
              field: fieldName,
              operator: field.operator!,
              type: field.relatedType,
              matchMode,
              resolved: false,
              ...(field.unionTypes !== undefined && { unionTypes: field.unionTypes }),
              ...(field.prompt !== undefined && { prompt: field.prompt }),
              ...(generatedText !== undefined && { generatedText }),
              ...(threshold !== undefined && { threshold }),
            }

            if (options?.stream && options.onChunk) {
              options.onChunk(generatedText)
            }
          }
        }
      }

      draftData['$refs'] = refs
      // draftData has all Draft<T> properties - safe to return as Draft<T>
      return draftData as Draft<T>
    },

    async resolve(draft: Draft<T>, options?: ResolveOptions): Promise<Resolved<T>> {
      // Validate that this is actually a draft - use type guard for safe access
      if (!isDraft(draft)) {
        throw new Error('Cannot resolve entity: not a draft (missing $phase: "draft")')
      }

      const provider = withNaturalKeys(await providerFor(schema), keyLookupFor(schema))
      const resolved: Record<string, unknown> = { ...draft }
      const errors: Array<{ field: string; error: string }> = []

      // Inject $instructions from entity schema into resolved context for reference resolution
      const entityInstructions = entity.schema?.['$instructions']
      if (entityInstructions && typeof entityInstructions === 'string') {
        resolved['$instructions'] = entityInstructions
      }

      // Remove draft markers
      delete resolved['$refs']
      resolved['$phase'] = 'resolved'

      // Extract refs using type guard - safe access since isDraft validated
      const refs = (extractRefs(draft) || {}) as Record<string, ReferenceSpec | ReferenceSpec[]>

      // Resolve each reference
      for (const [fieldName, refSpec] of Object.entries(refs)) {
        try {
          if (Array.isArray(refSpec)) {
            // Array of references
            const resolvedIds: string[] = []
            for (const spec of refSpec) {
              const resolvedId = await resolveReferenceSpec(spec, resolved, schema, provider)
              if (resolvedId) {
                resolvedIds.push(resolvedId)
                options?.onResolved?.(fieldName, resolvedId)
              }
            }
            resolved[fieldName] = resolvedIds
          } else {
            // Single reference
            const resolvedId = await resolveReferenceSpec(refSpec, resolved, schema, provider)
            if (!resolvedId && resolved[`${fieldName}$escalated`]) {
              // Escalated: the field stays unresolved (no draft text, no id).
              delete resolved[fieldName]
            }
            if (resolvedId) {
              resolved[fieldName] = resolvedId
              // Mark as auto-generated so hydrateEntity creates a thenable proxy
              resolved[`${fieldName}$autoGenerated`] = true
              options?.onResolved?.(fieldName, resolvedId)
            }
          }
        } catch (err) {
          const errorMsg = err instanceof Error ? err.message : String(err)
          if (options?.onError === 'skip') {
            errors.push({ field: fieldName, error: errorMsg })
          } else {
            throw err
          }
        }
      }

      // Add $errors if onError mode is 'skip' (even if empty, to indicate skip mode was used)
      // or if there are actual errors
      if (errors.length > 0 || options?.onError === 'skip') {
        resolved['$errors'] = errors
      }

      return resolved as Resolved<T>
    },
  }
}

/**
 * Hydrate an entity with lazy-loaded relations
 *
 * For backward edges (direction === 'backward'), we query for entities
 * of the related type that have a reference pointing TO this entity.
 * This enables reverse lookups like "get all comments for a post".
 *
 * Backward reference resolution:
 * - Single backward ref with stored ID: resolve directly (e.g., member.team = teamId -> get Team by ID)
 * - Single backward ref without stored ID: find related entity that points to us via relations
 * - Array backward ref: find all entities of related type where their forward ref points to us
 */
function hydrateEntity(
  data: Record<string, unknown>,
  entity: ParsedEntity,
  schema: ParsedSchema
): Record<string, unknown> {
  const hydrated: Record<string, unknown> = { ...data }
  const id = (data['$id'] || data['id']) as string
  const typeName = entity.name

  // Add lazy getters for relations
  for (const [fieldName, field] of entity.fields) {
    if (field.isRelation && field.relatedType) {
      const relatedEntity = schema.entities.get(field.relatedType)
      if (!relatedEntity) continue

      // Check if this is a backward edge
      const isBackward = field.direction === 'backward'

      // For backward single relations with stored IDs (user-provided backward refs),
      // create a thenable proxy so `await entity.parent` resolves to the related entity.
      if (isBackward && !field.isArray && data[fieldName] && typeof data[fieldName] === 'string') {
        const storedId = data[fieldName] as string
        const proxyTarget: Record<string, unknown> = {}
        const thenableProxy = new Proxy(proxyTarget, {
          get(target, prop) {
            if (prop === 'then') {
              return (resolve: (value: unknown) => void, reject: (reason: unknown) => void) => {
                return (async () => {
                  const provider = await providerFor(schema)
                  const result = await provider.get(field.relatedType!, storedId)
                  if (!result) return null
                  return hydrateEntity(result, relatedEntity, schema)
                })().then(resolve, reject)
              }
            }
            if (prop === Symbol.toPrimitive || prop === 'valueOf') {
              return () => storedId
            }
            if (prop === 'toString') {
              return () => storedId
            }
            if (prop === 'match') {
              return (regex: RegExp) => storedId.match(regex)
            }
            if (prop === '$id') {
              return storedId
            }
            return undefined
          },
        })
        hydrated[fieldName] = thenableProxy
        continue
      }

      // For forward single relations with stored IDs, create a thenable proxy that:
      // - Acts like a string (for .toMatch(), String(), etc.)
      // - Can be awaited to get the related entity (thenable)
      if (!isBackward && !field.isArray && data[fieldName]) {
        const storedId = data[fieldName] as string
        // For union types, get the actual matched type from stored metadata
        const matchedType = (data[`${fieldName}$matchedType`] as string) || field.relatedType!
        const actualRelatedEntity = schema.entities.get(matchedType) || relatedEntity

        // Create a thenable proxy - the empty object target is just a placeholder for the Proxy
        const proxyTarget: Record<string, unknown> = {}
        const thenableProxy = new Proxy(proxyTarget, {
          get(target, prop) {
            if (prop === 'then') {
              return (resolve: (value: unknown) => void, reject: (reason: unknown) => void) => {
                return (async () => {
                  const provider = await providerFor(schema)
                  const result = await loadEntity(provider, matchedType, storedId)
                  if (!result) return null
                  const hydratedResult = hydrateEntity(
                    result,
                    actualRelatedEntity,
                    schema
                  ) as HydratedEntityWithMatchedType
                  // Add $matchedType to the result for union type tracking
                  if (field.unionTypes && field.unionTypes.length > 0) {
                    hydratedResult.$matchedType = matchedType
                  }
                  return hydratedResult
                })().then(resolve, reject)
              }
            }
            if (prop === Symbol.toPrimitive || prop === 'valueOf') {
              return () => storedId
            }
            if (prop === 'toString') {
              return () => storedId
            }
            if (prop === 'match') {
              return (regex: RegExp) => storedId.match(regex)
            }
            if (prop === '$type') {
              return matchedType
            }
            return undefined
          },
        })
        hydrated[fieldName] = thenableProxy
        continue
      }

      // For forward array relations with stored IDs, create a real array proxy
      // that passes Array.isArray() and supports synchronous .map()/.length
      // while also being thenable for async hydration
      if (!isBackward && field.isArray && data[fieldName]) {
        const storedIds = data[fieldName] as string[]
        if (Array.isArray(storedIds)) {
          const matchedTypes = data[`${fieldName}$matchedTypes`] as string[] | undefined

          // Create a real array so Array.isArray() returns true
          // Each element is a thenable proxy for the related entity
          const arrayResult: unknown[] = storedIds.map((targetId, index) => {
            const targetType = (field.unionTypes && matchedTypes?.[index]) || field.relatedType!
            const targetEntity = schema.entities.get(targetType) || relatedEntity
            const proxyTarget: Record<string, unknown> = {}
            return new Proxy(proxyTarget, {
              get(_target, prop) {
                if (prop === 'then') {
                  return (resolve: (value: unknown) => void, reject: (reason: unknown) => void) => {
                    return (async () => {
                      const prov = await providerFor(schema)
                      const result = await loadEntity(prov, targetType, targetId)
                      if (!result) return null
                      const hydratedResult = hydrateEntity(
                        result,
                        targetEntity,
                        schema
                      ) as HydratedEntityWithMatchedType
                      if (field.unionTypes && field.unionTypes.length > 0) {
                        hydratedResult.$matchedType = targetType
                      }
                      return hydratedResult
                    })().then(resolve, reject)
                  }
                }
                if (prop === Symbol.toPrimitive || prop === 'valueOf') {
                  return () => targetId
                }
                if (prop === 'toString') {
                  return () => targetId
                }
                if (prop === '$type') {
                  return targetType
                }
                if (prop === '$id') {
                  return targetId
                }
                return undefined
              },
            })
          })

          // Mark the array as an entity array
          ;(arrayResult as unknown as Record<string, unknown>)['$type'] = field.relatedType
          ;(arrayResult as unknown as Record<string, unknown>)['$isArrayRelation'] = true

          // Add thenable behavior so `await team.members` resolves all elements
          ;(arrayResult as unknown as Record<string, unknown>)['then'] = (
            resolve: (value: unknown) => void,
            reject: (reason: unknown) => void
          ) => {
            return (async () => {
              const prov = await providerFor(schema)
              const results = await Promise.all(
                storedIds.map(async (targetId, index) => {
                  const targetType =
                    (field.unionTypes && matchedTypes?.[index]) || field.relatedType!
                  const targetEntity = schema.entities.get(targetType) || relatedEntity
                  const result = await loadEntity(prov, targetType, targetId)
                  if (!result) return null
                  const hydratedResult = hydrateEntity(
                    result,
                    targetEntity,
                    schema
                  ) as HydratedEntityWithMatchedType
                  if (field.unionTypes && field.unionTypes.length > 0) {
                    hydratedResult.$matchedType = targetType
                  }
                  return hydratedResult
                })
              )
              return results.filter((r) => r !== null)
            })().then(resolve, reject)
          }

          hydrated[fieldName] = arrayResult
          continue
        }
      }

      // For forward array relations with explicitly empty array data, set to empty array
      if (
        !isBackward &&
        field.isArray &&
        Array.isArray(data[fieldName]) &&
        (data[fieldName] as unknown[]).length === 0
      ) {
        const emptyArray: unknown[] = []
        ;(emptyArray as unknown as Record<string, unknown>)['$type'] = field.relatedType
        ;(emptyArray as unknown as Record<string, unknown>)['$isArrayRelation'] = true
        // Add thenable behavior that resolves to empty array
        ;(emptyArray as unknown as Record<string, unknown>)['then'] = (
          resolve: (value: unknown) => void,
          _reject: (reason: unknown) => void
        ) => {
          return Promise.resolve([]).then(resolve)
        }
        hydrated[fieldName] = emptyArray
        continue
      }

      // Define lazy getter
      Object.defineProperty(hydrated, fieldName, {
        get: () => {
          // Check if this is a backward edge
          if (isBackward && !field.isArray) {
            // Case 1: Single backward ref
            // Returns a Promise that resolves to the related entity
            const storedId = data[fieldName] as string | undefined

            // For backward fuzzy with union types (single field, not array)
            // storedId is a single ID and matchedType is the type that matched
            if (field.unionTypes && field.operator === '<~') {
              return (async () => {
                const singleStoredId = data[fieldName] as string | undefined
                const matchedType = data[`${fieldName}$matchedType`] as string | undefined
                if (singleStoredId) {
                  const provider = await providerFor(schema)
                  const targetType = matchedType || field.relatedType!
                  const targetEntity = schema.entities.get(targetType)
                  const result = await provider.get(targetType, singleStoredId)
                  if (!result) return null
                  const hydratedEntity = targetEntity
                    ? hydrateEntity(result, targetEntity, schema)
                    : result
                  if (hydratedEntity) {
                    ;(hydratedEntity as HydratedEntityWithMatchedType).$matchedType = targetType
                  }
                  return hydratedEntity
                }
                // No match found - return null for single fields (not empty array)
                return null
              })()
            }

            return (async () => {
              const provider = await providerFor(schema)

              if (storedId) {
                // Has stored ID - directly fetch the related entity
                const result = await provider.get(field.relatedType!, storedId)
                return result ? hydrateEntity(result, relatedEntity, schema) : null
              }

              // No stored ID - find via inverse relation lookup
              // Find entities of relatedType that have this entity in their relations
              for (const [relFieldName, relField] of relatedEntity.fields) {
                if (
                  relField.isRelation &&
                  relField.relatedType === typeName &&
                  relField.direction !== 'backward' &&
                  relField.isArray
                ) {
                  // Found a forward array relation on related entity pointing to us
                  // Check if any entity of relatedType has this entity in that relation
                  const allRelated = await provider.list(field.relatedType!)
                  for (const candidate of allRelated) {
                    const candidateId = (candidate['$id'] || candidate['id']) as string
                    const related = await provider.related(
                      field.relatedType!,
                      candidateId,
                      relFieldName
                    )
                    if (related.some((r) => (r['$id'] || r['id']) === id)) {
                      return hydrateEntity(candidate, relatedEntity, schema)
                    }
                  }
                }
              }
              return null
            })()
          }

          // For forward relations and backward arrays, return async resolver
          return (async () => {
            const provider = await providerFor(schema)

            if (isBackward) {
              // Case 2: Array backward ref
              // Check if we have stored IDs (e.g., from backward fuzzy resolution)
              const storedIds = data[fieldName] as string[] | undefined
              const matchedTypes = data[`${fieldName}$matchedTypes`] as string[] | undefined

              if (Array.isArray(storedIds) && storedIds.length > 0) {
                // Use stored IDs directly - this handles backward fuzzy (<~) array fields
                // For union types, fetch from the correct type
                if (field.unionTypes && matchedTypes) {
                  const results = await Promise.all(
                    storedIds.map(async (targetId, index) => {
                      const targetType = matchedTypes[index] || field.relatedType!
                      const targetEntity = schema.entities.get(targetType)
                      const result = await provider.get(targetType, targetId)
                      if (!result) return null
                      const hydratedEntity = targetEntity
                        ? hydrateEntity(result, targetEntity, schema)
                        : result
                      if (hydratedEntity) {
                        ;(hydratedEntity as HydratedEntityWithMatchedType).$matchedType = targetType
                      }
                      return hydratedEntity
                    })
                  )
                  return results.filter((r) => r !== null)
                } else {
                  const results = await Promise.all(
                    storedIds.map((targetId) => provider.get(field.relatedType!, targetId))
                  )
                  return Promise.all(
                    results
                      .filter((r) => r !== null)
                      .map((r) => hydrateEntity(r!, relatedEntity, schema))
                  )
                }
              }

              // For backward fuzzy union types without stored IDs, return empty array
              // (the test expects at least an empty array, not null)
              if (field.unionTypes && field.operator === '<~') {
                return []
              }

              // No stored IDs - use backref lookup
              // e.g., Blog.posts: ['<-Post'] - find Posts where post.blog === blog.$id
              // The backref tells us which field on the related type stores our ID
              // If no explicit backref, infer from schema relationships
              let backrefField = field.backref

              if (!backrefField) {
                // Infer backref: look for a field on related entity that points to us
                for (const [relFieldName, relField] of relatedEntity.fields) {
                  if (
                    relField.isRelation &&
                    relField.relatedType === typeName &&
                    relField.direction !== 'backward' &&
                    !relField.isArray
                  ) {
                    // Found a forward single relation pointing to us - use its name
                    backrefField = relFieldName
                    break
                  }
                }

                // Fallback to entity name lowercase if no explicit relation found
                if (!backrefField) {
                  backrefField = typeName.toLowerCase()
                }
              }

              // Query the related type for entities that reference this entity
              const results = await provider.list(field.relatedType!, {
                where: { [backrefField]: id },
              })

              return Promise.all(results.map((r) => hydrateEntity(r, relatedEntity, schema)))
            } else if (field.isArray) {
              // Forward array relation - get related entities
              // For union types, we need to look up each entity from its matched type
              const storedIds = data[fieldName] as string[] | undefined
              const matchedTypes = data[`${fieldName}$matchedTypes`] as string[] | undefined

              if (storedIds && storedIds.length > 0) {
                if (field.unionTypes && matchedTypes) {
                  // Union type array - fetch each entity from its specific type
                  const results = await Promise.all(
                    storedIds.map(async (targetId, index) => {
                      const targetType = matchedTypes[index] || field.relatedType!
                      const targetEntity = schema.entities.get(targetType)
                      const result = await provider.get(targetType, targetId)
                      if (!result) return null
                      const hydratedEntity = targetEntity
                        ? hydrateEntity(result, targetEntity, schema)
                        : result
                      // Add $matchedType for union type tracking
                      if (hydratedEntity) {
                        ;(hydratedEntity as HydratedEntityWithMatchedType).$matchedType = targetType
                      }
                      return hydratedEntity
                    })
                  )
                  return results.filter((r) => r !== null)
                } else {
                  // Non-union type array with stored IDs - fetch directly by ID
                  const results = await Promise.all(
                    storedIds.map((targetId) => provider.get(field.relatedType!, targetId))
                  )
                  return Promise.all(
                    results
                      .filter((r) => r !== null)
                      .map((r) => hydrateEntity(r!, relatedEntity, schema))
                  )
                }
              }

              // No stored IDs - use standard relation lookup
              const results = await provider.related(entity.name, id, fieldName)
              return Promise.all(results.map((r) => hydrateEntity(r, relatedEntity, schema)))
            } else {
              // Forward single relation - get the stored ID and fetch
              const relatedId = data[fieldName] as string | undefined
              if (!relatedId) return null
              const result = await provider.get(field.relatedType!, relatedId)
              return result ? hydrateEntity(result, relatedEntity, schema) : null
            }
          })()
        },
        enumerable: true,
        configurable: true,
      })
    }
  }

  return hydrated
}

// =============================================================================
// Re-export for convenience
// =============================================================================

export { parseSchema as parse }
