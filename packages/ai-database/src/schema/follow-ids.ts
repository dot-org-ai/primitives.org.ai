/**
 * Relations of a record that changes.
 *
 * A record stores the ids of its `->` and `~>` fields, and reads through the schema use those. The
 * relations, and the Edges of `~>`, are what `related()` of a provider and `db.Edge` give. create()
 * writes them, and here they follow an update.
 *
 * Only what the update changes in its fields counts. A relation from relate() therefore stays, unless
 * the field had its target before and does not now.
 *
 * Without a lock, two updates of one record at the same time can both start from the same ids. The
 * later one decides on the record, but does not know the target of the other, whose relation stays.
 *
 * @packageDocumentation
 */

import { matchedType, typesOfGivenIds } from '../dataloader.js'
import { isEntityExistsError, ValidationError } from '../errors.js'
import type { ParsedEntity, ParsedField } from '../types.js'
import { edgeIdsOf, isSameEdge, writeRelations, type PendingRelation } from './entity-operations.js'
import type { DBProvider } from './provider.js'
import { recordWrites } from './recorded-writes.js'

type Row = Record<string, unknown>
type Target = { type: string; id: string }

/** How many targets are looked up at the same time */
const MAX_LOOKUPS = 20

const keyOf = ({ type, id }: Target) => JSON.stringify([type, id])

/** The key of a record that related() gives */
const targetKey = (row: Row, field: ParsedField) =>
  keyOf({
    type: String(row['$type'] ?? field.relatedType),
    id: String(row['$id'] ?? row['id']),
  })

/** The fields in the data whose ids have relations */
function relationFields(entity: ParsedEntity | undefined, data: Row): [string, ParsedField][] {
  return [...(entity?.fields ?? [])].filter(
    ([name, { operator, direction }]) =>
      Object.hasOwn(data, name) &&
      direction === 'forward' &&
      (operator === '->' || operator === '~>')
  )
}

/** The records that a field refers to, each once. One of a union that nobody has is left out. */
async function targetsOf(
  row: Row,
  name: string,
  field: ParsedField,
  get: DBProvider['get']
): Promise<Map<string, Target>> {
  const positions: number[] = []
  const ids = [row[name] ?? []].flat().filter((id, index): id is string => {
    const isId = typeof id === 'string' && id !== ''
    if (isId) positions.push(index)
    return isId
  })
  const types = await typesOfGivenIds(field, ids, get, {
    known: (index) =>
      matchedType(row, name, field.unionTypes!, field.isArray ? positions[index] : undefined),
  })
  const targets = ids.flatMap((id, index) => (types[index] ? [{ type: types[index]!, id }] : []))
  return new Map(targets.map((target) => [keyOf(target), target]))
}

interface Reader extends Pick<DBProvider, 'get'> {
  /** Whether a read has found this record */
  hasFound(target: Target): boolean
}

/** Finding the type of an id in a union reads its record, which then needs no second read */
export function rememberReads(provider: Pick<DBProvider, 'get'>): Reader {
  const found = new Set<string>()
  return {
    async get(type, id) {
      const row = await provider.get(type, id)
      if (row) found.add(keyOf({ type, id }))
      return row
    },
    hasFound: (target) => found.has(keyOf(target)),
  }
}

/** Those that have a record */
export async function existing<T extends Target>(
  targets: T[],
  { get, hasFound }: Reader
): Promise<T[]> {
  const found: boolean[] = []
  const next = targets.entries()
  const lookup = async () => {
    for (const [index, target] of next)
      found[index] = hasFound(target) || (await get(target.type, target.id)) !== null
  }
  await Promise.all(Array.from({ length: Math.min(targets.length, MAX_LOOKUPS) }, lookup))
  return targets.filter((_, index) => found[index])
}

/**
 * Write a record, and let the relations follow the ids in its fields. `before` is the record as it
 * is stored, or null if this creates it. If a write fails, those before it are taken back.
 *
 * DB() writes no relation for a single `->`, since that would cost every creation more writes. Unless
 * `startSingle` is set, one that exists follows, but none is started.
 */
export async function writeFollowed(
  store: DBProvider,
  typeName: string,
  id: string,
  data: Row,
  entity: ParsedEntity | undefined,
  before: Row | null,
  { startSingle = false, reader }: { startSingle?: boolean | undefined; reader: Reader }
): Promise<Row> {
  const write = (provider: DBProvider) =>
    before ? provider.update(typeName, id, data) : provider.create(typeName, id, data)
  const fields = relationFields(entity, data)
  if (fields.length === 0) return write(store)

  const { get } = reader
  const after = { ...before, ...data }
  const changes = []
  for (const [name, field] of fields) {
    const old = await targetsOf(before ?? {}, name, field, get)
    const now = await targetsOf(after, name, field, get)
    const added = [...now].filter(([key]) => !old.has(key)).map(([, target]) => target)
    const removed = [...old].filter(([key]) => !now.has(key)).map(([, target]) => target)
    if (added.length + removed.length > 0) changes.push({ name, field, added, removed })
  }
  if (changes.length === 0) return write(store)

  const { provider, record, undo } = recordWrites(store)
  try {
    const result = await write(provider)
    for (const { name, field, added, removed } of changes) {
      const isFuzzy = field.operator === '~>'
      // A record that is new has none
      const rows = before ? await store.related(typeName, id, name) : []
      const related = new Set(rows.map((row) => targetKey(row, field)))
      const isRelated = (target: Target) => related.has(keyOf(target))
      const starts = isFuzzy || field.isArray || startSingle || removed.some(isRelated)
      const pending = (starts ? await existing(added, reader) : []).map(
        (target): PendingRelation => ({
          fieldName: name,
          targetType: target.type,
          targetId: target.id,
          ...(isFuzzy && { matchedType: target.type }),
        })
      )
      const target: Pick<DBProvider, 'create' | 'get' | 'relate'> = {
        get,
        async relate(...args) {
          const [, , , toType, toId] = args
          // One that is there already stays as it is
          if (isRelated({ type: toType, id: toId })) return
          record(`${typeName}/${id}.${name}`, () =>
            store.unrelate(typeName, id, name, toType, toId)
          )
          await store.relate(...args)
        },
        async create(type, edgeId, edge) {
          try {
            const row = await store.create(type, edgeId, edge)
            record(`${type}/${edgeId}`, () => store.delete(type, edgeId!))
            return row
          } catch (error) {
            if (!isEntityExistsError(error)) {
              // It can be stored all the same, or belong to another caller who came first
              record(`${type}/${edgeId}`, async () => {
                if (await store.get(type, edgeId!)) throw new Error('Cannot tell who made it')
              })
            }
            throw error
          }
        },
      }
      await writeRelations(
        target,
        typeName,
        id,
        isFuzzy ? [] : pending,
        isFuzzy ? pending : [],
        startSingle ? '_' : '-'
      )

      for (const { type, id: toId } of removed) {
        const edges: Array<[string, Row]> = []
        if (isFuzzy) {
          const relation = { from: typeName, name, to: type, fromId: id, toId }
          for (const edgeId of await edgeIdsOf(relation)) {
            const edge = await readEdge(store, edgeId)
            if (edge && isSameEdge(edge, relation)) edges.push([edgeId, edge])
          }
        }
        if (isRelated({ type, id: toId })) {
          const [, edge] = edges[0] ?? []
          const metadata = isFuzzy && {
            matchMode: 'fuzzy' as const,
            matchedType: type,
            ...(typeof edge?.['similarity'] === 'number' && { similarity: edge['similarity'] }),
          }
          record(`${typeName}/${id}.${name}`, async () => {
            // The deletion can have failed
            const rows = await store.related(typeName, id, name)
            if (rows.some((row) => targetKey(row, field) === keyOf({ type, id: toId }))) return
            await store.relate(typeName, id, name, type, toId, ...(metadata ? [metadata] : []))
          })
          await store.unrelate(typeName, id, name, type, toId)
        }
        for (const [edgeId, edge] of edges) {
          const { $id: _id, $type: _type, createdAt: _created, updatedAt: _updated, ...rest } = edge
          record(`Edge/${edgeId}`, async () => {
            if (!(await store.get('Edge', edgeId))) await store.create('Edge', edgeId, rest)
          })
          await store.delete('Edge', edgeId)
        }
      }
    }
    return result
  } catch (error) {
    throw await undo(error)
  }
}

/** Most providers refuse an id that is too long, so they cannot have the Edge */
async function readEdge(store: DBProvider, edgeId: string): Promise<Row | null> {
  try {
    return await store.get('Edge', edgeId)
  } catch (error) {
    if (error instanceof ValidationError) return null
    throw error
  }
}
