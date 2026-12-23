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
import { isDraft, extractRefs, isPlainObject } from './type-guards.js'

import { createEventBridge, type EventBridgeAPI } from './eventbridge.js'
export type { EventBridgeAPI } from './eventbridge.js'

import { logError, logWarn } from './logger.js'
import { thrownError } from '@org.ai/types'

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
  getAIGenerationConfig,
  generateAIFields,
  generateEntity,
  generateContextAwareValue,
  generateNaturalLanguageContent,
  DEFAULT_MAX_DEPTH,
  dropDraftText,
  dropFields,
  markPlaceholders,
  type KnownRecords,
} from './schema/cascade.js'
import {
  checkMaxGenerated,
  countGenerated,
  generateId,
  recordWrites,
  refuseTooMany,
} from './schema/recorded-writes.js'
import { withReferenceIds } from './schema/reference-ids.js'
import type { SystemEntities } from './schema/system-records.js'
export type { NounEntity, VerbEntity, EdgeEntity } from './schema/system-records.js'
import { replaceEntity } from './schema/replace.js'
import { upsertEntity } from './schema/upsert.js'

// Import entity operation factories for internal use
import {
  createEdgeEntityOperations,
  storedEntityOperations,
  writeRelations,
  type PendingRelation,
  createNounEntityOperations,
  createVerbEntityOperations,
} from './schema/entity-operations.js'
import { relationsOfGivenIds } from './schema/union-types.js'
import { lookupReference, matchedType } from './dataloader.js'

import {
  providerFor,
  bindProvider,
  hasActionsAPI,
  hasSemanticSearch,
  hasEmbeddingsConfig,
  type DBProvider,
  knownProvider,
  noteHandler,
} from './schema/provider.js'
import {
  createRelationHydrator,
  hydrateEntity,
  isPromptField,
  knownKey,
  resolveNestedPending,
} from './schema/resolve.js'
import { countRequired, refuseRequiredCycle } from './schema/required-cycle.js'
import { readHint } from './schema/exact-match.js'
import { createNLQueryFn } from './schema/nl-query.js'
import {
  resolveBackwardFuzzy,
  resolveForwardFuzzy,
  resolveReferenceList,
  resolveReferenceSpec,
} from './schema/semantic.js'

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
  DBEvent,
  EventsAPI,
  ActionsAPI,
  ArtifactsAPI,
  NounsAPI,
  VerbsAPI,
  GenerateOptions,
} from './schema/types.js'

// Import error handling utilities
import {
  wrapDatabaseError,
  DatabaseError,
  PartialGenerationError,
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
 * A union has an edge for each of its types. Those after the first have the id `from:name:to`,
 * because `from:name` belongs to the first.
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

      const types = field.unionTypes?.length ? field.unionTypes : [field.relatedType]
      for (const [index, type] of types.entries()) {
        const from = isBackward ? type : typeName
        const to = isBackward ? typeName : type
        edges.push({
          ...(index > 0 && { $id: `${from}:${fieldName}:${to}` }),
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
  /**
   * Whether a failure stops the cascade (default: true).
   *
   * By default create() rejects and removes everything it stored, the root included. With `false`
   * the cascade skips what failed and goes on, and the returned entity lists the failures in
   * `$errors`.
   */
  stopOnError?: boolean
}

/** A relation that a cascade with `stopOnError: false` could not fill, listed in `$errors` */
export interface CascadeError {
  /** Entity that is missing the relation */
  type: string
  id: string
  field: string
  error: string
}

/**
 * Options for the create() method
 */
export interface CreateEntityOptions extends CascadeOptions {
  /** Only create a draft, don't resolve references */
  draftOnly?: boolean
  /**
   * The most records that this create() may generate for references, not counting the record itself.
   * No limit unless it is set. With more, it rejects and undoes what it stored. If required `->`
   * references alone need more, that is before the first model call. Otherwise the calls made until
   * then are paid for. Replaces the `maxGenerated` of `DB()`.
   */
  maxGenerated?: number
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
  : // With a back reference: 'Entity.field'
  T extends `${infer Type}.${string}`
  ? InferReference<S, Type>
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

/** A field that a caller can leave out: optional, or `create()` generates or loads it */
type IsOptional<Definition> = Definition extends readonly [infer Inner]
  ? IsOptional<Inner>
  : Definition extends string
  ? string extends Definition
    ? true // Without `as const` the definition is not known
    : Definition extends
        | `${string}?`
        | `->${string}`
        | `~>${string}`
        | `<-${string}`
        | `<~${string}`
    ? true
    : Definition extends `${string} | ${string}`
    ? false
    : Definition extends `${string}.${string}`
    ? true
    : unknown extends FieldToTS<Definition extends `${infer Item}[]` ? Item : Definition>
    ? true // A description, or the name of a type
    : false
  : true

/** A record, or a list of records, can also be given by id */
type OrId<Value> = Value extends { $id: string }
  ? Value | string
  : Value extends Array<infer Item>
  ? Item extends { $id: string }
    ? Array<Item | string>
    : Value
  : Value

/**
 * The data for `create()` and `upsert()`. Fields that are optional can be left out, and so can
 * relations and described fields, which `create()` generates or loads.
 */
export type EntityInput<TSchema extends DatabaseSchema, TEntity extends keyof TSchema> = Flat<
  {
    [K in keyof TSchema[TEntity] as IsOptional<TSchema[TEntity][K]> extends true ? never : K]: OrId<
      InferEntity<TSchema, TEntity>[K]
    >
  } & {
    [K in keyof TSchema[TEntity] as IsOptional<TSchema[TEntity][K]> extends true ? K : never]?:
      | OrId<InferEntity<TSchema, TEntity>[K]>
      | null
      | undefined
  } & {
    /** What to search for, for a `~>` or `<~` field */
    [K in keyof TSchema[TEntity] & string as `${K}Hint`]?: unknown
  }
>
/** What `create()` returns. `$errors` is there if a cascade with `stopOnError: false` failed in part */
export type Created<T> = T & { $errors?: CascadeError[] }

/** One type in place of an intersection, which would accept a text if all fields are optional */
type Flat<T> = { [K in keyof T]: T[K] }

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
 *
 * `TInput` is the data that `create()` and `upsert()` take, and `update()` in part.
 */
export interface PipelineEntityOperations<T, TInput = Omit<T, '$id' | '$type'>> {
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

  /** Create a new entity. With `draftOnly: true` this is a draft, which is not stored */
  create(data: TInput, options: CreateEntityOptions & { draftOnly: true }): Promise<Draft<T>>
  create(
    id: string,
    data: TInput,
    options: CreateEntityOptions & { draftOnly: true }
  ): Promise<Draft<T>>
  create(data: TInput, options?: CreateEntityOptions & { draftOnly?: false }): Promise<Created<T>>
  create(
    id: string,
    data: TInput,
    options?: CreateEntityOptions & { draftOnly?: false }
  ): Promise<Created<T>>
  create(data: TInput, options?: CreateEntityOptions): Promise<T | Draft<T>>
  create(id: string, data: TInput, options?: CreateEntityOptions): Promise<T | Draft<T>>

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
  draft(data: Partial<TInput>, options?: DraftOptions): Promise<Draft<T>>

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
  update(id: string, data: Partial<TInput>): Promise<T>

  /** Upsert an entity */
  upsert(id: string, data: TInput): Promise<T>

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
  /**
   * The most records that one create() may generate for references, not counting the record itself.
   * No limit unless it is set. With more, it rejects and undoes what it stored. If required `->`
   * references alone need more, that is before the first model call. Otherwise the calls made until
   * then are paid for. With `stopOnError: false`, the cascade keeps what is within the limit.
   */
  maxGenerated?: number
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
  [K in keyof TSchema]: PipelineEntityOperations<InferEntity<TSchema, K>, EntityInput<TSchema, K>> &
    NLQueryFn<InferEntity<TSchema, K>>
} & SystemEntities & {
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

    /** Set entity data by ID (creates or replaces). A field that `data` leaves out is removed. */
    set(type: string, id: string, data: Record<string, unknown>): Promise<unknown>

    /**
     * Create one record. A model gives the described fields and required relations that `data` leaves
     * out, as in `db.Post.create()`. Throws if the model fails. A field with only a type, such as
     * `'string'`, stays empty.
     *
     * With a `count` above 1, this creates the records one after another and returns an array. If one
     * fails, the earlier ones stay, and a {@link PartialGenerationError} has them in `created`.
     *
     * With `mode: 'background'`, this stores a pending `generate` action and returns it. Nothing in this
     * package runs that action: a worker of the host must.
     */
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
     * Subscribe to `draft` and `resolve`, or to the events of the store, as `events.on()` does:
     * `Post.created`, `Post.updated` and `Post.deleted`, with patterns such as `Post.*` and `*.created`.
     *
     * Throws for a store without events, such as Postgres, ClickHouse or DO SQLite. If the store is not
     * there yet, because `provider` is a function, that is an error in the log instead.
     *
     * @example
     * ```ts
     * db.on('draft', (entity) => console.log('Draft created:', entity.$type))
     * db.on('resolve', (entity) => console.log('Entity resolved:', entity.$type))
     * db.on('Post.created', (event) => console.log('Post created:', event.object))
     * ```
     */
    on(event: 'draft' | 'resolve', handler: (entity: unknown) => void): () => void
    on(event: string, handler: (event: DBEvent) => void | Promise<void>): () => void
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

let hasWarnedOfEmbeddings = false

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
  checkMaxGenerated(options?.maxGenerated)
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
  const relationInfo = new Map<string, Map<string, string | string[]>>()
  for (const [entityName, entity] of parsedSchema.entities) {
    const fieldRelations = new Map<string, string | string[]>()
    for (const [fieldName, field] of entity.fields) {
      if (field.isRelation && field.relatedType) {
        fieldRelations.set(fieldName, field.unionTypes ?? field.relatedType)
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
  const readContext = {
    getProvider,
    relationInfo,
    hydrateRelated: createRelationHydrator(parsedSchema, getProvider),
  }
  // Snapshot explicit overrides for this database. Unconfigured instances
  // continue to follow the global settings at generation time.
  const generation = options?.aiGeneration
    ? { ...getAIGenerationConfig(), ...options.aiGeneration }
    : undefined

  // Configure provider with embeddings settings if provided
  if (options?.embeddings) {
    const embeddingsConfig = options.embeddings
    getProvider()
      .then((provider) => {
        if (hasEmbeddingsConfig(provider)) {
          provider.setEmbeddingsConfig(embeddingsConfig)
        } else if (!hasWarnedOfEmbeddings) {
          // Once, because an app can call DB() for each request
          hasWarnedOfEmbeddings = true
          // Warn that embeddings configuration was provided but provider doesn't support it
          logWarn(
            'Embeddings configuration provided but current provider does not support semantic search. ' +
              'Embeddings will not be generated. Use a provider with embedding support (e.g., createMemoryProvider()).'
          )
        }
      })
      .catch((error) => {
        logError('Failed to configure embeddings on provider:', thrownError(error, 'The provider'))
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
          logError(`Error in event handler for ${eventType}:`, thrownError(e, 'The handler'))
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
      const ops = createSchemaOperations(
        entityName,
        entity,
        parsedSchema,
        emitInternalEventForOps,
        generation,
        options?.maxGenerated
      )
      const wrappedOps = wrapEntityOperations(entityName, ops, forEachActionsAPI, readContext)
      wrappedOps.draft = ops.draft
      wrappedOps.resolve = ops.resolve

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
            await upsertEntity(provider, entityName, $id, data as Record<string, unknown>, entity)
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

  // Drafts have events of this DB() only. All others come from the store
  function onInternal(eventType: string, given: (data: never) => void): () => void {
    const handler = given as (data: unknown) => void
    if (eventType !== 'draft' && eventType !== 'resolve') return events.on(eventType, handler)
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
      const entity = parsedSchema.entities.get(type)
      const stored = withReferenceIds(entity, data)
      return replaceEntity(await getProvider(), type, id, stored, entity)
    },

    async generate(options: GenerateOptions) {
      const { type, data = {}, count = 1 } = options
      const operations = parsedSchema.entities.has(type)
        ? (entityOperations[type] as EntityOperations<Record<string, unknown>>)
        : undefined
      if (!operations) throw new Error(`Cannot generate '${type}': the schema has no such type`)
      if (!Number.isSafeInteger(count) || count < 1) {
        throw new RangeError(`count must be a whole number from 1, but is ${count}`)
      }
      const provider = await getProvider()
      if (options.mode === 'background') {
        // Return action ID for tracking
        if (hasActionsAPI(provider)) {
          return provider.createAction({
            type: 'generate',
            data: options,
            total: count,
          })
        }
      }
      const created: unknown[] = []
      while (created.length < count) {
        try {
          created.push(await operations.create({ ...data }))
        } catch (error) {
          if (created.length === 0) throw error
          throw new PartialGenerationError(type, created, count, thrownError(error, 'The record'))
        }
      }
      return count === 1 ? created[0] : created
    },

    ask: createNLQueryFn(parsedSchema),

    on: onInternal,

    ...entityOperations,
  } as unknown as TypedDB<TSchema>

  // Create sub-APIs using extracted factory functions
  const events = createEventsAPI(getProvider, () => {
    noteHandler(parsedSchema)
    return knownProvider(parsedSchema)
  })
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
// Reference Resolution
// =============================================================================

/**
 * Find the type of each supplied forward ID and queue the links of the array fields.
 *
 * resolve() has already created the missing required references, and only cascadeGenerate()
 * creates array entries.
 */
async function resolveForwardExact(
  data: Record<string, unknown>,
  entity: ParsedEntity,
  provider: DBProvider
): Promise<{
  data: Record<string, unknown>
  pendingRelations: PendingRelation[]
}> {
  const resolved = { ...data }
  const pendingRelations: PendingRelation[] = []

  for (const [fieldName, field] of entity.fields) {
    if (field.operator === '->' && field.direction === 'forward') {
      const relations = await relationsOfGivenIds(
        resolved,
        fieldName,
        field,
        provider.get.bind(provider)
      )
      if (field.isArray) pendingRelations.push(...relations)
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
 * @param errors - Collects the failures that `stopOnError: false` steps over (mutated)
 * @param knownBefore - The records that the prompts of the children may have, if $context names them
 */
async function cascadeGenerate(
  entity: Record<string, unknown>,
  entityDef: ParsedEntity,
  schema: ParsedSchema,
  store: DBProvider,
  options: CascadeOptions,
  depth: number,
  progress: CascadeProgress,
  errors: CascadeError[],
  knownBefore: KnownRecords,
  generation?: AIGenerationConfig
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
  // A copy, so that a prompt does not depend on the fields that were generated before
  const known = new Map(knownBefore).set(knownKey(entityDef.name, entityId), entity)

  for (const [fieldName, field] of entityDef.fields) {
    // Only cascade through forward relationships (-> or ~>) that are arrays
    // or single references that haven't been populated yet
    const isForwardRelation = field.operator === '->' || field.operator === '~>'
    const isGeneratableRelation = isForwardRelation && field.relatedType

    if (!isGeneratableRelation) continue

    // Check if this type should be cascaded (if cascadeTypes filter is set)
    const isIncluded = (type: string) =>
      !options.cascadeTypes || options.cascadeTypes.includes(type)
    const types = field.unionTypes?.length ? field.unionTypes : [field.relatedType!]
    const value = entity[fieldName]
    const given: string[] = Array.isArray(value)
      ? value
      : typeof value === 'string' && value
      ? [value]
      : []
    // What is generated has the first type of a union
    if (!(given.length > 0 ? types : [field.relatedType!]).some(isIncluded)) continue

    // Report progress for this type
    progress.currentDepth = depth
    progress.depth = depth
    if (field.relatedType !== undefined) {
      progress.currentType = field.relatedType
    }
    options.onProgress?.({ ...progress, phase: 'generating' })

    const { provider, undo } = recordWrites(store)
    const existing = entity[fieldName]
    try {
      // Cascade into the records that are there already
      for (const [index, childId] of given.entries()) {
        const match = matchedType(entity, fieldName, types, field.isArray ? index : undefined)
        const found = await lookupReference(childId, types, match, provider.get.bind(provider))
        const definition = found && schema.entities.get(found.type)
        if (!definition || !isIncluded(found.type)) continue
        await cascadeGenerate(
          found.row,
          definition,
          schema,
          provider,
          options,
          depth + 1,
          progress,
          errors,
          known,
          generation
        )
      }
      if (given.length > 0) continue

      const relatedEntityDef = schema.entities.get(field.relatedType!)
      if (!relatedEntityDef) continue

      // Generate new related entities
      const parentContext = {
        ...{ parent: entityDef.name, parentData: entity, parentId: entityId },
        // One for a `~>` or a required `->` gets only its parent, as outside of a cascade
        ...(field.operator === '->' && (field.isArray || field.isOptional) && { known }),
      }
      if (field.isArray) {
        countGenerated(provider, field.relatedType!, schema)
        // Generate array of related entities using AI-enabled generation
        const generated = await generateEntity(
          field.relatedType!,
          field.prompt,
          parentContext,
          schema,
          0,
          generation
        )

        const created = await provider.create(
          field.relatedType!,
          undefined,
          await resolveNestedPending(generated, relatedEntityDef, schema, provider)
        )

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
          progress,
          errors,
          known,
          generation
        )
      } else {
        countGenerated(provider, field.relatedType!, schema)
        // Generate single related entity using AI-enabled generation
        const generated = await generateEntity(
          field.relatedType!,
          field.prompt,
          parentContext,
          schema,
          0,
          generation
        )

        const created = await provider.create(
          field.relatedType!,
          undefined,
          await resolveNestedPending(generated, relatedEntityDef, schema, provider)
        )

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
          progress,
          errors,
          known,
          generation
        )
      }
    } catch (error) {
      options.onError?.(error as Error, { type: field.relatedType!, depth })
      // create() takes back the whole graph. Otherwise take back this field only and go on.
      if (options.stopOnError !== false) throw error
      entity[fieldName] = existing
      const failure = await undo(error)
      errors.push({
        type: entityDef.name,
        id: entityId,
        field: fieldName,
        error: failure instanceof Error ? failure.message : String(failure),
      })
    }
  }
}

/** The DB creation pipeline owns draft, resolve and their lifecycle events. */
function createSchemaOperations(
  typeName: string,
  entity: ParsedEntity,
  schema: ParsedSchema,
  emit: (phase: 'draft' | 'resolve', data: unknown) => void,
  generation?: AIGenerationConfig,
  maxGenerated?: number
) {
  type Row = Record<string, unknown>
  const resolveProvider = providerFor(schema)
  const hydrate = (row: Row) => hydrateEntity(row, entity, schema, resolveProvider, 'references')
  const ops = {
    ...storedEntityOperations<Row>(typeName, entity, resolveProvider, hydrate),

    async create(
      first: unknown,
      second?: unknown,
      third?: unknown,
      /** Internal: the recorded provider of this creation */
      provider?: DBProvider
    ): Promise<Row> {
      if (!provider) {
        const own: unknown = typeof first === 'string' ? third : second
        const max = (isPlainObject(own) ? (own as CreateEntityOptions) : undefined)?.maxGenerated
        const recorded = recordWrites(await resolveProvider(), max ?? maxGenerated)
        try {
          return await ops.create(first, second, third, recorded.provider)
        } catch (error) {
          throw await recorded.undo(error)
        }
      }

      // Normalize (data, options?) and (id, data, options?) exactly once.
      const [id, input, opts] =
        typeof first === 'string' ? [first, second, third] : [undefined, first, second]
      const options: CreateEntityOptions | undefined = isPlainObject(opts) ? opts : undefined
      const supplied = withReferenceIds(entity, isPlainObject(input) ? input : {})
      if (!options?.draftOnly) {
        refuseRequiredCycle(typeName, schema, supplied)
        refuseTooMany(provider, typeName, countRequired(typeName, schema, supplied) - 1)
      }
      const draft = await ops.draft(supplied)
      if (options?.draftOnly) return draft

      // Child entities reference this ID during resolution. Cascade owns arrays.
      const entityId = id || generateId(provider)
      draft['$id'] = entityId
      for (const [name, spec] of Object.entries(draft.$refs)) {
        if (Array.isArray(spec)) {
          delete draft.$refs[name]
          draft[name] = undefined
        }
      }
      const enabled = (generation ?? getAIGenerationConfig()).enabled
      if (enabled) dropDraftText(draft, supplied, entity)
      const data: Row = { ...(await ops.resolve(draft, undefined, provider)) }
      delete data['$phase']
      delete data['$refs']
      delete data['$errors']
      delete data['$type']

      // Draft text is generated before referenced entities are available.
      // Recompute only synthesized prompt fields with the resolved context.
      // A caller-supplied value and explicit draft() output stay intact.
      const dependencies = entity.schema?.['$context']
      const instructions = entity.schema?.['$instructions']
      if (
        enabled ||
        (Array.isArray(dependencies) && dependencies.length > 0) ||
        (typeof instructions === 'string' && instructions.includes('{'))
      ) {
        for (const [name, field] of entity.fields) {
          if (!field.isRelation && isPromptField(field) && supplied[name] == null) {
            dropFields(data, [name])
          }
        }
      }

      const { data: resolvedData, pendingRelations } = await resolveForwardExact(
        data,
        entity,
        provider
      )

      // Resolve forward fuzzy (~>) fields by semantic search then generation
      const { data: fuzzyResolvedData, pendingRelations: fuzzyPendingRelations } =
        await resolveForwardFuzzy(
          typeName,
          resolvedData,
          entity,
          schema,
          provider,
          entityId,
          generation
        )

      // Resolve backward fuzzy (<~) fields by semantic search against existing entities
      const backwardResolvedData = await resolveBackwardFuzzy(
        fuzzyResolvedData,
        entity,
        schema,
        provider
      )

      // Generate AI fields for entities with $context dependencies
      // This handles prompt fields like 'string (compelling title)' that need context
      const known: KnownRecords = new Map()
      const finalData = await generateAIFields(
        backwardResolvedData,
        typeName,
        entity,
        schema,
        provider,
        generation,
        { preserveProvided: true, known }
      )

      let result: Record<string, unknown>
      try {
        result = await provider.create(typeName, entityId, finalData)
      } catch (error) {
        if (error instanceof DatabaseError) throw error
        throw wrapDatabaseError(error, 'create', typeName, entityId)
      }

      // resolve() has found or created the others
      const checked = (relation: PendingRelation): PendingRelation =>
        supplied[relation.fieldName] == null ? { ...relation, isUnchecked: false } : relation
      await writeRelations(
        provider,
        typeName,
        entityId,
        pendingRelations.map(checked),
        fuzzyPendingRelations.map(checked),
        '-'
      )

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

        const errors: CascadeError[] = []

        // Report initial progress
        options.onProgress?.({ ...progress })

        try {
          await cascadeGenerate(
            result,
            entity,
            schema,
            provider,
            options,
            0,
            progress,
            errors,
            known,
            generation
          )

          // Report completion
          progress.phase = 'complete'
          options.onProgress?.({ ...progress })
        } catch (error) {
          progress.phase = 'error'
          options.onProgress?.({ ...progress })
          throw error
        }
        if (errors.length > 0) result['$errors'] = errors
      }

      return hydrate(result)
    },

    async draft(data: Row, options?: DraftOptions): Promise<Draft<Row>> {
      const draftData = { ...data }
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
            for (const [k, v] of Object.entries(data)) {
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
            markPlaceholders(draftData, [fieldName])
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
            const hintValue = data[hintKey]
            const hints = Array.isArray(hintValue)
              ? hintValue
              : hintValue
              ? [hintValue]
              : [generateNaturalLanguageContent(fieldName, field.prompt, field.relatedType, data)]

            const refSpecs: ReferenceSpec[] = hints.map((hint: unknown) => {
              const generatedText = String(hint)
              const given = hintValue ? readHint(hint) : undefined
              return {
                field: fieldName,
                operator: field.operator!,
                type: field.relatedType,
                matchMode,
                resolved: false,
                ...(field.unionTypes !== undefined && { unionTypes: field.unionTypes }),
                ...(field.prompt !== undefined && { prompt: field.prompt }),
                ...(given !== undefined && { hint: given }),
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
            const hintValue = data[hintKey] as string | undefined
            const generatedText =
              hintValue ||
              generateNaturalLanguageContent(fieldName, field.prompt, field.relatedType, data)
            draftData[fieldName] = generatedText
            const given = readHint(hintValue)

            refs[fieldName] = {
              field: fieldName,
              operator: field.operator!,
              type: field.relatedType,
              matchMode,
              resolved: false,
              ...(field.unionTypes !== undefined && { unionTypes: field.unionTypes }),
              ...(field.prompt !== undefined && { prompt: field.prompt }),
              ...(given !== undefined && { hint: given }),
              ...(generatedText !== undefined && { generatedText }),
              ...(threshold !== undefined && { threshold }),
            }

            if (options?.stream && options.onChunk) {
              options.onChunk(generatedText)
            }
          }
        }
      }

      const draft: Draft<Row> = { ...draftData, $phase: 'draft', $refs: refs, $type: typeName }
      emit('draft', draft)
      return draft
    },

    async resolve(
      draft: unknown,
      options?: ResolveOptions,
      /** Internal: the provider of the creation that this belongs to */
      store?: DBProvider
    ): Promise<Resolved<Row>> {
      // Validate that this is actually a draft - use type guard for safe access
      if (!isDraft(draft)) {
        throw new Error('Cannot resolve entity: not a draft (missing $phase: "draft")')
      }

      const { provider: recorded, undo } = recordWrites(
        store ?? (await resolveProvider()),
        maxGenerated
      )
      const resolved: Resolved<Row> = { ...draft, $phase: 'resolved' }
      const errors: Array<{ field: string; error: string }> = []

      // The placeholder text of a referenced record follows the $instructions of this type
      const instructions = entity.schema?.['$instructions']
      const withInstructions = (spec: ReferenceSpec): ReferenceSpec =>
        typeof instructions === 'string' ? { ...spec, sourceInstructions: instructions } : spec

      // Remove draft markers
      delete resolved['$refs']

      // Extract refs using type guard - safe access since isDraft validated
      const refs = (extractRefs(draft) || {}) as Record<string, ReferenceSpec | ReferenceSpec[]>

      // Resolve each reference
      for (const [fieldName, refSpec] of Object.entries(refs)) {
        const { provider, undo: undoField } = recordWrites(recorded)
        try {
          if (Array.isArray(refSpec)) {
            // Array of references
            resolved[fieldName] = await resolveReferenceList(
              refSpec.map(withInstructions),
              resolved,
              schema,
              provider,
              generation,
              (id) => options?.onResolved?.(fieldName, id)
            )
          } else {
            // Single reference
            const resolvedId = await resolveReferenceSpec(
              withInstructions(refSpec),
              resolved,
              schema,
              provider,
              generation
            )
            if (resolvedId) {
              resolved[fieldName] = resolvedId
              resolved[`${fieldName}$autoGenerated`] = true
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

      // Add $errors if onError mode is 'skip' (even if empty, to indicate skip mode was used)
      // or if there are actual errors
      if (errors.length > 0 || options?.onError === 'skip') {
        resolved['$errors'] = errors
      }

      resolved['$type'] = typeName
      emit('resolve', resolved)
      return resolved
    },
  } satisfies EntityOperations<Row>
  return ops
}

export { parseSchema as parse }
