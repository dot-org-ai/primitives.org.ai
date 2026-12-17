/**
 * Drive the actor through real transitions. The shared storage contract
 * tests each adapter, so only in-memory-specific behavior is exercised here.
 * @packageDocumentation
 */

import { describe, it, expect, vi } from 'vitest'
import type { MachineConfig } from 'xstate'
import { runMachine, createInMemoryStateMachineStorage, createStateMachine } from '../src/index.js'
import { createDurableObjectStateMachineStorage } from '../src/state-machine/durable-object-adapter.js'
import { createFakeDurableObjectStorage } from './helpers/fake-durable-object-storage.js'

// ============================================================================
// Test machines
// ============================================================================

/** A flat traffic-light machine: green -> yellow -> red -> green on TIMER. */
const trafficLight: MachineConfig<Record<string, never>, { type: 'TIMER' }> = {
  id: 'traffic-light',
  initial: 'green',
  states: {
    green: { on: { TIMER: 'yellow' } },
    yellow: { on: { TIMER: 'red' } },
    red: { on: { TIMER: 'green' } },
  },
}

/**
 * A parallel PR-review-ish machine with two orthogonal regions: a review
 * region (awaiting -> changesRequested -> approved) and a cancel-watch region
 * (watching -> cancelled). Proves the persisted snapshot captures the full
 * active-state configuration across regions.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prReview: MachineConfig<any, any> = {
  id: 'pr-review',
  type: 'parallel',
  states: {
    review: {
      initial: 'awaiting',
      states: {
        awaiting: {
          on: { REQUEST_CHANGES: 'changesRequested', APPROVE: 'approved' },
        },
        changesRequested: { on: { APPROVE: 'approved' } },
        approved: { type: 'final' },
      },
    },
    cancelWatch: {
      initial: 'watching',
      states: {
        watching: { on: { CANCEL: 'cancelled' } },
        cancelled: { type: 'final' },
      },
    },
  },
}

// ============================================================================
// 1. Driving a hand-written MachineConfig through transitions
// ============================================================================

describe('runMachine - driving transitions', () => {
  it('starts a flat machine at its initial state', async () => {
    const storage = createInMemoryStateMachineStorage()
    const handle = await runMachine(trafficLight, storage)

    expect(handle.getState()).toBe('green')
  })

  it('advances through transitions on sent events (string shorthand)', async () => {
    const storage = createInMemoryStateMachineStorage()
    const handle = await runMachine(trafficLight, storage)

    handle.send('TIMER')
    expect(handle.getState()).toBe('yellow')

    handle.send('TIMER')
    expect(handle.getState()).toBe('red')

    handle.send('TIMER')
    expect(handle.getState()).toBe('green')
  })

  it('accepts full event objects', async () => {
    const storage = createInMemoryStateMachineStorage()
    const handle = await runMachine(trafficLight, storage)

    handle.send({ type: 'TIMER' })
    expect(handle.getState()).toBe('yellow')
  })

  it('drives orthogonal regions of a parallel machine independently', async () => {
    const storage = createInMemoryStateMachineStorage()
    const handle = await runMachine(prReview, storage)

    expect(handle.getState()).toEqual({
      review: 'awaiting',
      cancelWatch: 'watching',
    })

    handle.send('REQUEST_CHANGES')
    expect(handle.getState()).toEqual({
      review: 'changesRequested',
      cancelWatch: 'watching',
    })

    handle.send('APPROVE')
    expect(handle.getState()).toEqual({
      review: 'approved',
      cancelWatch: 'watching',
    })

    // The cancel-watch region is untouched by review events and still live.
    handle.send('CANCEL')
    expect(handle.getState()).toEqual({
      review: 'approved',
      cancelWatch: 'cancelled',
    })
  })

  it('accepts an already-created machine, not just a config', async () => {
    const storage = createInMemoryStateMachineStorage()
    const machine = createStateMachine(trafficLight)
    const handle = await runMachine(machine, storage)

    handle.send('TIMER')
    expect(handle.getState()).toBe('yellow')
  })
})

// ============================================================================
// 2. Snapshot persist + restore round-trips
// ============================================================================

describe('runMachine - snapshot persist + restore', () => {
  it('persists a snapshot on every transition', async () => {
    const storage = createInMemoryStateMachineStorage()
    const handle = await runMachine(trafficLight, storage, { machineId: 'tl-1' })

    // Initial snapshot persisted on start.
    const initial = await storage.getSnapshot('tl-1')
    expect(initial).toBeDefined()
    expect((initial as { value: unknown }).value).toBe('green')

    handle.send('TIMER')
    const afterOne = await storage.getSnapshot('tl-1')
    expect((afterOne as { value: unknown }).value).toBe('yellow')
  })

  it('resumes a flat machine at the exact state it was left in', async () => {
    const storage = createInMemoryStateMachineStorage()

    // Run partway, then drop the handle.
    const first = await runMachine(trafficLight, storage, { machineId: 'tl-resume' })
    first.send('TIMER')
    first.send('TIMER')
    expect(first.getState()).toBe('red')
    first.stop()

    // Fresh actor resumed from the stored snapshot.
    const resumed = await runMachine(trafficLight, storage, {
      machineId: 'tl-resume',
      resume: true,
    })
    expect(resumed.getState()).toBe('red')

    // ...and it continues transitioning from there.
    resumed.send('TIMER')
    expect(resumed.getState()).toBe('green')
  })

  it('resumes a parallel machine with the full active-state config intact', async () => {
    const storage = createInMemoryStateMachineStorage()

    const first = await runMachine(prReview, storage, { machineId: 'pr-resume' })
    first.send('REQUEST_CHANGES')
    expect(first.getState()).toEqual({
      review: 'changesRequested',
      cancelWatch: 'watching',
    })
    first.stop()

    const resumed = await runMachine(prReview, storage, {
      machineId: 'pr-resume',
      resume: true,
    })
    // Both regions restored to their exact sub-states.
    expect(resumed.getState()).toEqual({
      review: 'changesRequested',
      cancelWatch: 'watching',
    })

    resumed.send('APPROVE')
    expect(resumed.getState()).toEqual({
      review: 'approved',
      cancelWatch: 'watching',
    })
  })

  it('resumes from an explicitly-supplied snapshot without a storage read', async () => {
    const storage = createInMemoryStateMachineStorage()
    const first = await runMachine(trafficLight, storage, { machineId: 'tl-explicit' })
    first.send('TIMER')
    const snapshot = first.getPersistedSnapshot()
    first.stop()

    const resumed = await runMachine(trafficLight, storage, {
      machineId: 'tl-other-id',
      resume: snapshot,
    })
    expect(resumed.getState()).toBe('yellow')
  })
})

// ============================================================================
// 3. Storage port behaviour (in-memory adapter)
// ============================================================================

describe('InMemoryStateMachineStorage - port behaviour', () => {
  it('reports its kind', () => {
    const storage = createInMemoryStateMachineStorage()
    expect(storage.kind).toBe('in-memory')
  })

  it('clear() removes all machine state', async () => {
    const storage = createInMemoryStateMachineStorage()
    await storage.appendEvent('m', { type: 'A' })
    await storage.setSnapshot('m', { status: 'active', output: undefined, error: undefined })

    await storage.scheduleTimer('m', { id: 't', fireAt: 123, event: { type: 'T' } })
    storage.clear()
    expect(await storage.getTimers('m')).toEqual([])

    expect(await storage.getSnapshot('m')).toBeUndefined()
    expect(await storage.getEvents('m')).toEqual([])
  })
})

// ============================================================================
// 4. runMachine integration with the event log
// ============================================================================

describe('runMachine - event logging', () => {
  it('keeps the last logged checkpoint after a failed append and permits retry on resume', async () => {
    const storage = createDurableObjectStateMachineStorage(createFakeDurableObjectStorage())
    const handle = await runMachine(trafficLight, storage)
    vi.spyOn(storage, 'appendEvent').mockRejectedValueOnce(new Error('append failed'))
    handle.send('TIMER')
    handle.send('TIMER')
    await expect(handle.whenWritesSettled()).rejects.toThrow('append failed')
    expect(() => handle.send('TIMER')).toThrow('append failed')
    expect(await storage.getSnapshot(handle.machineId)).toMatchObject({ value: 'green' })
    expect(await storage.getEvents(handle.machineId)).toEqual([])

    const resumed = await runMachine(trafficLight, storage, {
      machineId: handle.machineId,
      resume: true,
    })
    resumed.send('TIMER')
    await resumed.whenWritesSettled()
    expect(await storage.getSnapshot(handle.machineId)).toMatchObject({ value: 'yellow' })
    expect(await storage.getEvents(handle.machineId)).toHaveLength(1)
  })

  it('appends sent events to the storage log by default', async () => {
    const storage = createInMemoryStateMachineStorage()
    const handle = await runMachine(trafficLight, storage, { machineId: 'tl-log' })

    handle.send('TIMER')
    handle.send({ type: 'TIMER' })

    const log = await storage.getEvents('tl-log')
    expect(log.map((e) => e.type)).toEqual(['TIMER', 'TIMER'])
  })

  it('does not log events when logEvents is false', async () => {
    const storage = createInMemoryStateMachineStorage()
    const handle = await runMachine(trafficLight, storage, {
      machineId: 'tl-nolog',
      logEvents: false,
    })

    handle.send('TIMER')
    expect(await storage.getEvents('tl-nolog')).toEqual([])
  })
})
