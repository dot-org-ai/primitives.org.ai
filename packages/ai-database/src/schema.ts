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

import {
  type DBPromise,
  wrapEntityOperations,
  setSchemaRelationInfo,
  type ForEachOptions,
  type ForEachResult,
} from './ai-promise-db.js'
import type { EmbeddingsConfig } from './semantic.js'
import { isDraft, extractRefs, isPlainObject, getSchemaMetadata } from './type-guards.js'

import { createEventBridge, type EventBridgeAPI } from './eventbridge.js'
export type { EventBridgeAPI } from './eventbridge.js'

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

export {
  configureAIGeneration,
  getAIGenerationConfig,
  setValueGenerator,
  getValueGenerator,
  type AIGenerationConfig,
  type GenerationDetails,
} from './schema/cascade.js'
export {
  createEntityOperations,
  createEdgeEntityOperations,
  type EntityOperationsConfig,
} from './schema/entity-operations.js'
export {
  FORWARD_TO_REVERSE,
  BIDIRECTIONAL_PAIRS,
  deriveReverseVerb,
  fieldNameToVerb,
  isPassiveVerb,
  registerVerbPair,
  registerBidirectionalPair,
  registerFieldVerb,
} from './schema/verb-derivation.js'
export {
  setProvider,
  hasSemanticSearch,
  hasHybridSearch,
  hasEventsAPI,
  hasActionsAPI,
  hasArtifactsAPI,
  hasEmbeddingsConfig,
  type DBProvider,
} from './schema/provider.js'
export {
  computeSchemaHash,
  getSchemaVersion,
  setSchemaVersion,
  hasSchemaChanged,
  type SchemaVersionInfo,
} from './schema/version.js'
export {
  diffSchemas,
  describeDiff,
  type FieldChange,
  type PossibleRename,
  type EntityDiff,
  type SchemaDiff,
} from './schema/diff.js'
export {
  defineMigration,
  runMigrations,
  getPendingMigrations,
  rollbackLastMigration,
  type MigrationOperationType,
  type AddEntityOperation,
  type RemoveEntityOperation,
  type AddFieldOperation,
  type RemoveFieldOperation,
  type RenameFieldOperation,
  type ChangeTypeOperation,
  type TransformDataOperation,
  type MigrationOperation,
  type Migration,
  type MigrationResult,
} from './schema/migration.js'
export { parseOperator, parseField, parseSchema, isPrimitiveType } from './schema/parse.js'
export type { SeedResult } from './schema/seed.js'
export {
  setNLQueryGenerator,
  getNLQueryGenerator,
  buildNLQueryContext,
  executeNLQuery,
  createNLQueryFn,
} from './schema/nl-query.js'

import {
  type AIGenerationConfig,
  generateAIFields,
  generateEntity as cascadeGenerateEntity,
  generateContextAwareValue,
  generateNaturalLanguageContent,
  DEFAULT_MAX_DEPTH,
} from './schema/cascade.js'

// Import entity operation factories for internal use
import {
  createEdgeEntityOperations,
  createNounEntityOperations,
  createVerbEntityOperations,
} from './schema/entity-operations.js'

import {
  providerFor,
  bindProvider,
  hasActionsAPI,
  hasSemanticSearch,
  hasHybridSearch,
  hasEmbeddingsConfig,
  type DBProvider,
  type SemanticSearchResult,
} from './schema/provider.js'
import { hydrateEntity, isPromptField } from './schema/resolve.js'
import { createNLQueryFn } from './schema/nl-query.js'

// Import parse functions for internal use (DB() factory needs parseSchema)
import { parseSchema } from './schema/parse.js'

// Import extracted DB() helper modules
import { addSystemEntities, SYSTEM_ENTITY_NAMES } from './schema/system-entities.js'
import { buildDefinitionCaches, createNounRecord } from './schema/definition-caches.js'
import {
  createEventsAPI,
  createActionsPublicAPI,
  forEachActions,
  createArtifactsAPI,
  createNounsAPI,
  createVerbsAPI,
} from './schema/sub-apis.js'

export type {
  OperatorParseResult,
  NLQueryGenerator,
  NLQueryContext,
  NLQueryPlan,
  NLQueryResult,
  NLQueryFn,
  ReferenceSpec,
  ResolveOptions,
  ListOptions,
  SearchOptions,
  SemanticSearchOptions,
  HybridSearchOptions,
  EmbeddingTypeConfig,
  ActorData,
  DBEvent,
  CreateEventOptions,
  DBAction,
  CreateActionOptions,
  DBArtifact,
  EventsAPI,
  ActionsAPI,
  ArtifactsAPI,
  NounsAPI,
  VerbsAPI,
  GenerateOptions,
} from './schema/types.js'
import type {
  NLQueryFn,
  ReferenceSpec,
  ResolveOptions,
  ListOptions,
  SearchOptions,
  SemanticSearchOptions,
  HybridSearchOptions,
  EventsAPI,
  ActionsAPI,
  ArtifactsAPI,
  NounsAPI,
  VerbsAPI,
  GenerateOptions,
} from './schema/types.js'

// Import error handling utilities
import {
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
  EntitySchema,
  DatabaseSchema,
  ParsedEntity,
  ParsedSchema,
  Verb,
  Noun,
} from './types.js'

import { Verbs } from './types.js'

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
  $instructions?: string
}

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

export { createNounRecord }

// =============================================================================
// Two-Phase Draft/Resolve Types
// =============================================================================

/**
 * Draft entity with unresolved references
 *
 * A draft is an entity that has been generated but whose relationships
 * have not yet been resolved to actual entity IDs. This allows:
 * - Streaming draft content to users before relationships are resolved
 * - Batch resolution of multiple references for efficiency
 * - Draft-only mode for preview/editing before final creation
 */
export interface Draft<_T> {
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
export interface Resolved<_T> {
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

type InferReference<
  S extends DatabaseSchema,
  T extends string
> = T extends `${infer First}|${infer Rest}`
  ? InferReference<S, First> | InferReference<S, Rest>
  : T extends keyof S
  ? InferEntity<S, T>
  : string

/**
 * Infer the TypeScript type for a single field string value, given the full schema
 */
type InferFieldValue<TSchema extends DatabaseSchema, V extends string> = V extends `${
  | '->'
  | '<-'
  | '~>'
  | '<~'}${infer Target}`
  ? InferReference<TSchema, Target>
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
  [K in keyof TSchema[TEntity]]: TSchema[TEntity][K] extends readonly [infer Inner extends string]
    ? InferFieldValue<TSchema, Inner>[]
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
}

// =============================================================================
// Database Client Type
// =============================================================================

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
export type TypedDB<TSchema extends DatabaseSchema> = {
  [K in keyof TSchema]: PipelineEntityOperations<InferEntity<TSchema, K>> &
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
  if (!options?.provider) setSchemaRelationInfo(relationInfo)

  // Add system entities to the parsed schema (Noun, Verb, Edge)
  addSystemEntities(parsedSchema)

  const getProvider = bindProvider(parsedSchema, options?.provider)
  const readContext = options?.provider ? { getProvider, relationInfo } : undefined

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

  // Collect system records from user-defined entities.
  const allEdgeRecords: Array<Record<string, unknown>> = []
  const allNounRecords: Array<Record<string, unknown>> = []
  for (const [name, entity] of parsedSchema.entities) {
    if (SYSTEM_ENTITY_NAMES.has(name)) continue
    allEdgeRecords.push(...createEdgeRecords(name, schema[name] ?? {}, entity))
    allNounRecords.push(createNounRecord(name, schema[name]))
  }

  // Collect all verb records from the standard verbs
  const allVerbRecords: Array<Record<string, unknown>> = Object.values(Verbs).map((verb) => ({
    ...verb,
    $id: verb.action,
    $type: 'Verb',
  }))

  const actions = createActionsPublicAPI(getProvider)
  const forEachActionsAPI = forEachActions(actions)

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

  for (const [entityName, entity] of parsedSchema.entities) {
    if (entityName === 'Edge') {
      // Special handling for Edge entity - query from in-memory edge records + runtime edges
      const edgeOps = createEdgeEntityOperations(allEdgeRecords, getProvider)
      entityOperations[entityName] = makeCallableEntityOps(
        wrapEntityOperations(
          entityName,
          edgeOps,
          forEachActionsAPI,
          readContext
        ) as unknown as Record<string, unknown>,
        entityName
      )
    } else if (entityName === 'Noun') {
      // Noun entity - auto-generated from schema entity types
      const nounOps = createNounEntityOperations(allNounRecords)
      entityOperations[entityName] = makeCallableEntityOps(
        wrapEntityOperations(
          entityName,
          nounOps,
          forEachActionsAPI,
          readContext
        ) as unknown as Record<string, unknown>,
        entityName
      )
    } else if (entityName === 'Verb') {
      // Verb entity - standard verbs with conjugation forms
      const verbOps = createVerbEntityOperations(allVerbRecords)
      entityOperations[entityName] = makeCallableEntityOps(
        wrapEntityOperations(
          entityName,
          verbOps,
          forEachActionsAPI,
          readContext
        ) as unknown as Record<string, unknown>,
        entityName
      )
    } else {
      const baseOps = createEntityOperations(entityName, entity, parsedSchema)
      // Wrap with DBPromise for chainable queries, inject actions for forEach persistence
      const wrappedOps = wrapEntityOperations(entityName, baseOps, forEachActionsAPI, readContext)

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
        // This allows generated child entities to reference the parent via $generatedBy
        const preGeneratedId = typeof args[0] === 'string' ? args[0] : crypto.randomUUID()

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
        if (hasActionsAPI(provider)) {
          return provider.createAction({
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
  const artifacts = createArtifactsAPI(getProvider)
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
        const value = generateContextAwareValue(fieldName, type, fullContext, prompt)
        data[fieldName] = field.isArray ? [value] : value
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
        const generated = await generateEntity(
          generateType,
          field.prompt,
          { parent: typeName, parentData: data, parentId },
          schema
        )

        // Resolve any pending nested relations in the generated data
        const resolvedGenerated = await resolveNestedPending(
          generated,
          relatedEntity,
          schema,
          provider
        )
        const created = await provider.create(generateType, undefined, resolvedGenerated)
        resolved[fieldName] = [created['$id']]

        // Store matched type for union types
        if (field.unionTypes) {
          resolved[`${fieldName}$matchedTypes`] = [generateType]
        }

        // Queue relationship creation for after parent entity is created
        pendingRelations.push({
          fieldName,
          targetType: generateType,
          targetId: created['$id'] as string,
        })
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

      // Generate new related entities
      if (field.isArray) {
        // Generate array of related entities using AI-enabled generation
        const generated = await cascadeGenerateEntity(
          field.relatedType!,
          field.prompt,
          { parent: entityDef.name, parentData: entity, parentId: entityId },
          schema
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

/**
 * Resolve backward fuzzy (<~) fields by using semantic search to find existing entities
 *
 * The <~ operator differs from <- in that it uses semantic/fuzzy matching:
 * - Uses AI/embedding-based similarity to find the best match from existing entities
 * - Does NOT generate new entities - only grounds to existing reference data
 * - Uses hint fields (e.g., categoryHint for category field) to guide matching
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
  const threshold = schemaWithMeta?.$fuzzyThreshold ?? 0.75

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
              // For single fields, return the best match
              const firstMatch = matches[0]
              if (firstMatch) {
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
              // For single fields, return the best match
              const firstMatch = matches[0]
              if (firstMatch) {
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
  const defaultThreshold = schemaWithMeta?.$fuzzyThreshold ?? 0.75

  /**
   * Search all union types in parallel and return the best match
   */
  async function searchUnionTypes(
    types: string[],
    searchQuery: string,
    threshold: number
  ): Promise<SemanticMatchResult | null> {
    if (!hasSemanticSearch(provider)) return null

    // Search all types in parallel - results include $matchedType for tracking
    interface SearchResultWithType extends SemanticSearchResult {
      $matchedType: string
    }

    const allMatches = await Promise.all(
      types.map(async (type) => {
        const matches = await provider.semanticSearch(type, searchQuery, {
          minScore: threshold,
          limit: 3,
        })
        return matches.map((m): SearchResultWithType => ({ ...m, $matchedType: type }))
      })
    )

    // Flatten and find the best match
    const flat = allMatches.flat()
    if (flat.length === 0) return null

    const best = flat.reduce((a, b) => (a.$score > b.$score ? a : b))
    return best.$score >= threshold
      ? { id: best.$id, type: best.$matchedType, score: best.$score }
      : null
  }

  for (const [fieldName, field] of entity.fields) {
    if (field.operator === '~>' && field.direction === 'forward') {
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

          // Try semantic search across all union types
          const match = await searchUnionTypes(typesToSearch, hintStr, threshold)
          if (match) {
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

        // Try semantic search across all union types
        const match = await searchUnionTypes(typesToSearch, searchQuery, threshold)
        if (match) {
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
    // For fuzzy references, try to find an existing entity first
    if (hasSemanticSearch(provider)) {
      const searchQuery = spec.generatedText || spec.prompt || spec.field
      const threshold = spec.threshold ?? 0.75
      // Search across all union types (or just the single type)
      const typesToSearch = spec.unionTypes || [spec.type]

      let bestMatch: { $id: string; $score: number; $matchedType: string } | null = null

      for (const searchType of typesToSearch) {
        const matches = await provider.semanticSearch(searchType, searchQuery, {
          minScore: threshold,
          limit: 1,
        })

        if (matches.length > 0 && matches[0]) {
          if (!bestMatch || matches[0].$score > bestMatch.$score) {
            bestMatch = {
              $id: matches[0].$id,
              $score: matches[0].$score,
              $matchedType: searchType,
            }
          }
        }
      }

      if (bestMatch) {
        // Set metadata on contextData so it's available in the resolved entity
        contextData[`${spec.field}$matched`] = true
        contextData[`${spec.field}$score`] = bestMatch.$score
        contextData[`${spec.field}$matchedType`] = bestMatch.$matchedType
        return bestMatch.$id
      }
    }

    // If no match found for fuzzy, fall through to create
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
          generatedData[fieldName] = generateContextAwareValue(
            fieldName,
            spec.type,
            genCtx,
            fldHint
          )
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
  const resolveProvider = providerFor(schema)
  const hydrate = (row: Record<string, unknown>) =>
    hydrateEntity(row, entity, schema, resolveProvider, 'references')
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
        return Promise.all(results.map((r) => hydrate(r) as T))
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
      // Partial<T> is a subset of Record<string, unknown> - safe cast for provider API
      const results = await provider.list(typeName, {
        where: where as Record<string, unknown>,
      })
      // hydrateEntity returns Record<string, unknown>, cast to T for type-safe API
      return Promise.all(results.map((r) => hydrate(r) as T))
    },

    async search(query: string, options?: SearchOptions): Promise<T[]> {
      const provider = await resolveProvider()
      const results = await provider.search(typeName, query, options)
      return Promise.all(results.map((r) => hydrate(r) as T))
    },

    async create(
      idOrData: string | Omit<T, '$id' | '$type'>,
      maybeDataOrOptions?: Omit<T, '$id' | '$type'> | CreateEntityOptions,
      maybeOptions?: CreateEntityOptions
    ): Promise<T> {
      const provider = await resolveProvider()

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

      // Pre-generate entity ID so child entities can reference us
      const entityId = providedId || crypto.randomUUID()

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

      return hydrate(result) as T
    },

    async update(id: string, data: Partial<Omit<T, '$id' | '$type'>>): Promise<T> {
      try {
        const provider = await resolveProvider()
        // Partial<Omit<T, ...>> is a subset of Record<string, unknown> - safe cast for provider API
        const result = await provider.update(typeName, id, data as Record<string, unknown>)
        return hydrate(result) as T
      } catch (error) {
        if (error instanceof DatabaseError) throw error
        throw wrapDatabaseError(error, 'update', typeName, id)
      }
    },

    async upsert(id: string, data: Omit<T, '$id' | '$type'>): Promise<T> {
      try {
        const provider = await resolveProvider()
        const existing = await provider.get(typeName, id)
        // Omit<T, ...> is a subset of Record<string, unknown> - safe cast for provider API
        if (existing) {
          const result = await provider.update(typeName, id, data as Record<string, unknown>)
          return hydrate(result) as T
        }
        const result = await provider.create(typeName, id, data as Record<string, unknown>)
        return hydrate(result) as T
      } catch (error) {
        if (error instanceof DatabaseError) throw error
        throw wrapDatabaseError(error, 'upsert', typeName, id)
      }
    },

    async delete(id: string): Promise<boolean> {
      try {
        const provider = await resolveProvider()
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
      return Promise.all(
        results.map(
          (r) =>
            ({
              ...hydrate(r),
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
      return Promise.all(
        results.map(
          (r) =>
            ({
              ...hydrate(r),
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
            const generatedText = generateContextAwareValue(
              fieldName,
              typeName,
              draftCtx,
              field.type
            )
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

      const provider = await resolveProvider()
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

export { parseSchema as parse }
