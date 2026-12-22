/**
 * RPC Client for AI Database
 *
 * Provides a typed RPC client that connects to the deployed
 * ai-database worker through the RPC adapter in `./transports/rpc`.
 *
 * This module is designed to work in browsers and edge runtimes
 * without any Node.js-specific dependencies.
 *
 * @example
 * ```ts
 * import { createDatabaseClient } from 'ai-database/client'
 *
 * const client = createDatabaseClient('https://ai-database.workers.dev')
 * const service = client.connect('my-namespace')
 * const post = await service.create('Post', { title: 'Hello World' })
 * const found = await service.get('Post', post.$id)
 * ```
 *
 * To supply a transport, use `ai-database/client/core`.
 *
 * @packageDocumentation
 */

// Re-export core types for client usage
export type {
  // Thing types (mdxld-based)
  ThingFlat,
  ThingExpanded,
  // Schema types
  DatabaseSchema,
  EntitySchema,
  FieldDefinition,
  PrimitiveType,
  ParsedSchema,
  ParsedEntity,
  ParsedField,
  // Provider types
  DBProvider,
  ListOptions,
  SearchOptions,
  // DB Result type
  DBResult,
  TypedDB,
  EntityOperations,
  // Event types
  DBEvent,
  ActorData,
  // Action types
  DBAction,
  // Artifact types
  DBArtifact,
  // Natural Language Query types
  NLQueryResult,
  NLQueryContext,
  NLQueryPlan,
  // Graph Database Types (for @mdxdb adapters)
  EntityId,
  Thing,
  Relationship,
  // Query Types
  QueryOptions,
  ThingSearchOptions,
  CreateOptions,
  UpdateOptions,
  RelateOptions,
  // Event/Action/Artifact Option Types
  StoreArtifactOptions,
  EventQueryOptions,
  ActionQueryOptions,
  ActionStatus,
  ArtifactType,
  // Client Interfaces
  DBClient,
  DBClientExtended,
  // Semantic Search types
  SemanticSearchOptions,
  HybridSearchOptions,
} from './schema.js'

// Re-export DB factory for client-side schema definition
export { DB } from './schema.js'

// Re-export type utilities
export { toExpanded, toFlat } from './types.js'

export type {
  EntityResult,
  SearchResult,
  SemanticSearchResult,
  HybridSearchResult,
  DeserializedEventRow,
  Action,
  Artifact,
  DatabaseServiceCoreAPI,
  DatabaseServiceAPI,
  DatabaseClientOptions,
} from './client-core.js'
export {
  default,
  createRpcDatabaseClient as createDatabaseClient,
  type DatabaseClient,
} from './transports/rpc.js'
