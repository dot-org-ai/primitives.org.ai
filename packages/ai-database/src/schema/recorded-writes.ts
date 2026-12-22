/**
 * Undo for creation paths that write several records.
 *
 * Creating an entity can create the entities it refers to first, and cascade into others after.
 * Not every provider has transactions, and the ones that do cannot search uncommitted rows, so
 * these paths write as they go and take their own writes back when a later step fails. Other
 * readers can see a record before it is taken back. A process that dies halfway leaves its writes.
 *
 * @packageDocumentation
 */

import type { DBProvider } from './provider.js'

const NOT_UNDONE = '. Could not undo: '

interface Write {
  label: string
  undo: () => Promise<unknown>
}

export interface RecordedWrites {
  /** Writes through to the original provider and records each write */
  provider: DBProvider
  /**
   * Take the recorded writes back, last first, and return `error` for the caller to throw. If some
   * writes cannot be taken back, its message says which.
   */
  undo<E>(error: E): Promise<E>
}

/**
 * Put `previous` back. `updatedAt` belongs to the provider and moves forward.
 *
 * A provider that ignores the removal of a field would keep what the failed step wrote there. That
 * is emptied instead, and reported, because the record is not what it was.
 */
async function restore(
  target: DBProvider,
  type: string,
  id: string,
  previous: Record<string, unknown>
): Promise<void> {
  await target.update(type, id, previous)

  const absent = Object.keys(previous).filter((key) => previous[key] === undefined)
  if (absent.length === 0) return
  const restored = await target.get(type, id)
  const kept = absent.filter((key) => restored?.[key] !== undefined)
  if (kept.length === 0) return
  await target.update(type, id, Object.fromEntries(kept.map((key) => [key, null])))
  throw new Error(`${type}/${id} still has ${kept.join(', ')}`)
}

export function recordWrites(target: DBProvider): RecordedWrites {
  const writes: Write[] = []

  const recorded: Pick<DBProvider, 'create' | 'update' | 'delete' | 'relate'> = {
    async create(type, id, data) {
      const row = await target.create(type, id, data)
      const createdId = (row['$id'] ?? row['id'] ?? id) as string
      const label = `${type}/${createdId}`
      writes.push({ label, undo: () => target.delete(type, createdId) })
      return row
    },

    async update(type, id, data) {
      const before = await target.get(type, id)
      const row = await target.update(type, id, data)
      // undefined removes a field, so one that did not exist before is removed again
      const previous = Object.fromEntries(Object.keys(data).map((key) => [key, before?.[key]]))
      writes.push({
        label: `the previous values of ${type}/${id}`,
        undo: () => restore(target, type, id, previous),
      })
      return row
    },

    async delete(type, id) {
      const deleted = await target.delete(type, id)
      // Only a nested undo deletes, and what it took back needs no second undo
      const index = writes.findIndex((write) => write.label === `${type}/${id}`)
      if (index >= 0) writes.splice(index, 1)
      return deleted
    },

    async relate(...args) {
      await target.relate(...args)
      const [fromType, fromId, relation, toType, toId] = args
      writes.push({
        label: `${fromType}/${fromId}.${relation}`,
        undo: () => target.unrelate(fromType, fromId, relation, toType, toId),
      })
    },
  }

  const provider = new Proxy(target, {
    get(_, key) {
      if (Object.hasOwn(recorded, key)) return recorded[key as keyof typeof recorded]
      const value: unknown = Reflect.get(target, key, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })

  return {
    provider,
    async undo(error) {
      const remaining: string[] = []
      for (const write of writes.splice(0).reverse()) {
        try {
          await write.undo()
        } catch {
          remaining.push(write.label)
        }
      }
      if (error instanceof Error) {
        // An inner undo may have added its own list, which this one replaces
        const [message] = error.message.split(NOT_UNDONE)
        error.message = [message, ...(remaining.length ? [remaining.join(', ')] : [])].join(
          NOT_UNDONE
        )
      }
      return error
    },
  }
}
