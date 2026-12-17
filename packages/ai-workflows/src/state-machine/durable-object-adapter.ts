/**
 * DurableObjectAdapter — a {@link StateMachineStorage} backed by a Cloudflare
 * Durable Object, plus the {@link StateMachineDurableObject} host class that
 * runs an actor inside a DO and drives `after X` transitions through DO alarms
 * and external events through the DO `fetch()` handler.
 *
 * This is the default durability backend from ADR-0011, for tenant-scoped,
 * latency-sensitive workflows. It maps the port's three concerns onto DO
 * primitives:
 *
 *   - **Snapshot and timers** → one checkpoint under `sm:<machineId>:snapshot`.
 *     The actor state and pending timers change together on every transition.
 *   - **Event log** → an append-only array under `sm:<machineId>:events`, with a
 *     0-based monotonic `seq` matching the in-memory adapter's behaviour.
 *   - **Alarm** → the earliest pending `fireAt`, repaired from the checkpoint
 *     on startup if the last alarm write was interrupted.
 *
 * ## Two pieces, one seam
 *
 *   1. {@link createDurableObjectStateMachineStorage} — the storage adapter. It
 *      is pure storage I/O over a {@link DurableObjectStorageLike} surface
 *      (the subset of `state.storage` it needs). It satisfies the port and is
 *      what the shared storage contract test runs against. It carries no
 *      knowledge of actors, alarms-as-event-delivery, or fetch.
 *
 *   2. {@link StateMachineDurableObject} — the host. It owns a running actor
 *      (via {@link runMachine}), schedules durable timers for delayed transitions,
 *      and delivers due events in `alarm()` and `fetch()`.
 *
 * ## No Workers types at module load
 *
 * Per the port's design, importing this module must not pull in
 * `cloudflare:workers` for non-Workers consumers. The DO surfaces it needs are
 * declared as **structural** TypeScript interfaces ({@link DurableObjectStorageLike},
 * {@link DurableObjectStateLike}) so tests in Node can supply a storage stub.
 *
 * @packageDocumentation
 */

import { activeAfterTransitions, runMachine } from './runtime.js'
import type { ActorClock, MachineHandle, RunnableMachine } from './runtime.js'
import type {
  MachineEventLogEntry,
  PersistedMachineSnapshot,
  ScheduledTimer,
  StateMachineStorage,
} from './storage.js'

// =============================================================================
// Structural DO surfaces (no `cloudflare:workers` import at module load)
// =============================================================================

/**
 * The subset of a Durable Object's `state.storage` the adapter uses. Declared
 * structurally so this module imports under plain Node; the real
 * `DurableObjectStorage` satisfies it, as does a Miniflare stub.
 */
export interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>
  put<T>(key: string, value: T): Promise<void>
  delete(key: string): Promise<boolean>
  setAlarm(scheduledTime: number | Date): Promise<void>
  deleteAlarm(): Promise<void>
  getAlarm(): Promise<number | null>
}

/**
 * The subset of `DurableObjectState` (the `ctx` passed to a DO constructor) the
 * host class uses: its `storage` and `blockConcurrencyWhile` for serialising
 * setup. Structural, for the same reason as {@link DurableObjectStorageLike}.
 */
export interface DurableObjectStateLike {
  storage: DurableObjectStorageLike
  blockConcurrencyWhile?<T>(callback: () => Promise<T>): Promise<T>
}

// Only the durable timers drive delayed transitions, including after eviction.
const noopClock: ActorClock = {
  setTimeout: () => undefined,
  clearTimeout: () => undefined,
}

/** Report each result to its caller and let the queue continue after a failure. */
function createSerialQueue() {
  let tail = Promise.resolve()
  return function enqueue<T>(run: () => Promise<T>): Promise<T> {
    const result = tail.then(run)
    tail = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }
}

// =============================================================================
// Storage-key layout
// =============================================================================

const snapshotKey = (machineId: string): string => `sm:${machineId}:snapshot`
const eventsKey = (machineId: string): string => `sm:${machineId}:events`
interface MachineCheckpoint {
  snapshot: PersistedMachineSnapshot | undefined
  timers: ScheduledTimer[] | undefined
}

async function readCheckpoint(
  storage: DurableObjectStorageLike,
  machineId: string
): Promise<MachineCheckpoint> {
  const stored = await storage.get<MachineCheckpoint | PersistedMachineSnapshot>(
    snapshotKey(machineId)
  )
  if (stored && !('status' in stored)) return stored
  // Older hosts wrote the XState snapshot and its timers under separate keys.
  const timers = await storage.get<ScheduledTimer[]>(`sm:${machineId}:timers`)
  return { snapshot: stored, timers }
}

async function saveCheckpoint(
  storage: DurableObjectStorageLike,
  machineId: string,
  checkpoint: MachineCheckpoint
) {
  await storage.put(snapshotKey(machineId), checkpoint)
  await syncAlarm(storage, checkpoint.timers ?? [])
}

/** A timer row may have been saved before an interrupted alarm write. */
async function syncAlarm(storage: DurableObjectStorageLike, timers: readonly ScheduledTimer[]) {
  const deadline = timers.length
    ? timers.reduce((earliest, timer) => Math.min(earliest, timer.fireAt), Infinity)
    : null
  if ((await storage.getAlarm()) === deadline) return
  if (deadline === null) await storage.deleteAlarm()
  else await storage.setAlarm(deadline)
}

// =============================================================================
// The storage adapter
// =============================================================================

/**
 * A DO-backed {@link StateMachineStorage}. See {@link createDurableObjectStateMachineStorage}.
 */
export interface DurableObjectStateMachineStorage extends StateMachineStorage {
  readonly kind: 'durable-object'
}

/**
 * Build a {@link StateMachineStorage} backed by a Durable Object's
 * `state.storage`. Pure storage I/O — snapshot, event log, timers — with no
 * actor or alarm-delivery logic (that lives in {@link StateMachineDurableObject}).
 *
 * The `setAlarm` / `cancelTimer` paths keep the DO alarm armed at the earliest
 * pending `fireAt`, so the host's `alarm()` fires when the soonest timer is due.
 *
 * @param storage - a DO `state.storage` (or any {@link DurableObjectStorageLike}).
 *
 * @example
 * ```ts
 * // inside a Durable Object
 * const storage = createDurableObjectStateMachineStorage(state.storage)
 * await storage.setSnapshot('m-1', actor.getPersistedSnapshot())
 * ```
 */
export function createDurableObjectStateMachineStorage(
  storage: DurableObjectStorageLike
): DurableObjectStateMachineStorage {
  // Checkpoint and event mutations each read, modify and replace a shared row.
  const mutate = createSerialQueue()

  async function readEvents(machineId: string): Promise<MachineEventLogEntry[]> {
    return (await storage.get<MachineEventLogEntry[]>(eventsKey(machineId))) ?? []
  }

  return {
    kind: 'durable-object',

    setSnapshot(machineId, snapshot) {
      return mutate(async () => {
        const { timers } = await readCheckpoint(storage, machineId)
        await storage.put(snapshotKey(machineId), { snapshot, timers })
      })
    },

    async getSnapshot(machineId) {
      return (await readCheckpoint(storage, machineId)).snapshot
    },

    appendEvent(machineId, event) {
      return mutate(async () => {
        const events = await readEvents(machineId)
        const entry: MachineEventLogEntry = {
          seq: events.length,
          timestamp: Date.now(),
          type: event.type,
          event: { ...event },
        }
        events.push(entry)
        await storage.put(eventsKey(machineId), events)
        return entry
      })
    },

    async getEvents(machineId) {
      return readEvents(machineId)
    },

    scheduleTimer(machineId, timer) {
      return mutate(async () => {
        const { snapshot, timers = [] } = await readCheckpoint(storage, machineId)
        const idx = timers.findIndex((t) => t.id === timer.id)
        if (idx >= 0) timers[idx] = timer
        else timers.push(timer)
        await saveCheckpoint(storage, machineId, { snapshot, timers })
      })
    },

    cancelTimer(machineId, timerId) {
      return mutate(async () => {
        const { snapshot, timers = [] } = await readCheckpoint(storage, machineId)
        const idx = timers.findIndex((t) => t.id === timerId)
        if (idx < 0) return false
        timers.splice(idx, 1)
        await saveCheckpoint(storage, machineId, { snapshot, timers })
        return true
      })
    },

    async getTimers(machineId) {
      return (await readCheckpoint(storage, machineId)).timers ?? []
    },
  }
}

// =============================================================================
// The host Durable Object
// =============================================================================

/**
 * Options for {@link StateMachineDurableObject.boot} — the per-machine startup
 * the host performs on first use (or after hibernation).
 */
export interface StateMachineBootOptions {
  /** The statechart to run (a `MachineConfig` or a created machine). */
  machine: RunnableMachine
  /**
   * Stable instance id under which snapshots/events/timers are keyed. Defaults
   * to the DO's own id string when the host can resolve one; supply it
   * explicitly for deterministic keys in tests.
   */
  machineId: string
}

/**
 * A Durable Object that hosts a single running state machine actor.
 *
 * It binds the actor's lifecycle to DO primitives:
 *
 *   - **Resume on boot** — reads the stored snapshot (if any) and rehydrates the
 *     actor via `runMachine(..., { resume: snapshot })`, restoring the full
 *     active-state configuration.
 *   - **Durable timers that survive resume** — xstate's `getPersistedSnapshot()`
 *     does NOT persist pending `after` timers, and `createActor(..., { snapshot })`
 *     does NOT re-arm them. So the host does NOT rely on xstate's clock or any
 *     in-memory callback to fire `after` transitions. Instead, after the actor
 *     starts (fresh OR resumed from a reconstructed DO), it reconciles durable
 *     timers against the actor's *current* pending `after` transitions
 *     ({@link MachineHandle.pendingAfterTransitions}), storing each timer keyed
 *     on xstate's REAL delay-event type (e.g. `xstate.after.50.machine.armed`).
 *     Both alarms and incoming requests deliver due timers to the actor. An
 *     early alarm preserves the deadline, and a late alarm cannot extend it.
 *   - **External events via fetch** — `fetch()` accepts an event POST, sends it
 *     into the running actor, and persists the resulting snapshot.
 *
 * Subclasses bind a concrete machine by overriding {@link describeMachine}.
 *
 * @example
 * ```ts
 * export class PrReviewDO extends StateMachineDurableObject {
 *   protected describeMachine() {
 *     return { machine: prReviewMachine, machineId: 'review' }
 *   }
 * }
 * ```
 */
export abstract class StateMachineDurableObject {
  /** The DO state ({@link DurableObjectStateLike}); exposes `storage`. */
  protected readonly state: DurableObjectStateLike
  /** The DO env binding (opaque to the base). */
  protected readonly env: unknown

  /** The DO-backed storage adapter, built once per instance. */
  protected readonly storage: DurableObjectStateMachineStorage

  /** The running actor handle, lazily booted on first use. */
  private handle: MachineHandle | undefined
  /** The running actor's pending timers, restored with its snapshot. */
  private timers: ScheduledTimer[] = []
  /** Resolved boot config (machine + machineId). */
  private boot: StateMachineBootOptions | undefined

  constructor(state: DurableObjectStateLike, env: unknown) {
    this.state = state
    this.env = env
    this.storage = createDurableObjectStateMachineStorage(state.storage)
  }

  /**
   * Bind the concrete machine this DO runs. Subclasses return the statechart
   * and a stable `machineId`. Called once on boot.
   */
  protected abstract describeMachine(): StateMachineBootOptions

  /** Reentry creates a fresh XState schedule. Resumed states have only durable rows. */
  private pendingTimers(handle: MachineHandle): ScheduledTimer[] {
    const { actor } = handle
    const deadlines = new Map(this.timers.map(({ id, fireAt }) => [id, fireAt]))
    for (const entry of Object.values(actor.system.getSnapshot()._scheduledEvents)) {
      if (entry.source === actor && entry.target === actor) {
        deadlines.set(entry.event.type, entry.startedAt + entry.delay)
      }
    }

    // An active state still declares its delays after a guard fails or an
    // action runs without leaving the state. Keep only unconsumed deadlines.
    const active = new Set(activeAfterTransitions(handle.getSnapshot()).map((t) => t.eventType))
    const timers: ScheduledTimer[] = []
    for (const [id, fireAt] of deadlines) {
      if (active.has(id)) timers.push({ id, fireAt, event: { type: id } })
    }
    return timers
  }

  /**
   * Boot (or return the already-booted) actor. Resumes from the stored snapshot
   * if one exists. Idempotent — safe to call from `fetch()` and `alarm()`.
   */
  protected async ensureStarted(): Promise<MachineHandle> {
    if (this.handle) return this.handle
    const boot = (this.boot ??= this.describeMachine())
    const checkpoint = await readCheckpoint(this.state.storage, boot.machineId)
    const handle: MachineHandle = await runMachine(
      boot.machine,
      {
        ...this.storage,
        setSnapshot: async (machineId, snapshot) => {
          const timers = this.pendingTimers(handle)
          await saveCheckpoint(this.state.storage, machineId, { snapshot, timers })
          this.timers = timers
        },
      },
      {
        machineId: boot.machineId,
        resume: checkpoint.snapshot ?? false,
        clock: noopClock,
        autoStart: false,
      }
    )
    // Legacy snapshots may predate timer storage. An explicit empty list means
    // every delay for this entry has already fired.
    this.timers =
      checkpoint.timers ??
      handle.pendingAfterTransitions().map(({ eventType, delay }) => ({
        id: eventType,
        fireAt: Date.now() + delay,
        event: { type: eventType },
      }))
    handle.start()
    await this.flush(handle)
    this.handle = handle
    return handle
  }

  /**
   * Drop the in-memory actor + handle so the next `ensureStarted()` rebuilds a
   * FRESH actor from durable storage — simulating DO hibernation / eviction,
   * where all in-memory state (the actor, any closures) is lost while
   * `state.storage` (snapshot, events, timers) survives. The durable rows are
   * untouched. Intended for tests that must prove an `after` timer fires after
   * reconstruction without relying on any surviving in-memory callback.
   */
  protected forgetInMemoryState(): void {
    this.handle?.stop()
    this.handle = undefined
    this.timers = []
  }

  private async flush(handle: MachineHandle): Promise<void> {
    try {
      await handle.whenWritesSettled()
    } catch (error) {
      // Rehydrate from the last durable snapshot on the next request.
      handle.stop()
      this.handle = undefined
      throw error
    }
  }

  /** A wakeup can arrive early or late. The stored deadline determines event order. */
  private async fireDueTimers(handle: MachineHandle, fromAlarm = false): Promise<void> {
    const now = Date.now()
    const due = this.timers.filter((t) => t.fireAt <= now).sort((a, b) => a.fireAt - b.fireAt)
    if (!due.length) {
      // Only an alarm invocation consumes the scheduled wakeup.
      if (fromAlarm) await syncAlarm(this.state.storage, this.timers)
      return
    }
    for (const timer of due) {
      if (handle.getSnapshot().status !== 'active') break
      // A preceding transition may have cancelled or reset another due timer.
      if (!this.timers.some((t) => t.id === timer.id && t.fireAt === timer.fireAt)) continue
      if (!isEventLike(timer.event)) throw new Error(`Invalid timer event: ${timer.id}`)
      // Consume XState's schedule now, but keep the durable deadline until
      // the resulting snapshot has been written successfully.
      this.timers = this.timers.filter((t) => t.id !== timer.id)
      handle.actor.system.scheduler.cancel(handle.actor, timer.id)
      handle.send(timer.event)
      await this.flush(handle)
    }
  }

  // A request owns the actor until its checkpoint is durable. Concurrent
  // cold starts and alarms must not boot or advance a second actor.
  private readonly enqueueRequest = createSerialQueue()

  private withActor<T>(run: (handle: MachineHandle) => Promise<T>): Promise<T> {
    return this.enqueueRequest(async () => run(await this.ensureStarted()))
  }

  alarm(): Promise<void> {
    return this.withActor((handle) => this.fireDueTimers(handle, true))
  }

  /** GET inspects the machine. POST sends an event after processing overdue delays. */
  async fetch(request: Request): Promise<Response> {
    if (request.method === 'GET') {
      return this.withActor(async (handle) => {
        await this.fireDueTimers(handle)
        return jsonResponse({
          machineId: handle.machineId,
          state: handle.getState(),
          snapshot: handle.getPersistedSnapshot(),
        })
      })
    }

    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405 })
    }

    let body: unknown
    try {
      body = await request.json()
    } catch {
      return jsonResponse({ error: 'invalid JSON body' }, 400)
    }

    if (!isEventLike(body)) {
      return jsonResponse({ error: 'event must be an object with a string `type`' }, 400)
    }

    return this.withActor(async (handle) => {
      await this.fireDueTimers(handle)
      if (handle.getSnapshot().status === 'active') {
        handle.send(body)
        await this.flush(handle)
      }
      return jsonResponse({ machineId: handle.machineId, state: handle.getState() })
    })
  }
}

// =============================================================================
// Internal helpers
// =============================================================================

/** Narrow an arbitrary parsed body to an xstate-sendable event. */
function isEventLike(value: unknown): value is { type: string } & Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { type?: unknown }).type === 'string'
  )
}

/** JSON `Response` with the right content-type. */
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}
