/** Storage without SQLite. See vitest.sm-kv-workers.config.ts. */
import { describe, expect, it, vi } from 'vitest'
import { env, runInDurableObject } from 'cloudflare:test'
import { putAll } from 'digital-objects/scope'
import { createDurableObjectStateMachineStorage } from '../../src/state-machine/durable-object-adapter.js'

const testEnv = env as unknown as { STATE_MACHINE_DO: DurableObjectNamespace }

function inStorage<T>(name: string, run: (storage: DurableObjectStorage) => Promise<T>) {
  const ns = testEnv.STATE_MACHINE_DO
  return runInDurableObject(ns.get(ns.idFromName(name)), (_, state) => run(state.storage))
}

describe('putAll() without SQLite', () => {
  it('runs in the storage that these tests are for', () =>
    inStorage('kind', async (storage) => {
      expect(() => storage.sql.exec('SELECT 1')).toThrow('not backed by SQLite')
      await expect(storage.put('large', 'x'.repeat(140_000))).rejects.toThrow(
        'Values cannot be larger than 131072 bytes'
      )
      // This is why putAll() has to check: a transaction takes what cannot be stored
      await storage.transaction((tx) => tx.put('large', 'x'.repeat(140_000)))
    }))

  it('names the entry that is too large, and stores nothing', () =>
    inStorage('names', async (storage) => {
      await storage.put('entry:7', 'before')
      const entries = Array.from({ length: 300 }, (_, i): [string, unknown] => [`entry:${i}`, i])
      entries[200] = ['entry:200', 'x'.repeat(140_000)]
      await expect(putAll(storage, entries)).rejects.toThrow(
        'The stored entry "entry:200" would be too large, so nothing was changed'
      )
      expect([...(await storage.list())]).toEqual([['entry:7', 'before']])

      // A key has a limit too, which a transaction does not check either
      const key = 'é'.repeat(1025)
      await expect(putAll(storage, [[key, 1]])).rejects.toThrow('would be too large')
      await putAll(storage, [[key.slice(1), 1]])
      await storage.delete(key.slice(1))

      // Exactly what storage accepts is accepted, and nothing else is left behind
      entries[200] = ['entry:200', 'x'.repeat(131_000)]
      await putAll(storage, entries)
      expect((await storage.list()).size).toBe(300)
      expect(await storage.get('entry:200')).toHaveLength(131_000)
    }))

  it('leaves the entries of a host alone', () =>
    inStorage('host', async (storage) => {
      await storage.put('size-check', 'of the host')
      await putAll(storage, [['entry', 1]])
      expect([...(await storage.list())]).toEqual([
        ['entry', 1],
        ['size-check', 'of the host'],
      ])
    }))

  it('checks an event and its checkpoint at once', () =>
    inStorage('once', async (storage) => {
      const machine = createDurableObjectStateMachineStorage(storage)
      const removed = vi.spyOn(storage, 'delete')
      try {
        await machine.appendEvent('m', { type: 'PING' })
        expect(removed).toHaveBeenCalledTimes(1)
      } finally {
        removed.mockRestore()
      }
    }))
})
