import type { DurableObjectStorageLike } from '../../src/state-machine/durable-object-adapter.js'

/** Only cloned rows and the scheduled alarm survive host reconstruction. */
export function createFakeDurableObjectStorage(): DurableObjectStorageLike {
  const rows = new Map<string, unknown>()
  let alarm: number | null = null
  return {
    async get<T>(key: string) {
      return structuredClone(rows.get(key)) as T | undefined
    },
    async put(key, value) {
      rows.set(key, structuredClone(value))
    },
    async delete(key) {
      return rows.delete(key)
    },
    async getAlarm() {
      return alarm
    },
    async setAlarm(time) {
      alarm = Number(time)
    },
    async deleteAlarm() {
      alarm = null
    },
  }
}
