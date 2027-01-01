/**
 * DurableExecutionAdapter - Port for durable workflow execution backends.
 *
 * Defines a small, backend-agnostic interface that callers (notably
 * `ai-database`'s cascade orchestration in ADR-0003) can program against
 * without knowing which durable execution backend is wired underneath.
 *
 * ## Why this port exists
 *
 * `ai-workflows`'s {@link createWorkflowRuntime} owns the `$` runtime
 * contract — handlers, dispatch, cascade-context, database-context. It runs
 * in-process and lives only as long as the host process. For long-running
 * cascades, scheduled jobs, and orchestration spanning hours-to-days, an
 * external durable execution backend is required.
 *
 * Two production candidates (per ADR-0004):
 *
 *   - **Cloudflare Workflows** (default backend; Workers-only). Hibernation
 *     while waiting; no per-step billing; 25K steps default; 365-day max
 *     sleep. State must flow through step returns — in-memory variables do
 *     not survive hibernation.
 *
 *   - **Vercel Workflow Development Kit (WDK)** (alternate backend; Vercel
 *     or self-hosted). Apache-2.0; pluggable "Worlds"; per-step billing;
 *     event-sourced replay; unlimited sleep.
 *
 * For tests and local development, {@link createInMemoryDurableExecution}
 * keeps state in memory. {@link createInProcessDurableExecution} also
 * connects handlers to {@link createWorkflowRuntime}.
 *
 * The port is modeled after WDK's "Worlds" abstraction — the prior art for
 * exactly this pattern: a small, backend-portable surface for `step`,
 * `sleep`, `waitForEvent`, and scheduling, with each adapter translating to
 * its native primitive (CF's hibernation, WDK's event-sourced replay,
 * in-process's plain async).
 *
 * ## Programming model: Rules of Workflows
 *
 * These rules are universal to durable execution and are not specific to
 * any one backend. They originate in CF's "Rules of Workflows" guidance and
 * apply equally to WDK's deterministic replay model.
 *
 *   1. **Steps must be idempotent.** A step body may be re-executed across
 *      a hibernation/restart boundary or after a transient failure. Wrap
 *      external side-effects (writes, payments, emails) so a duplicate
 *      invocation is observably equivalent to a single invocation.
 *
 *   2. **Step names must be deterministic.** Adapters use the step name as
 *      a stable identity for memoization and event-sourced replay. Do not
 *      include random ids, timestamps, or run-specific values in the name.
 *
 *   3. **State flows through step returns.** Variables defined inside a
 *      workflow body but outside a step are not guaranteed to survive a
 *      hibernation boundary. Read inputs at the top of a step; return only
 *      what you need; pass results forward through subsequent steps.
 *
 *   4. **Workflow bodies must be deterministic.** Two replays of the same
 *      input must take the same control-flow path. Push non-determinism
 *      (clocks, randomness, network reads) into steps so the adapter can
 *      memoize the result.
 *
 *   5. **Sleeps and waits are first-class.** Use
 *      {@link DurableExecutionAdapter.sleep},
 *      {@link DurableExecutionAdapter.sleepUntil}, and
 *      {@link DurableExecutionAdapter.waitForEvent} rather than `setTimeout`
 *      or polling — only the adapter knows how to suspend and resume the
 *      workflow correctly.
 *
 * ## Error semantics
 *
 * - {@link DurableStepError} (and its subclasses) are thrown by step
 *   execution failures. The {@link DurableStepError.retryable} flag tells
 *   the caller whether the adapter considered the failure transient. Real
 *   adapters surface their backend's retry decisions through this flag.
 *
 * - {@link WaitForEventTimeoutError} is thrown by
 *   {@link DurableExecutionAdapter.waitForEvent} when a timeout elapses
 *   without the named event arriving. Callers should catch this explicitly
 *   to model "happens within N" branches.
 *
 * - All other thrown errors propagate as-is. Callers must classify
 *   non-retryable business errors themselves; adapters do not introspect
 *   user errors.
 *
 * ## Subpath export
 *
 * This module ships at the `ai-workflows/durable-execution` subpath so the
 * cascade orchestrator (in `ai-database`) can depend on the port without
 * pulling in the full `ai-workflows` runtime — keeping the static dependency
 * graph one-way (`ai-database` → `ai-workflows/durable-execution`).
 *
 * @example In-memory test usage
 * ```ts
 * import { createInMemoryDurableExecution } from 'ai-workflows/durable-execution'
 *
 * const dx = createInMemoryDurableExecution()
 * const result = await dx.run('charge-customer', async (ctx) => {
 *   const charged = await ctx.step('charge-card', async () => {
 *     return chargeStripe(ctx.input)
 *   })
 *   await ctx.sleep('1 second')
 *   return { id: charged.id }
 * }, { customerId: 'c-1', amount: 1000 })
 * ```
 *
 * @example Supplying an adapter to a workflow
 * ```ts
 * import type { DurableExecutionAdapter } from 'ai-workflows/durable-execution'
 *
 * function makeCascadeRunner(dx: DurableExecutionAdapter) {
 *   return (input: CascadeInput) => dx.run('cascade', async (ctx) => {
 *     const plan = await ctx.step('plan', () => generatePlan(ctx.input))
 *     return ctx.step('write', () => writeAll(plan))
 *   }, input)
 * }
 * ```
 *
 * @packageDocumentation
 */

import { recordStep } from './cascade-context.js'
import { createCronJob, stopCronJob } from './cron-scheduler.js'
import { parseDuration } from './durable-duration.js'
import { localDelay, setLocalTimeout } from './local-timer.js'
import { getLogger } from './logger.js'
import { thrownError } from '@org.ai/types'
import type { WorkflowRuntime } from './runtime.js'

// =============================================================================
// Workflow function shape
// =============================================================================

/**
 * Context passed to a {@link WorkflowFn}. Provides the same step / sleep /
 * wait primitives as the top-level {@link DurableExecutionAdapter}, plus the
 * input the workflow was invoked with.
 *
 * The context is bound to one workflow run; calls on it are routed to the
 * adapter that started the run.
 *
 * This is not `$`. It describes one replayable run, with an input and steps. The
 * `WorkflowContext` in `ai-workflows` describes a long-lived event registry.
 */
export interface DurableRunContext<TInput = unknown> {
  /** The input value the workflow was invoked with. */
  readonly input: TInput

  /** Stable instance id assigned by the adapter at run start. */
  readonly instanceId: string

  /** Logical workflow name supplied at {@link DurableExecutionAdapter.run}. */
  readonly name: string

  /**
   * Execute a named, durable step. See
   * {@link DurableExecutionAdapter.step} for semantics.
   */
  step<T>(name: string, fn: () => Promise<T>): Promise<T>

  /**
   * Execute a named, durable step with explicit configuration. See
   * {@link DurableExecutionAdapter.step}.
   */
  step<T>(name: string, config: StepConfig, fn: () => Promise<T>): Promise<T>

  /** Suspend the workflow for {@link DurableExecutionAdapter.sleep}. */
  sleep(duration: string | number): Promise<void>

  /** Suspend until {@link DurableExecutionAdapter.sleepUntil}. */
  sleepUntil(date: Date): Promise<void>

  /** Wait for a named event. See {@link DurableExecutionAdapter.waitForEvent}. */
  waitForEvent<T = unknown>(name: string, timeout?: number | string): Promise<T>
}

/**
 * @deprecated Renamed to {@link DurableRunContext}. `WorkflowContext` now means
 * only the `$` handed to event and schedule handlers.
 */
export type WorkflowContext<TInput = unknown> = DurableRunContext<TInput>

/**
 * A user-authored workflow body.
 *
 * The body must be deterministic across replays — see the "Rules of
 * Workflows" in the module-level docs. The function is invoked once per
 * run-or-replay; the adapter memoizes step results by step name so repeated
 * executions converge on the same outcome.
 */
export type WorkflowFn<TResult = unknown, TInput = unknown> = (
  ctx: DurableRunContext<TInput>
) => Promise<TResult>

// =============================================================================
// Step configuration
// =============================================================================

/** How often a failing step is called: `attempts`, or `limit` in older code */
export type RetryCount =
  | {
      /** The most calls of the step, also the first one, with every adapter. At least 1. */
      attempts: number
      limit?: never
    }
  | {
      attempts?: never
      /**
       * Total attempts (>= 1) for the adapters in this process. The Cloudflare adapter passes it to
       * Workflows, which counts retries: there 3 means up to 4 calls, and 0 means one.
       *
       * @deprecated Use `attempts`, which means the same with every adapter. For the Cloudflare
       * adapter, that is `limit` + 1.
       */
      limit: number
    }

/** The `attempts` of a step, or undefined if it has only a `limit` or neither */
export function attemptsOf(retries: StepConfig['retries']): number | undefined {
  if (retries?.attempts === undefined) return undefined
  const { attempts, limit } = retries as { attempts: number; limit?: number }
  if (limit !== undefined) throw new TypeError('Set either attempts or limit of retries, not both')
  if (!Number.isSafeInteger(attempts) || attempts < 1) {
    throw new TypeError(`attempts must be a whole number of at least 1, not ${String(attempts)}`)
  }
  return attempts
}

/**
 * Per-step configuration. Adapters that do not support a given option treat
 * it as advisory. CF Workflows and WDK both support timeout and retries;
 * the in-memory stub honours retries and ignores timeout (since steps are
 * synchronous from the adapter's perspective).
 */
export interface StepConfig {
  /**
   * Retries of a failing step. Without it, the adapters in this process call the step once. The
   * Cloudflare adapter leaves it to Workflows, which calls it up to 6 times: 5 retries, 10 seconds
   * apart at first, then twice as long each time. Set it if a call costs money.
   */
  retries?: RetryCount & {
    /** Delay between attempts. String forms: '1 second', '500ms'. */
    delay?: string | number
    /** Backoff curve. Default: 'constant'. */
    backoff?: 'constant' | 'linear' | 'exponential'
  }
  /** Timeout of each attempt. String or ms. The attempt fails, but what it runs is not stopped. */
  timeout?: string | number
}

// =============================================================================
// Subscription / scheduling
// =============================================================================

/**
 * Returned by {@link DurableExecutionAdapter.schedule}. Calling
 * {@link Subscription.unsubscribe} cancels the schedule; idempotent.
 */
export interface Subscription {
  /** Stable id for the schedule (adapter-defined format). */
  readonly id: string
  /** Cancel the schedule. Safe to call more than once. */
  unsubscribe(): void
}

// =============================================================================
// Error types
// =============================================================================

/**
 * Thrown when a step's body fails after all retries (or immediately, when
 * retries are not configured).
 *
 * The {@link DurableStepError.retryable} flag reflects the adapter's
 * judgement about the underlying failure: `true` means the adapter believed
 * the failure was transient (network, rate-limit, server error) and would
 * have retried again given more attempts; `false` means the adapter
 * classified it as terminal (programmer error, invalid input). Callers can
 * use this to decide whether to escalate or fall through to a different
 * code path.
 */
export class DurableStepError extends Error {
  /** Step name that failed. */
  readonly stepName: string
  /** Number of attempts the adapter actually made (>= 1). */
  readonly attempts: number
  /** Whether the adapter considered the cause transient. */
  readonly retryable: boolean
  /** The error that ultimately caused the failure. */
  override readonly cause: unknown

  constructor(
    message: string,
    options: {
      stepName: string
      attempts: number
      retryable: boolean
      cause: unknown
    }
  ) {
    super(message)
    this.name = 'DurableStepError'
    this.stepName = options.stepName
    this.attempts = options.attempts
    this.retryable = options.retryable
    this.cause = options.cause
  }
}

/**
 * Thrown when {@link DurableExecutionAdapter.waitForEvent} elapses without
 * the named event arriving.
 */
export class WaitForEventTimeoutError extends Error {
  readonly eventName: string
  readonly timeout: number | string
  constructor(eventName: string, timeout: number | string) {
    super(`Timed out waiting for event "${eventName}" after ${String(timeout)}`)
    this.name = 'WaitForEventTimeoutError'
    this.eventName = eventName
    this.timeout = timeout
  }
}

// =============================================================================
// The port
// =============================================================================

/**
 * Concrete adapter kind. Used only as a discriminant for callers that want
 * to log or branch on the active backend; should never be relied on for
 * correctness.
 */
export type DurableExecutionKind = 'in-process' | 'cloudflare' | 'vercel-wdk'

/**
 * The port. A small, backend-agnostic interface over `run`, `step`, `sleep`,
 * `waitForEvent`, and `schedule`.
 *
 * Real adapters live alongside this file but ship behind feature flags or
 * separate subpath modules so importing the port itself does not pull in
 * any backend dependencies.
 */
export interface DurableExecutionAdapter {
  /** Discriminant tag for the active backend. */
  readonly kind: DurableExecutionKind

  /**
   * Run a workflow body to completion. The adapter assigns the run a
   * stable `instanceId`, persists it (where applicable), and invokes `fn`
   * with a {@link DurableRunContext}.
   *
   * Resolves with the workflow's return value. Rejects with whatever the
   * body or its steps reject with — callers must handle both
   * {@link DurableStepError} and arbitrary user errors.
   *
   * @param name Logical name of the workflow (used for telemetry and, in
   * some backends, for routing). Should be stable across deployments.
   * @param fn The deterministic workflow body. See module docs for rules.
   * @param input Arbitrary input value passed through to `ctx.input`. Must
   * be JSON-serializable for adapters that persist state (CF, WDK).
   */
  run<TResult = unknown, TInput = unknown>(
    name: string,
    fn: WorkflowFn<TResult, TInput>,
    input: TInput
  ): Promise<TResult>

  /**
   * Execute a named, idempotent step.
   *
   * Step names must be stable across replays — the adapter uses the name
   * as the memoization key. On replay, a step that has already succeeded
   * returns its memoized result without re-invoking `fn`. On a transient
   * failure, the adapter retries per {@link StepConfig.retries} (or its
   * default policy).
   *
   * Outside of `run()` (e.g. when the adapter is called directly without a
   * surrounding workflow body) implementations may either: (a) treat
   * `step` as a thin wrapper that calls `fn` once with no replay, or (b)
   * throw. The in-memory stub picks (a) because it is convenient for tests. So does the Cloudflare
   * adapter, which then ignores `config`: no retries, and no timeout.
   *
   * Step bodies must be idempotent — see the Rules of Workflows.
   */
  step<T>(name: string, fn: () => Promise<T>): Promise<T>
  step<T>(name: string, config: StepConfig, fn: () => Promise<T>): Promise<T>

  /**
   * Suspend execution for a duration. The adapter's backend may hibernate
   * the workflow during the sleep window; in-memory the stub merely awaits.
   *
   * @param duration Number of milliseconds, or a human string accepted by
   * the backend (e.g. `'1 second'`, `'5 minutes'`, `'1 day'`). Adapters
   * that do not understand a string form must throw.
   */
  sleep(duration: string | number): Promise<void>

  /** Suspend execution until the given absolute timestamp. */
  sleepUntil(date: Date): Promise<void>

  /**
   * Wait for an externally-signalled event by name.
   *
   * @param name Event name. Convention: `Noun.event` (matching
   * `ai-workflows`'s dispatch shape) but adapters do not enforce this.
   * @param timeout Optional max wait. Number = milliseconds. String = a
   * backend-recognised duration. When `undefined` the adapter waits
   * forever (or until its hard backend limit, e.g. 365 days for CF).
   *
   * Rejects with {@link WaitForEventTimeoutError} if the timeout elapses.
   */
  waitForEvent<T = unknown>(name: string, timeout?: number | string): Promise<T>

  /**
   * Register a workflow body to run on a cron schedule.
   *
   * The schedule itself is durable — the adapter is responsible for firing
   * at the given cron expression even across process restarts. The
   * returned {@link Subscription} cancels the schedule when unsubscribed.
   *
   * Fired runs receive an empty input (`undefined`). To pass per-run data,
   * read it from external state inside the workflow body.
   */
  schedule<TResult = unknown>(
    name: string,
    cron: string,
    fn: WorkflowFn<TResult, undefined>
  ): Subscription
}

// =============================================================================
// In-memory stub for tests
// =============================================================================

/**
 * Options for {@link createInMemoryDurableExecution}.
 */
export interface InMemoryDurableExecutionOptions {
  /**
   * Override the clock. Used by tests to control sleep without waiting in
   * real time. When provided, `sleep`/`sleepUntil` resolve as soon as the
   * clock returns a value `>= deadline`.
   */
  now?: () => number

  /**
   * Override the sleep primitive. Defaults to a real `setTimeout`. Tests
   * that want to fast-forward time can replace this with a no-op.
   */
  delay?: (ms: number) => Promise<void>
}

/** Internal: one attempt of a step. What takes too long goes on, but its result is not used. */
function withinTime<T>(name: string, ms: number, fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const cancel = setLocalTimeout(
      () => reject(new Error(`Step "${name}" took longer than ${ms} ms`)),
      ms
    )
    new Promise<T>((start) => start(fn())).then(resolve, reject).finally(cancel)
  })
}

/** Internal: compute backoff delay for retry attempt n (1-based). */
function computeBackoff(config: NonNullable<StepConfig['retries']>, attempt: number): number {
  const baseMs = config.delay !== undefined ? parseDuration(config.delay) : 0
  const strategy = config.backoff ?? 'constant'
  switch (strategy) {
    case 'constant':
      return baseMs
    case 'linear':
      return baseMs * attempt
    case 'exponential':
      return baseMs * Math.pow(2, attempt - 1)
  }
}

/**
 * Construct an in-memory {@link DurableExecutionAdapter} suitable for tests
 * and validating the port shape. **Not durable** — state lives only in
 * closure for the lifetime of the process.
 *
 * Behaviour:
 *
 * - `run`: invokes the body once with a fresh context. No replay.
 * - `step`: memoizes the result by step name within a single `run`
 *   invocation; outside a `run` it executes once and returns. Honours
 *   retries (constant/linear/exponential backoff).
 * - `sleep` / `sleepUntil`: awaits real time by default, overridable via
 *   {@link InMemoryDurableExecutionOptions.delay}.
 * - `waitForEvent`: pairs with {@link InMemoryDurableExecution.emit} on the
 *   returned object. If `timeout` elapses first, rejects with
 *   {@link WaitForEventTimeoutError}.
 * - `schedule`: fires once per second and treats the cron expression as
 *   opaque metadata. Use {@link createInProcessDurableExecution} to exercise
 *   real cron timing.
 *
 * The stub satisfies the full {@link DurableExecutionAdapter} surface so
 * tests can validate the port shape without writing a real adapter.
 */
export interface InMemoryDurableExecution extends DurableExecutionAdapter {
  /**
   * Manually deliver an event to the next pending {@link waitForEvent}
   * call with the matching name. Returns `true` if a waiter was resolved,
   * `false` otherwise.
   */
  emit<T = unknown>(name: string, value: T): boolean
}

interface PendingWaiter {
  resolve: (value: unknown) => void
  remove(): void
}

/**
 * @see InMemoryDurableExecution
 */
export function createInMemoryDurableExecution(
  options: InMemoryDurableExecutionOptions = {}
): InMemoryDurableExecution {
  return createLocalExecution(options, 'stub')
}

function createLocalExecution(
  options: InMemoryDurableExecutionOptions,
  scheduler: 'stub' | 'cron',
  runtime?: WorkflowRuntime
): InProcessDurableExecution {
  const now = options.now ?? (() => Date.now())
  const delay = options.delay ?? localDelay

  // Active event waiters, FIFO per event name.
  const waiters = new Map<string, Set<PendingWaiter>>()

  let scheduleSeq = 0
  let runSeq = 0

  // Each workflow context owns its memo. Cache the whole attempt, including
  // retries and instrumentation, so concurrent callers observe the same work.
  function makeStep(memo?: Map<string, Promise<unknown>>): DurableRunContext['step'] {
    return function step<T>(
      name: string,
      configOrFn: StepConfig | (() => Promise<T>),
      maybeFn?: () => Promise<T>
    ): Promise<T> {
      const existing = memo?.get(name)
      if (existing) return existing as Promise<T>
      const execute = () =>
        typeof configOrFn === 'function'
          ? executeStep(name, undefined, configOrFn)
          : executeStep(name, configOrFn, maybeFn!)
      const run = () => (runtime ? instrumentedStep(runtime, name, execute) : execute())
      if (!memo) return run()
      const pending = Promise.resolve()
        .then(run)
        .catch((error) => {
          memo.delete(name)
          throw error
        })
      memo.set(name, pending)
      return pending
    }
  }

  async function executeStep<T>(
    name: string,
    config: StepConfig | undefined,
    fn: () => Promise<T>
  ): Promise<T> {
    const retries = config?.retries
    const maxAttempts = attemptsOf(retries) ?? retries?.limit ?? 1
    const timeout = config?.timeout === undefined ? undefined : parseDuration(config.timeout)
    let lastErr: unknown
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await (timeout === undefined ? fn() : withinTime(name, timeout, fn))
      } catch (err) {
        lastErr = err
        if (attempt < maxAttempts && retries) {
          const wait = computeBackoff(retries, attempt)
          if (wait > 0) await delay(wait)
        }
      }
    }
    throw new DurableStepError(`Step "${name}" failed after ${maxAttempts} attempt(s)`, {
      stepName: name,
      attempts: maxAttempts,
      retryable: true,
      cause: lastErr,
    })
  }

  async function sleep(duration: string | number): Promise<void> {
    const ms = parseDuration(duration)
    if (ms > 0) await delay(ms)
  }

  async function sleepUntil(date: Date): Promise<void> {
    const ms = date.getTime() - now()
    if (ms > 0) await delay(ms)
  }

  function waitForEvent<T>(
    name: string,
    timeout?: number | string,
    pending?: Set<PendingWaiter>
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const queue = waiters.get(name) ?? new Set<PendingWaiter>()
      let cancelTimeout: (() => void) | undefined
      const waiter: PendingWaiter = {
        resolve: (value) => resolve(value as T),
        remove() {
          cancelTimeout?.()
          pending?.delete(waiter)
          queue.delete(waiter)
          if (!queue.size) waiters.delete(name)
        },
      }
      if (timeout !== undefined) {
        cancelTimeout = setLocalTimeout(
          () => {
            waiter.remove()
            reject(new WaitForEventTimeoutError(name, timeout))
          },
          parseDuration(timeout),
          true
        )
      }
      queue.add(waiter)
      waiters.set(name, queue)
      pending?.add(waiter)
    })
  }

  function emit<T = unknown>(name: string, value: T): boolean {
    const waiter = waiters.get(name)?.values().next().value
    if (!waiter) return false
    waiter.remove()
    waiter.resolve(value)
    return true
  }

  function schedule<TResult = unknown>(
    name: string,
    cron: string,
    fn: InProcessWorkflowFn<TResult, undefined>
  ): Subscription {
    async function tick() {
      try {
        await run(name, fn, undefined)
      } catch (err) {
        if (runtime)
          getLogger().error(
            `[durable-execution] Scheduled run "${name}" failed:`,
            thrownError(err, 'The step')
          )
      }
    }

    if (scheduler === 'cron') {
      const job = createCronJob(cron, tick, { unref: true })
      return { id: job.id, unsubscribe: () => stopCronJob(job) }
    }

    const handle = setInterval(tick, 1000)
    handle.unref?.()
    return { id: `sched-${++scheduleSeq}`, unsubscribe: () => clearInterval(handle) }
  }

  function recordRunHistory(
    name: string,
    phase: 'start' | 'finish' | 'error',
    data: unknown
  ): void {
    runtime?.state.history.push({
      timestamp: Date.now(),
      type: 'event',
      name: `durable-run:${phase}:${name}`,
      data,
    })
  }

  async function run<TResult, TInput>(
    name: string,
    fn: InProcessWorkflowFn<TResult, TInput>,
    input: TInput
  ): Promise<TResult> {
    const pending = new Set<PendingWaiter>()
    let finished = false
    const ctx: InProcessWorkflowContext<TInput> = {
      input,
      instanceId: `run-${++runSeq}`,
      name,
      step: makeStep(new Map()),
      sleep,
      sleepUntil,
      waitForEvent: (event, timeout) => {
        if (finished) return Promise.reject(new Error(`Workflow "${name}" already finished`))
        return waitForEvent(event, timeout, pending)
      },
      ...(runtime && { runtime }),
    }

    recordRunHistory(name, 'start', { input })
    try {
      const result = await fn(ctx)
      recordRunHistory(name, 'finish', { result })
      return result
    } catch (err) {
      recordRunHistory(name, 'error', { error: err instanceof Error ? err.message : String(err) })
      throw err
    } finally {
      // A losing race branch can resume after cleanup and try to register a new wait.
      finished = true
      for (const waiter of pending) waiter.remove()
    }
  }

  return {
    kind: 'in-process',
    run,
    step: makeStep(),
    sleep,
    sleepUntil,
    waitForEvent,
    schedule,
    emit,
    ...(runtime && { runtime }),
  }
}

// =============================================================================
// In-process production adapter (wraps WorkflowRuntime)
// =============================================================================

/**
 * Options for {@link createInProcessDurableExecution}.
 *
 * When a `runtime` is supplied the adapter records each durable run/step into
 * the runtime's cascade context, history, and (when configured) database.
 * Cron schedules work with or without a runtime.
 *
 * `now` and `delay` are forwarded to the underlying machinery for tests that
 * need to fast-forward time. Real callers should leave them at the defaults.
 */
export interface InProcessDurableExecutionOptions extends InMemoryDurableExecutionOptions {
  /**
   * Optional {@link WorkflowRuntime} to integrate with. When supplied:
   *
   *   - Each durable `run` pushes an `event`-typed history entry on start and
   *     completion through `runtime.state.history`.
   *   - Each durable `step` records a {@link CascadeStep} on
   *     `runtime.cascade` via {@link recordStep}; the step is marked
   *     completed/failed when the body resolves/rejects.
   *   - When `runtime.$.db` is present, each durable step creates an action
   *     via `db.createAction({ actor: 'workflow', object: name, action: 'step' })`
   *     before invoking the body and completes it when the step succeeds.
   *   - The workflow context handed to the body exposes the runtime as
   *     {@link InProcessWorkflowContext.runtime} so handlers can dispatch
   *     events through the same registry the rest of the app uses.
   */
  runtime?: WorkflowRuntime
}

/**
 * Workflow context handed to bodies invoked through
 * {@link createInProcessDurableExecution}. Identical to {@link DurableRunContext}
 * but with an optional `runtime` reference exposing the wrapping
 * {@link WorkflowRuntime} (when one was supplied at construction time).
 *
 * `runtime` is `undefined` when the adapter was constructed without a runtime.
 */
export interface InProcessWorkflowContext<TInput = unknown> extends DurableRunContext<TInput> {
  /** The `WorkflowRuntime` wrapped by the adapter, if any. */
  readonly runtime?: WorkflowRuntime
}

type InProcessWorkflowFn<TResult, TInput> = (
  ctx: InProcessWorkflowContext<TInput>
) => Promise<TResult>

/** Local execution with the runtime available to direct and scheduled workflows. */
export interface InProcessDurableExecution extends InMemoryDurableExecution {
  run<TResult = unknown, TInput = unknown>(
    name: string,
    fn: InProcessWorkflowFn<TResult, TInput>,
    input: TInput
  ): Promise<TResult>

  schedule<TResult = unknown>(
    name: string,
    cron: string,
    fn: InProcessWorkflowFn<TResult, undefined>
  ): Subscription

  /** The runtime wrapped by the adapter, if one was supplied. */
  readonly runtime?: WorkflowRuntime
}

/**
 * Construct the production in-process {@link DurableExecutionAdapter}.
 *
 * Schedules use five- or six-field cron expressions in local time. Each
 * scheduled run settles before the scheduler computes the next occurrence.
 *
 * When supplied, the {@link WorkflowRuntime} is available as `ctx.runtime`
 * for direct and scheduled runs. The adapter records runs in runtime history,
 * traces steps in the cascade and optional database, and logs scheduled run
 * and step failures through {@link getLogger}.
 *
 * The adapter is *not* durable across process restarts — that is the
 * Cloudflare Workflows adapter's job. It exists
 * for test environments, local development, and single-process callers that
 * want the port semantics without a real backend.
 *
 * @example No runtime
 * ```ts
 * const dx = createInProcessDurableExecution()
 * await dx.run('hello', async (ctx) => ctx.input.name, { name: 'world' })
 * ```
 *
 * @example With runtime — durable runs participate in the `$` ecosystem
 * ```ts
 * const runtime = createWorkflowRuntime({ db: myDb })
 * const dx = createInProcessDurableExecution({ runtime })
 *
 * await dx.run('cascade', async (ctx) => {
 *   const plan = await ctx.step('plan', async () => generatePlan(ctx.input))
 *   // The runtime's $.send delivers to handlers registered on the same runtime.
 *   ctx.runtime!.$.send('Plan.generated', plan)
 *   return plan
 * }, { customerId: 'c-1' })
 *
 * // Cascade trace, history, and db actions all reflect the run.
 * console.log(runtime.cascade.steps.length) // >= 1 (the 'plan' step)
 * ```
 */
export function createInProcessDurableExecution(
  options: InProcessDurableExecutionOptions = {}
): InProcessDurableExecution {
  return createLocalExecution(options, 'cron', options.runtime)
}

async function instrumentedStep<T>(
  runtime: WorkflowRuntime,
  stepName: string,
  execute: () => Promise<T>
): Promise<T> {
  const cascadeStep = recordStep(runtime.cascade, stepName)
  const db = runtime.$.db
  let actionId: string | undefined
  if (db) {
    try {
      const id = await db.createAction({
        actor: 'workflow',
        object: stepName,
        action: 'step',
        status: 'active',
      })
      actionId = id ?? stepName
    } catch (err) {
      getLogger().error(
        `[durable-execution] Failed to record action for step "${stepName}":`,
        thrownError(err, 'The step')
      )
    }
  }

  let result: T
  try {
    result = await execute()
  } catch (err) {
    cascadeStep.fail(err instanceof Error ? err : new Error(String(err)))
    getLogger().error(
      `[durable-execution] Step "${stepName}" failed:`,
      thrownError(err, 'The step')
    )
    throw err
  }

  cascadeStep.complete()
  if (db && actionId !== undefined) {
    try {
      await db.completeAction(actionId, result)
    } catch (err) {
      getLogger().error(
        `[durable-execution] Failed to complete action for step "${stepName}":`,
        thrownError(err, 'The step')
      )
    }
  }
  return result
}

// =============================================================================
// Cloudflare Workflows adapter (re-export)
// =============================================================================

// Re-export the Cloudflare Workflows adapter so callers using the
// `ai-workflows/durable-execution` subpath can reach both the port and its CF
// implementation through a single import. See `./durable-execution-cloudflare.ts`
// for the bridge logic and `docs/adr/0004-durable-execution-cf-workflows-default.md`
// for the rationale.
export {
  createCloudflareWorkflowsDurableExecution,
  createWorkflowEntrypoint,
  type CloudflareWorkflowsDurableExecution,
  type CloudflareWorkflowsDurableExecutionOptions,
  type CloudflareWorkflowsLimits,
  type WorkflowEnvelope,
  type WorkflowEntrypointConstructor,
  type WorkflowEntrypointLike,
  type WorkflowEventLike,
  type WorkflowInstanceLike,
  type WorkflowsBindingLike,
  type WorkflowStepConfigLike,
  type WorkflowStepLike,
} from './durable-execution-cloudflare.js'
