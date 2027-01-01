/**
 * Miniflare integration tests for the state-machine Durable Object adapter.
 *
 * Runs the {@link StateMachineDurableObject} host against a real DO backed by
 * Miniflare's `state.storage` and alarms. Only the clock is controlled. Tests the
 * paths the slice owns:
 *
 *   1. **fetch -> external event** — an event POSTed to the DO `fetch()` handler
 *      advances the actor and persists the new snapshot.
 *   2. **resume from snapshot** — after the DO runs partway, re-reading the
 *      stored snapshot rehydrates the actor to the same state value.
 *   3. **alarm -> timer transition** — an `after X` transition fires via the DO
 *      `alarm()` path (triggered in-test with `runDurableObjectAlarm`).
 *
 * The fixture worker (`fixtures/state-machine-worker.ts`) binds a small machine:
 *   idle --PING--> pinged --ARM--> armed --(after 50ms)--> firedByTimer
 *
 * @packageDocumentation
 */

import { afterEach, describe, it, expect, vi } from 'vitest'
import { env, runInDurableObject, runDurableObjectAlarm } from 'cloudflare:test'
import {
  createDurableObjectStateMachineStorage,
  type DurableObjectStorageLike,
} from '../../src/state-machine/durable-object-adapter.js'
import type { MachineEventLogEntry, ScheduledTimer } from '../../src/state-machine/storage.js'
import type { StateMachineTestDO } from './fixtures/state-machine-worker.js'

interface TestEnv {
  STATE_MACHINE_DO: DurableObjectNamespace
}

const testEnv = env as unknown as TestEnv

/** Resolve a fresh DO stub by a unique name so cases don't share storage. */
function stubFor(name: string): DurableObjectStub {
  const ns = testEnv.STATE_MACHINE_DO
  return ns.get(ns.idFromName(name))
}

/** POST an event into the DO and parse the `{ state }` response. */
async function sendEvent(
  stub: DurableObjectStub,
  event: Record<string, unknown>
): Promise<{ state: unknown }> {
  const res = await stub.fetch('https://do/', {
    method: 'POST',
    body: JSON.stringify(event),
    headers: { 'content-type': 'application/json' },
  })
  expect(res.status).toBe(200)
  return res.json()
}

/** GET the DO's current state + snapshot. */
async function getState(stub: DurableObjectStub): Promise<{ state: unknown; snapshot: unknown }> {
  const res = await stub.fetch('https://do/', { method: 'GET' })
  expect(res.status).toBe(200)
  return res.json()
}

const machineKey = 'sm:sm-do-test-instance:'

function checkpoint(stub: DurableObjectStub) {
  return runInDurableObject(stub, (_, state) =>
    state.storage.get<{
      snapshot: { value: string }
      timers: ScheduledTimer[]
    }>(machineKey + 'snapshot')
  )
}

function eventLog(stub: DurableObjectStub) {
  return runInDurableObject(stub, (_, state) =>
    createDurableObjectStateMachineStorage(state.storage).getEvents('sm-do-test-instance')
  )
}

function loggedEvents(count: number, event: { type: string } & Record<string, unknown>) {
  return Array.from({ length: count }, (_, seq) => ({
    seq,
    timestamp: seq,
    type: event.type,
    // A copy each: storage would keep an object that all entries share only once.
    event: { ...event },
  }))
}

async function arm(stub: DurableObjectStub) {
  await sendEvent(stub, { type: 'PING' })
  return armPinged(stub)
}

async function armPinged(stub: DurableObjectStub, payload: Record<string, unknown> = {}) {
  // Miniflare schedules real alarms independently of the worker's mocked clock.
  // Keep them in the future until the test explicitly delivers the wakeup.
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000)
  const { state } = await sendEvent(stub, { ...payload, type: 'ARM' })
  expect(state).toBe('armed')
  const deadline = Date.now() + 50
  expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).toBe(deadline)
  return { clock, deadline }
}

/** Every stored entry of the object, in key order. */
async function entries(stub: DurableObjectStub) {
  return [...(await runInDurableObject(stub, (_, state) => state.storage.list()))]
}

/** Replace the stored machine by the form that an older version of the package wrote. */
async function storeOldForm(stub: DurableObjectStub, form: string, events: MachineEventLogEntry[]) {
  await runInDurableObject(stub, async (_, state) => {
    const stored = await state.storage.get<{ snapshot: unknown; timers: ScheduledTimer[] }>(
      machineKey + 'snapshot'
    )
    const { snapshot, timers } = stored!
    await state.storage.delete([...(await state.storage.list()).keys()])
    if (form === 'one value') {
      await state.storage.put(machineKey + 'snapshot', { snapshot, timers, events })
      return
    }
    await state.storage.put(machineKey + 'events', events)
    if (form === 'a separate log') {
      await state.storage.put(machineKey + 'snapshot', { snapshot, timers })
    } else {
      await state.storage.put(machineKey + 'snapshot', snapshot)
      await state.storage.put(machineKey + 'timers', timers)
    }
  })
}

async function hibernate(stub: DurableObjectStub) {
  await runInDurableObject(stub, (instance) => {
    const host = instance as StateMachineTestDO
    host.simulateHibernation()
  })
}

describe('StateMachineDurableObject (Miniflare)', () => {
  afterEach(() => vi.restoreAllMocks())

  it('starts at the initial state on first fetch', async () => {
    const stub = stubFor('initial')
    const { state } = await getState(stub)
    expect(state).toBe('idle')
  })

  it('advances the machine on an external event delivered via fetch()', async () => {
    const stub = stubFor('external-event')

    const after = await sendEvent(stub, { type: 'PING' })
    expect(after.state).toBe('pinged')

    // The new state is durably visible on a subsequent read.
    const { state } = await getState(stub)
    expect(state).toBe('pinged')
  })

  it('rejects a non-event body with 400', async () => {
    const stub = stubFor('bad-body')
    const res = await stub.fetch('https://do/', {
      method: 'POST',
      body: JSON.stringify({ no: 'type' }),
      headers: { 'content-type': 'application/json' },
    })
    expect(res.status).toBe(400)
  })

  it('resumes from the stored snapshot and preserves the original deadline', async () => {
    const stub = stubFor('resume')
    const { clock, deadline } = await arm(stub)
    expect((await checkpoint(stub))?.snapshot.value).toBe('armed')
    await hibernate(stub)
    clock.mockReturnValue(deadline - 1)
    expect((await getState(stub)).state).toBe('armed')
    expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).toBe(deadline)
    expect((await sendEvent(stub, { type: 'CANCEL' })).state).toBe('idle')
    expect(await runDurableObjectAlarm(stub)).toBe(false)
  })

  it.each(['active', 'resumed'])('only fires the alarm once due on a %s actor', async (mode) => {
    const stub = stubFor('timer-' + mode)
    const { clock, deadline } = await arm(stub)
    const eventType = 'xstate.after.50.sm-do-test.armed'
    expect(await checkpoint(stub)).toMatchObject({
      snapshot: { value: 'armed' },
      timers: [{ id: eventType, fireAt: deadline, event: { type: eventType } }],
    })

    // A stale wakeup must leave the future timer armed at its original deadline.
    clock.mockReturnValue(deadline - 1)
    expect(await runDurableObjectAlarm(stub)).toBe(true)
    expect((await getState(stub)).state).toBe('armed')
    expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).toBe(deadline)

    if (mode === 'resumed') await hibernate(stub)
    clock.mockReturnValue(deadline)
    expect(await runDurableObjectAlarm(stub)).toBe(true)

    // Verify persisted state before a GET can process an overdue timer.
    expect(await checkpoint(stub)).toMatchObject({
      snapshot: { value: 'firedByTimer' },
      timers: [],
    })
    expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).toBeNull()
    expect((await getState(stub)).state).toBe('firedByTimer')
  })

  it.each(['read', 'cancel'])(
    'processes an overdue timer before %s after resume',
    async (action) => {
      const stub = stubFor('timer-late-' + action)
      const { clock, deadline } = await arm(stub)
      await hibernate(stub)
      clock.mockReturnValue(deadline + 1)
      const result =
        action === 'read' ? await getState(stub) : await sendEvent(stub, { type: 'CANCEL' })
      expect(result.state).toBe('firedByTimer')
      expect(await runDurableObjectAlarm(stub)).toBe(false)
      expect((await getState(stub)).state).toBe('firedByTimer')
    }
  )

  it('logs external events to the durable event log', async () => {
    const stub = stubFor('event-log')
    await arm(stub)
    await sendEvent(stub, { type: 'CANCEL' })
    const log = await eventLog(stub)
    expect(log?.map((e) => e.type)).toEqual(['PING', 'ARM', 'CANCEL'])
    expect(log?.map((e) => e.seq)).toEqual([0, 1, 2])
  })

  it('takes events and timers after its log has filled the largest value', async () => {
    const stub = stubFor('full-log')
    await sendEvent(stub, { type: 'PING' })
    const stored = await checkpoint(stub)
    const event = { type: 'NOTE', text: 'x'.repeat(1000) }

    // Find the longest log that the engine still stores in one value.
    await storeOldForm(stub, 'one value', [])
    const full = await runInDurableObject(stub, async (_, state) => {
      const fits = async (count: number) => {
        const events = loggedEvents(count, event)
        try {
          await state.storage.put(machineKey + 'snapshot', { ...stored, events })
          return true
        } catch {
          return false
        }
      }
      let [most, tooMany] = [1, 10_000]
      while (tooMany - most > 1) {
        const count = Math.floor((most + tooMany) / 2)
        if (await fits(count)) most = count
        else tooMany = count
      }
      expect(await fits(most)).toBe(true)
      return most
    })
    expect(full).toBeLessThan(9_999)
    await hibernate(stub)

    // Larger than one more entry, so that it cannot fit into what is left.
    const { deadline } = await armPinged(stub, { text: 'x'.repeat(2000) })
    expect(await checkpoint(stub)).toMatchObject({ timers: [{ fireAt: deadline }] })
    const log = await eventLog(stub)
    expect(log).toHaveLength(full + 1)
    expect(log[full - 1]).toEqual({ seq: full - 1, timestamp: full - 1, type: 'NOTE', event })
    expect(log[full]).toMatchObject({ seq: full, type: 'ARM' })
  })

  it.each(['one value', 'a separate log', 'separate timers'])(
    'upgrades a waiting machine that kept %s',
    async (form) => {
      const stub = stubFor('upgrade-' + form)
      const { clock, deadline } = await arm(stub)
      const events = loggedEvents(300, { type: 'NOTE', text: 'before the upgrade' })
      await storeOldForm(stub, form, events)
      await hibernate(stub)

      clock.mockReturnValue(deadline - 1)
      expect((await getState(stub)).state).toBe('armed')
      expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).toBe(deadline)
      expect(await eventLog(stub)).toEqual(events)
      // Nothing of the old form may remain for a later start to read again.
      expect(await checkpoint(stub)).not.toHaveProperty('events')
      const old = await runInDurableObject(stub, (_, state) =>
        state.storage.get([machineKey + 'events', machineKey + 'timers'])
      )
      expect(old.size).toBe(0)

      await hibernate(stub)
      clock.mockReturnValue(deadline)
      expect(await runDurableObjectAlarm(stub)).toBe(true)
      expect((await getState(stub)).state).toBe('firedByTimer')
      const log = await eventLog(stub)
      expect(log.slice(0, 300)).toEqual(events)
      expect(log.slice(300)).toMatchObject([{ seq: 300, type: 'xstate.after.50.sm-do-test.armed' }])
    }
  )

  it('moves a log of many small events well within the CPU limit of an object', async () => {
    const stub = stubFor('many-events')
    await arm(stub)
    // Without SQLite, one value holds fewer of them
    const events = await runInDurableObject(stub, async (_, state) => {
      for (const count of [30_000, 1_500]) {
        const log = loggedEvents(count, { type: 'N' })
        const stored = await state.storage.get<object>(machineKey + 'snapshot')
        const large = { ...stored, events: log }
        await state.storage.delete([...(await state.storage.list()).keys()])
        const fits = await state.storage.put(machineKey + 'snapshot', large).then(
          () => true,
          () => false
        )
        if (fits) return log
        await state.storage.put(machineKey + 'snapshot', stored)
      }
      throw new Error('No log fits')
    })
    await hibernate(stub)

    // It took this long, and more, while the old log stayed until the last write
    const start = performance.now()
    expect((await getState(stub)).state).toBe('armed')
    expect(performance.now() - start).toBeLessThan(10_000)
    expect(await eventLog(stub)).toEqual(events)
  })

  it('moves a log once when its storage is used while the machine starts', async () => {
    const stub = stubFor('moved-meanwhile')
    await arm(stub)
    const events = loggedEvents(3, { type: 'NOTE' })
    await storeOldForm(stub, 'one value', events)
    await hibernate(stub)
    await runInDurableObject(stub, async (instance, state) => {
      const storage = createDurableObjectStateMachineStorage(state.storage)
      await Promise.all([
        (instance as StateMachineTestDO).fetch(new Request('https://do/')),
        storage.appendEvent('sm-do-test-instance', { type: 'MEANWHILE' }),
      ])
    })
    const log = await eventLog(stub)
    expect(log.map(({ type }) => type)).toEqual(['NOTE', 'NOTE', 'NOTE', 'MEANWHILE'])
  })

  it('keeps the old form when the upgrade fails halfway', async () => {
    const stub = stubFor('upgrade-fails')
    const { deadline } = await arm(stub)
    const events = loggedEvents(300, { type: 'NOTE' })
    await storeOldForm(stub, 'one value', events)
    const before = await entries(stub)

    await runInDurableObject(stub, async (_, state) => {
      let writes = 0
      const failing: DurableObjectStorageLike = Object.assign(Object.create(null), {
        get: state.storage.get.bind(state.storage),
        transaction: (run: (tx: DurableObjectTransaction) => Promise<unknown>) =>
          state.storage.transaction((tx) =>
            run(
              new Proxy(tx, {
                get(target, name: keyof DurableObjectTransaction) {
                  if (name === 'put' && ++writes === 3) throw new Error('write failed')
                  return (target[name] as () => unknown).bind(target)
                },
              })
            )
          ),
      })
      const storage = createDurableObjectStateMachineStorage(failing)
      await expect(storage.appendEvent('sm-do-test-instance', { type: 'LATE' })).rejects.toThrow(
        'write failed'
      )
    })

    expect(await entries(stub)).toEqual(before)
    expect((await checkpoint(stub))?.timers).toMatchObject([{ fireAt: deadline }])
  })

  it('adds the events that an older version logged after a rollback', async () => {
    const stub = stubFor('rollback')
    const { clock, deadline } = await arm(stub)
    // The older version finds no events in the checkpoint and starts a new log there.
    const during = loggedEvents(2, { type: 'DURING' })
    await runInDurableObject(stub, async (_, state) => {
      const stored = await state.storage.get<object>(machineKey + 'snapshot')
      await state.storage.put(machineKey + 'snapshot', { ...stored, events: during })
    })
    await hibernate(stub)

    clock.mockReturnValue(deadline - 1)
    expect((await sendEvent(stub, { type: 'CANCEL' })).state).toBe('idle')
    const log = await eventLog(stub)
    expect(log.map((e) => e.type)).toEqual(['PING', 'ARM', 'DURING', 'DURING', 'CANCEL'])
    expect(log.map((e) => e.seq)).toEqual([0, 1, 2, 3, 4])
  })

  it('names an event that is too large, and goes on without it', async () => {
    const stub = stubFor('large-event')
    await sendEvent(stub, { type: 'PING' })
    await runInDurableObject(stub, async (instance) => {
      const body = JSON.stringify({ type: 'ARM', text: 'x'.repeat(9_000_000) })
      const send = (instance as StateMachineTestDO).fetch(
        new Request('https://do/', { method: 'POST', body })
      )
      await expect(send).rejects.toThrow(
        `The stored entry "${machineKey}event:0000000001" would be too large`
      )
    })
    expect((await getState(stub)).state).toBe('pinged')
    expect((await sendEvent(stub, { type: 'ARM' })).state).toBe('armed')
    expect((await eventLog(stub)).map(({ type }) => type)).toEqual(['PING', 'ARM'])
  })
})
