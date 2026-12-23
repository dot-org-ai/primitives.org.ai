/**
 * Unified Workflow API
 *
 * Usage:
 *   Workflow($ => {
 *     $.on.Customer.created(async (customer, $) => {
 *       $.log('Customer created', customer)
 *       await $.send('Email.welcome', { to: customer.email })
 *     })
 *
 *     $.every.Monday.at9am(async ($) => {
 *       $.log('Weekly standup reminder')
 *     })
 *   })
 */

import type {
  WorkflowContext,
  WorkflowState,
  WorkflowHistoryEntry,
  ScheduleHandler,
  ScheduleInterval,
  WorkflowDefinition,
  WorkflowOptions,
  OnProxy,
  EveryProxy,
  EveryProxyTarget,
  ParsedEvent,
} from './types.js'
import {
  registerInterval,
  clearTimersForWorkflow,
  getTimerIdsForWorkflow,
  registerProcessCleanup,
} from './timer-registry.js'
import { createCronJob, stopCronJob, type CronJob } from './cron-scheduler.js'
import { assertConvertible, intervalToMs, toCron } from './every.js'
import { getLogger } from './logger.js'
import { thrownError } from '@org.ai/types'
import {
  createWorkflowRuntime,
  parseEvent as runtimeParseEvent,
  type WorkflowObserver,
} from './runtime.js'

/**
 * Parse event string into noun and event.
 * Re-exported from runtime.ts for backward compatibility — the canonical
 * implementation lives there because dispatch owns event-name parsing.
 */
export function parseEvent(event: string): ParsedEvent | null {
  return runtimeParseEvent(event)
}

/** @internal The name of a schedule in history and errors */
export function scheduleName(interval: ScheduleInterval): string {
  if (interval.type === 'natural') return interval.description
  return (
    interval.natural ?? (interval.type === 'cron' ? `cron:${interval.expression}` : interval.type)
  )
}

/**
 * Workflow instance returned by Workflow()
 */
export interface WorkflowInstance {
  /** Workflow definition with captured handlers */
  definition: WorkflowDefinition
  /** Current state */
  state: WorkflowState
  /** The $ context */
  $: WorkflowContext
  /** Send an event */
  send: <T = unknown>(event: string, data: T) => Promise<void>
  /** Start the workflow (begin processing schedules) */
  start: () => Promise<void>
  /**
   * Wait until the natural language schedules of the current start are converted.
   *
   * `start()` does not wait for the converter. This rejects if a schedule could not
   * be converted, because that schedule does not run.
   */
  schedulesReady: () => Promise<void>
  /** Stop the workflow */
  stop: () => Promise<void>
  /** Destroy the workflow and clean up all resources */
  destroy: () => Promise<void>
  /** Dispose pattern for cleanup */
  dispose: () => void
  /** Symbol.dispose for using declaration support */
  [Symbol.dispose]: () => void
  /** Number of active timers */
  timerCount: number
  /** Get timer IDs for this workflow */
  getTimerIds: () => string[]
}

/**
 * Create a workflow with the $ context
 *
 * @example
 * ```ts
 * const workflow = Workflow($ => {
 *   $.on.Customer.created(async (customer, $) => {
 *     $.log('New customer:', customer.name)
 *     await $.send('Email.welcome', { to: customer.email })
 *   })
 *
 *   $.every.hour(async ($) => {
 *     $.log('Hourly check')
 *   })
 *
 *   $.every.Monday.at9am(async ($) => {
 *     $.log('Weekly standup')
 *   })
 *
 *   $.every('first Monday of the month', async ($) => {
 *     $.log('Monthly report')
 *   })
 * })
 *
 * await workflow.start()
 * await workflow.send('Customer.created', { name: 'John', email: 'john@example.com' })
 * ```
 */
// Counter for generating unique workflow IDs
let workflowCounter = 0

export function Workflow(
  setup: ($: WorkflowContext) => void,
  options: WorkflowOptions = {},
  /** @internal */
  observer?: WorkflowObserver
): WorkflowInstance {
  // Generate unique workflow ID
  const workflowId = `workflow-${++workflowCounter}-${Date.now()}`

  // Construct the runtime — it owns the $ contract end-to-end:
  // event registry, schedule registry, dispatch, history, and state. The
  // Workflow wrapper here is just a lifecycle shell around the runtime
  // (timers, cron jobs, dispose pattern).
  const runtime = createWorkflowRuntime({
    ...(options.context !== undefined && { context: options.context }),
    ...(options.db !== undefined && { db: options.db }),
    name: 'workflow',
    ...(observer && { observer }),
  })

  const $ = runtime.$
  const state = runtime.state
  const eventRegistry = runtime.getEventRegistry()
  const scheduleRegistry = runtime.getScheduleRegistry()

  // Each start owns a fresh list, even for interval-only workflows. Its
  // identity lets pending conversions detect a stop followed by a restart.
  let activeJobs: CronJob[] | undefined
  let conversions: Promise<void>[] = []

  setup($)

  const startSchedules = (jobs: CronJob[]): void => {
    getLogger().log(
      `[workflow] Starting with ${eventRegistry.length} event handlers and ${scheduleRegistry.length} schedules`
    )
    registerProcessCleanup()

    for (const [index, { interval, handler }] of scheduleRegistry.entries()) {
      // A custom converter can call stop() synchronously.
      if (activeJobs !== jobs) return
      const name = scheduleName(interval)
      const run = async () => {
        try {
          state.history.push({ type: 'schedule', name, timestamp: Date.now() })
          await handler($)
        } catch (error) {
          getLogger().error(
            `[workflow] Schedule handler error for "${name}":`,
            thrownError(error, 'The schedule')
          )
          observer?.onFailure({
            source: 'schedule',
            name,
            error,
            retry: async () => {
              await handler($)
            },
          })
        }
      }

      if (interval.type !== 'cron' && interval.type !== 'natural') {
        registerInterval(workflowId, intervalToMs(interval), run)
        continue
      }

      const registerCron = (expression: string, timezone?: string) => {
        if (activeJobs !== jobs) return
        const id = `${workflowId}-${interval.type}-${index}`
        jobs.push(
          createCronJob(expression, run, { id, ...(timezone !== undefined && { timezone }) })
        )
      }
      if (interval.type === 'cron') {
        registerCron(interval.expression, interval.timezone)
      } else {
        assertConvertible(interval.description)
        const convert = async () => {
          try {
            registerCron(await toCron(interval.description))
          } catch (cause) {
            if (activeJobs !== jobs) return
            const reason = cause instanceof Error ? cause.message : String(cause)
            throw new Error(`Cannot convert the schedule "${name}": ${reason}`, { cause })
          }
        }
        // Conversion runs in the background so start() never waits for the converter.
        const conversion = convert()
        conversions.push(conversion)
        conversion.catch((error) => {
          getLogger().error(
            `[workflow] Failed to parse natural schedule "${name}":`,
            thrownError(error, 'The schedule')
          )
          observer?.onFailure({ source: 'schedule', name, error, retry: convert })
        })
      }
    }
  }

  const cleanup = (): void => {
    if (!activeJobs) return
    clearTimersForWorkflow(workflowId)
    for (const job of activeJobs) stopCronJob(job)
    activeJobs = undefined
  }

  const instance: WorkflowInstance = {
    definition: {
      name: 'workflow',
      events: eventRegistry,
      schedules: scheduleRegistry,
      ...(options.context !== undefined && { initialContext: options.context }),
    },

    get state() {
      return state
    },

    $,

    async send<T = unknown>(event: string, data: T): Promise<void> {
      await $.send(event, data)
    },

    async start(): Promise<void> {
      if (activeJobs) return
      const jobs: CronJob[] = []
      activeJobs = jobs
      conversions = []
      try {
        startSchedules(jobs)
      } catch (error) {
        if (activeJobs === jobs) cleanup()
        throw error
      }
    },

    async schedulesReady(): Promise<void> {
      await Promise.all(conversions)
    },

    async stop(): Promise<void> {
      getLogger().log('[workflow] Stopping')
      cleanup()
    },

    async destroy(): Promise<void> {
      cleanup()
    },

    dispose(): void {
      cleanup()
    },

    [Symbol.dispose](): void {
      cleanup()
    },

    get timerCount(): number {
      return (
        getTimerIdsForWorkflow(workflowId).length +
        (activeJobs?.filter((job) => !job.stopped).length ?? 0)
      )
    },

    getTimerIds(): string[] {
      return getTimerIdsForWorkflow(workflowId)
    },
  }

  return instance
}

/**
 * Create an isolated $ context for testing
 */
export function createTestContext(): WorkflowContext & {
  emittedEvents: Array<{ event: string; data: unknown }>
} {
  const emittedEvents: Array<{ event: string; data: unknown }> = []
  const stateContext: Record<string, unknown> = {}
  const history: WorkflowHistoryEntry[] = []

  const $: WorkflowContext & { emittedEvents: Array<{ event: string; data: unknown }> } = {
    emittedEvents,

    track(event: string, data: unknown): void {
      // Fire and forget for testing - just record it
      emittedEvents.push({ event: `track:${event}`, data })
    },

    send<T = unknown>(event: string, data: T): string {
      const eventId = crypto.randomUUID()
      emittedEvents.push({ event, data: { ...(data as object), _eventId: eventId } })
      return eventId
    },

    async do<TData = unknown, TResult = unknown>(_event: string, _data: TData): Promise<TResult> {
      throw new Error('$.do not implemented in test context - register handlers via Workflow()')
    },

    async try<TData = unknown, TResult = unknown>(_event: string, _data: TData): Promise<TResult> {
      throw new Error('$.try not implemented in test context - register handlers via Workflow()')
    },

    on: new Proxy({} as OnProxy, {
      get() {
        return new Proxy(
          {},
          {
            get() {
              return () => {} // No-op for testing
            },
          }
        )
      },
    }),

    // Cast to EveryProxy is safe: Proxy handler implements all EveryProxy behaviors dynamically
    every: new Proxy(
      ((_description: string, _handler: ScheduleHandler) => {}) as EveryProxyTarget,
      {
        get() {
          return () => () => {} // No-op for testing
        },
        apply() {},
      }
    ) as unknown as EveryProxy,

    state: stateContext,

    getState(): WorkflowState {
      return {
        context: { ...stateContext },
        history: [...history],
      }
    },

    set<T = unknown>(key: string, value: T): void {
      stateContext[key] = value
    },

    get<T = unknown>(key: string): T | undefined {
      return stateContext[key] as T | undefined
    },

    log(message: string, data?: unknown) {
      getLogger().log(`[test] ${message}`, data ?? '')
    },
  }

  return $
}

// Also export standalone on/every for import { on, every } usage
export { on, registerEventHandler, getEventHandlers, clearEventHandlers } from './on.js'
export {
  every,
  registerScheduleHandler,
  getScheduleHandlers,
  clearScheduleHandlers,
  toCron,
  intervalToMs,
  formatInterval,
  setCronConverter,
} from './every.js'
export { send } from './send.js'
