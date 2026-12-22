/**
 * R2 Persistence Layer
 *
 * Provides backup, restore, and export functionality for digital-objects
 * using Cloudflare R2 object storage.
 */

import { putThing } from './put-thing.js'
import { DEFAULT_LIMIT } from './types.js'
import type { DigitalObjectsProvider, ExportPage, Noun, Verb, Thing, Action } from './types.js'

// The root entry point also serves ordinary Node consumers. Expose only
// the operations used here so it works without ambient Worker declarations.
interface SnapshotBucket {
  put(key: string, value: string): Promise<unknown>
  get(key: string): Promise<{ text(): Promise<string>; json<T>(): Promise<T> } | null>
  list(options: { prefix: string; cursor?: string }): Promise<{
    objects: readonly { key: string }[]
    truncated?: boolean
    cursor?: string
  }>
  delete(keys: string[]): Promise<void>
}

/**
 * Snapshot data structure
 */
export interface Snapshot {
  version: number
  timestamp: number
  namespace: string
  nouns: Noun[]
  verbs: Verb[]
  things: Thing<unknown>[]
  actions: Action<unknown>[]
}

/**
 * WAL entry types
 */
export type WALEntry =
  | { type: 'defineNoun'; data: Noun; timestamp: number }
  | { type: 'defineVerb'; data: Verb; timestamp: number }
  | { type: 'create'; noun: string; id: string; data: unknown; timestamp: number }
  | { type: 'update'; id: string; data: unknown; timestamp: number }
  | { type: 'delete'; id: string; timestamp: number }
  | {
      type: 'perform'
      verb: string
      subject?: string
      object?: string
      data?: unknown
      timestamp: number
    }

export interface SnapshotOptions {
  /** Include timestamp in filename */
  timestamp?: boolean
}

export interface SnapshotResult {
  key: string
  size: number
  timestamp: number
}

type Kinds = { things: Thing<unknown>; actions: Action<unknown> }

/** Everything of one kind in a provider without `exportPage()`, through its ordinary methods */
async function* listed<Item extends { id: string }>(
  read: (page: { limit: number; offset: number }) => Promise<Item[]>
): AsyncGenerator<Item> {
  const size = DEFAULT_LIMIT
  let last: Item | undefined
  for (let offset = 0; ; ) {
    // Read the last record again: if it has moved, others have too, and some would be missed
    const page = await read(
      last ? { limit: size + 1, offset: offset - 1 } : { limit: size, offset }
    )
    if (last && page.shift()?.id !== last.id)
      throw new Error('The records changed during the export. Export again while nothing writes.')
    // A short page does not mean the end: the provider can have a lower limit of its own
    if (!page.length) return
    yield* page
    offset += page.length
    last = page.at(-1)
  }
}

/** All things or all actions, a page at a time */
async function* everything<Kind extends keyof Kinds>(
  provider: DigitalObjectsProvider,
  kind: Kind,
  nouns: Noun[]
): AsyncGenerator<Kinds[Kind]> {
  if (provider.exportPage) {
    let after: number | undefined
    do {
      const page = (await provider.exportPage(kind as 'things', after)) as ExportPage<Kinds[Kind]>
      yield* page.items
      after = page.next
    } while (after !== undefined)
  } else if (kind === 'actions') {
    yield* listed((page) => provider.listActions(page)) as AsyncGenerator<Kinds[Kind]>
  } else {
    for (const { name } of nouns)
      yield* listed((page) => provider.list(name, page)) as AsyncGenerator<Kinds[Kind]>
  }
}

async function collect<Item>(items: AsyncIterable<Item>): Promise<Item[]> {
  const all: Item[] = []
  for await (const item of items) all.push(item)
  return all
}

/** The WAL entries of a namespace, oldest first */
async function listWAL(r2: SnapshotBucket, namespace: string) {
  const entries: { key: string; timestamp: number }[] = []
  let cursor: string | undefined
  do {
    // R2 lists at most 1,000 objects at a time
    const page = await r2.list({ prefix: `wal/${namespace}/`, ...(cursor && { cursor }) })
    for (const { key } of page.objects) {
      entries.push({
        key,
        timestamp: parseInt(key.split('/').pop()?.replace('.json', '') ?? '0'),
      })
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return entries.sort((a, b) => a.timestamp - b.timestamp)
}

/**
 * Create a complete snapshot of all data
 *
 * It is not a moment in time: what is written meanwhile may be in it or not. See `exportLines()`.
 */
export async function createSnapshot(
  provider: DigitalObjectsProvider,
  r2: SnapshotBucket,
  namespace: string,
  options?: SnapshotOptions
): Promise<SnapshotResult> {
  const timestamp = Date.now()

  // Collect all data
  const [nouns, verbs] = await Promise.all([provider.listNouns(), provider.listVerbs()])

  const things = await collect(everything(provider, 'things', nouns))
  const actions = await collect(everything(provider, 'actions', nouns))

  const snapshot: Snapshot = {
    version: 1,
    timestamp,
    namespace,
    nouns,
    verbs,
    things,
    actions,
  }

  const content = JSON.stringify(snapshot, null, 2)
  const key = options?.timestamp
    ? `snapshots/${namespace}/${timestamp}.json`
    : `snapshots/${namespace}/latest.json`

  await r2.put(key, content)

  return {
    key,
    size: content.length,
    timestamp,
  }
}

/**
 * Restore provider state from a snapshot
 */
export async function restoreSnapshot(
  provider: DigitalObjectsProvider,
  r2: SnapshotBucket,
  namespace: string,
  snapshotKey?: string
): Promise<void> {
  const key = snapshotKey ?? `snapshots/${namespace}/latest.json`
  const obj = await r2.get(key)

  if (!obj) {
    throw new Error(`Snapshot not found: ${key}`)
  }

  const snapshot = await obj.json<Snapshot>()

  // Restore nouns
  for (const noun of snapshot.nouns) {
    await provider.defineNoun({
      name: noun.name,
      singular: noun.singular,
      plural: noun.plural,
      description: noun.description,
      schema: noun.schema,
    })
  }

  // Restore verbs
  for (const verb of snapshot.verbs) {
    await provider.defineVerb({
      name: verb.name,
      action: verb.action,
      act: verb.act,
      activity: verb.activity,
      event: verb.event,
      reverseBy: verb.reverseBy,
      inverse: verb.inverse,
      description: verb.description,
    })
  }

  // Restore things
  for (const thing of snapshot.things) {
    await putThing(provider, thing.noun, thing.data, thing.id)
  }

  // Restore actions
  for (const action of snapshot.actions) {
    await provider.perform(action.verb, action.subject, action.object, action.data)
  }
}

/**
 * Append an operation to the WAL
 */
export async function appendWAL(
  r2: SnapshotBucket,
  namespace: string,
  entry: WALEntry
): Promise<void> {
  const key = `wal/${namespace}/${entry.timestamp}.json`
  await r2.put(key, JSON.stringify(entry))
}

/**
 * Replay WAL entries on top of current state
 */
export async function replayWAL(
  provider: DigitalObjectsProvider,
  r2: SnapshotBucket,
  namespace: string,
  afterTimestamp?: number
): Promise<number> {
  const entries = (await listWAL(r2, namespace)).filter(
    (e) => !afterTimestamp || e.timestamp > afterTimestamp
  )

  let replayed = 0

  for (const { key } of entries) {
    const obj = await r2.get(key)
    if (!obj) continue

    const entry = await obj.json<WALEntry>()

    switch (entry.type) {
      case 'defineNoun':
        await provider.defineNoun(entry.data)
        break
      case 'defineVerb':
        await provider.defineVerb(entry.data)
        break
      case 'create':
        await putThing(provider, entry.noun, entry.data, entry.id)
        break
      case 'update':
        await provider.update(entry.id, entry.data as Record<string, unknown>)
        break
      case 'delete':
        await provider.delete(entry.id)
        break
      case 'perform':
        await provider.perform(entry.verb, entry.subject, entry.object, entry.data)
        break
    }

    replayed++
  }

  return replayed
}

/**
 * Compact WAL by deleting entries older than the latest snapshot
 */
export async function compactWAL(
  r2: SnapshotBucket,
  namespace: string,
  beforeTimestamp?: number
): Promise<number> {
  const toDelete = (await listWAL(r2, namespace))
    .filter(({ timestamp }) => !beforeTimestamp || timestamp < beforeTimestamp)
    .map(({ key }) => key)

  // R2 deletes at most 1,000 objects at a time
  for (let i = 0; i < toDelete.length; i += 1000) await r2.delete(toDelete.slice(i, i + 1000))

  return toDelete.length
}

/**
 * Export all data as JSONL (JSON Lines), one line at a time, so that it need not fit in memory
 *
 * Every noun, verb, thing and action that stays from start to end is exported exactly once. The
 * export is not a moment in time: of what is created, changed or deleted meanwhile, it may hold the
 * old state, the new one or neither, and an action may name a thing that it lacks. Stop the writes
 * first if the export must be consistent.
 */
export async function* exportLines(provider: DigitalObjectsProvider): AsyncGenerator<string> {
  const nouns = await provider.listNouns()
  for (const data of nouns) yield JSON.stringify({ type: 'noun', data })
  for (const data of await provider.listVerbs()) yield JSON.stringify({ type: 'verb', data })
  for await (const data of everything(provider, 'things', nouns))
    yield JSON.stringify({ type: 'thing', data })
  for await (const data of everything(provider, 'actions', nouns))
    yield JSON.stringify({ type: 'action', data })
}

/**
 * Export all data as JSONL in one string. See `exportLines()` for what it holds.
 */
export async function exportJSONL(provider: DigitalObjectsProvider): Promise<string> {
  return (await collect(exportLines(provider))).join('\n')
}

/**
 * Import data from JSONL format, or from its lines, such as those of `exportLines()`
 */
export async function importJSONL(
  provider: DigitalObjectsProvider,
  jsonl: string | AsyncIterable<string>
): Promise<{ nouns: number; verbs: number; things: number; actions: number }> {
  const stats = { nouns: 0, verbs: 0, things: 0, actions: 0 }

  const lines = typeof jsonl === 'string' ? jsonl.trim().split('\n').filter(Boolean) : jsonl

  for await (const line of lines) {
    const entry = JSON.parse(line) as { type: string; data: unknown }

    switch (entry.type) {
      case 'noun': {
        const noun = entry.data as Noun
        await provider.defineNoun({
          name: noun.name,
          singular: noun.singular,
          plural: noun.plural,
          description: noun.description,
          schema: noun.schema,
        })
        stats.nouns++
        break
      }
      case 'verb': {
        const verb = entry.data as Verb
        await provider.defineVerb({
          name: verb.name,
          action: verb.action,
          act: verb.act,
          activity: verb.activity,
          event: verb.event,
          reverseBy: verb.reverseBy,
          inverse: verb.inverse,
          description: verb.description,
        })
        stats.verbs++
        break
      }
      case 'thing': {
        const thing = entry.data as Thing
        await putThing(provider, thing.noun, thing.data, thing.id)
        stats.things++
        break
      }
      case 'action': {
        const action = entry.data as Action
        await provider.perform(action.verb, action.subject, action.object, action.data)
        stats.actions++
        break
      }
    }
  }

  return stats
}

/**
 * Export to R2 as JSONL
 */
export async function exportToR2(
  provider: DigitalObjectsProvider,
  r2: SnapshotBucket,
  key: string
): Promise<{ key: string; size: number }> {
  const jsonl = await exportJSONL(provider)
  await r2.put(key, jsonl)
  return { key, size: jsonl.length }
}

/**
 * Import from R2 JSONL file
 */
export async function importFromR2(
  provider: DigitalObjectsProvider,
  r2: SnapshotBucket,
  key: string
): Promise<{ nouns: number; verbs: number; things: number; actions: number }> {
  const obj = await r2.get(key)
  if (!obj) {
    throw new Error(`File not found: ${key}`)
  }

  const jsonl = await obj.text()
  return importJSONL(provider, jsonl)
}
