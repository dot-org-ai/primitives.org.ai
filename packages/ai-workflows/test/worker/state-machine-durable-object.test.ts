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
import type { ScheduledTimer } from '../../src/state-machine/storage.js'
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
    state.storage.get<{ snapshot: { value: string }; timers: ScheduledTimer[] }>(
      machineKey + 'snapshot'
    )
  )
}

async function arm(stub: DurableObjectStub) {
  // Miniflare schedules real alarms independently of the worker's mocked clock.
  // Keep them in the future until the test explicitly delivers the wakeup.
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000)
  await sendEvent(stub, { type: 'PING' })
  const { state } = await sendEvent(stub, { type: 'ARM' })
  expect(state).toBe('armed')
  const deadline = Date.now() + 50
  expect(await runInDurableObject(stub, (_, state) => state.storage.getAlarm())).toBe(deadline)
  return { clock, deadline }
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
    await runInDurableObject(stub, async (_, state) => {
      const log = await state.storage.get<Array<{ seq: number; type: string }>>(
        machineKey + 'events'
      )
      expect(log?.map((e) => e.type)).toEqual(['PING', 'ARM', 'CANCEL'])
      expect(log?.map((e) => e.seq)).toEqual([0, 1, 2])
    })
  })
})
