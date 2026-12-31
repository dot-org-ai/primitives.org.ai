/**
 * Worker Export - WorkerEntrypoint and Durable Object for Cloudflare Workers
 *
 * Use this export when deploying ai-database as a Cloudflare Worker service.
 *
 * @example
 * ```typescript
 * // worker.ts - the ai-database service
 * import { DatabaseWorker, DatabaseDO } from 'ai-database/worker'
 *
 * export { DatabaseDO }
 * export default DatabaseWorker
 * ```
 *
 * @example
 * ```jsonc
 * // wrangler.jsonc
 * {
 *   "name": "ai-database",
 *   "main": "src/worker.ts",
 *   "durable_objects": {
 *     "bindings": [
 *       { "name": "DATABASE_DO", "class_name": "DatabaseDO" }
 *     ]
 *   },
 *   "migrations": [{ "tag": "v1", "new_sqlite_classes": ["DatabaseDO"] }],
 *   "vars": { "DATABASE_NAMESPACE": "my-namespace" }
 * }
 * ```
 *
 * @packageDocumentation
 */

// Re-export worker classes
export {
  DatabaseService,
  DatabaseService as DatabaseWorker,
  DatabaseServiceCore,
  DatabaseDO,
} from '../worker.js'

// Re-export DBProvider adapter for worker services
export {
  createWorkerProvider,
  createBasicWorkerProvider,
  type DatabaseWorkerService,
  type WorkerProviderOptions,
} from './db-provider.js'

// Re-export worker-specific types
export type {
  StorageMode,
  EventsGcMode,
  StorageModeOptions,
  ResolvedStorageConfig,
} from './storage-modes.js'
export {
  DEFAULT_PAGE_SIZE_BYTES,
  MAX_OLTP_PAGE_SIZE_BYTES,
  DEFAULT_BLOCK_ROWS,
  DEFAULT_EVENTS_RING_CAPACITY,
  DEFAULT_EVENTS_MAX_EPOCHS,
  DEFAULT_EMBEDDING_CHUNK_SIZE,
  STORAGE_HEADERS,
  resolveStorageConfig,
  storageConfigToHeaders,
} from './storage-modes.js'

export type {
  // Environment types
  Env,
  // The authority that a host supplies to DatabaseServiceCore
  NamespaceGrant,
  EnvWithAI,
  // Execution context
  MockExecutionContext,
  MockDurableObjectState,
  MockDurableObjectStorage,
  MockDurableObjectId,
  // SQL storage types
  SqlStorage,
  SqlStorageResult,
  // Database row types
  DataRow,
  RelRow,
  EventRow,
  EmbeddingRow,
  SubscriptionRow,
  MetaRow,
  CountRow,
  // Deserialized row types
  DeserializedDataRow,
  DeserializedRelRow,
  DeserializedEventRow,
  // Event handler type
  DatabaseEventHandler,
  // Action types
  ActionStatus,
  Action,
  Artifact,
  // Request body types
  CreateDataBody,
  UpdateDataBody,
  CreateRelBody,
  CreateEventBody,
  SearchBody,
  SemanticSearchBody,
  HybridSearchBody,
  TraverseFilterBody,
  ReplayEventsBody,
  SubscribeBody,
  EmbeddingsConfigBody,
  EmbeddingsGenerateBody,
  EmbeddingsBatchBody,
  UpdateRelMetadataBody,
  QueryListBody,
  QueryFindBody,
  PipelineConfigBody,
  PipelineTestErrorBody,
  // Result types
  EntityResult,
  SearchResult,
  SemanticSearchResult,
  HybridSearchResult,
} from '../worker.js'

// Re-export default
export { default } from '../worker.js'
