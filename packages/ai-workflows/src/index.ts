/**
 * ai-workflows - Event-driven workflows with $ context
 *
 * @example
 * ```ts
 * import { Workflow } from 'ai-workflows'
 *
 * // Create a workflow with $ context
 * const workflow = Workflow($ => {
 *   // Register event handlers
 *   $.on.Customer.created(async (customer, $) => {
 *     $.log('New customer:', customer.name)
 *     await $.send('Email.welcome', { to: customer.email })
 *   })
 *
 *   $.on.Order.completed(async (order, $) => {
 *     $.log('Order completed:', order.id)
 *   })
 *
 *   // Register scheduled tasks
 *   $.every.hour(async ($) => {
 *     $.log('Hourly check')
 *   })
 *
 *   $.every.Monday.at9am(async ($) => {
 *     $.log('Weekly standup reminder')
 *   })
 *
 *   $.every.minutes(30)(async ($) => {
 *     $.log('Every 30 minutes')
 *   })
 *
 *   // Natural language scheduling
 *   $.every('first Monday of the month', async ($) => {
 *     $.log('Monthly report')
 *   })
 * })
 *
 * // Start the workflow
 * await workflow.start()
 *
 * // Emit events
 * await workflow.send('Customer.created', { name: 'John', email: 'john@example.com' })
 * ```
 *
 * @example
 * // Alternative: Use standalone on/every for global registration
 * ```ts
 * import { on, every, send } from 'ai-workflows'
 *
 * on.Customer.created(async (customer, $) => {
 *   await $.send('Email.welcome', { to: customer.email })
 * })
 *
 * every.hour(async ($) => {
 *   $.log('Hourly task')
 * })
 *
 * await send('Customer.created', { name: 'John' })
 * ```
 */

export { DBProviderAdapter, createDBProviderAdapter } from './db-provider-adapter.js'

// Main Workflow API
export { Workflow, createTestContext, parseEvent, type WorkflowInstance } from './workflow.js'

// WorkflowRuntime - single owner of the `$` runtime contract
// (composes cascade-context, database-context, on/send/every internally).
// New callers should reach for createWorkflowRuntime() to understand exactly
// what `$` contains end-to-end. The Workflow() function wraps a runtime with
// schedule/timer lifecycle; for tests, runtime.dispatch() is the canonical
// surface.
export {
  createWorkflowRuntime,
  type WorkflowRuntime,
  type WorkflowRuntimeOptions,
} from './runtime.js'

// Standalone event handling (for global registration)
export {
  on,
  registerEventHandler,
  removeEventHandler,
  getEventHandlers,
  clearEventHandlers,
} from './on.js'

// Standalone scheduling (for global registration)
export {
  every,
  registerScheduleHandler,
  getScheduleHandlers,
  clearScheduleHandlers,
  setCronConverter,
  toCron,
  intervalToMs,
  formatInterval,
} from './every.js'

// Event emission
export { send, getEventBus } from './send.js'

// Context
export { createWorkflowContext, createIsolatedContext } from './context.js'

// Cascade Context - Correlation IDs and step metadata
export {
  createCascadeContext,
  recordStep,
  withCascadeContext,
  type CascadeContext,
  type CascadeStep,
  type CascadeContextOptions,
  type SerializedCascadeContext,
  type SerializedCascadeStep,
  type TraceContext,
  type FiveWHEvent,
  type StepStatus,
} from './cascade-context.js'

// Dependency Graph
export {
  DependencyGraph,
  CircularDependencyError,
  MissingDependencyError,
  type GraphNode,
  type ParallelGroup,
  type GraphJSON,
  type EventRegistrationWithDeps,
} from './dependency-graph.js'

// Topological Sort - Execution ordering algorithms
export {
  topologicalSort,
  topologicalSortKahn,
  topologicalSortDFS,
  getExecutionLevels,
  CycleDetectedError,
  MissingNodeError,
  type SortableNode,
  type ExecutionLevel,
  type TopologicalSortOptions,
  type TopologicalSortResult,
} from './graph/topological-sort.js'

// Barrier/Join Semantics - Parallel step coordination
export {
  Barrier,
  BarrierTimeoutError,
  createBarrier,
  waitForAll,
  waitForAny,
  withConcurrencyLimit,
  type BarrierOptions,
  type BarrierProgress,
  type BarrierResult,
  type WaitForAllOptions,
  type WaitForAnyOptions,
  type WaitForAnyResult,
  type ConcurrencyOptions,
} from './barrier.js'

// Cascade Executor - code -> generative -> agentic -> human pattern
export {
  CascadeExecutor,
  CascadeTimeoutError,
  TierSkippedError,
  AllTiersFailedError,
  TIER_ORDER,
  DEFAULT_TIER_TIMEOUTS,
  type CapabilityTier,
  type TierHandler,
  type TierContext,
  type TierResult,
  type TierRetryConfig,
  type CascadeConfig,
  type CascadeResult,
  type CascadeMetrics,
  type SkipCondition,
} from './cascade-executor.js'

// DurableStep - Cloudflare Workflows step wrapper
export {
  DurableStep,
  StepContext as DurableStepContext,
  type StepConfig,
  type StepMetadata,
  type RetryConfig as DurableRetryConfig,
  type WorkflowStep,
  type StepFunction as DurableStepFunction,
  // Cascade types
  DurableCascadeStep,
  AllTiersFailed,
  CascadeTimeout,
  DEFAULT_CASCADE_TIMEOUTS,
  CASCADE_TIER_ORDER,
  type CascadeTier,
  type CascadeConfig as DurableCascadeConfig,
  type CascadeTierConfig,
  type CascadeTierResult,
  type CascadeResult as DurableCascadeResult,
  type CascadeContext as DurableCascadeContext,
  type CascadeTierContext,
  type AiBinding,
  type HumanReviewRequest,
  type CodeTierHandler,
  type AiTierHandler,
  type HumanTierHandler,
} from './worker/durable-step.js'

// WorkflowBuilder DSL - Fluent API for building durable workflows
export {
  workflow,
  WorkflowBuilder,
  type StepDefinition,
  type StepChain,
  type ConditionalChain,
  type LoopChain,
  type BuiltWorkflow,
  type StepContext,
  type RetryConfig,
  type StepFunction,
  type ConditionFunction,
  type ErrorHandler,
  type LoopOptions,
  type ForEachOptions,
} from './workflow-builder.js'

// WorkflowStateAdapter - Persistent state storage
export {
  WorkflowStateAdapter,
  type PersistedWorkflowState,
  type StepCheckpoint,
  type WorkflowHistoryEntry as StateHistoryEntry,
  type SnapshotInfo,
  type DatabaseConnection,
} from './worker/state-adapter.js'

// State Machine workflows - hierarchical statecharts via xstate (ADR-0011).
// Runs as a peer to the DAG WorkflowBuilder above; existing exports unaffected.
export {
  runMachine,
  createInMemoryStateMachineStorage,
  createDurableObjectStateMachineStorage,
  createPostgresStateMachineStorage,
  createPostgresStateMachineScheduler,
  bootstrapStateMachineSchema,
  runStoredMachine,
  replayMachine,
  StateMachineDurableObject,
  createMachine as createStateMachine,
  fromMermaid,
  MermaidParseError,
  bridgeMachineToEventBus,
  toMermaid,
  MermaidRenderError,
  type RunnableMachine,
  type RunMachineOptions,
  type MachineHandle,
  type ActorClock,
  type StateMachineStorage,
  type StateMachineStorageKind,
  type InMemoryStateMachineStorage,
  type DurableObjectStateMachineStorage,
  type PgExecutor,
  type PostgresStateMachineStorage,
  type PostgresStateMachineStorageOptions,
  type PostgresStateMachineTables,
  type PostgresStateMachineScheduler,
  type DueTimer,
  type RunStoredMachineOptions,
  type DurableObjectStorageLike,
  type DurableObjectTransactionLike,
  type DurableObjectStateLike,
  type StateMachineBootOptions,
  type PersistedMachineSnapshot,
  type MachineEventLogEntry,
  type ScheduledTimer,
  type MachineConfig,
  type ParsedMachineConfig,
  type MachineEventBusConfig,
  type InboundMapping,
  type OutboundMapping,
  type BridgeMachineToEventBusOptions,
  type EventBusPort,
  type BridgeDisposer,
  type RenderableMachineConfig,
  type ToMermaidOptions,
} from './state-machine/index.js'

// Types
export type {
  EventHandler,
  ScheduleHandler,
  WorkflowContext,
  WorkflowState,
  WorkflowHistoryEntry,
  EventRegistration,
  ScheduleRegistration,
  ScheduleInterval,
  WorkflowDefinition,
  WorkflowOptions,
  ParsedEvent,
  OnProxy,
  EveryProxy,
  HandlerFunction,
  DatabaseContext,
  ActionData,
  ArtifactData,
  DependencyConfig,
  DependencyType,
} from './types.js'
