/**
 * WorkflowEntry - One workflow hosted by WorkflowServiceCore
 *
 * Wraps a {@link Workflow} instance with what the service has to remember about
 * it: how to rebuild it, whether it is paused, its delayed events, failures,
 * subscribers and counters. The workflow runtime still owns state, history,
 * dispatch and schedules. The entry only observes it.
 *
 * @packageDocumentation
 */

import { RpcTarget } from 'cloudflare:workers'
import { assertTimezone } from '../cron-parser.js'
import { parseEvent } from '../event-dispatch.js'
import { setLocalTimeout } from '../local-timer.js'
import { getLogger } from '../logger.js'
import { thrownError } from '@org.ai/types'
import type { HandlerFailure, WorkflowObserver } from '../runtime.js'
import { registerTimer, unregisterTimer } from '../timer-registry.js'
import type {
  DependencyConfig,
  ScheduleInterval,
  ScheduleRegistration,
  WorkflowContext,
  WorkflowHistoryEntry,
  WorkflowOptions,
  WorkflowState,
} from '../types.js'
import { Workflow, type WorkflowInstance } from '../workflow.js'

/** Version of the format returned by `export()` */
export const WORKFLOW_EXPORT_VERSION = 1

export type WorkflowRunStatus = 'running' | 'paused' | 'stopped'

/**
 * A workflow definition without handler functions, safe to send over RPC.
 */
export interface SerializableWorkflowDefinition {
  name: string
  events?: Array<{ noun: string; event: string; dependencies?: DependencyConfig }>
  schedules?: ScheduleInterval[]
  initialContext?: Record<string, unknown>
}

/** Portable copy of a workflow, as returned by `export()` */
export interface ExportedWorkflow {
  version: number
  name: string
  definition: SerializableWorkflowDefinition
  state: WorkflowState
}

export interface WorkflowStatusInfo {
  id: string
  name: string
  status: WorkflowRunStatus
  started: boolean
  paused: boolean
  /** Delayed events that have not been emitted yet */
  eventsPending: number
  /** Time of the latest history entry, or creation time if there is none */
  lastActivity: Date
}

/** An event waiting for its delay to pass */
export interface PendingWorkflowEvent {
  id: string
  event: string
  data: unknown
  scheduledFor: Date
}

export interface WorkflowErrorRecord {
  message: string
  /** Set when an event handler failed */
  event?: string
  /** Set when a schedule handler failed */
  schedule?: string
  timestamp: Date
  /** True once `retry()` has succeeded for this failure */
  resolved: boolean
}

export interface WorkflowMetrics {
  /** Events whose handlers have all settled */
  eventsProcessed: number
  eventsEmitted: number
  errorCount: number
  /** Milliseconds since the workflow last started or resumed; 0 when not running */
  uptime: number
  lastEventAt: Date | null
}

export interface WorkflowRetryResult {
  success: boolean
  error?: string
}

export type WorkflowEventListener = (event: string, data: unknown) => void | Promise<void>
export type WorkflowErrorListener = (error: Error) => void | Promise<void>

/**
 * Handle for an event subscription. Disposing it, which RPC does when the
 * client disconnects, also unsubscribes.
 */
export class WorkflowEventSubscription extends RpcTarget {
  #cancel: () => void

  constructor(cancel: () => void) {
    super()
    this.#cancel = cancel
  }

  unsubscribe(): void {
    this.#cancel()
  }

  [Symbol.dispose](): void {
    this.#cancel()
  }
}

type Setup = ($: WorkflowContext) => void

export interface PendingEvent extends PendingWorkflowEvent {
  timerId?: string
}

export interface Failure {
  record: WorkflowErrorRecord
  /** Removed when a retry has ended, so that one failure is never retried twice */
  source?: HandlerFailure
  /** A retry has begun. This is not stored, so a retry that is cut off can be repeated. */
  retrying?: boolean
}

export class WorkflowEntry {
  readonly name: string
  instance: WorkflowInstance
  started = false
  paused = false

  protected readonly initialContext: Record<string, unknown> | undefined
  protected createdAt = Date.now()
  protected startedAt: number | undefined
  /** Identity of the current instance; observers of replaced instances are ignored */
  private run: object = {}
  protected readonly pending = new Map<string, PendingEvent>()
  protected failures: Failure[] = []
  private readonly listeners = new Set<WorkflowEventListener>()
  private errorListener: WorkflowErrorListener | undefined
  protected eventsEmitted = 0
  protected eventsProcessed = 0
  protected errorCount = 0
  protected lastEventAt: Date | null = null

  constructor(
    readonly id: string,
    private readonly setup: Setup,
    private readonly options: WorkflowOptions = {},
    name?: string,
    protected readonly declared: SerializableWorkflowDefinition | undefined = undefined,
    /** Schedules that `$.every` cannot express, such as those with a timezone */
    private readonly schedules: readonly ScheduleRegistration[] = []
  ) {
    // Handlers may mutate nested context, so keep a private copy for restart().
    this.initialContext = options.context && copyValue(options.context)
    this.instance = this.build()
    this.name = name ?? this.instance.definition.name
  }

  get status(): WorkflowRunStatus {
    if (this.started) return 'running'
    return this.paused ? 'paused' : 'stopped'
  }

  // ==================== Lifecycle ====================

  async start(): Promise<void> {
    if (this.started) return
    await this.startSchedules()
    this.started = true
    this.paused = false
    this.startedAt = Date.now()
    for (const event of this.pending.values()) this.arm(event)
  }

  async stop(): Promise<void> {
    this.cancelPending()
    await this.instance.stop()
    this.halt()
  }

  async pause(): Promise<void> {
    if (this.paused) return
    if (!this.started) throw new Error(`Workflow "${this.id}" is not running`)
    for (const event of this.pending.values()) this.disarm(event)
    await this.instance.stop()
    this.halt()
    this.paused = true
    this.record('paused')
  }

  async resume(): Promise<void> {
    if (this.started) return
    if (!this.paused) throw new Error(`Workflow "${this.id}" is not paused`)
    await this.start()
    this.record('resumed')
  }

  /**
   * Replace the instance instead of resetting it, so handlers still running
   * from before the restart cannot write into the new state.
   */
  async restart(): Promise<void> {
    this.cancelPending()
    await this.instance.destroy()
    this.halt()
    this.failures = []
    this.instance = this.build()
    await this.start()
    this.record('restarted')
  }

  async destroy(): Promise<void> {
    this.cancelPending()
    for (const listener of this.listeners) release(listener)
    this.listeners.clear()
    if (this.errorListener) release(this.errorListener)
    this.errorListener = undefined
    this.halt()
    await this.instance.destroy()
  }

  // ==================== Copies ====================

  /** Same handlers and current context under a new identity, with empty history */
  clone(id: string, name: string): WorkflowEntry {
    const options = {
      ...this.options,
      ...(this.initialContext && { context: this.initialContext }),
    }
    const Entry = this.constructor as typeof WorkflowEntry
    const entry = new Entry(id, this.setup, options, name, this.declared, this.schedules)
    entry.replaceContext(copyValue(this.instance.state.context))
    return entry
  }

  definition(): SerializableWorkflowDefinition {
    const { events, schedules } = this.instance.definition
    return {
      name: this.name,
      events: events.map(({ noun, event, dependencies }) => ({
        noun,
        event,
        ...(dependencies && { dependencies }),
      })),
      schedules: schedules.map(({ interval }) => ({ ...interval })),
      ...(this.initialContext && { initialContext: copyValue(this.initialContext) }),
    }
  }

  restore(state: WorkflowState): void {
    const copy = copyValue(state)
    this.replaceContext(copy.context)
    const { history } = this.instance.state
    history.length = 0
    for (const entry of copy.history) history.push(entry)
    if (copy.current !== undefined) this.instance.state.current = copy.current
  }

  // ==================== Delayed events ====================

  schedule(event: string, data: unknown, delayMs: number): string {
    const scheduledFor = new Date(Date.now() + delayMs)
    if (!(delayMs >= 0) || Number.isNaN(scheduledFor.getTime())) {
      throw new Error(`Invalid delay: ${delayMs}. Expected a non-negative number of milliseconds`)
    }
    const pending: PendingEvent = { id: crypto.randomUUID(), event, data, scheduledFor }
    this.pending.set(pending.id, pending)
    if (!this.paused) this.arm(pending)
    return pending.id
  }

  cancelScheduled(id: string): boolean {
    const event = this.pending.get(id)
    if (!event) return false
    this.disarm(event)
    return this.pending.delete(id)
  }

  pendingEvents(): PendingWorkflowEvent[] {
    return [...this.pending.values()]
      .map(({ id, event, data, scheduledFor }) => ({ id, event, data, scheduledFor }))
      .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
  }

  // ==================== Observation ====================

  /** Someone listens to this workflow */
  get observed(): boolean {
    return this.listeners.size > 0 || this.errorListener !== undefined
  }

  subscribe(listener: WorkflowEventListener): WorkflowEventSubscription {
    const retained = retain(listener)
    // Wrapped so that subscribing one function twice gives two subscriptions.
    const entry: WorkflowEventListener = (event, data) => retained(event, data)
    this.listeners.add(entry)
    ;(entry as Partial<Disposable>)[Symbol.dispose] = () => release(retained)
    return new WorkflowEventSubscription(() => {
      if (this.listeners.delete(entry)) release(entry)
    })
  }

  onError(listener: WorkflowErrorListener): void {
    if (this.errorListener) release(this.errorListener)
    this.errorListener = retain(listener)
  }

  errors(): WorkflowErrorRecord[] {
    return this.failures.map(({ record }) => ({ ...record }))
  }

  clearErrors(): void {
    this.failures = []
  }

  /** Run the most recent failed handler again, without its sibling handlers */
  async retry(): Promise<WorkflowRetryResult> {
    let failure: Failure | undefined
    for (const candidate of this.failures)
      if (candidate.source && !candidate.retrying) failure = candidate
    const source = failure?.source
    if (!failure || !source) return { success: false, error: 'No failed operation to retry' }

    failure.retrying = true
    const run = this.run
    const end = () => {
      delete failure.retrying
      delete failure.source
    }
    try {
      await source.retry()
      end()
      failure.record.resolved = true
      return { success: true }
    } catch (error) {
      end()
      // A hosted workflow that went back to what is stored has another run, but the same failure
      if (this.run === run || this.failures.includes(failure)) this.fail({ ...source, error })
      return { success: false, error: toError(error).message }
    }
  }

  statusInfo(): WorkflowStatusInfo {
    const lastEntry = this.instance.state.history.at(-1)
    return {
      id: this.id,
      name: this.name,
      status: this.status,
      started: this.started,
      paused: this.paused,
      eventsPending: this.pending.size,
      lastActivity: new Date(Math.max(this.createdAt, lastEntry?.timestamp ?? 0)),
    }
  }

  metrics(): WorkflowMetrics {
    return {
      eventsProcessed: this.eventsProcessed,
      eventsEmitted: this.eventsEmitted,
      errorCount: this.errorCount,
      uptime: this.startedAt === undefined ? 0 : Date.now() - this.startedAt,
      lastEventAt: this.lastEventAt,
    }
  }

  resetMetrics(): void {
    this.eventsEmitted = 0
    this.eventsProcessed = 0
    this.errorCount = 0
    this.lastEventAt = null
  }

  // ==================== Internals ====================

  // HostedWorkflow overrides what depends on the timers and memory of one process.

  protected async startSchedules(): Promise<void> {
    await this.instance.start()
  }

  protected sent(event: string, data: unknown): void {
    this.eventsEmitted++
    this.lastEventAt = new Date()
    for (const listener of [...this.listeners]) this.notify(() => listener(event, data))
  }

  /** All handlers of a sent event have settled */
  protected processed(): void {
    this.eventsProcessed++
  }

  protected notify(call: () => unknown): void {
    notify(call)
  }

  protected build(): WorkflowInstance {
    const run = {}
    this.run = run
    const observer: WorkflowObserver = {
      onEvent: (event, data) => {
        if (this.run !== run) return
        this.sent(event, data)
      },
      onProcessed: () => {
        if (this.run === run) this.processed()
      },
      onFailure: (failure) => {
        if (this.run === run) this.fail(failure)
      },
    }
    const options = {
      ...this.options,
      ...(this.initialContext && { context: copyValue(this.initialContext) }),
    }
    const instance = Workflow(this.setup, options, observer)

    instance.definition.schedules.push(...this.schedules)

    // A declared event or schedule has no handler to call. Deliveries still
    // reach history and subscribers.
    const handler = () => {}
    for (const event of this.declared?.events ?? []) {
      instance.definition.events.push({ ...event, handler, source: '' })
    }
    for (const interval of this.declared?.schedules ?? []) {
      instance.definition.schedules.push({ interval: { ...interval }, handler, source: '' })
    }
    return instance
  }

  protected fail(failure: HandlerFailure): void {
    const error = toError(failure.error)
    this.errorCount++
    this.failures.push({
      record: {
        message: error.message,
        [failure.source]: failure.name,
        timestamp: new Date(),
        resolved: false,
      },
      source: failure,
    })
    const listener = this.errorListener
    if (listener) this.notify(() => listener(error))
  }

  private halt(): void {
    this.started = false
    this.paused = false
    this.startedAt = undefined
  }

  private record(action: string): void {
    this.instance.state.history.push({
      type: 'lifecycle',
      name: action,
      action,
      timestamp: Date.now(),
    })
  }

  protected replaceContext(context: Record<string, unknown>): void {
    // $.state refers to this object, so update it in place.
    const current = this.instance.state.context
    for (const key of Object.keys(current)) delete current[key]
    Object.assign(current, context)
  }

  protected arm(event: PendingEvent): void {
    if (event.timerId !== undefined) return
    const cancel = setLocalTimeout(() => {
      this.disarm(event)
      this.pending.delete(event.id)
      this.instance.$.send(event.event, event.data)
    }, Math.max(0, event.scheduledFor.getTime() - Date.now()))
    event.timerId = registerTimer(this.id, cancel)
  }

  protected disarm(event: PendingEvent): void {
    if (event.timerId === undefined) return
    unregisterTimer(event.timerId)
    delete event.timerId
  }

  private cancelPending(): void {
    for (const event of this.pending.values()) this.disarm(event)
    this.pending.clear()
  }
}

/** What is known about a workflow without its history and delayed events */
export type WorkflowSummary = Pick<WorkflowEntry, 'id' | 'name' | 'status' | 'started' | 'metrics'>

/** Where WorkflowServiceCore keeps its workflows */
export interface WorkflowRegistry {
  readonly size: number
  has(id: string): boolean
  get(id: string): WorkflowEntry | undefined
  set(id: string, entry: WorkflowEntry): unknown
  /** Remove a workflow, before the first wait, and end it. Resolves to false if there is none. */
  destroy(id: string): Promise<boolean>
  keys(): Iterable<string>
  /** All workflows, as many at a time as fit in memory. Keep none of a page after the next. */
  pages(): Iterable<WorkflowEntry[]>
  /** Change every workflow without waiting, or none if one of them fails. Returns the results. */
  each<T>(operation: (entry: WorkflowEntry) => T): T[]
  summaries(): Iterable<WorkflowSummary>
}

/** Workflows that last as long as this object */
export class MemoryWorkflows extends Map<string, WorkflowEntry> implements WorkflowRegistry {
  async destroy(id: string): Promise<boolean> {
    const entry = this.get(id)
    this.delete(id)
    await entry?.destroy()
    return entry !== undefined
  }

  pages(): Iterable<WorkflowEntry[]> {
    return [[...this.values()]]
  }

  each<T>(operation: (entry: WorkflowEntry) => T): T[] {
    return Array.from(this.values(), operation)
  }

  summaries(): Iterable<WorkflowSummary> {
    return this.values()
  }
}

/** @internal What replaces the memory and timers of WorkflowServiceCore */
export interface WorkflowHost {
  workflows: WorkflowRegistry
  Entry: typeof WorkflowEntry
}

// ==================== Validation ====================

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function assertEventName(event: unknown): asserts event is string {
  if (typeof event !== 'string' || !parseEvent(event)) {
    throw new Error(`Invalid event format: ${String(event)}. Expected Noun.event`)
  }
}

function timezoneProblem(timezone: unknown): string | null {
  if (timezone === undefined) return null
  try {
    assertTimezone(timezone as string)
    return null
  } catch {
    return `has an unknown timezone "${String(timezone)}"`
  }
}

function scheduleProblem(schedule: unknown): string | null {
  if (!isRecord(schedule)) return 'must be an object'
  switch (schedule['type']) {
    case 'second':
    case 'minute':
    case 'hour':
    case 'day':
    case 'week': {
      const value = schedule['value']
      const valid = value === undefined || (Number.isFinite(value) && (value as number) > 0)
      return valid ? null : 'value must be a positive number'
    }
    case 'cron':
      if (typeof schedule['expression'] !== 'string') return 'expression must be a string'
      return timezoneProblem(schedule['timezone'])
    case 'natural':
      return typeof schedule['description'] === 'string' ? null : 'description must be a string'
    default:
      return 'has an unknown type'
  }
}

export function assertDefinition(value: unknown): asserts value is SerializableWorkflowDefinition {
  const problems: string[] = []
  if (!isRecord(value)) {
    throw new Error('Invalid workflow definition: expected an object')
  }
  const { name, events = [], schedules = [], initialContext } = value
  if (typeof name !== 'string' || !name.trim()) problems.push('name must be a non-empty string')
  if (!Array.isArray(events)) problems.push('events must be an array')
  else {
    events.forEach((event: unknown, index) => {
      const valid =
        isRecord(event) &&
        typeof event['noun'] === 'string' &&
        typeof event['event'] === 'string' &&
        parseEvent(`${event['noun']}.${event['event']}`)
      if (!valid) problems.push(`events[${index}] must have a noun and an event name`)
    })
  }
  if (!Array.isArray(schedules)) problems.push('schedules must be an array')
  else {
    schedules.forEach((schedule: unknown, index) => {
      const problem = scheduleProblem(schedule)
      if (problem) problems.push(`schedules[${index}] ${problem}`)
    })
  }
  if (initialContext !== undefined && !isRecord(initialContext)) {
    problems.push('initialContext must be an object')
  }
  if (problems.length) throw new Error(`Invalid workflow definition: ${problems.join('; ')}`)
}

const HISTORY_TYPES: readonly unknown[] = [
  'event',
  'schedule',
  'transition',
  'action',
  'lifecycle',
] satisfies WorkflowHistoryEntry['type'][]

function isHistoryEntry(value: unknown): value is WorkflowHistoryEntry {
  return (
    isRecord(value) &&
    HISTORY_TYPES.includes(value['type']) &&
    typeof value['name'] === 'string' &&
    Number.isFinite(value['timestamp'])
  )
}

export function assertExport(value: unknown): asserts value is ExportedWorkflow {
  if (!isRecord(value)) throw new Error('Invalid workflow export: expected an object')
  if (value['version'] !== WORKFLOW_EXPORT_VERSION) {
    throw new Error(`Invalid workflow export: unsupported version ${String(value['version'])}`)
  }
  const state = value['state']
  if (!isRecord(state) || !isRecord(state['context']) || !Array.isArray(state['history'])) {
    throw new Error('Invalid workflow export: state must have a context and a history')
  }
  const invalid = state['history'].findIndex((entry) => !isHistoryEntry(entry))
  if (invalid !== -1) {
    throw new Error(
      `Invalid workflow export: history[${invalid}] must have a type, a name and a timestamp`
    )
  }
  assertDefinition(value['definition'])
}

// ==================== Values ====================

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/** Merge plain objects recursively into a new object; other values are replaced */
export function deepMerge(
  target: Record<string, unknown>,
  updates: Record<string, unknown>
): Record<string, unknown> {
  const merged = { ...target }
  for (const [key, value] of Object.entries(updates)) {
    if (key === '__proto__') continue
    const current = Object.hasOwn(merged, key) ? merged[key] : undefined
    merged[key] = isPlainObject(current) && isPlainObject(value) ? deepMerge(current, value) : value
  }
  return merged
}

/** Deep copy of data. Functions and class instances are kept by reference. */
function copyValue<T>(value: T, seen = new Map<unknown, unknown>()): T {
  if (typeof value !== 'object' || value === null) return value
  if (seen.has(value)) return seen.get(value) as T
  if (Array.isArray(value)) {
    const copy: unknown[] = []
    seen.set(value, copy)
    for (const item of value) copy.push(copyValue(item, seen))
    return copy as T
  }
  if (isPlainObject(value)) {
    const copy: Record<string, unknown> = {}
    seen.set(value, copy)
    for (const [key, item] of Object.entries(value)) {
      if (key !== '__proto__') copy[key] = copyValue(item, seen)
    }
    return copy as T
  }
  if (value instanceof Date || value instanceof Map || value instanceof Set) {
    try {
      return structuredClone(value)
    } catch {
      return value
    }
  }
  return value
}

/** Convert a value to plain JSON data. Functions, symbols and undefined are left out. */
export function toJsonValue(value: unknown, ancestors: readonly object[] = []): unknown {
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'function' || typeof value === 'symbol') return undefined
  if (typeof value !== 'object' || value === null) return value
  if (ancestors.includes(value)) return '[Circular]'

  const path = [...ancestors, value]
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  if (value instanceof Error) return { name: value.name, message: value.message }
  if (value instanceof Map || value instanceof Set || Array.isArray(value)) {
    return Array.from(value, (item: unknown) => toJsonValue(item, path) ?? null)
  }
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    const converted = toJsonValue(item, path)
    if (converted !== undefined && key !== '__proto__') result[key] = converted
  }
  return result
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}

/** Run a listener without letting its failure reach the workflow */
export function notify(call: () => unknown): void {
  const report = (error: unknown) =>
    getLogger().error('[workflow] Listener failed:', thrownError(error, 'The listener'))
  try {
    Promise.resolve(call()).catch(report)
  } catch (error) {
    report(error)
  }
}

/** RPC disposes callback stubs when a call returns, so keep a duplicate */
export function retain<T extends (...args: never[]) => unknown>(callback: T): T {
  const stub = callback as T & { dup?: () => T }
  return typeof stub.dup === 'function' ? stub.dup() : callback
}

function release(callback: object): void {
  ;(callback as Partial<Disposable>)[Symbol.dispose]?.()
}
