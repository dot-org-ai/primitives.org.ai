/**
 * Types for ai-workflows
 */

import type { WorkflowContextType } from '@org.ai/types'
import type { ActionStatusType } from 'digital-objects/action-status'

/**
 * Handler function with source code for remote execution
 */
export interface HandlerFunction<_T = unknown> {
  /** The actual function */
  fn: (...args: unknown[]) => void | Promise<void>
  /** Source code string for remote execution */
  source: string
  /** Handler name (for debugging) */
  name?: string
}

/**
 * Event handler function type
 * Can return void (for send) or a result (for do/try)
 *
 * Generic order follows Promise<T> convention:
 * - TOutput (first) is what the handler returns
 * - TInput (second) is what the handler receives
 *
 * Note: Uses WorkflowContext (extends WorkflowContextType from @org.ai/types)
 * for workflow-specific features like OnProxy, EveryProxy, getState, log.
 * TContext lets an extended `$` type the context its handlers receive.
 */
export type EventHandler<TOutput = unknown, TInput = unknown, TContext = WorkflowContext> = (
  data: TInput,
  $: TContext
) => TOutput | void | Promise<TOutput | void>

/**
 * Schedule handler function type
 */
export type ScheduleHandler<TContext = WorkflowContext> = ($: TContext) => void | Promise<void>

/**
 * Workflow context ($) passed to handlers.
 *
 * Derives from the canonical `WorkflowContextType` in `@org.ai/types`, which
 * defines track, send, do, try, state, set and get. Only what this package
 * narrows or adds is declared here.
 */
export interface WorkflowContext extends WorkflowContextType {
  /** Register event handler ($.on.Noun.event) */
  on: OnProxy

  /** Register schedule handler ($.every.hour, $.every.Monday.at9am) */
  every: EveryProxy

  /**
   * Get the full workflow state (context + history)
   * Returns a copy to prevent mutation
   */
  getState: () => WorkflowState

  /** Log message */
  log: (message: string, data?: unknown) => void

  /** Access to database (if connected) */
  db?: DatabaseContext
}

/**
 * Database context for workflows
 */
export interface DatabaseContext<ActionId extends string | void = string | void> {
  /** Record an event (immutable) */
  recordEvent: (event: string, data: unknown) => Promise<void>

  /** Return the ID for completeAction. Legacy adapters may resolve without an ID. */
  createAction: (action: ActionData) => Promise<ActionId>

  /** Complete an action */
  completeAction: (id: string, result: unknown) => Promise<void>

  /** Store an artifact */
  storeArtifact: (artifact: ArtifactData) => Promise<void>

  /** Get an artifact */
  getArtifact: (key: string) => Promise<unknown | null>
}

/**
 * Action data for pending/active work
 */
export interface ActionData {
  /** Actor performing the action (user, agent, system) */
  actor: string
  /** Object being acted upon */
  object: string
  /** Action being performed */
  action: string
  /** Current status */
  status?: ActionStatusType
  /** Optional metadata */
  metadata?: Record<string, unknown>
}

/**
 * Artifact data for cached compiled/parsed content
 */
export interface ArtifactData {
  /** Unique key for the artifact */
  key: string
  /** Type of artifact (ast, types, esm, worker, html, markdown) */
  type: 'ast' | 'types' | 'esm' | 'worker' | 'html' | 'markdown' | 'bundle' | string
  /** Source hash (for cache invalidation) */
  sourceHash: string
  /** The artifact content */
  content: unknown
  /** Optional metadata */
  metadata?: Record<string, unknown>
}

/**
 * Event handler proxy for a specific noun
 * Allows $.on.Noun.event(handler) pattern
 *
 * A handler can give its data a type, as in `(order: Order) => …`. That is a claim of the handler:
 * nothing checks the data when an event comes. Without a type it is `unknown`.
 */
export type NounEventProxy = {
  [event: string]: <TInput = unknown>(handler: EventHandler<unknown, TInput>) => void
}

/**
 * Event proxy type for $.on.Noun.event pattern
 *
 * Includes explicit known nouns for IDE autocomplete while
 * preserving index signature for dynamic noun access.
 */
export type OnProxy = {
  // Known nouns (for autocomplete)
  Customer: NounEventProxy
  Order: NounEventProxy
  Payment: NounEventProxy
  User: NounEventProxy
  Email: NounEventProxy
  Invoice: NounEventProxy
  Product: NounEventProxy
  Subscription: NounEventProxy
  // Index signature for dynamic nouns
  [noun: string]: NounEventProxy
}

/**
 * Schedule handler with optional time modifiers
 * Allows $.every.Monday.at9am(handler) pattern
 */
export type DayScheduleProxy<TContext = WorkflowContext> = ((
  handler: ScheduleHandler<TContext>
) => void) & {
  at6am: (handler: ScheduleHandler<TContext>) => void
  at7am: (handler: ScheduleHandler<TContext>) => void
  at8am: (handler: ScheduleHandler<TContext>) => void
  at9am: (handler: ScheduleHandler<TContext>) => void
  at10am: (handler: ScheduleHandler<TContext>) => void
  at11am: (handler: ScheduleHandler<TContext>) => void
  at12pm: (handler: ScheduleHandler<TContext>) => void
  atnoon: (handler: ScheduleHandler<TContext>) => void
  at1pm: (handler: ScheduleHandler<TContext>) => void
  at2pm: (handler: ScheduleHandler<TContext>) => void
  at3pm: (handler: ScheduleHandler<TContext>) => void
  at4pm: (handler: ScheduleHandler<TContext>) => void
  at5pm: (handler: ScheduleHandler<TContext>) => void
  at6pm: (handler: ScheduleHandler<TContext>) => void
  atmidnight: (handler: ScheduleHandler<TContext>) => void
  [timeKey: string]: (handler: ScheduleHandler<TContext>) => void
}

/**
 * Every proxy type for $.every patterns
 *
 * Includes explicit known schedule patterns for IDE autocomplete while
 * preserving index signature for dynamic patterns.
 */
export type EveryProxy<TContext = WorkflowContext> = {
  // Callable for natural language schedules
  (description: string, handler: ScheduleHandler<TContext>): void
} & {
  // Known time units (for autocomplete)
  second: (handler: ScheduleHandler<TContext>) => void
  minute: (handler: ScheduleHandler<TContext>) => void
  hour: (handler: ScheduleHandler<TContext>) => void
  day: (handler: ScheduleHandler<TContext>) => void
  week: (handler: ScheduleHandler<TContext>) => void
  month: (handler: ScheduleHandler<TContext>) => void
  year: (handler: ScheduleHandler<TContext>) => void

  // Known days of week with time modifiers
  Monday: DayScheduleProxy<TContext>
  Tuesday: DayScheduleProxy<TContext>
  Wednesday: DayScheduleProxy<TContext>
  Thursday: DayScheduleProxy<TContext>
  Friday: DayScheduleProxy<TContext>
  Saturday: DayScheduleProxy<TContext>
  Sunday: DayScheduleProxy<TContext>
  weekday: DayScheduleProxy<TContext>
  weekend: DayScheduleProxy<TContext>
  midnight: (handler: ScheduleHandler<TContext>) => void
  noon: (handler: ScheduleHandler<TContext>) => void

  // Plural forms for specifying intervals
  seconds: (value: number) => (handler: ScheduleHandler<TContext>) => void
  minutes: (value: number) => (handler: ScheduleHandler<TContext>) => void
  hours: (value: number) => (handler: ScheduleHandler<TContext>) => void
  days: (value: number) => (handler: ScheduleHandler<TContext>) => void
  weeks: (value: number) => (handler: ScheduleHandler<TContext>) => void

  // Index signature for dynamic patterns
  [key: string]:
    | ((handler: ScheduleHandler<TContext>) => void)
    | ((value: number) => (handler: ScheduleHandler<TContext>) => void)
    | DayScheduleProxy<TContext>
}

/**
 * Callable target type for EveryProxy
 * Used as a properly-typed Proxy target that supports both call and property access
 */
export type EveryProxyTarget = {
  (description: string, handler: ScheduleHandler): void
}

/**
 * ProxyHandler type for OnProxy
 * Provides proper typing for the two-level noun.event proxy pattern
 */
export interface OnProxyHandler extends ProxyHandler<Record<string, NounEventProxy>> {
  get(target: Record<string, NounEventProxy>, noun: string, receiver: unknown): NounEventProxy
}

/**
 * ProxyHandler type for the inner noun level (event accessors)
 */
export interface NounEventProxyHandler
  extends ProxyHandler<
    Record<string, (handler: EventHandler, dependencies?: DependencyConfig) => void>
  > {
  get(
    target: Record<string, (handler: EventHandler, dependencies?: DependencyConfig) => void>,
    event: string,
    receiver: unknown
  ): (handler: EventHandler, dependencies?: DependencyConfig) => void
}

/**
 * ProxyHandler type for EveryProxy
 * Handles both function calls and property access for schedule patterns
 */
export interface EveryProxyHandler extends ProxyHandler<EveryProxyTarget> {
  get(target: EveryProxyTarget, prop: string, receiver: unknown): unknown
  apply(target: EveryProxyTarget, thisArg: unknown, args: [string, ScheduleHandler]): void
}

/**
 * ProxyHandler type for day schedule patterns with time modifiers
 * Handles $.every.Monday.at9am pattern
 */
export interface DayScheduleProxyHandler extends ProxyHandler<(handler: ScheduleHandler) => void> {
  get(
    target: (handler: ScheduleHandler) => void,
    timeKey: string,
    receiver: unknown
  ): ((handler: ScheduleHandler) => void) | undefined
  apply(target: (handler: ScheduleHandler) => void, thisArg: unknown, args: [ScheduleHandler]): void
}

/**
 * Workflow state
 */
export interface WorkflowState {
  /** Current state name (for state machines) */
  current?: string
  /** Context data */
  context: Record<string, unknown>
  /** Execution history */
  history: WorkflowHistoryEntry[]
}

/**
 * History entry for workflow execution
 */
export interface WorkflowHistoryEntry {
  timestamp: number
  type: 'event' | 'schedule' | 'transition' | 'action' | 'lifecycle'
  name: string
  /** What happened, for lifecycle entries (e.g. 'paused') */
  action?: string
  data?: unknown
}

/**
 * Dependency type: hard (must succeed) or soft (can proceed on failure)
 */
export type DependencyType = 'hard' | 'soft'

/**
 * Configuration for step dependencies
 */
export interface DependencyConfig {
  /**
   * Step(s) that must complete before this step runs
   * Can be a single step ID or array of step IDs
   * Format: 'Noun.event' (e.g., 'Step1.complete')
   */
  dependsOn: string | string[]

  /**
   * Type of dependency (default: 'hard')
   * - 'hard': Dependency must complete successfully
   * - 'soft': Step can proceed even if dependency fails
   */
  type?: DependencyType
}

/**
 * Event registration with source
 */
export interface EventRegistration {
  noun: string
  event: string
  handler: EventHandler
  source: string
  /** Optional dependency configuration for workflow step ordering */
  dependencies?: DependencyConfig
}

/**
 * Schedule registration with source
 */
export interface ScheduleRegistration {
  interval: ScheduleInterval
  handler: ScheduleHandler
  source: string
}

/**
 * Time-based interval types (singular form)
 * Used as discriminant values in ScheduleInterval
 */
export type TimeIntervalType = 'second' | 'minute' | 'hour' | 'day' | 'week'

/**
 * Mapping from plural unit names to their singular interval types
 * Used for type-safe conversion in every.units(value) patterns
 */
export type PluralUnitMapping = {
  seconds: 'second'
  minutes: 'minute'
  hours: 'hour'
  days: 'day'
  weeks: 'week'
}

/**
 * Plural unit keys
 */
export type PluralUnitKey = keyof PluralUnitMapping

/**
 * Type guard to check if a string is a valid plural unit key
 */
export function isPluralUnitKey(key: string): key is PluralUnitKey {
  return (
    key === 'seconds' || key === 'minutes' || key === 'hours' || key === 'days' || key === 'weeks'
  )
}

/**
 * Constant mapping object with strict typing
 * Maps plural forms to their singular interval type values
 */
export const PLURAL_UNITS: Readonly<PluralUnitMapping> = {
  seconds: 'second',
  minutes: 'minute',
  hours: 'hour',
  days: 'day',
  weeks: 'week',
} as const

/**
 * Schedule intervals
 */
export type ScheduleInterval =
  | { type: 'second'; value?: number; natural?: string }
  | { type: 'minute'; value?: number; natural?: string }
  | { type: 'hour'; value?: number; natural?: string }
  | { type: 'day'; value?: number; natural?: string }
  | { type: 'week'; value?: number; natural?: string }
  /** Runs on the wall clock of `timezone` (an IANA name), or of the host without one */
  | { type: 'cron'; expression: string; natural?: string; timezone?: string }
  | { type: 'natural'; description: string }

/**
 * Workflow definition
 */
export interface WorkflowDefinition {
  name: string
  events: EventRegistration[]
  schedules: ScheduleRegistration[]
  initialContext?: Record<string, unknown>
}

/**
 * Parsed event name (Noun.event format)
 */
export interface ParsedEvent {
  noun: string
  event: string
}

/**
 * Workflow options
 */
export interface WorkflowOptions {
  /** Initial context data */
  context?: Record<string, unknown>
  /** Database connection for persistence */
  db?: DatabaseContext
}
