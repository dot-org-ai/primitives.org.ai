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
 * - The id is new: generateId() made it for this creation, or the provider did in its place.
 * - The provider has undoCreate(), which compares the stored record with the created one.
 * If the provider answers with another id than it was given, this can be a record that it already
 * had. Then the proof also needs a `createdAt` from the time of the creation.
 *
 * A write that rejects can be stored all the same, for example if its answer was lost. So it is
 * recorded before it starts, and undo then looks at what the store holds. If that could also be the
 * work of another caller, who wrote the same after it, undo leaves it and reports it.
 *
 * @packageDocumentation
 */

import { EntityAlreadyExistsError, isEntityExistsError } from '../errors.js'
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
  /**
   * recordKey() of records that a provider stored under an id of its own instead. That can be short,
   * such as a counter, and another type can have the same.
   */
  provided: Set<string>
}

/** One text for a type and an id, whatever characters they contain */
const recordKey = (type: string, id: string) => JSON.stringify([type, id])

/** The ids each recorded provider knows to be new. Nested recorders share them. */
const newIds = new WeakMap<DBProvider, NewIds>()

type Rows = Array<Record<string, unknown>>

/** The types that readType() has read for each recorded provider. Nested recorders share them. */
const readTypes = new WeakMap<DBProvider, Map<string, Promise<Rows>>>()

/**
 * Every record of a type. A recorded provider reads it once, and then adds what is created through
 * it. It does not see what others write after that.
 */
export async function readType(provider: DBProvider, type: string): Promise<Rows> {
  const types = readTypes.get(provider)
  const known = types?.get(type)
  if (known) return known
  const rows = provider.list(type)
  types?.set(type, rows)
  try {
    return await rows
  } catch (error) {
    types?.delete(type)
    throw error
  }
}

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

/** The value as JSON, whatever the order of the keys. Databases do not keep that. */
function stored(value: unknown): string | undefined {
  return JSON.stringify(value, (_, item: unknown) => {
    if (typeof item === 'bigint') return Number(item)
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    return Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)))
  })
}

/** Whether a record no longer has its `previous` values */
async function hasChanged(
  target: DBProvider,
  type: string,
  id: string,
  previous: Record<string, unknown>
): Promise<boolean> {
  const current = await target.get(type, id)
  if (!current) return false
  return Object.keys(previous).some(
    (key) =>
      // The provider sets these itself
      key !== 'createdAt' && key !== 'updatedAt' && stored(current[key]) !== stored(previous[key])
  )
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

/** Whether a provider says that it made the record between two times. Its clock can be wrong. */
function wasMadeBetween(start: number, end: number, row: Record<string, unknown>): boolean {
  const createdAt = row['createdAt']
  const isDate =
    createdAt instanceof Date || typeof createdAt === 'string' || typeof createdAt === 'number'
  const time = isDate ? new Date(createdAt).getTime() : NaN
  return time >= start && time <= end
}

export function recordWrites(target: DBProvider): RecordedWrites {
  const writes: Write[] = []
  const fresh = newIds.get(target) ?? { generated: new Set<string>(), provided: new Set<string>() }
  const types = readTypes.get(target) ?? new Map<string, Promise<Rows>>()
  // An id built from a generated one, such as that of an Edge, is as new
  const isNew = (type: string, id: string) =>
    fresh.provided.has(recordKey(type, id)) ||
    [...fresh.generated].some((part) => id.includes(part))

  async function removeCreated(type: string, id: string, row: Record<string, unknown> | undefined) {
    // It was rejected. If it is there now, someone has created it.
    if (!row && !(await target.get(type, id))) return
    if (row && target.undoCreate) return target.undoCreate(type, id, row)
    // delete() also takes the relations, and those of a chosen id can be older than the record
    if (!isNew(type, id)) throw new Error(`Cannot prove that ${type}/${id} was created here`)
    await target.delete(type, id)
  }

  const recorded: Pick<DBProvider, 'create' | 'update' | 'relate'> = {
    async create(type, chosenId, data) {
      // Without an id, nobody could find a record whose creation was stored and rejected
      const id = chosenId ?? generateId(provider)
      // Do not rely on every provider to reject a duplicate
      if (!isNew(type, id) && (await target.get(type, id))) {
        throw new EntityAlreadyExistsError(type, id, 'create')
      }
      let row: Record<string, unknown> | undefined
      let storedId = id
      let canBeOlder = false
      const write = {
        label: `${type}/${id}`,
        async undo() {
          if (canBeOlder) throw new Error(`${type}/${storedId} may be older than this creation`)
          await removeCreated(type, storedId, row)
        },
      }
      writes.push(write)
      const start = Date.now()
      try {
        row = await target.create(type, id, data)
        // A provider can ignore the id and store its own
        storedId = String(row?.['$id'] ?? id)
        if (storedId !== id) {
          write.label = `${type}/${storedId}`
          canBeOlder = !wasMadeBetween(start, Date.now(), row)
          if (!canBeOlder && isNew(type, id)) fresh.provided.add(recordKey(type, storedId))
        }
        const known = await types.get(type)?.catch(() => undefined)
        // A nested recorder has added it, or the read has found it
        if (known && !known.some((each) => each['$id'] === storedId)) {
          known.push({ ...row, $id: storedId })
        }
        return row
      } catch (error) {
        types.delete(type)
        // The record belongs to another caller
        if (!isNew(type, id) && isEntityExistsError(error)) writes.splice(writes.indexOf(write), 1)
        throw error
      }
    },

    async update(type, id, data) {
      const before = await target.get(type, id)
      // undefined removes a field, so one that did not exist before is removed again
      const previous = acceptStored(
        Object.fromEntries(Object.keys(data).map((key) => [key, before?.[key]]))
      )
      let isDone = false
      writes.push({
        label: `the previous values of ${type}/${id}`,
        async undo() {
          if (!isDone) {
            if (!(await hasChanged(target, type, id, previous))) return
            if (!isNew(type, id)) throw new Error(`Cannot tell who changed ${type}/${id}`)
          }
          await restore(target, type, id, previous, before?.['createdAt'])
        },
      })
      try {
        const row = await target.update(type, id, data)
        isDone = true
        return row
      } finally {
        types.delete(type)
      }
    },

    async relate(...args) {
      const [fromType, fromId, relation, toType, toId] = args
      const isOurs = isNew(fromType, fromId) || isNew(toType, toId)
      let known = true
      if (!isOurs) {
        // A relation that is already there stays as it is, and is not ours to take back
        const existing = await hasRelation(target, fromType, fromId, relation, toType, toId)
        if (existing) return
        known = existing === false
      }
      let isDone = false
      writes.push({
        label: `${fromType}/${fromId}.${relation}`,
        async undo() {
          if (!isDone) {
            const exists = await hasRelation(target, fromType, fromId, relation, toType, toId)
            if (exists === false) return
            if (!isOurs) throw new Error('Cannot tell who made the relation')
          }
          if (!known) throw new Error('The relation may be older than this creation')
          await target.unrelate(fromType, fromId, relation, toType, toId)
        },
      })
      await target.relate(...args)
      isDone = true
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
  readTypes.set(provider, types)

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
      types.clear()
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
