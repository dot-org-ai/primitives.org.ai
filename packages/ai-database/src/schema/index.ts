/** Schema utilities and the shared database factory. */
export {
  DB,
  defineNoun,
  defineVerb,
  nounToSchema,
  ThingSchema,
  NounSchema,
  VerbSchema,
  EdgeSchema,
  SystemSchema,
  createEdgeRecords,
  type InferEntity,
  type PipelineEntityOperations,
  type TypedDB,
  type DBResult,
} from '../schema.js'
export { createNounRecord } from './definition-caches.js'

// Re-export types from types.ts
export type {
  ReferenceSpec,
  Draft,
  Resolved,
  DraftOptions,
  ResolveOptions,
  CascadeProgress,
  CreateEntityOptions,
  OperatorParseResult,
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
  NLQueryResult,
  NLQueryFn,
  NLQueryContext,
  NLQueryPlan,
  NLQueryGenerator,
  GenerateOptions,
  DBOptions,
} from './types.js'

// Re-export parse functions
export { parseOperator, parseField, parseSchema, isPrimitiveType } from './parse.js'

// Re-export seed functions
export { loadSeedData, fetchSeedData, parseDelimitedData, mapSeedDataToRecords } from './seed.js'
export type { SeedResult, SeedResult as SeedOperationResult } from './seed.js'

// Re-export provider
export type {
  DBProvider,
  DBProviderExtended,
  Transaction,
  SemanticSearchResult,
  HybridSearchResult,
} from './provider.js'
export {
  setProvider,
  resolveProvider,
  hasSemanticSearch,
  hasHybridSearch,
  hasEventsAPI,
  hasActionsAPI,
  hasArtifactsAPI,
  hasEmbeddingsConfig,
  hasTransactionSupport,
} from './provider.js'

// Re-export resolve functions
export {
  isEntityId,
  inferTypeFromField,
  resolveContextPath,
  resolveInstructions,
  prefetchContext,
  prefetchContextPaths,
  isPromptField,
  resolveNestedPending,
  resolveReferenceSpec,
  hydrateEntity,
} from './resolve.js'

// Re-export cascade functions
export {
  generateContextAwareValue,
  generateAIFields,
  generateEntity,
  resolveForwardExact,
  generateNaturalLanguageContent,
  // AI generation configuration
  configureAIGeneration,
  getAIGenerationConfig,
  type AIGenerationConfig,
  type GenerationDetails,
  // Value generator configuration
  setValueGenerator,
  getValueGenerator,
} from './cascade.js'

// Re-export semantic functions
export { resolveBackwardFuzzy, resolveForwardFuzzy } from './semantic.js'

// Re-export NL query generator functions
export { createDefaultNLQueryGenerator, matchesFilter, applyFilters } from './nl-query-generator.js'

// Re-export entity operations
export {
  createEntityOperations,
  createEdgeEntityOperations,
  createNounEntityOperations,
  createVerbEntityOperations,
  type EntityOperations,
  type EntityOperationsConfig,
} from './entity-operations.js'

// Re-export NL query functions
export {
  buildNLQueryContext,
  executeNLQuery,
  createNLQueryFn,
  setNLQueryGenerator,
  getNLQueryGenerator,
} from './nl-query.js'

// Re-export dependency graph functions
export {
  buildDependencyGraph,
  topologicalSort,
  detectCycles,
  getParallelGroups,
  getAllDependencies,
  hasCycles,
  visualizeGraph,
  CircularDependencyError,
  PRIMITIVE_TYPES,
  type SchemaDepGraph,
  type SchemaDepNode,
  type SchemaDepEdge,
  type DetectCyclesOptions,
} from './dependency-graph.js'

// Re-export union fallback functions
export {
  parseUnionTypes,
  parseUnionThresholds,
  searchUnionTypes,
  createProviderSearcher,
  type UnionMatch,
  type UnionSearchResult,
  type UnionSearcher,
  type FallbackSearchOptions,
  type SearchError,
} from './union-fallback.js'

// Re-export generation context
export {
  GenerationContext,
  createGenerationContext,
  ContextOverflowError,
  type Entity as GenerationEntity,
  type GenerationContextOptions,
  type ContextSnapshot,
  type FieldContext,
  type BuildContextOptions,
} from './generation-context.js'

// Re-export schema versioning functions
export {
  computeSchemaHash,
  getSchemaVersion,
  setSchemaVersion,
  hasSchemaChanged,
  type SchemaVersionInfo,
} from './version.js'

// Re-export schema diff functions
export {
  diffSchemas,
  describeDiff,
  type FieldChange,
  type PossibleRename,
  type EntityDiff,
  type SchemaDiff,
} from './diff.js'

// Re-export migration functions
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
} from './migration.js'

// Re-export verb derivation functions
export {
  FORWARD_TO_REVERSE,
  BIDIRECTIONAL_PAIRS,
  deriveReverseVerb,
  fieldNameToVerb,
  isPassiveVerb,
  registerVerbPair,
  registerBidirectionalPair,
  registerFieldVerb,
} from './verb-derivation.js'
