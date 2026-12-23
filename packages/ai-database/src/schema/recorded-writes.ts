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
 * - The id is new: generateId() made it for this creation.
 * - The provider has undoCreate(), which compares the stored record with the created one.
 * If the provider answers with another id than it was given, nothing proves that the record is new.
 * Undo leaves it, and what was changed in it, and reports that.
 *
 * One case is beyond this. If a provider makes a record under the given id, and returns that record
 * to another caller too, as an upsert by name can, nothing here shows it. Undo then deletes a record
 * that the other caller relies on.
 *
 * A write that rejects can be stored all the same, for example if its answer was lost. So it is
 * recorded before it starts, and undo then looks at what the store holds. If that could also be the
 * work of another caller, who wrote the same after it, undo leaves it and reports it.
 *
 * @packageDocumentation
 */

import { EntityAlreadyExistsError, isEntityExistsError, ValidationError } from '../errors.js'
import { acceptStored } from '../validation.js'
import type { ParsedSchema } from '../types.js'
import type { DBProvider } from './provider.js'
import { clearKeptFields } from './remove-fields.js'
import { countRequired, refuseRequiredCycle } from './required-cycle.js'

const NOT_UNDONE = '. Could not undo: '

interface Write {
  label: string
  undo: () => Promise<unknown>
}

export interface RecordedWrites {
  /** Writes through to the original provider and records each write */
  provider: DBProvider
  /** Record how to take back a write that does not go through `provider` */
  record(label: string, undo: () => Promise<unknown>): void
  /**
   * Take the recorded writes back, last first, and return `error` for the caller to throw. If some
   * writes cannot be taken back, its message says which.
   */
  undo<E>(error: E): Promise<E>
}

/** What a recorded provider knows about the records of this creation. Nested recorders share it. */
interface Known {
  /** Random ids from generateId(), which can only appear in an id that was built from them */
  generated: Set<string>
  /** recordKey() of what was created under the id that the provider was given, and not undone */
  created: Set<string>
  /**
   * recordKey() of what a provider returned under another id than it was given. It can be a record
   * that it had before, or that it returned to another caller too.
   */
  doubtful: Set<string>
  /** The most records that this creation may generate */
  maxGenerated?: number
  /** How many it has generated or is generating. Those that were undone count, as they cost calls. */
  generatedRecords: number
}

/** One text for a type and an id, whatever characters they contain */
const recordKey = (type: string, id: string) => JSON.stringify([type, id])

const knownRecords = new WeakMap<DBProvider, Known>()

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
  knownRecords.get(provider)?.generated.add(id)
  return id
}

/** Refuse a `maxGenerated` that is not a number of records */
export function checkMaxGenerated(max: unknown): void {
  if (max === undefined || (Number.isSafeInteger(max) && (max as number) >= 0)) return
  throw new TypeError(`maxGenerated must be a whole number of at least 0, not ${String(max)}`)
}

/** Throw if the creation of `provider` may not generate `more` records for one of `type` */
export function refuseTooMany(provider: DBProvider, type: string, more: number): void {
  const { maxGenerated, generatedRecords } = knownRecords.get(provider) ?? {}
  if (maxGenerated === undefined || generatedRecords! + more <= maxGenerated) return
  const before = generatedRecords ? ` after the ${generatedRecords} so far` : ''
  // A long chain of required references can need more than a number holds
  const needed = Number.isSafeInteger(more)
    ? `${more} generated record(s)`
    : 'more generated records than can be counted'
  throw new ValidationError(
    `it needs ${needed}${before}, but maxGenerated is ${maxGenerated}`,
    type
  )
}

/**
 * Count a record of `type` that is about to be generated, before its model call, with the records
 * that it requires unless `alone`. Throws if that is more than the creation may generate.
 */
export function countGenerated(
  provider: DBProvider,
  type: string,
  schema: ParsedSchema,
  alone = false
): void {
  const known = knownRecords.get(provider)
  if (known?.maxGenerated === undefined) return
  if (!alone) refuseRequiredCycle(type, schema)
  const more = alone ? 1 : countRequired(type, schema)
  refuseTooMany(provider, type, more)
  known.generatedRecords += more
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

/** Undefined when the provider cannot say. A relation that it refuses to look for is not there. */
async function hasRelation(
  target: DBProvider,
  ...[fromType, fromId, relation, toType, toId]: Parameters<DBProvider['unrelate']>
): Promise<boolean | undefined> {
  if (target.hasRelation) return target.hasRelation(fromType, fromId, relation, toType, toId)
  try {
    const rows = await target.related(fromType, fromId, relation)
    return rows.some((row) => (row['$id'] ?? row['id']) === toId)
  } catch (error) {
    return error instanceof ValidationError ? false : undefined
  }
}

/** Whether a relation that was refused is surely not there. A listener can refuse it once it is. */
async function isMissing(...args: Parameters<typeof hasRelation>): Promise<boolean> {
  try {
    return (await hasRelation(...args)) === false
  } catch (error) {
    return error instanceof ValidationError
  }
}

/** @param maxGenerated - For the whole creation. A nested recorder has that of the outer one. */
export function recordWrites(target: DBProvider, maxGenerated?: number): RecordedWrites {
  checkMaxGenerated(maxGenerated)
  const writes: Write[] = []
  const known: Known = knownRecords.get(target) ?? {
    generated: new Set(),
    created: new Set(),
    doubtful: new Set(),
    generatedRecords: 0,
    ...(maxGenerated !== undefined && { maxGenerated }),
  }
  const types = readTypes.get(target) ?? new Map<string, Promise<Rows>>()
  // An id built from a generated one, such as that of an Edge, is as new
  const isNew = (id: string) => [...known.generated].some((part) => id.includes(part))
  const isDoubtful = (type: string, id: string) => known.doubtful.has(recordKey(type, id))
  // An id that the provider made can contain the one that it was given
  const isOurs = (type: string, id: string) => isNew(id) && !isDoubtful(type, id)
  const isOwn = (type: string, id: string) =>
    isOurs(type, id) || known.created.has(recordKey(type, id))

  async function removeCreated(type: string, id: string, row: Record<string, unknown> | undefined) {
    // It was rejected. If it is there now, someone has created it.
    if (!row && !(await target.get(type, id))) return
    if (row && target.undoCreate) return target.undoCreate(type, id, row)
    // delete() also takes the relations, and those of a chosen id can be older than the record
    if (!isNew(id)) throw new Error(`Cannot prove that ${type}/${id} was created here`)
    try {
      await target.delete(type, id)
    } catch (error) {
      // A handler of the deletion can throw after the record is gone
      if (await target.get(type, id)) throw error
    }
  }

  const recorded: Pick<DBProvider, 'create' | 'update' | 'relate'> = {
    async create(type, chosenId, data) {
      // Without an id, nobody could find a record whose creation was stored and rejected
      const id = chosenId ?? generateId(provider)
      // Do not rely on every provider to reject a duplicate
      if (!isNew(id) && (await target.get(type, id))) {
        throw new EntityAlreadyExistsError(type, id, 'create')
      }
      let row: Record<string, unknown> | undefined
      let storedId = id
      const write = {
        label: `${type}/${id}`,
        async undo() {
          const key = recordKey(type, storedId)
          if (storedId !== id) {
            // This creation made it in an earlier write, whose undo removes it
            if (known.created.has(key)) return
            throw new Error(`Cannot tell who made ${type}/${storedId}`)
          }
          // A nested undo has removed it, and what has the id now came after that
          if (row && !known.created.has(key)) return
          await removeCreated(type, id, row)
          known.created.delete(key)
        },
      }
      writes.push(write)
      try {
        row = await target.create(type, id, data)
        // A provider can ignore the id and store its own
        storedId = String(row?.['$id'] ?? id)
        write.label = `${type}/${storedId}`
        const key = recordKey(type, storedId)
        if (storedId === id) known.created.add(key)
        else if (!known.created.has(key)) known.doubtful.add(key)
        const rows = await types.get(type)?.catch(() => undefined)
        // A nested recorder has added it, or the read has found it
        if (rows && !rows.some((each) => each['$id'] === storedId)) {
          rows.push({ ...row, $id: storedId })
        }
        return row
      } catch (error) {
        types.delete(type)
        // The record belongs to another caller
        if (!isNew(id) && isEntityExistsError(error)) writes.splice(writes.indexOf(write), 1)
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
          if (!isDone || isDoubtful(type, id)) {
            if (!(await hasChanged(target, type, id, previous))) return
            if (!isOurs(type, id)) throw new Error(`Cannot tell who changed ${type}/${id}`)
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
      const isNewRelation = isOurs(fromType, fromId) || isOurs(toType, toId)
      let wasMissing = true
      if (!isNewRelation) {
        // A relation that is already there stays as it is, and is not ours to take back
        const existing = await hasRelation(target, fromType, fromId, relation, toType, toId)
        if (existing) return
        wasMissing = existing === false
      }
      let isDone = false
      const write = {
        label: `${fromType}/${fromId}.${relation}`,
        async undo() {
          const isShared =
            (isDoubtful(fromType, fromId) || isDoubtful(toType, toId)) &&
            !isOwn(fromType, fromId) &&
            !isOwn(toType, toId)
          if (!isDone || isShared) {
            const exists = await hasRelation(target, fromType, fromId, relation, toType, toId)
            if (exists === false) return
            if (!isNewRelation) throw new Error('Cannot tell who made the relation')
          }
          if (!wasMissing) throw new Error('The relation may be older than this creation')
          await target.unrelate(fromType, fromId, relation, toType, toId)
        },
      }
      writes.push(write)
      try {
        await target.relate(...args)
        isDone = true
      } catch (error) {
        if (
          error instanceof ValidationError &&
          (await isMissing(target, fromType, fromId, relation, toType, toId))
        ) {
          writes.splice(writes.indexOf(write), 1)
        }
        throw error
      }
    },
  }

  const provider = new Proxy(target, {
    get(_, key) {
      if (Object.hasOwn(recorded, key)) return recorded[key as keyof typeof recorded]
      const value: unknown = Reflect.get(target, key, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })

  knownRecords.set(provider, known)
  readTypes.set(provider, types)

  return {
    provider,
    record: (label, undo) => void writes.push({ label, undo }),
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
