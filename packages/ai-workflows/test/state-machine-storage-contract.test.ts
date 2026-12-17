/**
 * Runs the shared {@link runStateMachineStorageContract} helper against both the
 * in-memory adapter (the port's reference implementation) and the Durable Object
 * storage adapter (backed here by an in-process stub satisfying
 * {@link DurableObjectStorageLike}).
 *
 * The DO adapter's *storage* behaviour is pure I/O over the structural storage
 * surface, so it is exercised under plain Node here — no Miniflare needed. The
 * full DO host (actor + alarm + fetch) is covered by the Miniflare integration
 * test (`test/worker/state-machine-durable-object.test.ts`). Proving both
 * adapters satisfy the same contract is the whole point of the seam.
 *
 * @packageDocumentation
 */

import { describe, it, expect, vi } from 'vitest'
import { createInMemoryStateMachineStorage } from '../src/state-machine/index.js'
import { createDurableObjectStateMachineStorage } from '../src/state-machine/durable-object-adapter.js'
import { createPostgresStateMachineStorage } from '../src/state-machine/postgres-adapter.js'
import { runStateMachineStorageContract } from './helpers/state-machine-storage-contract.js'
import { FakeStateMachineStore, makeFakeStateMachineExecutor } from './helpers/fake-pg-executor.js'
import { createFakeDurableObjectStorage } from './helpers/fake-durable-object-storage.js'

// =============================================================================
// Contract runs
// =============================================================================

runStateMachineStorageContract('in-memory', () => ({
  storage: createInMemoryStateMachineStorage(),
}))

runStateMachineStorageContract('durable-object (in-process stub)', () => ({
  storage: createDurableObjectStateMachineStorage(createFakeDurableObjectStorage()),
}))

// The Postgres adapter runs OFFLINE here against a fake PgExecutor that
// interprets the SQL family the adapter emits (the repo's established
// offline-pg pattern from ai-database's pg-adapter.test.ts) — no live database,
// no new dependency. Proving it satisfies the same contract is the seam's point.
runStateMachineStorageContract('postgres (fake executor, offline)', () => {
  const store = new FakeStateMachineStore()
  return {
    storage: createPostgresStateMachineStorage({
      executor: makeFakeStateMachineExecutor(store),
    }),
  }
})

// =============================================================================
// DO-specific: alarm arming/clearing (beyond the shared contract)
// =============================================================================

describe('DurableObjectStateMachineStorage - alarm arming', () => {
  it('reports the durable-object kind', () => {
    const storage = createDurableObjectStateMachineStorage(createFakeDurableObjectStorage())
    expect(storage.kind).toBe('durable-object')
  })

  it.each(['snapshot', 'timer'])('preserves concurrent writes with the %s first', async (first) => {
    const doStorage = createFakeDurableObjectStorage()
    const storage = createDurableObjectStateMachineStorage(doStorage)
    const snapshot = { status: 'active', output: undefined, error: undefined } as const
    const timer = { id: 'a', fireAt: 5_000, event: { type: 'A' } }
    const save = () => storage.setSnapshot('m', snapshot)
    const schedule = () => storage.scheduleTimer('m', timer)

    await Promise.all(first === 'snapshot' ? [save(), schedule()] : [schedule(), save()])
    expect(await storage.getSnapshot('m')).toEqual(snapshot)
    expect(await storage.getTimers('m')).toEqual([timer])
    expect(await doStorage.getAlarm()).toBe(timer.fireAt)

    await Promise.all([storage.cancelTimer('m', timer.id), save()])
    expect(await storage.getTimers('m')).toEqual([])
    expect(await doStorage.getAlarm()).toBeNull()
  })

  it('continues queued appends in order after reporting a failed write', async () => {
    const doStorage = createFakeDurableObjectStorage()
    const storage = createDurableObjectStateMachineStorage(doStorage)
    vi.spyOn(doStorage, 'put').mockRejectedValueOnce(new Error('append failed'))
    const failed = storage.appendEvent('m', { type: 'A' })
    const remaining = ['B', 'C'].map((type) => storage.appendEvent('m', { type }))
    await expect(failed).rejects.toThrow('append failed')
    expect(await Promise.all(remaining)).toMatchObject([
      { seq: 0, type: 'B' },
      { seq: 1, type: 'C' },
    ])
    expect(await storage.getEvents('m')).toHaveLength(2)
  })

  it('arms the DO alarm at the earliest pending timer fireAt', async () => {
    const doStorage = createFakeDurableObjectStorage()
    const storage = createDurableObjectStateMachineStorage(doStorage)

    await storage.scheduleTimer('m', { id: 'a', fireAt: 5_000, event: { type: 'A' } })
    expect(await doStorage.getAlarm()).toBe(5_000)

    // A sooner timer re-arms the alarm to the earlier deadline.
    await storage.scheduleTimer('m', { id: 'b', fireAt: 2_000, event: { type: 'B' } })
    expect(await doStorage.getAlarm()).toBe(2_000)

    // A later timer leaves the alarm at the still-earliest deadline.
    await storage.scheduleTimer('m', { id: 'c', fireAt: 9_000, event: { type: 'C' } })
    expect(await doStorage.getAlarm()).toBe(2_000)
  })

  it('reschedules the alarm to the next-earliest on cancel, clearing when none remain', async () => {
    const doStorage = createFakeDurableObjectStorage()
    const storage = createDurableObjectStateMachineStorage(doStorage)

    await storage.scheduleTimer('m', { id: 'a', fireAt: 5_000, event: { type: 'A' } })
    await storage.scheduleTimer('m', { id: 'b', fireAt: 2_000, event: { type: 'B' } })
    expect(await doStorage.getAlarm()).toBe(2_000)

    // Cancelling the earliest reschedules to the next-earliest.
    await storage.cancelTimer('m', 'b')
    expect(await doStorage.getAlarm()).toBe(5_000)

    // Cancelling the last timer clears the alarm.
    await storage.cancelTimer('m', 'a')
    expect(await doStorage.getAlarm()).toBeNull()
  })
})
