/**
 * PostgresAdapter — a {@link StateMachineStorage} backed by three Postgres
 * tables, plus a {@link PostgresStateMachineScheduler} that fires due `after X`
 * timers deterministically (no wall-clock waiting), and a small
 * {@link replayMachine} helper that re-applies a machine's event log against a
 * fresh actor.
 *
 * This is the analytical/replayable durability backend from ADR-0011, for
 * workflows whose history needs to be queryable / replayable / joinable with
 * analytical workloads. It maps the port's three concerns onto pg tables:
 *
 *   - **Snapshot** → one row in `state_machine_instances` (JSONB `snapshot`
 *     column, keyed by `machine_id`), replaced on every transition.
 *   - **Event log** → an append-only `state_machine_events` table with a
 *     monotonic 0-based `seq` per machine (arrival order), matching the
 *     in-memory adapter's observable behaviour the contract asserts.
 *   - **Timers** → rows in `state_machine_timers` (`schedule`/replace via
 *     `ON CONFLICT`, `cancel` via `DELETE`, `list` via `SELECT`). A scheduler
 *     reads due rows (`fire_at <= now`) and hands them back so the host can
 *     deliver the delay event into the actor.
 *
 * ## No `ai-database` import — dependency-injected executor (layering)
 *
 * Per `CLAUDE.md`'s layer rules, `ai-workflows` is Layer 0 and `ai-database` is
 * Layer 3 — a Layer-0 module must not import a Layer-3 package, or it would
 * invert (and risk cycling) the layering. So this adapter does **not** import
 * `ai-database`. Instead it accepts an injected {@link PgExecutor} — the exact
 * `(sql, params) => rows` driver-agnostic shape `ai-database`'s `pg-adapter`
 * exposes — re-declared structurally here. Callers wire it from whichever
 * `ai-database` executor factory (`createNeonHttpExecutor`,
 * `createPgClientExecutor`) they already use; `ai-workflows` stays free of any
 * `ai-database` dependency. Dependency injection over a static dep keeps the
 * package boundary clean and the seam testable with a fake executor offline.
 *
 * ## Schema
 *
 * ```sql
 * CREATE TABLE IF NOT EXISTS state_machine_instances (
 *   machine_id text PRIMARY KEY,
 *   snapshot   jsonb NOT NULL,
 *   updated_at timestamptz NOT NULL DEFAULT now()
 * );
 *
 * CREATE TABLE IF NOT EXISTS state_machine_events (
 *   machine_id text NOT NULL,
 *   seq        bigint NOT NULL,
 *   type       text NOT NULL,
 *   event      jsonb NOT NULL,
 *   created_at timestamptz NOT NULL DEFAULT now(),
 *   ts_ms      bigint NOT NULL,
 *   PRIMARY KEY (machine_id, seq)
 * );
 *
 * CREATE TABLE IF NOT EXISTS state_machine_timers (
 *   machine_id text NOT NULL,
 *   id         text NOT NULL,
 *   fire_at    bigint NOT NULL,
 *   event      jsonb NOT NULL,
 *   PRIMARY KEY (machine_id, id)
 * );
 * CREATE INDEX IF NOT EXISTS state_machine_timers_fire_at_idx
 *   ON state_machine_timers (fire_at);
 * ```
 *
 * {@link bootstrapStateMachineSchema} ships this DDL so a caller can stand up
 * the tables in one call.
 *
 * @packageDocumentation
 */

import { noopClock, runActor, runMachine } from './runtime.js'
import { createInMemoryStateMachineStorage } from './storage.js'
import type { ActorClock, MachineHandle, RunnableMachine } from './runtime.js'
import type {
  MachineEventLogEntry,
  PersistedMachineSnapshot,
  ScheduledTimer,
  StateMachineStorage,
} from './storage.js'

// =============================================================================
// Driver-agnostic executor (injected — no ai-database import)
// =============================================================================

/**
 * Driver-agnostic Postgres executor. The exact shape `ai-database`'s
 * `pg-adapter` exposes (`createNeonHttpExecutor` / `createPgClientExecutor`
 * both produce it), re-declared structurally here so this module never imports
 * `ai-database` — keeping `ai-workflows` (Layer 0) free of a Layer-3
 * dependency. Callers inject one built from their own `ai-database` driver.
 *
 * @param sql - Parameterised SQL with `$1`, `$2`, … placeholders.
 * @param params - Positional parameter values (may be omitted).
 * @returns Result rows as plain objects keyed by column name.
 */
export type PgExecutor = (
  sql: string,
  params?: ReadonlyArray<unknown>
) => Promise<Array<Record<string, unknown>>>

// =============================================================================
// Table-name layout
// =============================================================================

/**
 * The three table names the adapter reads/writes. Override to namespace them
 * (e.g. a per-tenant schema prefix); defaults match the ADR-0011 / PRD names.
 */
export interface PostgresStateMachineTables {
  /** Snapshot table — one row per machine, JSONB snapshot column. */
  instances: string
  /** Append-only event-log table — monotonic `seq` per machine. */
  events: string
  /** Timers table — pending `after X` transitions. */
  timers: string
}

const DEFAULT_TABLES: PostgresStateMachineTables = {
  instances: 'state_machine_instances',
  events: 'state_machine_events',
  timers: 'state_machine_timers',
}

// =============================================================================
// Configuration
// =============================================================================

/**
 * Options for {@link createPostgresStateMachineStorage}.
 */
export interface PostgresStateMachineStorageOptions {
  /**
   * Injected Postgres executor — typically built from `ai-database`'s
   * `createNeonHttpExecutor(neon(url))` or `createPgClientExecutor(sql)`. The
   * adapter is driver-agnostic; it only ever calls this function.
   */
  executor: PgExecutor
  /**
   * Override the table names. Partial overrides merge over
   * {@link DEFAULT_TABLES}.
   */
  tables?: Partial<PostgresStateMachineTables>
}

// =============================================================================
// Internal helpers
// =============================================================================

/**
 * Coerce a jsonb column value into a plain object. Drivers vary — neon returns
 * parsed objects; postgres.js may hand back a string depending on type
 * configuration. Mirrors `ai-database`'s `asJsonb`.
 */
function asObject<T extends Record<string, unknown>>(value: unknown): T {
  if (!value) return {} as T
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T
    } catch {
      return {} as T
    }
  }
  if (typeof value === 'object') return value as T
  return {} as T
}

/** Coerce a bigint/numeric/string column into a JS number. */
function asNumber(value: unknown): number {
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'string') {
    const n = Number(value)
    return Number.isNaN(n) ? 0 : n
  }
  return 0
}

// The marker distinguishes a consumed delay from a legacy snapshot whose
// numeric deadlines still need to be reconstructed. Keep the actor API clean.
async function readSnapshot(
  executor: PgExecutor,
  tables: PostgresStateMachineTables,
  machineId: string
) {
  const rows = await executor(
    `SELECT snapshot FROM ${tables.instances} WHERE machine_id = $1 LIMIT 1`,
    [machineId]
  )
  if (!rows[0]) return undefined
  const { __aiWorkflowsTimers, ...snapshot } = asObject(rows[0]['snapshot'])
  return {
    snapshot: snapshot as PersistedMachineSnapshot,
    timersManaged: __aiWorkflowsTimers === true,
  }
}

function writeSnapshotSql(table: string, snapshot: '$2' | '$5') {
  return `INSERT INTO ${table} (machine_id, snapshot, updated_at)
          VALUES ($1, ${snapshot}::jsonb, now())
          ON CONFLICT (machine_id)
          DO UPDATE SET snapshot = EXCLUDED.snapshot, updated_at = now()`
}

// The owning actor is the single writer. A boot checkpoint has no event.
function appendEventSql(table: string) {
  return `INSERT INTO ${table} (machine_id, seq, type, event, ts_ms)
          SELECT $1, COALESCE(MAX(seq) + 1, 0), $2, $3::jsonb, $4
          FROM ${table} WHERE machine_id = $1
          HAVING $3::jsonb IS NOT NULL
          RETURNING seq, ts_ms`
}

// =============================================================================
// The storage adapter
// =============================================================================

/**
 * A Postgres-backed {@link StateMachineStorage}. See
 * {@link createPostgresStateMachineStorage}. Carries the live executor and
 * resolved table names so the scheduler and replay helpers can be built from
 * the same instance.
 */
export interface PostgresStateMachineStorage extends StateMachineStorage {
  readonly kind: 'postgres'
  /** The injected executor (escape hatch for the scheduler / bootstrap). */
  readonly executor: PgExecutor
  /** The resolved table names this adapter reads/writes. */
  readonly tables: PostgresStateMachineTables
}

/**
 * Build a {@link StateMachineStorage} backed by three Postgres tables, via an
 * injected {@link PgExecutor}. Pure storage I/O — snapshot row, append-only
 * event log, timers table — with no actor or scheduler logic (that lives in
 * {@link createPostgresStateMachineScheduler}).
 *
 * @example
 * ```ts
 * import { neon } from '@neondatabase/serverless'
 * import { createNeonHttpExecutor } from 'ai-database'
 * import { createPostgresStateMachineStorage } from 'ai-workflows'
 *
 * const executor = createNeonHttpExecutor(neon(env.DATABASE_URL))
 * const storage = createPostgresStateMachineStorage({ executor })
 * await storage.setSnapshot('m-1', actor.getPersistedSnapshot())
 * ```
 */
export function createPostgresStateMachineStorage(
  options: PostgresStateMachineStorageOptions
): PostgresStateMachineStorage {
  const executor = options.executor
  const tables: PostgresStateMachineTables = { ...DEFAULT_TABLES, ...options.tables }

  return {
    kind: 'postgres',
    executor,
    tables,

    async setSnapshot(machineId, snapshot) {
      await executor(writeSnapshotSql(tables.instances, '$2'), [
        machineId,
        JSON.stringify(snapshot),
      ])
    },

    async getSnapshot(machineId) {
      return (await readSnapshot(executor, tables, machineId))?.snapshot
    },

    async appendEvent(machineId, event) {
      const timestamp = Date.now()
      // Assign seq atomically as COALESCE(max(seq)+1, 0) for this machine. A
      // single round-trip INSERT…SELECT keeps the seq monotonic and 0-based.
      // This assumes a single writer per machineId (the owning DO/actor) — the
      // real deployment shape. The (machine_id, seq) PK still rejects a
      // concurrent duplicate (no gap), but the conflict is surfaced to the
      // caller, not retried here; a multi-writer setup would need a bounded
      // retry around this call.
      const rows = await executor(appendEventSql(tables.events), [
        machineId,
        event.type,
        JSON.stringify({ ...event }),
        timestamp,
      ])
      const seq = rows.length > 0 ? asNumber(rows[0]!['seq']) : 0
      const tsMs = rows.length > 0 ? asNumber(rows[0]!['ts_ms']) : timestamp
      return {
        seq,
        timestamp: tsMs,
        type: event.type,
        event: { ...event },
      }
    },

    async getEvents(machineId) {
      const rows = await executor(
        `SELECT seq, type, event, ts_ms FROM ${tables.events}
         WHERE machine_id = $1
         ORDER BY seq ASC`,
        [machineId]
      )
      return rows.map((row): MachineEventLogEntry => {
        const event = asObject<Record<string, unknown>>(row['event'])
        return {
          seq: asNumber(row['seq']),
          timestamp: asNumber(row['ts_ms']),
          type: String(row['type']),
          event,
        }
      })
    },

    async scheduleTimer(machineId, timer) {
      // Re-scheduling an existing id replaces it (ON CONFLICT DO UPDATE). Use
      // the column form (not a named constraint) so a caller-overridden table
      // name can't collide on a hardcoded constraint name — matching the
      // instances upsert's `ON CONFLICT (machine_id)`.
      await executor(
        `INSERT INTO ${tables.timers} (machine_id, id, fire_at, event)
         VALUES ($1, $2, $3, $4::jsonb)
         ON CONFLICT (machine_id, id)
         DO UPDATE SET fire_at = EXCLUDED.fire_at, event = EXCLUDED.event`,
        [machineId, timer.id, timer.fireAt, JSON.stringify(timer.event)]
      )
    },

    async cancelTimer(machineId, timerId) {
      // Read existence first to return a stable boolean — neon / postgres.js
      // do not consistently surface rowCount through the executor shape.
      const existing = await executor(
        `SELECT 1 FROM ${tables.timers} WHERE machine_id = $1 AND id = $2 LIMIT 1`,
        [machineId, timerId]
      )
      if (existing.length === 0) return false
      await executor(`DELETE FROM ${tables.timers} WHERE machine_id = $1 AND id = $2`, [
        machineId,
        timerId,
      ])
      return true
    },

    async getTimers(machineId) {
      const rows = await executor(
        `SELECT id, fire_at, event FROM ${tables.timers}
         WHERE machine_id = $1
         ORDER BY fire_at ASC, id ASC`,
        [machineId]
      )
      return rows.map((row): ScheduledTimer => {
        const event = asObject<Record<string, unknown>>(row['event'])
        return {
          id: String(row['id']),
          fireAt: asNumber(row['fire_at']),
          event,
        }
      })
    },
  }
}

// =============================================================================
// Schema bootstrap
// =============================================================================

/**
 * Run the canonical DDL for the three state-machine tables against an executor.
 * Idempotent — uses `IF NOT EXISTS` throughout. A convenience for tests and
 * one-shot setup; production deployments typically run migrations via a
 * dedicated tool.
 *
 * @param executor - the same {@link PgExecutor} the storage adapter uses.
 * @param tables - optional table-name overrides (must match the adapter's).
 */
export async function bootstrapStateMachineSchema(
  executor: PgExecutor,
  tables?: Partial<PostgresStateMachineTables>
): Promise<void> {
  const t: PostgresStateMachineTables = { ...DEFAULT_TABLES, ...tables }

  await executor(
    `CREATE TABLE IF NOT EXISTS ${t.instances} (
      machine_id text PRIMARY KEY,
      snapshot   jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )`
  )

  await executor(
    `CREATE TABLE IF NOT EXISTS ${t.events} (
      machine_id text NOT NULL,
      seq        bigint NOT NULL,
      type       text NOT NULL,
      event      jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      ts_ms      bigint NOT NULL,
      PRIMARY KEY (machine_id, seq)
    )`
  )

  await executor(
    `CREATE TABLE IF NOT EXISTS ${t.timers} (
      machine_id text NOT NULL,
      id         text NOT NULL,
      fire_at    bigint NOT NULL,
      event      jsonb NOT NULL,
      PRIMARY KEY (machine_id, id)
    )`
  )
  await executor(
    `CREATE INDEX IF NOT EXISTS state_machine_timers_fire_at_idx ON ${t.timers} (fire_at)`
  )
}

// =============================================================================
// Scheduler — fires due timers deterministically (no wall-clock waiting)
// =============================================================================

/**
 * A timer that was due when polled. Use
 * {@link PostgresStateMachineScheduler.deliverDueTimer} to check it again
 * before delivery, since an earlier transition can cancel or reset it.
 */
export interface DueTimer {
  /** The machine instance this timer fires for. */
  readonly machineId: string
  /** The scheduled timer (its `event` is the delay event to deliver). */
  readonly timer: ScheduledTimer
}

/**
 * The pg scheduler — the analogue of the DO `alarm()` handler. Where the DO
 * arms a single alarm at the earliest `fireAt`, the pg backend has no wakeup
 * primitive of its own; a caller (a cron worker, or a test) drives it by
 * calling {@link pollDueTimers} with a `now`. This keeps timer firing fully
 * deterministic in tests — there is no real clock waiting.
 */
export interface PostgresStateMachineScheduler {
  /**
   * Return every timer due at-or-before `now` (`fire_at <= now`), across all
   * machines, in ascending `fire_at` order. Read-only — does not remove the
   * timers. Pass each result to {@link deliverDueTimer} in order.
   */
  pollDueTimers(now: number): Promise<readonly DueTimer[]>

  /**
   * Convenience: poll due timers for a single machine only. Same semantics as
   * {@link pollDueTimers}, scoped to `machineId`.
   */
  pollDueTimersFor(machineId: string, now: number): Promise<readonly DueTimer[]>

  /**
   * Deliver a polled event to its owning actor and await the checkpoint.
   * Returns false if the actor is inactive or the timer was cancelled or reset.
   * Serialize deliveries with other sends to the same machine. The actor
   * consumes its own delays. Callers manage cancellation of external timers.
   */
  deliverDueTimer(handle: MachineHandle, due: DueTimer): Promise<boolean>
}

/**
 * Build a {@link PostgresStateMachineScheduler} over the same tables a
 * {@link PostgresStateMachineStorage} uses. Pass the storage instance (it
 * carries the executor + table names).
 *
 * @example
 * ```ts
 * const storage = createPostgresStateMachineStorage({ executor })
 * const scheduler = createPostgresStateMachineScheduler(storage)
 *
 * // In a cron worker (or deterministically in a test):
 * for (const due of await scheduler.pollDueTimers(Date.now())) {
 *   const handle = handleFor(due.machineId) // started with runStoredMachine
 *   await scheduler.deliverDueTimer(handle, due)
 * }
 * ```
 */
export function createPostgresStateMachineScheduler(
  storage: PostgresStateMachineStorage
): PostgresStateMachineScheduler {
  const { executor, tables } = storage

  function toDue(row: Record<string, unknown>): DueTimer {
    return {
      machineId: String(row['machine_id']),
      timer: {
        id: String(row['id']),
        fireAt: asNumber(row['fire_at']),
        event: asObject<Record<string, unknown>>(row['event']),
      },
    }
  }

  return {
    async pollDueTimers(now) {
      const rows = await executor(
        `SELECT machine_id, id, fire_at, event FROM ${tables.timers}
         WHERE fire_at <= $1
         ORDER BY fire_at ASC, machine_id ASC, id ASC`,
        [now]
      )
      return rows.map(toDue)
    },

    async pollDueTimersFor(machineId, now) {
      const rows = await executor(
        `SELECT machine_id, id, fire_at, event FROM ${tables.timers}
         WHERE machine_id = $1 AND fire_at <= $2
         ORDER BY fire_at ASC, id ASC`,
        [machineId, now]
      )
      return rows.map(toDue)
    },

    async deliverDueTimer(handle, { machineId, timer }) {
      if (handle.machineId !== machineId) throw new Error(`Timer belongs to machine ${machineId}`)
      await handle.whenWritesSettled()
      if (handle.getSnapshot().status !== 'active') return false

      // Reentry can arm the same delay id with a new deadline after polling.
      const timers = await storage.getTimers(machineId)
      const current = timers.find((t) => t.id === timer.id && t.fireAt === timer.fireAt)
      if (!current) return false
      const type = current.event['type']
      if (typeof type !== 'string') throw new Error(`Invalid timer event: ${timer.id}`)
      handle.send({ ...current.event, type })
      await handle.whenWritesSettled()
      return true
    },
  }
}

// =============================================================================
// Run a stored machine + replay the event log
// =============================================================================

/**
 * Options for {@link runStoredMachine}.
 */
export interface RunStoredMachineOptions {
  /** The stable id under which the machine's snapshot/events/timers are keyed. */
  machineId: string
  /** Provide a custom clock to take ownership of delayed transitions. */
  clock?: ActorClock
}

/**
 * Resume the machine if a snapshot exists. By default every transition saves
 * the event, actor snapshot and resolved deadlines together. Use
 * {@link PostgresStateMachineScheduler.deliverDueTimer} for polled events.
 */
export async function runStoredMachine(
  machine: RunnableMachine,
  storage: PostgresStateMachineStorage,
  options: RunStoredMachineOptions
): Promise<MachineHandle> {
  const { machineId, clock } = options
  if (clock) return runMachine(machine, storage, { machineId, clock, resume: true })

  const { executor, tables } = storage
  const [stored, timers] = await Promise.all([
    readSnapshot(executor, tables, machineId),
    storage.getTimers(machineId),
  ])
  // A writable CTE keeps the three tables consistent on failure. Only
  // XState's generated delays are owned by the actor.
  const checkpointSql = `WITH logged AS (${appendEventSql(tables.events)}),
    pending AS (
      SELECT * FROM jsonb_to_recordset($6::jsonb) AS t(id text, "fireAt" bigint, event jsonb)
    ), cancelled AS (
      DELETE FROM ${tables.timers}
      WHERE machine_id = $1 AND id LIKE 'xstate.after.%' AND id NOT IN (SELECT id FROM pending)
    ), armed AS (
      INSERT INTO ${tables.timers} (machine_id, id, fire_at, event)
      SELECT $1, id, "fireAt", event FROM pending
      ON CONFLICT (machine_id, id)
      DO UPDATE SET fire_at = EXCLUDED.fire_at, event = EXCLUDED.event
    )
    ${writeSnapshotSql(tables.instances, '$5')}`

  return runActor(
    machine,
    storage,
    { machineId, resume: stored?.snapshot ?? false },
    {
      initial: stored && !stored.timersManaged && !timers.length ? undefined : timers,
      async save(snapshot, pending, event) {
        await executor(checkpointSql, [
          machineId,
          event?.type ?? null,
          event ? JSON.stringify(event) : null,
          Date.now(),
          JSON.stringify({ ...snapshot, __aiWorkflowsTimers: true }),
          JSON.stringify(pending),
        ])
      },
    }
  )
}

/**
 * Replay a machine's persisted event log against a **fresh** actor to reproduce
 * a run. Reads `getEvents(machineId)` in arrival order and re-applies each event
 * with `actor.send`, returning a handle to the replayed actor. The replay runs
 * under a separate `machineId` (default: `"<machineId>:replay"`) so it does not
 * clobber the original's snapshot/log — root-causing should be side-effect-free
 * against the source instance.
 *
 * @param machine - the same statechart the original run used.
 * @param storage - the pg storage holding the source event log.
 * @param sourceMachineId - the instance whose log to replay.
 * @param replayStorage - where the replay actor persists (default: a fresh
 *   in-process {@link import('./storage.js').InMemoryStateMachineStorage}; pass
 *   one to inspect the replayed snapshots/log).
 * @param replayMachineId - the id the replay actor runs under.
 *
 * @example
 * ```ts
 * const replayed = await replayMachine(prReviewMachine, storage, 'pr-42')
 * replayed.getState() // the state the original reached, reconstructed from events
 * ```
 */
export async function replayMachine(
  machine: RunnableMachine,
  storage: PostgresStateMachineStorage,
  sourceMachineId: string,
  options: {
    replayStorage?: StateMachineStorage
    replayMachineId?: string
  } = {}
): Promise<MachineHandle> {
  const events = await storage.getEvents(sourceMachineId)
  const target = options.replayStorage ?? createInMemoryStateMachineStorage()
  const replayMachineId = options.replayMachineId ?? `${sourceMachineId}:replay`

  const handle = await runMachine(machine, target, {
    machineId: replayMachineId,
    clock: noopClock,
    // Do not double-log into the replay store; we are re-applying the source
    // log verbatim, not recording a new run.
    logEvents: false,
  })

  for (const entry of events) {
    handle.send(entry.event as { type: string } & Record<string, unknown>)
  }

  await handle.whenWritesSettled()
  return handle
}
