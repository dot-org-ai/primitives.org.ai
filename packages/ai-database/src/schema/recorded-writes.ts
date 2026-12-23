/**
 * Undo for creation paths that write several records.
 *
 * Creating an entity can create the entities it refers to first, and cascade into others after.
 * Not every provider has transactions, and the ones that do cannot search uncommitted rows, so
 * these paths write as they go and take their own writes back when a later step fails. Other
 * readers can see a record before it is taken back. A process that dies halfway leaves its writes.
 *
 * Undo deletes a record only with proof that this creation wrote it, and otherwise leaves it and
 * reports it. The proof is one of:
 * - The id is new: the provider or generateId() made it for this creation.
 * - The provider has undoCreate(), which compares the stored record with the created one.
 *
 * @packageDocumentation
 */

import { EntityAlreadyExistsError } from '../errors.js'
import { acceptStored } from '../validation.js'
import type { DBProvider } from './provider.js'
import { clearKeptFields } from './remove-fields.js'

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

interface NewIds {
  /** Random ids from generateId(), which can only appear in an id that was built from them */
  generated: Set<string>
  /** Ids that the provider made. They can be short, such as a counter. */
  provided: Set<string>
}

/** The ids each recorded provider knows to be new. Nested recorders share them. */
const newIds = new WeakMap<DBProvider, NewIds>()

/** An id for a record about to be created through `provider`, which undo can then rely on */
export function generateId(provider: DBProvider): string {
  const id = crypto.randomUUID()
  newIds.get(provider)?.generated.add(id)
  return id
}

/**
 * Put `previous` back. `updatedAt` belongs to the provider and moves forward.
 *
 * A provider that cannot remove a field, and ignores that or rejects, would keep what the failed step
 * wrote there. That is emptied instead, and reported, because the record is not what it was.
 */
async function restore(
  target: DBProvider,
  type: string,
  id: string,
  previous: Record<string, unknown>,
  createdAt: unknown
): Promise<void> {
  // A nested undo has already removed the record, or another caller has, perhaps to replace it
  const current = await target.get(type, id)
  if (!current || current['createdAt'] !== createdAt) return
  const absent = Object.keys(previous).filter((key) => previous[key] === undefined)
  try {
    await target.update(type, id, previous)
  } catch (error) {
    // The first error says more than a second one
    await clearKeptFields(target, type, id, absent).catch(() => {})
    throw error
  }
  const { kept } = await clearKeptFields(target, type, id, absent)
  if (kept.length === 0) return
  throw new Error(`${type}/${id} still has ${kept.join(', ')}`)
}

/** Undefined when the provider cannot say */
async function hasRelation(
  target: DBProvider,
  ...[fromType, fromId, relation, toType, toId]: Parameters<DBProvider['unrelate']>
): Promise<boolean | undefined> {
  if (target.hasRelation) return target.hasRelation(fromType, fromId, relation, toType, toId)
  try {
    const rows = await target.related(fromType, fromId, relation)
    return rows.some((row) => (row['$id'] ?? row['id']) === toId)
  } catch {
    return undefined
  }
}

export function recordWrites(target: DBProvider): RecordedWrites {
  const writes: Write[] = []
  const fresh = newIds.get(target) ?? { generated: new Set(), provided: new Set() }
  // An id built from a generated one, such as that of an Edge, is as new
  const isNew = (id: string) =>
    fresh.provided.has(id) || [...fresh.generated].some((part) => id.includes(part))

  async function removeCreated(type: string, id: string, row: Record<string, unknown>) {
    if (target.undoCreate) return target.undoCreate(type, id, row)
    // delete() also takes the relations, and those of a chosen id can be older than the record
    if (!isNew(id)) throw new Error(`Cannot prove that ${type}/${id} was created here`)
    await target.delete(type, id)
  }

  const recorded: Pick<DBProvider, 'create' | 'update' | 'relate'> = {
    async create(type, id, data) {
      // Do not rely on every provider to reject a duplicate
      if (id && !isNew(id) && (await target.get(type, id))) {
        throw new EntityAlreadyExistsError(type, id, 'create')
      }
      const row = await target.create(type, id, data)
      const createdId = (row['$id'] ?? row['id'] ?? id) as string
      if (!id) fresh.provided.add(createdId)
      writes.push({
        label: `${type}/${createdId}`,
        undo: () => removeCreated(type, createdId, row),
      })
      return row
    },

    async update(type, id, data) {
      const before = await target.get(type, id)
      const row = await target.update(type, id, data)
      // undefined removes a field, so one that did not exist before is removed again
      const previous = acceptStored(
        Object.fromEntries(Object.keys(data).map((key) => [key, before?.[key]]))
      )
      writes.push({
        label: `the previous values of ${type}/${id}`,
        undo: () => restore(target, type, id, previous, before?.['createdAt']),
      })
      return row
    },

    async relate(...args) {
      const [fromType, fromId, relation, toType, toId] = args
      let known = true
      if (!isNew(fromId) && !isNew(toId)) {
        // A relation that is already there stays as it is, and is not ours to take back
        const existing = await hasRelation(target, fromType, fromId, relation, toType, toId)
        if (existing) return
        known = existing === false
      }
      await target.relate(...args)
      writes.push({
        label: `${fromType}/${fromId}.${relation}`,
        async undo() {
          if (!known) throw new Error('The relation may be older than this creation')
          await target.unrelate(fromType, fromId, relation, toType, toId)
        },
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

  newIds.set(provider, fresh)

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
