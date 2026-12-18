/**
 * Integration tests for the Postgres state-machine storage adapter.
 *
 * Runs entirely OFFLINE against a fake {@link makeFakeStateMachineExecutor}
 * `PgExecutor` that interprets the SQL the adapter emits (the repo's
 * established offline-pg pattern — no live database, no PGLite). Covers the
 * three behaviours the PRD's pg-adapter slice promises beyond the shared
 * storage contract:
 *
 *   1. **Snapshot persist + resume** — a partway run's snapshot is written to a
 *      `state_machine_instances` row; {@link runStoredMachine} reads it back and
 *      resumes the actor at exactly that state.
 *   2. **Event-log append + replay** — events sent during a run append to
 *      `state_machine_events`; {@link replayMachine} re-applies the log against a
 *      fresh actor and reproduces the same final state.
 *   3. **Timer fires an `after` transition** — a state with an `after` delay
 *      schedules a row in `state_machine_timers`; the
 *      {@link createPostgresStateMachineScheduler} resolves it as due at a given
 *      `now` (deterministic, no wall-clock waiting) and delivering its event
 *      drives the transition.
 *
 * @packageDocumentation
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMachine, setup } from 'xstate'
import { runMachine } from '../src/state-machine/runtime.js'
import {
  createPostgresStateMachineStorage,
  createPostgresStateMachineScheduler,
  bootstrapStateMachineSchema,
  runStoredMachine,
  replayMachine,
} from '../src/state-machine/postgres-adapter.js'
import { FakeStateMachineStore, makeFakeStateMachineExecutor } from './helpers/fake-pg-executor.js'

// =============================================================================
// Fixtures
// =============================================================================

/** A flat traffic-light machine — `TIMER` advances green → yellow → red → green. */
function trafficLight() {
  return createMachine({
    id: 'light',
    initial: 'green',
    states: {
      green: { on: { TIMER: 'yellow' } },
      yellow: { on: { TIMER: 'red' } },
      red: { on: { TIMER: 'green' } },
    },
  })
}

/**
 * A machine with an `after` delayed transition: `idle` auto-advances to
 * `escalated` after 1000ms. Drives the timer-firing path.
 */
function escalationMachine() {
  return createMachine({
    id: 'escalation',
    initial: 'idle',
    states: {
      idle: { after: { 1000: 'escalated' } },
      escalated: { type: 'final' },
    },
  })
}

let store: FakeStateMachineStore

beforeEach(() => {
  store = new FakeStateMachineStore()
})

function freshStorage() {
  return createPostgresStateMachineStorage({ executor: makeFakeStateMachineExecutor(store) })
}

// =============================================================================
// Tests
// =============================================================================

describe('PostgresStateMachineStorage - kind + bootstrap', () => {
  it('reports the postgres kind and exposes its executor + table names', () => {
    const storage = freshStorage()
    expect(storage.kind).toBe('postgres')
    expect(storage.tables.instances).toBe('state_machine_instances')
    expect(storage.tables.events).toBe('state_machine_events')
    expect(storage.tables.timers).toBe('state_machine_timers')
  })

  it('bootstrapStateMachineSchema runs idempotently against the executor', async () => {
    const executor = makeFakeStateMachineExecutor(store)
    await expect(bootstrapStateMachineSchema(executor)).resolves.toBeUndefined()
    // Idempotent — running twice is harmless (the real DDL uses IF NOT EXISTS).
    await expect(bootstrapStateMachineSchema(executor)).resolves.toBeUndefined()
  })
})

describe('PostgresStateMachineStorage - snapshot persist + resume from a row', () => {
  it('persists the snapshot row on transitions and resumes the actor at that state', async () => {
    const storage = freshStorage()
    const machineId = 'tl-1'

    // Run partway: green -> yellow -> red.
    const first = await runMachine(trafficLight(), storage, { machineId })
    first.send('TIMER')
    first.send('TIMER')
    expect(first.getState()).toBe('red')
    // Drain the serialised durable-write tail so the 'red' snapshot has landed
    // before we stop and resume from it.
    await first.whenWritesSettled()
    first.stop()

    // A snapshot row exists for this machine.
    expect(store.instances.has(machineId)).toBe(true)

    // Resume from the stored row — the actor restarts at exactly 'red'.
    const resumed = await runStoredMachine(trafficLight(), storage, { machineId })
    expect(resumed.getState()).toBe('red')

    // And it keeps advancing from there: red -> green.
    resumed.send('TIMER')
    expect(resumed.getState()).toBe('green')
    resumed.stop()
  })

  it('runStoredMachine starts fresh when no snapshot row exists yet', async () => {
    const storage = freshStorage()
    const handle = await runStoredMachine(trafficLight(), storage, { machineId: 'tl-new' })
    expect(handle.getState()).toBe('green')
    handle.stop()
  })
})

describe('PostgresStateMachineStorage - event-log append + replay reproduces state', () => {
  it('appends sent events to the log and replay reconstructs the final state', async () => {
    const storage = freshStorage()
    const machineId = 'tl-replay'

    const handle = await runMachine(trafficLight(), storage, { machineId })
    handle.send('TIMER') // green -> yellow
    handle.send('TIMER') // yellow -> red
    expect(handle.getState()).toBe('red')
    // Durable writes are serialised onto a per-machine tail (pg adapter); drain
    // it before reading storage directly.
    await handle.whenWritesSettled()
    handle.stop()

    // The log captured both events in arrival order with monotonic seq.
    const log = await storage.getEvents(machineId)
    expect(log.map((e) => e.type)).toEqual(['TIMER', 'TIMER'])
    expect(log.map((e) => e.seq)).toEqual([0, 1])

    // Replay against a fresh actor reproduces 'red' without touching the source.
    const replayed = await replayMachine(trafficLight(), storage, machineId)
    expect(replayed.getState()).toBe('red')
    replayed.stop()

    // Replay ran under a separate id — the source row is untouched.
    expect(store.instances.has(machineId)).toBe(true)
    expect(store.instances.has(`${machineId}:replay`)).toBe(false) // in-memory replay store by default
  })

  it('preserves full event payloads through the log for replay', async () => {
    const storage = freshStorage()
    const machineId = 'payload-fidelity'
    const handle = await runMachine(trafficLight(), storage, { machineId })
    handle.send({ type: 'TIMER', reason: 'sensor', meta: { lane: 3 } })
    await handle.whenWritesSettled()
    handle.stop()

    const log = await storage.getEvents(machineId)
    expect(log[0]?.event).toEqual({ type: 'TIMER', reason: 'sensor', meta: { lane: 3 } })
  })
})

describe('PostgresStateMachineScheduler - a due timer fires an `after` transition', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('arms named delays on entry, preserves deadlines on resume and resets only on reentry', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    const machineId = 'review'
    const machine = setup({ delays: { short: () => 50 } }).createMachine({
      id: 'review',
      initial: 'idle',
      states: {
        idle: { on: { GO: 'armed' } },
        armed: {
          after: { short: 'done' },
          on: { KEEP: 'armed', RESET: { target: 'armed', reenter: true }, CANCEL: 'idle' },
        },
        done: { type: 'final' },
      },
    })
    const storage = freshStorage()
    const first = await runStoredMachine(machine, storage, { machineId })
    expect(await storage.getTimers(machineId)).toEqual([])
    first.send('GO')
    await first.whenWritesSettled()
    const id = 'xstate.after.short.review.armed'
    expect(await storage.getTimers(machineId)).toEqual([{ id, fireAt: 1050, event: { type: id } }])
    first.stop()

    now.mockReturnValue(1030)
    const resumed = await runStoredMachine(machine, freshStorage(), { machineId })
    resumed.send('KEEP')
    await resumed.whenWritesSettled()
    expect(await storage.getTimers(machineId)).toMatchObject([{ fireAt: 1050 }])
    resumed.send('RESET')
    await resumed.whenWritesSettled()
    expect(await storage.getTimers(machineId)).toMatchObject([{ fireAt: 1080 }])
    resumed.send('CANCEL')
    await resumed.whenWritesSettled()
    expect(await storage.getTimers(machineId)).toEqual([])
    resumed.stop()
  })

  it('delivers a stored timer after reconstruction and removes it with the resulting snapshot', async () => {
    const machineId = 'esc-resume'
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    const first = await runStoredMachine(escalationMachine(), freshStorage(), { machineId })
    first.stop()

    now.mockReturnValue(1800)
    const storage = freshStorage()
    const resumed = await runStoredMachine(escalationMachine(), storage, { machineId })
    const scheduler = createPostgresStateMachineScheduler(storage)
    expect(await scheduler.pollDueTimers(1999)).toEqual([])
    const due = await scheduler.pollDueTimers(2000)
    const id = 'xstate.after.1000.escalation.idle'
    expect(due).toEqual([{ machineId, timer: { id, fireAt: 2000, event: { type: id } } }])
    expect(await scheduler.deliverDueTimer(resumed, due[0]!)).toBe(true)
    expect(await storage.getSnapshot(machineId)).toMatchObject({ value: 'escalated' })
    expect(await storage.getTimers(machineId)).toEqual([])
    expect(await storage.getEvents(machineId)).toMatchObject([{ type: id }])
    resumed.stop()
  })

  it('skips a polled delay that a preceding transition rearmed under the same id', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    const storage = freshStorage()
    const machineId = 'reenter'
    const machine = createMachine({
      id: 'review',
      initial: 'waiting',
      states: {
        waiting: { after: { 10: { target: 'waiting', reenter: true }, 20: 'expired' } },
        expired: { type: 'final' },
      },
    })
    const handle = await runStoredMachine(machine, storage, { machineId })
    const scheduler = createPostgresStateMachineScheduler(storage)
    now.mockReturnValue(1030)
    const due = await scheduler.pollDueTimers(Date.now())
    expect(due.map(({ timer }) => timer.fireAt)).toEqual([1010, 1020])
    expect(await scheduler.deliverDueTimer(handle, due[0]!)).toBe(true)
    expect(await scheduler.deliverDueTimer(handle, due[1]!)).toBe(false)
    expect(handle.getState()).toBe('waiting')
    expect(await storage.getTimers(machineId)).toMatchObject([{ fireAt: 1040 }, { fireAt: 1050 }])
    expect(await storage.getEvents(machineId)).toMatchObject([{ event: due[0]!.timer.event }])
    handle.stop()
  })

  it('delivers the current payload and leaves external timers under caller control', async () => {
    const storage = freshStorage()
    const machineId = 'external'
    const handle = await runStoredMachine(trafficLight(), storage, { machineId })
    const scheduler = createPostgresStateMachineScheduler(storage)
    const timer = { id: 'sensor', fireAt: 100, event: { type: 'TIMER' } }
    await storage.scheduleTimer(machineId, timer)
    const [due] = await scheduler.pollDueTimersFor(machineId, 100)
    const event = { type: 'TIMER', reason: 'sensor', meta: { lane: 3 } }
    await storage.scheduleTimer(machineId, { ...timer, event })

    expect(await scheduler.deliverDueTimer(handle, due!)).toBe(true)
    expect(handle.getState()).toBe('yellow')
    expect(await storage.getEvents(machineId)).toMatchObject([{ event }])
    expect(await storage.cancelTimer(machineId, timer.id)).toBe(true)
    expect(await scheduler.deliverDueTimer(handle, due!)).toBe(false)
    expect(handle.getState()).toBe('yellow')
    handle.stop()
  })

  it('keeps the deadline and log intact when a checkpoint fails, then records one retry', async () => {
    const executor = vi.fn(makeFakeStateMachineExecutor(store))
    const storage = createPostgresStateMachineStorage({ executor })
    const machineId = 'retry'
    const first = await runStoredMachine(escalationMachine(), storage, { machineId })
    const [timer] = await storage.getTimers(machineId)
    const event = timer!.event as { type: string }
    executor.mockRejectedValueOnce(new Error('checkpoint failed'))
    first.send(event)
    await expect(first.whenWritesSettled()).rejects.toThrow('checkpoint failed')
    expect(await storage.getTimers(machineId)).toEqual([timer])
    expect(await storage.getSnapshot(machineId)).toMatchObject({ value: 'idle' })
    expect(await storage.getEvents(machineId)).toEqual([])

    const resumed = await runStoredMachine(escalationMachine(), freshStorage(), { machineId })
    resumed.send(event)
    await resumed.whenWritesSettled()
    expect(await storage.getEvents(machineId)).toMatchObject([{ seq: 0, event }])
    expect(await storage.getTimers(machineId)).toEqual([])
    expect(await storage.getSnapshot(machineId)).toMatchObject({ value: 'escalated' })
    resumed.stop()
  })

  it('does not rearm a consumed targetless delay on resume', async () => {
    const storage = freshStorage()
    const machineId = 'once'
    const machine = createMachine({
      initial: 'waiting',
      states: { waiting: { after: { 10: { actions: () => undefined } } } },
    })
    const first = await runStoredMachine(machine, storage, { machineId })
    const [timer] = await storage.getTimers(machineId)
    first.send(timer!.event as { type: string })
    await first.whenWritesSettled()
    expect(await storage.getTimers(machineId)).toEqual([])
    first.stop()
    const resumed = await runStoredMachine(machine, freshStorage(), { machineId })
    expect(await storage.getTimers(machineId)).toEqual([])
    resumed.stop()
  })

  it('recovers a numeric delay from a legacy snapshot without timer rows', async () => {
    const storage = freshStorage()
    const machineId = 'legacy'
    const first = await runMachine(escalationMachine(), storage, { machineId })
    first.stop()
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    const resumed = await runStoredMachine(escalationMachine(), storage, { machineId })
    expect(await storage.getTimers(machineId)).toMatchObject([{ fireAt: 2000 }])
    resumed.stop()
  })

  it('leaves timer ownership to a supplied clock', async () => {
    const storage = freshStorage()
    const machineId = 'custom'
    const clock = { setTimeout: vi.fn(), clearTimeout: vi.fn() }
    const handle = await runStoredMachine(escalationMachine(), storage, { machineId, clock })
    expect(clock.setTimeout).toHaveBeenCalledWith(expect.any(Function), 1000)
    expect(await storage.getTimers(machineId)).toEqual([])
    clock.setTimeout.mock.calls[0]![0]()
    await handle.whenWritesSettled()
    expect(handle.getState()).toBe('escalated')
    handle.stop()
  })

  it('replays only recorded delays and waits for the replay checkpoint', async () => {
    vi.useFakeTimers()
    const storage = freshStorage()
    const machine = createMachine({
      initial: 'idle',
      states: { idle: { on: { GO: 'waiting' } }, waiting: { after: { 10: 'done' } }, done: {} },
    })
    await storage.appendEvent('source', { type: 'GO' })
    const replay = await replayMachine(machine, storage, 'source', { replayStorage: storage })
    expect(await storage.getSnapshot('source:replay')).toMatchObject({ value: 'waiting' })
    await vi.advanceTimersByTimeAsync(100)
    expect(replay.getState()).toBe('waiting')
    replay.stop()
  })

  it('pollDueTimers spans machines; pollDueTimersFor scopes to one', async () => {
    const storage = freshStorage()
    const scheduler = createPostgresStateMachineScheduler(storage)

    await storage.scheduleTimer('m1', { id: 'a', fireAt: 100, event: { type: 'A' } })
    await storage.scheduleTimer('m2', { id: 'b', fireAt: 200, event: { type: 'B' } })
    await storage.scheduleTimer('m1', { id: 'c', fireAt: 300, event: { type: 'C' } })

    // Cross-machine poll at now=200 returns the two due timers in fire_at order.
    const dueAll = await scheduler.pollDueTimers(200)
    expect(dueAll.map((d) => `${d.machineId}:${d.timer.id}`)).toEqual(['m1:a', 'm2:b'])

    // Scoped poll only returns m1's due timer.
    const dueM1 = await scheduler.pollDueTimersFor('m1', 200)
    expect(dueM1.map((d) => d.timer.id)).toEqual(['a'])

    // pollDueTimers is read-only — the timers remain until explicitly cancelled.
    expect(await storage.getTimers('m1')).toHaveLength(2)
  })
})
