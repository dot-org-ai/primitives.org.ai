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
 *   - **Checkpoint** → `sm:<machineId>:snapshot` holds the snapshot and the
 *     pending timers.
 *   - **Event log** → one entry per event under `sm:<machineId>:event:<seq>`,
 *     so the log can outgrow the largest value that storage accepts. An event
 *     is written in one transaction with the checkpoint that it leads to: a
 *     failed transition cannot leave its event in the history.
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

import { putEntries } from 'digital-objects/scope'
import { runActor } from './runtime.js'
import type { MachineHandle, RunnableMachine } from './runtime.js'
import type {
  MachineEventLogEntry,
  PersistedMachineSnapshot,
  ScheduledTimer,
  StateMachineStorage,
} from './storage.js'

// =============================================================================
// Structural DO surfaces (no `cloudflare:workers` import at module load)
// =============================================================================

/** What the adapter uses inside {@link DurableObjectStorageLike.transaction}. */
export interface DurableObjectTransactionLike {
  get<T = unknown>(keys: string[]): Promise<Map<string, T>>
  put<T>(entries: Record<string, T>): Promise<void>
  delete(key: string): Promise<boolean>
}

/**
 * The subset of a Durable Object's `state.storage` the adapter uses. Declared
 * structurally so this module imports under plain Node; the real
 * `DurableObjectStorage` satisfies it, as does a Miniflare stub.
 */
export interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>
  get<T = unknown>(keys: string[]): Promise<Map<string, T>>
  /** Everything that `run` writes is stored, or nothing if it throws. */
  transaction<T>(run: (tx: DurableObjectTransactionLike) => Promise<T>): Promise<T>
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
const eventKey = (machineId: string, seq: number): string =>
  `sm:${machineId}:event:${String(seq).padStart(10, '0')}`
/** Kept outside the checkpoint: an older version, deployed again, replaces the whole checkpoint. */
const eventCountKey = (machineId: string): string => `sm:${machineId}:event-count`
/** Entries of older versions: the timers and the whole event log. */
const oldKeys = (machineId: string) => [`sm:${machineId}:timers`, `sm:${machineId}:events`] as const
/** One call reads or writes at most this many entries. */
const BATCH = 128

/**
 * The form of the stored state. The entries of this form have no mark. If a change means that this
 * version could no longer read them, raise it, and store it as `form` in the value under
 * `snapshotKey()`, whatever else changes: a version from before the change then refuses the state.
 */
const FORM = 1

interface MachineCheckpoint {
  snapshot: PersistedMachineSnapshot | undefined
  timers: ScheduledTimer[] | undefined
}

interface StoredCheckpoint extends MachineCheckpoint {
  /** The number of events in the log */
  count: number
  /** Events that an older version kept in one value. The next write moves them to the log. */
  unmoved: MachineEventLogEntry[] | undefined
}

type LoggedEvent = { type: string } & Record<string, unknown>

async function readCheckpoint(
  storage: Pick<DurableObjectTransactionLike, 'get'>,
  machineId: string
): Promise<StoredCheckpoint> {
  // One read, so that a concurrent write is seen as a whole or not at all.
  const [checkpointKey, countKey] = [snapshotKey(machineId), eventCountKey(machineId)]
  const [timersKey, eventsKey] = oldKeys(machineId)
  const entries = await storage.get([checkpointKey, countKey, timersKey, eventsKey])
  const stored = entries.get(checkpointKey) as
    | (MachineCheckpoint & { events?: MachineEventLogEntry[] })
    | PersistedMachineSnapshot
    | undefined
  const { form = FORM } = (stored ?? {}) as { form?: unknown }
  if (form !== FORM) {
    const name = `The state of machine ${machineId} has form ${String(form)}`
    throw new Error(
      `${name}, which this version does not know. Nothing was changed. Update ai-workflows.`
    )
  }
  // Older hosts stored events separately, and the earliest also split out timers.
  // The last ones before the log had its own entries kept all three in one value.
  const { snapshot, timers, events } =
    stored && !('status' in stored)
      ? stored
      : {
          snapshot: stored,
          timers: entries.get(timersKey) as ScheduledTimer[] | undefined,
          events: undefined,
        }
  const unmoved = events ?? (entries.get(eventsKey) as MachineEventLogEntry[] | undefined)
  return { snapshot, timers, unmoved, count: (entries.get(countKey) as number | undefined) ?? 0 }
}

/** Store the checkpoint with the event that led to it, and move a log of the old form. */
async function writeCheckpoint(
  storage: DurableObjectStorageLike,
  machineId: string,
  { snapshot, timers }: MachineCheckpoint,
  event?: LoggedEvent
): Promise<MachineEventLogEntry[]> {
  return storage.transaction(async (tx) => {
    // Read here, as another write can have moved the old log since the caller read the checkpoint
    const { unmoved, count } = await readCheckpoint(tx, machineId)
    const added = (unmoved ?? []).map((entry, i) => ({ ...entry, seq: count + i }))
    if (event) {
      const seq = count + added.length
      added.push({ seq, timestamp: Date.now(), type: event.type, event: { ...event } })
    }
    // The old log goes first: while it is stored, each write takes longer the larger it is
    if (unmoved) for (const key of oldKeys(machineId)) await tx.delete(key)
    const entries: [string, unknown][] = [[snapshotKey(machineId), { snapshot, timers }]]
    if (added.length) entries.push([eventCountKey(machineId), count + added.length])
    for (const entry of added) entries.push([eventKey(machineId, entry.seq), entry])
    await putEntries(tx, entries, storage)
    return added
  })
}

async function readEvents(
  storage: DurableObjectStorageLike,
  machineId: string
): Promise<MachineEventLogEntry[]> {
  const { unmoved = [], count } = await readCheckpoint(storage, machineId)
  const events: MachineEventLogEntry[] = []
  for (let start = 0; start < count; start += BATCH) {
    const keys = Array.from({ length: Math.min(BATCH, count - start) }, (_, i) =>
      eventKey(machineId, start + i)
    )
    const entries = await storage.get<MachineEventLogEntry>(keys)
    for (const key of keys) {
      const entry = entries.get(key)
      if (!entry) throw new Error(`The event log of machine ${machineId} lacks ${key}`)
      events.push(entry)
    }
  }
  for (const entry of unmoved) events.push({ ...entry, seq: events.length })
  return events
}

async function saveCheckpoint(
  storage: DurableObjectStorageLike,
  machineId: string,
  checkpoint: MachineCheckpoint,
  event?: LoggedEvent
) {
  await writeCheckpoint(storage, machineId, checkpoint, event)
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
  // Mutations each read, modify and replace the shared checkpoint.
  const mutate = createSerialQueue()

  return {
    kind: 'durable-object',

    setSnapshot(machineId, snapshot) {
      return mutate(async () => {
        const checkpoint = await readCheckpoint(storage, machineId)
        await writeCheckpoint(storage, machineId, { ...checkpoint, snapshot })
      })
    },

    async getSnapshot(machineId) {
      return (await readCheckpoint(storage, machineId)).snapshot
    },

    appendEvent(machineId, event) {
      return mutate(async () => {
        const checkpoint = await readCheckpoint(storage, machineId)
        const added = await writeCheckpoint(storage, machineId, checkpoint, event)
        return added[added.length - 1]!
      })
    },

    getEvents(machineId) {
      return readEvents(storage, machineId)
    },

    scheduleTimer(machineId, timer) {
      return mutate(async () => {
        const { timers = [], ...rest } = await readCheckpoint(storage, machineId)
        const idx = timers.findIndex((t) => t.id === timer.id)
        if (idx >= 0) timers[idx] = timer
        else timers.push(timer)
        await saveCheckpoint(storage, machineId, { ...rest, timers })
      })
    },

    cancelTimer(machineId, timerId) {
      return mutate(async () => {
        const { timers = [], ...rest } = await readCheckpoint(storage, machineId)
        const idx = timers.findIndex((t) => t.id === timerId)
        if (idx < 0) return false
        timers.splice(idx, 1)
        await saveCheckpoint(storage, machineId, { ...rest, timers })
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

  /**
   * Boot (or return the already-booted) actor. Resumes from the stored snapshot
   * if one exists. Idempotent — safe to call from `fetch()` and `alarm()`.
   */
  protected async ensureStarted(): Promise<MachineHandle> {
    if (this.handle) return this.handle
    const boot = (this.boot ??= this.describeMachine())
    const checkpoint = await readCheckpoint(this.state.storage, boot.machineId)
    const handle = await runActor(
      boot.machine,
      this.storage,
      { machineId: boot.machineId, resume: checkpoint.snapshot ?? false },
      {
        initial: checkpoint.timers,
        save: async (snapshot, timers, event) => {
          await saveCheckpoint(this.state.storage, boot.machineId, { snapshot, timers }, event)
          this.timers = timers
        },
      }
    )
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
