/**
 * Run an XState machine against a StateMachineStorage adapter. Each transition
 * persists a snapshot, and a new actor can resume from that checkpoint.
 * The handle also exposes the event log, subscriptions and a write barrier.
 *
 * @packageDocumentation
 */

import { createActor, createMachine } from 'xstate'
import type {
  AnyActor,
  AnyMachineSnapshot,
  AnyStateMachine,
  EventObject,
  MachineConfig,
  StateValue,
  Subscription,
} from 'xstate'
import type { PersistedMachineSnapshot, ScheduledTimer, StateMachineStorage } from './storage.js'

// =============================================================================
// Inputs
// =============================================================================

/**
 * Accepted machine inputs to {@link runMachine}: either a typed xstate
 * `MachineConfig` (developer-authorable wire format) or an already-created
 * machine from `createMachine`. Both feed the same actor lifecycle.
 *
 * `MachineConfig` is typed loosely here (`any` context/event) because the
 * runtime is wire-format-agnostic — it persists and drives whatever statechart
 * it is handed. Callers that want typed events should pass a machine created
 * with `setup(...).createMachine(...)` and read the typed handle through their
 * own machine reference.
 */
export type RunnableMachine =
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  AnyStateMachine | MachineConfig<any, any>

// =============================================================================
// Options
// =============================================================================

/**
 * Options for {@link runMachine}.
 */
export interface RunMachineOptions {
  /**
   * Stable id for this machine instance. Used as the key under which the
   * runtime reads and writes snapshots / events / timers via the storage
   * port. Defaults to a generated id; supply one to resume a known instance.
   */
  machineId?: string

  /**
   * Resume from a previously-persisted snapshot instead of starting fresh. If
   * `true`, the runtime reads the snapshot for `machineId` from storage and
   * rehydrates the actor from it (restoring the full active-state
   * configuration). If a {@link PersistedMachineSnapshot} is supplied
   * directly, it is used as-is without a storage read. Default: `false`
   * (start fresh from the machine's initial state).
   */
  resume?: boolean | PersistedMachineSnapshot

  /**
   * Start the actor immediately (default `true`). When `false`, callers must
   * call {@link MachineHandle.start} before sending events — useful for tests
   * that want to attach a subscriber before the initial state is entered.
   */
  autoStart?: boolean

  /**
   * Append every sent event to the storage event log (default `true`). The
   * runtime records events as they are sent so a failed run can be replayed.
   */
  logEvents?: boolean

  /** Optional clock for delayed transitions. XState uses local timers by default. */
  clock?: ActorClock
}

/**
 * The xstate `Clock` shape: `setTimeout` returns an opaque handle and
 * `clearTimeout` cancels by it. Re-declared here so callers and adapters need
 * not import it from xstate's internals.
 */
export interface ActorClock {
  setTimeout(fn: (...args: unknown[]) => void, timeoutMs: number): unknown
  clearTimeout(handle: unknown): void
}

/**
 * One `after` (delayed) transition pending in an actor's active-state
 * configuration. Surfaced by {@link MachineHandle.pendingAfterTransitions} and
 * {@link pendingAfterTransitions} so durable adapters can schedule a timer whose
 * stored event is xstate's **real** delay-event type.
 */
export interface PendingAfterTransition {
  /** Resolved delay in milliseconds. */
  readonly delay: number
  /**
   * xstate's generated delay-event type for this transition — the exact event a
   * resumed actor responds to (e.g. `xstate.after.50.machine.armed`). Verified
   * empirically against xstate v5: a reconstructed actor fired from a persisted
   * snapshot takes the `after` transition only when sent **this** event type.
   */
  readonly eventType: string
}

// =============================================================================
// Handle
// =============================================================================

/**
 * The handle returned by {@link runMachine}. A small surface over the running
 * actor so callers send events and read state without reaching into xstate.
 */
export interface MachineHandle {
  /** The stable instance id this machine runs under in storage. */
  readonly machineId: string

  /** The underlying xstate actor. Escape hatch for advanced callers. */
  readonly actor: AnyActor

  /**
   * Send an event to the machine. Accepts a string shorthand (`'TIMER'`) or a
   * full event object (`{ type: 'REVIEW_COMPLETED', persona: 'security' }`).
   * The resulting snapshot is persisted by the runtime's transition
   * subscription; the event is appended to the log when `logEvents` is on.
   */
  send(event: string | EventObject): void

  /**
   * The current state value — a string for a flat state, or a nested object
   * for composite / parallel states (e.g. `{ review: 'awaiting' }`).
   */
  getState(): StateValue

  /** The current live machine snapshot (xstate's in-memory snapshot). */
  getSnapshot(): AnyMachineSnapshot

  /** The current persisted snapshot, as written to storage on transitions. */
  getPersistedSnapshot(): PersistedMachineSnapshot

  /**
   * Numeric `after` declarations for active states. Durable hosts also use
   * XState's resolved schedule to track named delays and consumed events.
   */
  pendingAfterTransitions(): PendingAfterTransition[]

  /**
   * Subscribe to snapshot changes. Returns a {@link Subscription}; call
   * `unsubscribe()` to stop. Mirrors `actor.subscribe`.
   */
  subscribe(observer: (snapshot: AnyMachineSnapshot) => void): Subscription

  /** Start the actor (only needed when constructed with `autoStart: false`). */
  start(): void

  /** Stop the actor and release its transition subscription. */
  stop(): void

  /**
   * Wait for queued snapshots and event appends. A failed write stops this
   * actor. Resume from the last durable snapshot before retrying.
   */
  whenWritesSettled(): Promise<void>
}

// =============================================================================
// Entry point
// =============================================================================

let machineSeq = 0

/**
 * Narrow a {@link RunnableMachine} to a created xstate machine. A created
 * machine exposes a `transition` method (it is a `StateMachine` instance); a
 * plain `MachineConfig` does not.
 */
function isCreatedMachine(input: RunnableMachine): input is AnyStateMachine {
  return typeof (input as AnyStateMachine).transition === 'function'
}

// XState restores active nodes but does not reschedule their delayed events.
// Retain the event names even when the delay was resolved by a named function.
function activeAfterTransitions(snapshot: AnyMachineSnapshot) {
  return snapshot.status === 'active' ? snapshot._nodes.flatMap((node) => node.after) : []
}

/** Numeric delays can also be recovered from a legacy snapshot without timers. */
export function pendingAfterTransitions(snapshot: AnyMachineSnapshot): PendingAfterTransition[] {
  const pending: PendingAfterTransition[] = []
  for (const { delay, eventType } of activeAfterTransitions(snapshot)) {
    if (typeof delay === 'number') pending.push({ delay, eventType })
  }
  return pending
}

// Durable hosts and log replay deliver delayed events explicitly.
export const noopClock: ActorClock = {
  setTimeout: () => undefined,
  clearTimeout: () => undefined,
}

type LoggedEvent = Record<string, unknown> & { type: string }

interface DurableCheckpoint {
  /** An explicit empty list means this state's delays have already fired. */
  initial: readonly ScheduledTimer[] | undefined
  save(
    snapshot: PersistedMachineSnapshot,
    timers: ScheduledTimer[],
    event?: LoggedEvent
  ): Promise<void>
}

/** Restore deadlines on resume. Only legacy snapshots lack timer records. */
function restoreDeadlines(actor: AnyActor, timers: readonly ScheduledTimer[] | undefined) {
  if (timers) return new Map(timers.map(({ id, fireAt }) => [id, fireAt]))
  const now = Date.now()
  return new Map(
    pendingAfterTransitions(actor.getSnapshot()).map((t) => [t.eventType, now + t.delay])
  )
}

/** XState schedules resolved delays on entry and reentry, but not on resume. */
function pendingTimers(actor: AnyActor, deadlines: Map<string, number>): ScheduledTimer[] {
  for (const entry of Object.values(actor.system.getSnapshot()._scheduledEvents)) {
    if (entry.source === actor && entry.target === actor) {
      deadlines.set(entry.event.type, entry.startedAt + entry.delay)
    }
  }
  const active = new Set(activeAfterTransitions(actor.getSnapshot()).map((t) => t.eventType))
  const timers: ScheduledTimer[] = []
  for (const [id, fireAt] of deadlines) {
    if (active.has(id)) timers.push({ id, fireAt, event: { type: id } })
    else deadlines.delete(id)
  }
  return timers
}

/**
 * Run a state machine end-to-end: create an actor from `config`, persist a
 * snapshot through `storage` on every transition, and return a
 * {@link MachineHandle} for driving it.
 *
 * Resume by passing `options.resume` — the runtime reads the persisted
 * snapshot for `options.machineId` and rehydrates the actor from it, restoring
 * the full active-state configuration.
 *
 * @example Fresh run
 * ```ts
 * const storage = createInMemoryStateMachineStorage()
 * const handle = await runMachine(trafficLight, storage, { machineId: 'tl-1' })
 * handle.send('TIMER')
 * handle.getState() // 'yellow'
 * ```
 *
 * @example Resume
 * ```ts
 * // ... earlier: a machine ran partway under machineId 'tl-1' ...
 * const resumed = await runMachine(trafficLight, storage, {
 *   machineId: 'tl-1',
 *   resume: true,
 * })
 * resumed.getState() // exactly where the prior actor left off
 * ```
 */
export function runMachine(
  config: RunnableMachine,
  storage: StateMachineStorage,
  options: RunMachineOptions = {}
): Promise<MachineHandle> {
  return runActor(config, storage, options)
}

/** Internal entry point for hosts that checkpoint delayed events with the actor. */
export async function runActor(
  config: RunnableMachine,
  storage: StateMachineStorage,
  options: RunMachineOptions,
  checkpoint?: DurableCheckpoint
): Promise<MachineHandle> {
  const machineId = options.machineId ?? `sm-${++machineSeq}`
  const autoStart = options.autoStart ?? true
  const logEvents = options.logEvents ?? true

  const machine = isCreatedMachine(config) ? config : createMachine(config)

  // Resolve the snapshot to resume from, if any.
  let snapshot: PersistedMachineSnapshot | undefined
  if (options.resume === true) {
    snapshot = await storage.getSnapshot(machineId)
  } else if (options.resume && typeof options.resume === 'object') {
    snapshot = options.resume
  }

  const actorOptions: Parameters<typeof createActor>[1] = {}
  if (snapshot) actorOptions.snapshot = snapshot
  const clock = checkpoint ? noopClock : options.clock
  if (clock) actorOptions.clock = clock
  const actor: AnyActor = createActor(machine, actorOptions)
  const deadlines = checkpoint && restoreDeadlines(actor, checkpoint.initial)
  const pendingEvents: LoggedEvent[] = []

  // A failed append invalidates every later snapshot of this actor. Leave the
  // last durable checkpoint intact so a new actor can resume and retry.
  let writeTail: Promise<unknown> = Promise.resolve()
  let failure: { error: unknown } | undefined
  function enqueueWrite(op: () => Promise<unknown>): void {
    const write = () => (failure ? undefined : op())
    const next = storage.kind === 'in-memory' ? op() : writeTail.then(write)
    writeTail = next.catch((error: unknown) => {
      failure ??= { error }
      actor.stop()
    })
  }

  async function whenWritesSettled(): Promise<void> {
    await writeTail
    if (failure) throw failure.error
  }

  // Persist a snapshot on every transition. xstate fires the subscriber
  // synchronously after each microstep settles; `getPersistedSnapshot()`
  // returns the serialisable form that captures the full active-state
  // configuration (parallel regions + history slots). The write is serialised
  // onto the per-machine tail so snapshots land in transition order.
  actor.subscribe(() => {
    const snap = actor.getPersistedSnapshot()
    if (checkpoint && deadlines) {
      // Capture this transition's deadlines before the next send can change them.
      const timers = pendingTimers(actor, deadlines)
      const event = pendingEvents.shift()
      enqueueWrite(() => checkpoint.save(snap, timers, event))
    } else {
      enqueueWrite(() => storage.setSnapshot(machineId, snap))
    }
  })

  if (autoStart) {
    actor.start() // XState emits the initial snapshot to the subscriber.
    await whenWritesSettled()
  }

  function normaliseEvent(event: string | EventObject): EventObject {
    return typeof event === 'string' ? { type: event } : event
  }

  return {
    machineId,
    actor,

    send(event) {
      if (failure) throw failure.error
      const evt = normaliseEvent(event)
      if (checkpoint && actor.getSnapshot().status !== 'active') return
      if (logEvents) {
        const entry = { ...evt }
        if (checkpoint) pendingEvents.push(entry)
        else enqueueWrite(() => storage.appendEvent(machineId, entry))
      }
      // Consume a delivered delay even if its guard fails or it has no target.
      // Reentry can then schedule a fresh deadline under the same event type.
      if (deadlines?.delete(evt.type)) actor.system.scheduler.cancel(actor, evt.type)
      actor.send(evt)
    },

    getState() {
      return (actor.getSnapshot() as AnyMachineSnapshot).value
    },

    getSnapshot() {
      return actor.getSnapshot() as AnyMachineSnapshot
    },

    getPersistedSnapshot() {
      return actor.getPersistedSnapshot()
    },

    pendingAfterTransitions() {
      return pendingAfterTransitions(actor.getSnapshot() as AnyMachineSnapshot)
    },

    subscribe(observer) {
      return actor.subscribe((snap) => observer(snap as AnyMachineSnapshot))
    },

    start() {
      actor.start()
    },

    stop() {
      actor.stop()
    },

    whenWritesSettled,
  }
}
