/**
 * DurableWorkflow - Persistent workflow implementation using digital-objects
 *
 * Provides durable, recoverable workflows with:
 * - Workflow state stored as Things
 * - History and events stored as Actions
 * - Automatic state recovery on restart
 * - Graph-based dependency tracking
 *
 * @example
 * ```typescript
 * import { createMemoryProvider } from 'digital-objects'
 * import { DurableWorkflow } from 'ai-workflows'
 *
 * const provider = createMemoryProvider()
 * const workflow = new DurableWorkflow(provider)
 *
 * await workflow.initialize('my-workflow', $ => {
 *   $.on.Order.created(async (order, $) => {
 *     await $.send('Invoice.generate', { orderId: order.id })
 *   })
 * })
 *
 * await workflow.start()
 * await workflow.send('Order.created', { id: 'order-1', total: 100 })
 * ```
 *
 * @packageDocumentation
 */

import type { DigitalObjectsProvider } from 'digital-objects'
import type {
  WorkflowContext,
  WorkflowState,
  WorkflowHistoryEntry,
  ScheduleRegistration,
} from './types.js'
import { createTypedEveryProxy, intervalToMs } from './every.js'
import { createTypedOnProxy } from './on.js'
import {
  createDigitalObjectsAdapter,
  type WorkflowThingData,
  type DigitalObjectsDatabaseContext,
} from './digital-objects-adapter.js'
import { createEventDispatcher, type EventBinding } from './event-dispatch.js'
import {
  registerInterval,
  clearTimersForWorkflow,
  getTimerIdsForWorkflow,
  registerProcessCleanup,
} from './timer-registry.js'
import { getLogger } from './logger.js'

/**
 * Durable workflow state stored in digital-objects
 */
export interface DurableWorkflowState extends WorkflowThingData {
  version: number
  createdAt: number
  updatedAt: number
}

/**
 * History entry stored as an Action
 */
export interface DurableHistoryEntry {
  type: 'event' | 'schedule' | 'transition' | 'action'
  name: string
  data?: unknown
}

/**
 * Options for DurableWorkflow
 */
export interface DurableWorkflowOptions {
  /**
   * Existing workflow instance ID to restore
   */
  instanceId?: string

  /**
   * Auto-persist state changes immediately
   * @default true
   */
  autoPersist?: boolean

  /**
   * Initial context data
   */
  context?: Record<string, unknown>
}

/**
 * DurableWorkflow - A workflow implementation with persistent state
 *
 * Uses digital-objects as the backing store:
 * - Workflow instance stored as a Thing
 * - Events and history stored as Actions
 * - State changes create audit trail
 */
export class DurableWorkflow {
  private provider: DigitalObjectsProvider
  private db!: DigitalObjectsDatabaseContext
  private instanceId: string
  private autoPersist: boolean
  private initialization: 'idle' | 'initializing' | 'ready' = 'idle'
  private started: Promise<void> | undefined
  // Persisted IDs can be reused across providers and restored runtimes.
  private readonly timerOwner = crypto.randomUUID()
  private statusWrite: Promise<void> | undefined

  private readonly eventRegistry: EventBinding[] = []
  private readonly scheduleRegistry: Pick<ScheduleRegistration, 'interval' | 'handler'>[] = []
  private readonly events = createEventDispatcher(
    this.eventRegistry,
    () => this.$,
    'durable-workflow'
  )
  private state: WorkflowState = { context: {}, history: [] }

  // The $ context
  private $!: WorkflowContext

  /**
   * Create a new DurableWorkflow
   *
   * @param provider - The digital-objects provider (MemoryProvider, NS, etc.)
   * @param options - Configuration options
   */
  constructor(provider: DigitalObjectsProvider, options: DurableWorkflowOptions = {}) {
    this.provider = provider
    this.instanceId =
      options.instanceId ?? `workflow-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`
    this.autoPersist = options.autoPersist ?? true

    if (options.context) {
      this.state.context = { ...options.context }
    }
  }

  /**
   * Get the workflow instance ID
   */
  get id(): string {
    return this.instanceId
  }

  /**
   * Get the current workflow state
   */
  getState(): WorkflowState {
    return structuredClone({
      ...(this.state.current !== undefined && { current: this.state.current }),
      context: this.state.context,
      history: this.state.history,
    })
  }

  /**
   * Initialize the workflow
   *
   * Creates or restores the workflow instance and runs the setup function
   * to register event and schedule handlers.
   *
   * @param name - Workflow name for identification
   * @param setup - Setup function that registers handlers using $
   */
  async initialize(name: string, setup: ($: WorkflowContext) => void): Promise<void> {
    if (this.initialization !== 'idle') {
      throw new Error('Workflow already initialized')
    }

    this.initialization = 'initializing'
    try {
      await this.registerWorkflow(name, setup)
      this.initialization = 'ready'
    } catch (error) {
      // A retry must not inherit handlers from a partial setup or a failed write.
      this.eventRegistry.length = 0
      this.scheduleRegistry.length = 0
      this.initialization = 'idle'
      throw error
    }
  }

  private async registerWorkflow(name: string, setup: ($: WorkflowContext) => void): Promise<void> {
    // Create the database adapter
    this.db = await createDigitalObjectsAdapter(this.provider, {
      workflowId: this.instanceId,
    })

    // Check if workflow instance exists (for recovery)
    const existing = await this.provider.get<DurableWorkflowState>(this.instanceId)

    if (existing) {
      // Restore state from existing workflow
      this.state.context = existing.data.context
      getLogger().log(`[durable-workflow] Restored workflow ${this.instanceId}`)

      // Only history entries belong in the timeline. The same subject also has emit records.
      const actions = await this.db.listWorkflowActions<DurableHistoryEntry>(this.instanceId)
      this.state.history = actions.flatMap(({ createdAt, data }) =>
        data?.type && data.name !== undefined ? [{ timestamp: createdAt.getTime(), ...data }] : []
      )
    } else {
      // Create new workflow instance
      await this.provider.create<DurableWorkflowState>(
        'Workflow',
        {
          name,
          status: 'initializing',
          context: this.state.context,
          registeredEvents: [],
          registeredSchedules: [],
          version: 1,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        this.instanceId
      )

      getLogger().log(`[durable-workflow] Created workflow ${this.instanceId}`)
    }

    // Create the $ context
    this.$ = this.createContext()

    // Run setup to capture handlers
    setup(this.$)

    // Update workflow with registered handlers
    await this.provider.update<DurableWorkflowState>(this.instanceId, {
      status: 'running',
      registeredEvents: this.eventRegistry.map((e) => `${e.noun}.${e.event}`),
      registeredSchedules: this.scheduleRegistry.map((s) =>
        s.interval.type === 'natural'
          ? s.interval.description
          : s.interval.type === 'cron'
          ? s.interval.expression
          : `${s.interval.type}:${s.interval.value ?? 1}`
      ),
      updatedAt: Date.now(),
    })
  }

  /**
   * Start the workflow (begin processing schedules)
   */
  async start(): Promise<void> {
    if (this.initialization !== 'ready') {
      throw new Error('Workflow not initialized. Call initialize() first.')
    }
    if (this.started) return this.started

    getLogger().log(
      `[durable-workflow] Starting with ${this.eventRegistry.length} event handlers and ${this.scheduleRegistry.length} schedules`
    )

    // Validate every schedule before starting any timers.
    const schedules = this.scheduleRegistry.map(({ interval, handler }) => {
      if (interval.type === 'cron' || interval.type === 'natural') {
        const pattern = interval.type === 'cron' ? interval.expression : interval.description
        throw new Error(
          `Cron scheduling not yet implemented: "${pattern}". Use interval-based patterns instead.`
        )
      }
      return { ms: intervalToMs(interval), name: interval.natural ?? interval.type, handler }
    })

    // Initialization already persisted 'running'. Only a restart needs to
    // wait for the preceding stop and change the status back.
    const recordStart = () => this.addHistory('transition', 'workflow.started')
    const history = this.statusWrite
      ? this.writeStatus('running').then(() => {
          if (this.started !== started) return
          this.statusWrite = undefined
          return recordStart()
        })
      : recordStart()
    const started: Promise<void> = history.then(() => {
      if (this.started !== started) return

      registerProcessCleanup()
      for (const { ms, name, handler } of schedules) {
        registerInterval(this.timerOwner, ms, async () => {
          try {
            await this.addHistory('schedule', name)
            await handler(this.$)
          } catch (error) {
            getLogger().error('[durable-workflow] Schedule handler error:', error)
          }
        })
      }
    })
    this.started = started
    try {
      await started
    } catch (error) {
      if (this.started === started) this.clearSchedules()
      throw error
    }
  }

  private clearSchedules(): void {
    this.started = undefined
    clearTimersForWorkflow(this.timerOwner)
  }

  private writeStatus(status: 'running' | 'paused' | 'completed'): Promise<void> {
    // Order overlapping writes so a slow resume can't overwrite a later stop.
    const write = (this.statusWrite ?? Promise.resolve()).then(async () => {
      await this.provider.update<DurableWorkflowState>(this.instanceId, {
        status,
        updatedAt: Date.now(),
      })
    })
    // The caller receives the error, but a later transition can still retry.
    this.statusWrite = write.catch(() => {})
    return write
  }

  /**
   * Stop the workflow
   */
  async stop(): Promise<void> {
    getLogger().log('[durable-workflow] Stopping')
    this.clearSchedules()

    await this.writeStatus('paused')
    await this.addHistory('transition', 'workflow.stopped')
  }

  /**
   * Send an event to the workflow
   */
  async send<T = unknown>(event: string, data: T): Promise<string> {
    if (this.initialization !== 'ready') {
      throw new Error('Workflow not initialized')
    }

    const { eventId, delivery } = this.publish(event, data)
    await delivery
    return eventId
  }

  /**
   * Destroy the workflow and clean up all resources
   */
  async destroy(): Promise<void> {
    this.clearSchedules()

    await this.writeStatus('completed')
  }

  /**
   * Get the number of active timers
   */
  get timerCount(): number {
    return this.getTimerIds().length
  }

  /**
   * Get timer IDs for this workflow
   */
  getTimerIds(): string[] {
    return getTimerIdsForWorkflow(this.timerOwner)
  }

  // ==========================================================================
  // Private methods
  // ==========================================================================

  // Context sends return an ID immediately. Public sends also await persistence and delivery.
  private publish(event: string, data: unknown) {
    const eventId = crypto.randomUUID()
    const original = structuredClone(data)
    const payload = { ...(original as object), _eventId: eventId }
    // A failed send can be retried with a fresh ID. Do not invoke handlers
    // until both records exist, or the retry could repeat their effects.
    const delivery = this.db
      .recordEvent(event, payload, eventId)
      .then(() => this.addHistory('event', event, original))
      .then(() => this.events.dispatch(event, structuredClone(payload)))
    return { eventId, delivery }
  }

  /**
   * Create the $ context
   */
  private createContext(): WorkflowContext {
    return {
      track: (event, data) => {
        try {
          this.addHistory('event', `track:${event}`, data).catch(() => {})
          this.events.dispatch(event, data).catch(() => {})
        } catch {
          // Silently swallow errors
        }
      },

      send: (event, data) => {
        const { eventId, delivery } = this.publish(event, data)
        delivery.catch((err) => {
          getLogger().error(`[durable-workflow] Failed to send event ${event}:`, err)
        })
        return eventId
      },

      do: async <TResult, TInput>(event: string, data: TInput) => {
        await this.addHistory('action', `do:${event}`, data)
        await this.db.recordEvent(event, data)
        return this.events.execute<TResult>(event, data, true)
      },

      try: async <TResult, TInput>(event: string, data: TInput) => {
        await this.addHistory('action', `try:${event}`, data)
        return this.events.execute<TResult>(event, data, false)
      },

      on: createTypedOnProxy((noun, event, handler) => {
        this.eventRegistry.push({ noun, event, handler })
      }),
      every: createTypedEveryProxy((interval, handler) => {
        this.scheduleRegistry.push({ interval, handler })
      }),

      state: this.state.context,

      getState: () => this.getState(),

      set: (key, value) => {
        this.state.context[key] = value
        if (this.autoPersist) {
          this.persistState().catch((err) => {
            getLogger().error(`[durable-workflow] Failed to persist state:`, err)
          })
        }
      },

      get: <T>(key: string) => this.state.context[key] as T | undefined,

      log: (message, data) => {
        this.addHistory('action', 'log', { message, data }).catch(() => {})
        getLogger().log(`[durable-workflow] ${message}`, data ?? '')
      },

      db: this.db,
    }
  }

  /**
   * Add history entry (persisted as Action)
   */
  private async addHistory(
    type: WorkflowHistoryEntry['type'],
    name: string,
    data?: unknown
  ): Promise<void> {
    const entry: WorkflowHistoryEntry = {
      timestamp: Date.now(),
      type,
      name,
      data,
    }
    // Persist as Action
    await this.provider.perform<DurableHistoryEntry>(type, this.instanceId, undefined, {
      type,
      name,
      data,
    })
    this.state.history.push(entry)
  }

  /**
   * Persist current state to digital-objects
   */
  private async persistState(): Promise<void> {
    await this.provider.update<DurableWorkflowState>(this.instanceId, {
      context: this.state.context,
      updatedAt: Date.now(),
    })
  }
}

/**
 * Factory function to create a DurableWorkflow
 *
 * @param provider - The digital-objects provider
 * @param options - Configuration options
 * @returns A new DurableWorkflow instance
 */
export function createDurableWorkflow(
  provider: DigitalObjectsProvider,
  options?: DurableWorkflowOptions
): DurableWorkflow {
  return new DurableWorkflow(provider, options)
}
