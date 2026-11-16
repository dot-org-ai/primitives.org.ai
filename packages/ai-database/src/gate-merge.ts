/**
 * Merge one record into another: re-point every relationship, keep the
 * source as an alias, and log the merge so it can be undone.
 *
 * A reconcile decision "A is the same as B" becomes:
 *
 * - every relationship naming A (either end) now names B, atomically in the
 *   store; one that would duplicate a relationship B already has is removed
 *   (collapsed) instead
 * - B records A's name as an alias (`alsoRecordedAs`), so the next proposal
 *   of A's wording finds B; A is kept, marked `mergedInto: B`
 * - a `Merge` record (the decision log) lists exactly what moved and what
 *   collapsed, so {@link undoMerge} restores the graph as it was
 *
 * @packageDocumentation
 */

import type { DBProvider } from './schema/provider.js'
import { keySlug } from './natural-key.js'

/** One relationship as it was before a re-point (endpoints as stored). */
export interface RelationshipChange {
  from: string
  relation: string
  to: string
  /** The store's own row id, when it has one (Postgres actions). */
  id?: string
  /** The full stored row, for a collapsed relationship (to re-insert it on undo). */
  row?: Record<string, unknown>
}

/** What a re-point did. */
export interface RepointResult {
  /** Relationships that now name the target instead of the source. */
  moved: RelationshipChange[]
  /** Relationships removed because the target already had the same one. */
  collapsed: RelationshipChange[]
}

/** A store that can re-point relationships atomically. */
export interface RepointStore {
  /** Re-point every relationship naming `fromId` (either end) to `toId`, atomically. */
  repoint(type: string, fromId: string, toId: string): Promise<RepointResult>
  /** Put back exactly what a {@link repoint} changed. */
  restoreRelationships(
    type: string,
    fromId: string,
    toId: string,
    result: RepointResult
  ): Promise<void>
}

export function hasRepoint(provider: unknown): provider is RepointStore {
  return (
    !!provider &&
    typeof (provider as RepointStore).repoint === 'function' &&
    typeof (provider as RepointStore).restoreRelationships === 'function'
  )
}

export const MERGE_TYPE = 'Merge'

/** The log row for one merge. Scalar fields only, so it reads as a TSV row. */
export interface MergeRecord {
  $id: string
  type: string
  from: string
  into: string
  /** JSON of {@link RepointResult.moved}. */
  moved: string
  /** JSON of {@link RepointResult.collapsed}. */
  collapsed: string
  movedCount: number
  collapsedCount: number
  /** The alias added to the target, if it was not there already. */
  aliasAdded?: string
  reason?: string
  /** The decision this merge applies (a Decision record id). */
  decision?: string
  decidedBy: string
  status: 'applied' | 'undone'
  at: string
  undoneBy?: string
  undoneAt?: string
}

export interface MergeOptions {
  type: string
  from: string
  into: string
  decidedBy: string
  reason?: string
  decision?: string
  /** The alias field on the target (default `alsoRecordedAs`, a comma list). */
  aliasField?: string
  mergeType?: string
  now?: () => string
}

export function mergeId(type: string, from: string, into: string): string {
  return `merge_${keySlug(type)}_${keySlug(from).slice(0, 48)}_${keySlug(into).slice(0, 48)}`
}

function aliasList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String)
  if (typeof value === 'string' && value.trim()) return value.split(/,\s*/)
  return []
}

/**
 * Merge `from` into `into`: re-point relationships (atomic in the store),
 * record the alias, mark the source, and write the Merge record.
 */
export async function mergeRecords(
  provider: DBProvider,
  options: MergeOptions
): Promise<MergeRecord> {
  if (!hasRepoint(provider))
    throw new Error('mergeRecords: this provider cannot re-point relationships')
  const { type, from, into } = options
  if (from === into) throw new Error('mergeRecords: a record cannot be merged into itself')
  const source = await provider.get(type, from)
  const target = await provider.get(type, into)
  if (!source) throw new Error(`mergeRecords: ${type} ${from} not found`)
  if (!target) throw new Error(`mergeRecords: ${type} ${into} not found`)
  const field = options.aliasField ?? 'alsoRecordedAs'
  const now = options.now ?? (() => new Date().toISOString())

  const result = await provider.repoint(type, from, into)

  const alias = String(source['name'] ?? from)
  const aliases = aliasList(target[field])
  const aliasAdded = aliases.some((a) => a.toLowerCase() === alias.toLowerCase())
    ? undefined
    : alias
  if (aliasAdded)
    await provider.update(type, into, { [field]: [...aliases, aliasAdded].join(', ') })
  await provider.update(type, from, { mergedInto: into })

  const record: MergeRecord = {
    $id: mergeId(type, from, into),
    type,
    from,
    into,
    moved: JSON.stringify(result.moved),
    collapsed: JSON.stringify(result.collapsed),
    movedCount: result.moved.length,
    collapsedCount: result.collapsed.length,
    ...(aliasAdded ? { aliasAdded } : {}),
    ...(options.reason ? { reason: options.reason } : {}),
    ...(options.decision ? { decision: options.decision } : {}),
    decidedBy: options.decidedBy,
    status: 'applied',
    at: now(),
  }
  const mergeType = options.mergeType ?? MERGE_TYPE
  const { $id, ...data } = record
  if (await provider.get(mergeType, $id)) await provider.update(mergeType, $id, data)
  else await provider.create(mergeType, $id, data)
  return record
}

/** Undo a merge from its log row: restore the relationships, the alias and the source. */
export async function undoMerge(
  provider: DBProvider,
  id: string,
  options: { by: string; aliasField?: string; mergeType?: string; now?: () => string }
): Promise<MergeRecord> {
  if (!hasRepoint(provider))
    throw new Error('undoMerge: this provider cannot re-point relationships')
  const mergeType = options.mergeType ?? MERGE_TYPE
  const row = (await provider.get(mergeType, id)) as unknown as MergeRecord | null
  if (!row) throw new Error(`undoMerge: no merge ${id}`)
  if (row.status !== 'applied') throw new Error(`undoMerge: merge ${id} is ${row.status}`)
  const field = options.aliasField ?? 'alsoRecordedAs'
  await provider.restoreRelationships(row.type, row.from, row.into, {
    moved: JSON.parse(row.moved) as RelationshipChange[],
    collapsed: JSON.parse(row.collapsed) as RelationshipChange[],
  })
  if (row.aliasAdded) {
    const target = await provider.get(row.type, row.into)
    if (target) {
      const kept = aliasList(target[field]).filter((a) => a !== row.aliasAdded)
      await provider.update(row.type, row.into, { [field]: kept.join(', ') })
    }
  }
  await provider.update(row.type, row.from, { mergedInto: '' })
  const undone: MergeRecord = {
    ...row,
    $id: id,
    status: 'undone',
    undoneBy: options.by,
    undoneAt: (options.now ?? (() => new Date().toISOString()))(),
  }
  const { $id: _id, $type: _t, ...data } = undone as MergeRecord & { $type?: string }
  await provider.update(mergeType, id, data)
  return undone
}
