/**
 * digital-objects - Unified storage primitive for AI primitives
 *
 * Core concepts:
 * - **Nouns**: Entity type definitions (singular/plural/schema)
 * - **Verbs**: Action definitions (conjugations, reverse forms)
 * - **Things**: Entity instances (the actual data)
 * - **Actions**: Events + Relationships + Audit Trail (unified graph edges)
 *
 * Providers:
 * - `MemoryProvider`: In-memory for tests
 * - `NS`: SQLite in Cloudflare Durable Objects (import from 'digital-objects/ns')
 *
 * @packageDocumentation
 */

// Types
export type {
  Noun as NounType,
  NounDefinition,
  Verb,
  VerbDefinition,
  Thing,
  Action,
  ActionStatusType,
  FieldDefinition,
  ExtendedFieldDefinition,
  SimpleFieldType,
  PrimitiveType,
  ListOptions,
  ActionOptions,
  DigitalObjectsProvider,
  Direction,
  // SVO co-design (aip-akqb): Frame, role taxonomy, provenance
  Frame,
  FrameRole,
  VerbSource,
  NounRef,
  ThingRef,
  ActionRef,
  // Token strata (L0 — orthogonal to Frame)
  TokenStratum,
  // Event-spine convergence (stack-q9g.8.2): 5W+H observation + append-only mode
  ActionWhere,
  ActionWhy,
  ActionHow,
  Observation,
  ObservationInput,
  ObservationQuery,
  ObservationLog,
  // Shared attestation vocabulary (canonical home: @org.ai/types)
  ResolvedWho,
  AttestationGrade,
  WhoResolver,
} from './types.js'

// Validation utilities and constants
export { validateDirection, MAX_BATCH_SIZE, ActionStatus } from './types.js'

// Event-spine convergence (stack-q9g.8.2): the Action->Event projector and the
// append-only observation ledger.
export {
  actionToEvent,
  MemoryObservationLog,
  ObservationConflictError,
  assertedWhoResolver,
} from './observation.js'

// Memory Provider
export { MemoryProvider, createMemoryProvider } from './memory-provider.js'

// Linguistic utilities
export {
  deriveNoun,
  deriveVerb,
  pluralize,
  singularize,
  capitalize,
  preserveCase,
  isVowel,
  splitCamelCase,
  toKebabCase,
  shouldDoubleConsonant,
  toPastParticiple,
  toActor,
  toPresent,
  toGerund,
  toResult,
} from './linguistic.js'

// NS Client (for HTTP access to NS Durable Object)
export { NSClient, createNSClient } from './ns-client.js'
export type { NSClientOptions } from './ns-client.js'

// R2 Persistence (backup/restore to Cloudflare R2)
export {
  createSnapshot,
  restoreSnapshot,
  appendWAL,
  replayWAL,
  compactWAL,
  exportJSONL,
  importJSONL,
  exportToR2,
  importFromR2,
} from './r2-persistence.js'
export type { Snapshot, WALEntry, SnapshotOptions, SnapshotResult } from './r2-persistence.js'

// ai-database Adapter
export { createDBProviderAdapter } from './ai-database-adapter.js'
export type {
  DBProvider,
  ListOptions as DBListOptions,
  SearchOptions,
  SemanticSearchOptions,
  HybridSearchOptions,
} from './ai-database-adapter.js'

// Errors
export {
  DigitalObjectsError,
  NotFoundError,
  ValidationError,
  ConflictError,
  TokenStratumViolation,
  errorToResponse,
} from './errors.js'

// Token strata sugar factories
export { Frozen, Negotiable, Expression, Composition } from './token-strata.js'
export type { StratumFieldType, StratumOpts } from './token-strata.js'

// Schema Validation
export { validateOnly, validateData } from './schema-validation.js'
export type {
  SchemaValidationError,
  ValidationErrorCode,
  ValidationResult,
  ValidationOptions,
} from './schema-validation.js'

// Ontology() Factory - storage-agnostic SVO vocabulary (graphdl Graph() +
// Frame layering + provider binding). The recommended way to define a
// vocabulary; supersedes the DO()/Noun() instance-proxy factories below.
export { Ontology } from './ontology.js'
export type { OntologyVocabulary, OntologyOptions, VerbSpec } from './ontology.js'

// DO() Factory - Declarative Digital Object Definitions
export {
  DO,
  DigitalObjectDefinition,
  parseFieldType,
  parseField,
  parseEnumValues,
  parseCascade,
  parseFilters,
  isGenerativeString,
} from './do.js'
export type {
  DODefinition,
  DOContext,
  DOStorage,
  DOInstance,
  ParsedDefinition,
  ParsedField,
  CascadeDefinition,
  CascadeOperator,
  CallableDefinition,
  InferSchema,
  FilterCondition,
  GenerativeFunctionDef,
  CodeFunctionDef,
  FunctionDef,
  EventHandler,
  ScheduleHandler,
  MigrateHandler,
} from './do.js'

// Noun() Factory - High-level entity definition API
export { Noun } from './noun.js'
export type {
  PropertyValue,
  NounDefinitionInput,
  NounSchema,
  NounInstance,
  NounEntity,
  VerbConjugation,
  NounProvider,
  PipelineableNounProvider,
  RpcPromise,
  NounOptions,
  BeforeHookHandler,
  AfterHookHandler,
  EntityEvent,
} from './noun-types.js'

// Noun runtime
export {
  setProvider,
  getProvider,
  setProviderFactory,
  clearProviderFactory,
  createScopedProvider,
  MemoryNounProvider,
  setEntityRegistry,
  getEntityRegistry,
  subscribeToEvents,
  clearEventBus,
} from './noun-proxy.js'
export { registerNoun, getNounSchema, getAllNouns, clearRegistry } from './noun-registry.js'
export { parseProperty, parseNounDefinition, isVerbDeclaration } from './noun-parse.js'

// RPC Promise pipelining
export { createRpcPromise, isRpcPromise, wrapRpcPromise, BatchCollector } from './rpc-promise.js'
export type { BatchOperation } from './rpc-promise.js'
export type { BatchContext } from './noun-types.js'
