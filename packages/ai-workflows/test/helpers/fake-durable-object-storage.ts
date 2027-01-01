import type {
  DurableObjectStorageLike,
  DurableObjectTransactionLike,
} from '../../src/state-machine/durable-object-adapter.js'

/** The adapter writes in transactions only. Tests also use these methods directly. */
export type FakeDurableObjectStorage = DurableObjectStorageLike & DurableObjectTransactionLike

/** Only cloned rows and the scheduled alarm survive host reconstruction. */
export function createFakeDurableObjectStorage(): FakeDurableObjectStorage {
  let rows = new Map<string, unknown>()
  let alarm: number | null = null
  const storage = {
    async get(key: string | string[]): Promise<never> {
      if (typeof key === 'string') return structuredClone(rows.get(key)) as never
      return structuredClone(
        new Map(key.flatMap((k) => (rows.has(k) ? [[k, rows.get(k)]] : [])))
      ) as never
    },
    async put(entries: Record<string, unknown>) {
      for (const [key, value] of Object.entries(entries)) rows.set(key, structuredClone(value))
    },
    async delete(key: string) {
      return rows.delete(key)
    },
    async transaction<T>(run: (tx: DurableObjectTransactionLike) => Promise<T>) {
      const before = new Map(rows)
      try {
        return await run(storage)
      } catch (error) {
        rows = before
        throw error
      }
    },
    async getAlarm() {
      return alarm
    },
    async setAlarm(time: number | Date) {
      alarm = Number(time)
    },
    async deleteAlarm() {
      alarm = null
    },
  }
  return storage
}
