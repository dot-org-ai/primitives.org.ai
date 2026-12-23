/**
 * R2 Persistence Layer
 *
 * Provides backup, restore, and export functionality for digital-objects
 * using Cloudflare R2 object storage.
 */

import { ActionFinder, listed, removeRelation, sameRelation } from './every-page.js'
import type { Relation } from './every-page.js'
import { putThing } from './put-thing.js'
import { recordJSON, recordsJSON, toJSON } from './record-json.js'
import { decodeUpdate, encodeUpdate, type JSONUpdate } from './removed-fields.js'
import { DigitalObjectsError, ReplayGapError, ValidationError } from './errors.js'
import type {
  Action,
  DigitalObjectsProvider,
  ExportPage,
  Noun,
  NounDefinition,
  Thing,
  Verb,
  VerbDefinition,
} from './types.js'

// The root entry point also serves ordinary Node consumers. Expose only
// the operations used here so it works without ambient Worker declarations.
interface SnapshotBucket {
  /** Gives null if the condition fails */
  put(key: string, value: string, options?: { onlyIf: object }): Promise<unknown>
  get(
    key: string,
    options?: { range: { offset: number; length: number } }
  ): Promise<{ text(): Promise<string>; json<T>(): Promise<T> } | null>
  list(options: { prefix: string; cursor?: string; startAfter?: string }): Promise<{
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
  /** The position in the WAL up to which the snapshot covers it. Earlier versions left it out. */
  wal?: string
  namespace: string
  nouns: Noun[]
  verbs: Verb[]
  things: Thing<unknown>[]
  actions: Action<unknown>[]
}

/** What a restore or an import wrote */
export interface RestoreResult {
  nouns: number
  verbs: number
  things: number
  actions: number
  /**
   * How many records of a type that this version does not know were skipped, by type. Absent if there
   * were none. An unknown field of a snapshot counts its records if it is a list, and one if it is an
   * object. A long name is cut, and types that are then equal share a count.
   */
  skipped?: Record<string, number>
  /**
   * The version of a snapshot that a newer version of digital-objects made. What is new in it can be
   * lost, also if the counts look complete. Absent for a version that this one knows.
   */
  newerVersion?: number
}

export interface RestoreOptions {
  /**
   * Before anything is written, refuse records of a type that this version does not know, records
   * without a field that they need, and a snapshot of a newer version. The provider can still refuse
   * a record later, for example because it is too large. `NSClient` also refuses data that is no
   * object.
   */
  strict?: boolean
}

/**
 * WAL entry types
 */
export type WALEntry =
  | { type: 'defineNoun'; data: Noun; timestamp: number }
  | { type: 'defineVerb'; data: Verb; timestamp: number }
  | { type: 'create'; noun: string; id: string; data: unknown; timestamp: number }
  | {
      type: 'update'
      id: string
      data: unknown
      /** The fields that the update removes. appendWAL() adds those that are `undefined` in `data`. */
      remove?: string[] | undefined
      timestamp: number
    }
  | { type: 'delete'; id: string; timestamp: number }
  | {
      type: 'perform'
      /** The ID of the action. Without it, a replay can perform the action a second time. */
      id?: string | undefined
      verb: string
      subject?: string | undefined
      object?: string | undefined
      data?: unknown
      timestamp: number
    }
  | {
      /** `deleteAction()`. Holds the deleted action, since a restored action has another ID. */
      type: 'deleteAction'
      id: string
      verb: string
      subject?: string | undefined
      object?: string | undefined
      data?: unknown
      timestamp: number
    }
  /** `unrelate()`: deletes every action with exactly this subject, verb and object */
  | { type: 'unrelate'; subject: string; verb: string; object: string; timestamp: number }

export interface SnapshotOptions {
  /** Include timestamp in filename */
  timestamp?: boolean
}

export interface SnapshotResult {
  key: string
  size: number
  timestamp: number
  /** The position in the WAL up to which the snapshot covers it */
  wal: string
}

type Kinds = { things: Thing<unknown>; actions: Action<unknown> }

/** Without the fields that are null: NS gave null for an absent field, but does not accept it */
const present = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, field]) => field != null)) as T

const nounDefinition = ({ name, singular, plural, description, schema }: Noun): NounDefinition =>
  present({ name, singular, plural, description, schema })

const verbDefinition = ({ createdAt: _, ...definition }: Verb): VerbDefinition =>
  present(definition)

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

/** A place in the WAL: a time, and a count for entries that cannot have a time of their own */
interface Position {
  time: number
  count: number
}

interface WALObject extends Position {
  key: string
  /** Left by compaction. It holds the position of the last entry that is gone. */
  compacted: boolean
}

const START: Position = { time: 0, count: 0 }
const LAST_COUNT = 999_999
/** Keys have 13 digits for the time, enough until the year 2286. More would sort wrongly. */
const LAST_TIME = 9_999_999_999_999

const comparePositions = (a: Position, b: Position) => a.time - b.time || a.count - b.count

// Text of positions sorts like the positions, and after `<time>.json`, the key of earlier versions
const formatPosition = ({ time, count }: Position) =>
  `${String(time).padStart(13, '0')}_${String(count).padStart(6, '0')}`

function parsePosition(text: string): Position | undefined {
  const [, time, count] = /^(\d+(?:\.\d+)?)(?:_(\d+))?/.exec(text) ?? []
  if (time === undefined) return undefined
  // Earlier versions took a time in microseconds too. As text it sorts within its millisecond.
  const milliseconds = /^\d{14}/.test(time)
    ? `${time.slice(0, 13)}.${time.slice(13).replace('.', '')}`
    : time
  return { time: Number(milliseconds), count: Number(count ?? 0) }
}

/** What the WAL of a namespace holds, in the order of writing. With `from`, at least all since then. */
async function listWAL(r2: SnapshotBucket, namespace: string, from?: number): Promise<WALObject[]> {
  const prefix = `wal/${namespace}/`
  const objects: WALObject[] = []
  let cursor: string | undefined
  do {
    // R2 lists at most 1,000 objects at a time
    const page = await r2.list({
      prefix,
      ...(from !== undefined && { startAfter: prefix + String(from).padStart(13, '0') }),
      ...(cursor && { cursor }),
    })
    for (const { key } of page.objects) {
      const name = key.slice(prefix.length)
      const position = parsePosition(name)
      // A slash means another namespace, such as shop/eu for shop
      if (position && !name.includes('/'))
        objects.push({ ...position, key, compacted: name.endsWith('_compacted.json') })
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return objects.sort(
    (a, b) =>
      comparePositions(a, b) ||
      Number(a.compacted) - Number(b.compacted) ||
      (a.key < b.key ? -1 : 1)
  )
}

function requireNamespace(actual: string, namespace: string): void {
  if (actual !== namespace)
    throw new ValidationError(
      'The snapshot is of another namespace, so it does not cover this WAL',
      [{ field: 'namespace', message: `Expected ${namespace}, not ${actual}` }]
    )
}

/** Which entries a stored snapshot covers. Undefined if there is none, or if it does not say. */
async function readCoverage(
  r2: SnapshotBucket,
  namespace: string,
  key: string
): Promise<{ timestamp: number; wal: Position } | undefined> {
  // createSnapshot() writes these fields first, so the rest can stay in R2. A name in R2 has at most
  // 1,024 bytes, and JSON can need six for one of them.
  const head = await (await r2.get(key, { range: { offset: 0, length: 8_192 } }))?.text()
  const [, timestamp, wal, name] =
    /"timestamp":\s*(\d+),\s*"wal":\s*"([\d._]+)",\s*"namespace":\s*("(?:[^"\\]|\\.)*")/.exec(
      head ?? ''
    ) ?? []
  if (!wal || !name) return undefined
  requireNamespace(JSON.parse(name) as string, namespace)
  return { timestamp: Number(timestamp), wal: parsePosition(wal)! }
}

/** Each attempt sends the whole snapshot. More than one is needed only if another process has its time. */
const MAX_SNAPSHOT_ATTEMPTS = 10

const latestSnapshot = (namespace: string) => `snapshots/${namespace}/latest.json`

/** The stored snapshot that was made at this time, and which entries it covers */
async function snapshotAt(r2: SnapshotBucket, namespace: string, timestamp: number, wal?: string) {
  let found: { key: string; wal: Position } | undefined
  for (const key of [`snapshots/${namespace}/${timestamp}.json`, latestSnapshot(namespace)]) {
    const coverage = await readCoverage(r2, namespace, key)
    if (coverage?.timestamp !== timestamp) continue
    if (wal !== undefined && formatPosition(coverage.wal) !== wal) continue
    if (found && comparePositions(found.wal, coverage.wal) !== 0)
      throw new ValidationError(
        'Two snapshots have this timestamp. Pass the result of createSnapshot() instead.',
        [{ field: 'timestamp', message: `Both ${found.key} and ${key} have ${timestamp}` }]
      )
    found ??= { key, wal: coverage.wal }
  }
  return found
}

/** The namespaces and times of the last snapshots of this process, so that no two have the same */
const snapshotTimes: string[] = []

function snapshotTime(namespace: string): number {
  let time = Date.now()
  while (snapshotTimes.includes(`${time}/${namespace}`)) time++
  snapshotTimes.push(`${time}/${namespace}`)
  if (snapshotTimes.length > MAX_RECENT) snapshotTimes.shift()
  return time
}

/**
 * Create a complete snapshot of all data
 *
 * It is not a moment in time: what is written meanwhile may be in it or not. See `exportLines()`.
 * It covers the WAL entries that were there when it started.
 */
export async function createSnapshot(
  provider: DigitalObjectsProvider,
  r2: SnapshotBucket,
  namespace: string,
  options?: SnapshotOptions
): Promise<SnapshotResult> {
  let timestamp = snapshotTime(namespace)
  const wal = formatPosition((await listWAL(r2, namespace)).at(-1) ?? START)

  // Collect all data
  const [nouns, verbs] = await Promise.all([provider.listNouns(), provider.listVerbs()])

  const things = await collect(everything(provider, 'things', nouns))
  const actions = await collect(everything(provider, 'actions', nouns))

  // In this order, as readCoverage() needs it
  const serialized = () => {
    const head = JSON.stringify({ version: 1, timestamp, wal, namespace })
    const lists = Object.entries({ nouns, verbs, things, actions } satisfies Partial<Snapshot>)
    return `${head.slice(0, -1)},${lists
      .map(([kind, records]) => `"${kind}":${recordsJSON(records)}`)
      .join(',')}}`
  }

  let content = serialized()
  let key = latestSnapshot(namespace)
  if (options?.timestamp) {
    key = `snapshots/${namespace}/${timestamp}.json`
    // A snapshot of another process with the same time stays, and this one gets the next free time
    const onlyIf = new Headers({ 'If-None-Match': '*' })
    for (let attempt = 1; (await r2.put(key, content, { onlyIf })) === null; attempt++) {
      if (attempt === MAX_SNAPSHOT_ATTEMPTS)
        throw new DigitalObjectsError(
          `The snapshot was not stored after ${attempt} attempts. For each one the bucket said that ${key}, or the key before it, exists. Try again, and check that put() returns null only then.`,
          'SNAPSHOT_NOT_STORED'
        )
      timestamp = snapshotTime(namespace)
      key = `snapshots/${namespace}/${timestamp}.json`
      content = serialized()
    }
  } else {
    await r2.put(key, content)
  }

  return {
    key,
    size: content.length,
    timestamp,
    wal,
  }
}

/** Says in the error of `write` which record it was, as a restore has many */
async function naming<T>(record: string, write: () => Promise<T>): Promise<T> {
  try {
    return await write()
  } catch (error) {
    if (!(error instanceof Error) || error.message.startsWith(record)) throw error
    throw withMessage(error, `${record}: ${error.message}`)
  }
}

/** The error with another message, or one of its kind if its own cannot change */
function withMessage(error: Error, message: string): Error {
  try {
    error.message = message
    return error
  } catch {
    // A DOMException, such as a timeout, or a frozen error
    if (error instanceof DOMException) {
      const copy = new DOMException(message, error.name)
      return Object.defineProperty(copy, 'cause', { value: error, configurable: true })
    }
    try {
      const copy = new Error(message, { cause: error })
      Object.setPrototypeOf(copy, Object.getPrototypeOf(error) as object)
      // Define the fields, since the class can have a getter of the same name. Some are not
      // enumerable, such as the errors of an AggregateError.
      for (const key of Reflect.ownKeys(error)) {
        if (key === 'message' || key === 'stack' || key === 'cause') continue
        const enumerable = Object.prototype.propertyIsEnumerable.call(error, key)
        const value: unknown = Reflect.get(error, key)
        Object.defineProperty(copy, key, { value, enumerable, writable: true, configurable: true })
      }
      return copy
    } catch {
      return new Error(message, { cause: error })
    }
  }
}

/** The types of record that this version knows, and where a snapshot holds them */
const RECORDS = new Set(['noun', 'verb', 'thing', 'action'])
const SNAPSHOT_FIELDS = new Set(
  ['version', 'timestamp', 'wal', 'namespace'].concat([...RECORDS].map((type) => `${type}s`))
)

const invalid = (message: string) => new ValidationError(message, [{ field: 'data', message }])

const UNKNOWN = 'which this version of digital-objects does not know. Update it.'

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The name of a type that this version does not know. A file can hold anything there. */
function typeName(type: unknown): string {
  let name = 'a deeply nested value'
  try {
    name = typeof type === 'string' ? type : JSON.stringify(type) ?? 'undefined'
  } catch {
    // It needs more stack than there is
  }
  return name.length > 200 ? `${name.slice(0, 200)}…` : name
}

/**
 * Refuse a record without a field that it needs. An empty name or verb counts as none, although some
 * providers store it.
 */
function requireFields(type: string, record: unknown, at: string): void {
  const fields = isObject(record) ? record : {}
  const isText = (value: unknown) => typeof value === 'string' && value !== ''
  const refuse = (field: string, message: string): never => {
    throw new ValidationError(`${at}: the ${message}`, [{ field, message: 'Required' }])
  }
  const required = { noun: ['name'], verb: ['name'], thing: ['noun'], action: ['verb'] }[type] ?? []
  for (const field of required) if (!isText(fields[field])) refuse(field, `${type} has no ${field}`)
  if (type === 'thing') {
    if (fields['data'] === undefined) refuse('data', 'thing has no data')
    // Without any, it gets a new one
    if (fields['id'] !== undefined && !isText(fields['id'])) refuse('id', 'thing has no id')
  }
  if (type === 'action')
    for (const field of ['subject', 'object'])
      if (fields[field] != null && typeof fields[field] !== 'string')
        refuse(field, `${field} of the action is not an ID`)
}

const withSkipped = (stats: RestoreResult, skipped: Map<string, number>): RestoreResult =>
  skipped.size ? { ...stats, skipped: Object.fromEntries(skipped) } : stats

/**
 * Restore provider state from a snapshot
 *
 * If the provider refuses a record, for example because it is too large for this kind of storage, the
 * restore stops there, and the error names the record.
 */
export async function restoreSnapshot(
  provider: DigitalObjectsProvider,
  r2: SnapshotBucket,
  namespace: string,
  snapshotKey?: string,
  { strict = false }: RestoreOptions = {}
): Promise<RestoreResult> {
  const key = snapshotKey ?? latestSnapshot(namespace)
  const obj = await r2.get(key)

  if (!obj) {
    throw new Error(`Snapshot not found: ${key}`)
  }

  const snapshot = await obj.json<Snapshot>()
  if (!isObject(snapshot)) throw invalid(`${key} is not a snapshot`)
  const skipped = new Map<string, number>()
  for (const [field, value] of Object.entries(snapshot as Record<string, unknown>)) {
    if (SNAPSHOT_FIELDS.has(field) || typeof value !== 'object' || value === null) continue
    const count = Array.isArray(value) ? value.length : Math.min(1, Object.keys(value).length)
    if (!count) continue
    const type = typeName(field)
    if (strict) throw invalid(`${key} has records of the type "${type}", ${UNKNOWN}`)
    skipped.set(type, (skipped.get(type) ?? 0) + count)
  }
  const isNewer = snapshot.version > 1
  if (strict && isNewer)
    throw invalid(`${key} has version ${typeName(snapshot.version)}, ${UNKNOWN}`)
  for (const type of RECORDS) {
    const list = `${type}s`
    const records = (snapshot as Record<string, unknown>)[list]
    if (!Array.isArray(records)) throw invalid(`${key} has no list of ${list}`)
    if (!strict) continue
    for (const [i, record] of records.entries())
      requireFields(type, record, `Record ${i + 1} of "${list}" in ${key}`)
  }

  // Restore nouns
  for (const noun of snapshot.nouns) {
    await naming(`Noun "${noun.name}" of ${key}`, () => provider.defineNoun(nounDefinition(noun)))
  }

  // Restore verbs
  for (const verb of snapshot.verbs) {
    await naming(`Verb "${verb.name}" of ${key}`, () => provider.defineVerb(verbDefinition(verb)))
  }

  // Restore things
  for (const thing of snapshot.things) {
    await naming(`Thing "${thing.id}" of ${key}`, () =>
      putThing(provider, thing.noun, thing.data, thing.id)
    )
  }

  // Restore actions
  for (const action of snapshot.actions) {
    await naming(`Action "${action.id}" of ${key}`, () =>
      provider.perform(action.verb, action.subject, action.object, action.data)
    )
  }

  const { nouns, verbs, things, actions } = snapshot
  return withSkipped(
    {
      nouns: nouns.length,
      verbs: verbs.length,
      things: things.length,
      actions: actions.length,
      ...(isNewer && { newerVersion: snapshot.version }),
    },
    skipped
  )
}

/** Tells the entries of this process from others. Workers have no random numbers at load time. */
let writer: string | undefined
let appended = 0

/**
 * The last appends of this process, in the order of the calls. R2 can answer a later one first, and
 * neither then finds the other in the WAL. Limited, since a request that is cancelled never ends.
 */
const recent: {
  r2: SnapshotBucket
  namespace: string
  time: number
  position?: Position
}[] = []
const MAX_RECENT = 1_000

/**
 * Append an operation to the WAL
 *
 * Call it after the write itself is stored. An entry sorts after every entry whose append had
 * finished before, whoever wrote it and whatever the clocks say, so await each append before the
 * next write to the same records. Appends that run at the same time sort by timestamp, and those of
 * one process and one millisecond by the order of the calls.
 *
 * Each append first lists the entries that are later than its timestamp: one list for each 1,000 of
 * them, and at least one.
 */
export async function appendWAL(
  r2: SnapshotBucket,
  namespace: string,
  entry: WALEntry
): Promise<void> {
  const time = Math.trunc(entry.timestamp)
  if (!(time >= 0 && time <= LAST_TIME))
    throw new ValidationError('A WAL entry needs a timestamp', [
      { field: 'timestamp', message: 'Expected milliseconds since 1970, with at most 13 digits' },
    ])
  const json = toJSON(
    entry.type === 'update'
      ? { ...entry, ...encodeUpdate(decodeUpdate(entry as JSONUpdate)) }
      : entry
  )
  writer ??= crypto.randomUUID()
  const own = `_${writer}_`
  const call = String(++appended).padStart(12, '0')
  const current: (typeof recent)[number] = { r2, namespace, time }
  recent.push(current)
  if (recent.length > MAX_RECENT) recent.shift()

  let position: Position = { time, count: 0 }
  for (const last of await listWAL(r2, namespace, time)) {
    // A later call of this process that was faster
    const [, theirs] = last.key.split(own)
    if (theirs && theirs > call) continue
    if (comparePositions(last, position) < 0) continue
    position =
      last.count < LAST_COUNT && Number.isInteger(last.time)
        ? { time: last.time, count: last.count + 1 }
        : { time: Math.floor(last.time) + 1, count: 0 }
  }

  // Not before an earlier call of the same millisecond, and not after a later one. At the same
  // position, the number of the call decides.
  let later = !recent.includes(current)
  for (const other of recent) {
    if (other === current) later = true
    else if (
      other.position &&
      other.time === time &&
      other.namespace === namespace &&
      other.r2 === r2 &&
      (later
        ? comparePositions(other.position, position) < 0
        : comparePositions(other.position, position) > 0)
    )
      position = other.position
  }
  current.position = position
  await r2.put(`wal/${namespace}/${formatPosition(position)}${own}${call}.json`, json)
}

/** A snapshot, or what createSnapshot() returned for it */
type ReplayStart = Pick<Snapshot, 'timestamp' | 'wal'> &
  Partial<Pick<Snapshot, 'namespace' | 'actions'> & Pick<SnapshotResult, 'key'>>

/**
 * The actions in a snapshot, by ID. It can hold some that were logged after it started. None if it is
 * not stored any more: then an action can be performed twice, which is better than never.
 */
async function snapshotActions(
  r2: SnapshotBucket,
  namespace: string,
  { timestamp, wal, key, actions }: Partial<ReplayStart>
): Promise<Map<string, Relation>> {
  if (!actions && timestamp) {
    // latest.json can be another snapshot by now
    const stored = key ?? (await snapshotAt(r2, namespace, timestamp, wal))?.key
    const snapshot = stored && (await (await r2.get(stored))?.json<Snapshot>())
    if (snapshot && snapshot.timestamp === timestamp && (!wal || snapshot.wal === wal))
      actions = snapshot.actions
  }
  return new Map(actions?.map(({ id, subject, verb, object }) => [id, { subject, verb, object }]))
}

/**
 * Replay WAL entries on top of current state, in the order of writing
 *
 * Pass the restored snapshot, or the result of createSnapshot(), as `after` to replay what it does not
 * cover. Its timestamp alone works too, but snapshots of several processes can have the same one, and
 * the replay could then start at the wrong entry. Any other timestamp replays the entries whose time
 * is later.
 *
 * An action that the snapshot holds already, or that an earlier entry deletes, is not performed again,
 * if its entry has an `id`.
 *
 * A snapshot that ran while a thing was changed and then deleted does not hold it, so the replay
 * skips the change. If no later entry deletes or replaces the thing, an entry must be lost.
 *
 * A restored action has a new ID. To delete an action, the replay therefore takes one with the same
 * content, if the snapshot or an earlier entry has the ID that was deleted. Else it cannot tell
 * whether that action was the one, and reports the entry like a lost one.
 *
 * Await the append for an action before you delete it. If its entry is written only after its
 * `deleteAction` entry and after the start of a snapshot, the replay performs the action again,
 * without an error: the snapshot covers the deletion, which may be compacted by then.
 *
 * @returns How many entries were replayed or skipped
 * @throws ReplayGapError at the end, after all other entries, if an entry is lost. Every replay of the
 *   same entries throws it, also if nothing is wrong. A new snapshot ends that.
 * @throws DigitalObjectsError at an entry of a type that this version does not know. What comes
 *   before it is replayed. Update, restore the snapshot again, and replay.
 */
export async function replayWAL(
  provider: DigitalObjectsProvider,
  r2: SnapshotBucket,
  namespace: string,
  after?: number | ReplayStart
): Promise<number> {
  const start: Partial<ReplayStart> = typeof after === 'number' ? { timestamp: after } : after ?? {}
  const { timestamp, wal } = start
  if (start.namespace !== undefined) requireNamespace(start.namespace, namespace)
  else if (start.key) await readCoverage(r2, namespace, start.key)
  const covered = wal
    ? parsePosition(wal)
    : timestamp && (await snapshotAt(r2, namespace, timestamp))?.wal
  const entries = (await listWAL(r2, namespace)).filter(
    (entry) =>
      !entry.compacted &&
      (covered ? comparePositions(entry, covered) > 0 : !timestamp || entry.time > timestamp)
  )

  let loaded: ReturnType<typeof snapshotActions> | undefined
  /** The actions that the provider holds, by the IDs that they had when they were logged */
  const performed = () => (loaded ??= snapshotActions(r2, namespace, start))
  /** The actions that were deleted, and the entries that say so */
  const deleted = new Map<string, string>()
  const finder = new ActionFinder(provider)
  let replayed = 0
  let missing: ReplayGapError['missing'] = []

  for (const { key } of entries) {
    const obj = await r2.get(key)
    if (!obj) continue

    const entry = await obj.json<WALEntry>()
    const write = <T>(run: () => Promise<T>) =>
      naming(`WAL entry ${key}${'id' in entry && entry.id ? ` of "${entry.id}"` : ''}`, run)
    // This settles what the thing is, whatever came before
    if (entry.type === 'delete' || entry.type === 'create')
      missing = missing.filter(({ id }) => id !== entry.id)

    switch (entry.type) {
      case 'defineNoun':
        await write(() => provider.defineNoun(nounDefinition(entry.data)))
        break
      case 'defineVerb':
        await write(() => provider.defineVerb(verbDefinition(entry.data)))
        break
      case 'create':
        await write(() => putThing(provider, entry.noun, entry.data, entry.id))
        break
      case 'update':
        try {
          await write(() => provider.update(entry.id, decodeUpdate(entry as JSONUpdate)))
        } catch (error) {
          // An error that comes over RPC has lost its class
          if (await provider.get(entry.id)) throw error
          missing.push({ id: entry.id, key })
        }
        break
      case 'delete':
        await provider.delete(entry.id)
        break
      case 'perform':
        if (entry.id) {
          const removal = deleted.get(entry.id)
          if (removal) {
            // It was deleted before it was here, so an equal action is not the one that was meant
            missing = missing.filter(({ key }) => key !== removal)
            break
          }
          const actions = await performed()
          if (actions.has(entry.id)) break
          actions.set(entry.id, entry)
        }
        finder.performed(entry, {
          id: (
            await write(() => provider.perform(entry.verb, entry.subject, entry.object, entry.data))
          ).id,
          data: entry.data,
        })
        break
      case 'deleteAction': {
        // An append that is tried again can log it twice
        if (deleted.has(entry.id)) break
        deleted.set(entry.id, key)
        if (await provider.deleteAction(entry.id)) {
          finder.deleted(entry, entry.id)
          break
        }
        const known = (await performed()).has(entry.id)
        if (known ? !(await finder.delete(entry)) : await finder.find(entry))
          missing.push({ id: entry.id, key })
        break
      }
      case 'unrelate': {
        await removeRelation(provider, entry.subject, entry.verb, entry.object)
        finder.forget(entry)
        // The snapshot can hold one that was made after this. A later entry then makes it again.
        const actions = await performed()
        for (const [id, action] of actions) if (sameRelation(action, entry)) actions.delete(id)
        break
      }
      default:
        throw new DigitalObjectsError(
          `The WAL entry ${key} has the type ${JSON.stringify(
            (entry as { type?: unknown }).type
          )}, which this version of digital-objects does not know. Update it, restore the snapshot again, and replay.`,
          'UNKNOWN_WAL_ENTRY'
        )
    }

    replayed++
  }

  if (missing.length) throw new ReplayGapError(replayed, missing)
  return replayed
}

/**
 * Compact WAL by deleting the entries that a stored snapshot covers
 *
 * The snapshot is the one given, by result or by timestamp, or else the latest. With any other
 * timestamp, it deletes the entries before that time that the latest snapshot covers. Without a
 * snapshot, or with one of an earlier version, which does not say what it covers, it deletes nothing.
 * It refuses a snapshot of another namespace.
 */
export async function compactWAL(
  r2: SnapshotBucket,
  namespace: string,
  before?: number | Pick<SnapshotResult, 'key'>
): Promise<number> {
  let covered: Position | undefined
  let time = Infinity
  if (typeof before === 'object') {
    covered = (await readCoverage(r2, namespace, before.key))?.wal
  } else {
    if (before) covered = (await snapshotAt(r2, namespace, before))?.wal
    if (!covered) {
      covered = (await readCoverage(r2, namespace, latestSnapshot(namespace)))?.wal
      if (before) time = before
    }
  }
  if (!covered) return 0

  const objects = await listWAL(r2, namespace)
  const old = objects.filter(
    (object) => comparePositions(object, covered) <= 0 && object.time < time
  )
  const last = old.at(-1)
  if (!last) return 0
  if (old.length === objects.length) {
    // Something must stay to tell a writer whose clock is behind where the WAL ended. A marker comes
    // after the entries of its position, so one that is not last has a later object to replace it.
    if (last.compacted) {
      old.pop()
    } else {
      // z: after every writer, so that a list that is under way finds the marker or the entry
      await r2.put(
        `wal/${namespace}/${formatPosition(last)}_z_compacted.json`,
        JSON.stringify({ type: 'compacted' })
      )
    }
  }

  // R2 deletes at most 1,000 objects at a time
  for (let i = 0; i < old.length; i += 1000)
    await r2.delete(old.slice(i, i + 1000).map(({ key }) => key))

  return old.filter(({ compacted }) => !compacted).length
}

const line = (type: string, record: object) => `{"type":"${type}","data":${recordJSON(record)}}`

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
  for (const data of nouns) yield line('noun', data)
  for (const data of await provider.listVerbs()) yield line('verb', data)
  for await (const data of everything(provider, 'things', nouns)) yield line('thing', data)
  for await (const data of everything(provider, 'actions', nouns)) yield line('action', data)
}

/**
 * Export all data as JSONL in one string. See `exportLines()` for what it holds.
 */
export async function exportJSONL(provider: DigitalObjectsProvider): Promise<string> {
  return (await collect(exportLines(provider))).join('\n')
}

function parseLine(line: string, at: string): { type: string; data: unknown } {
  let entry: unknown
  try {
    entry = JSON.parse(line)
  } catch (error) {
    // Its message quotes the line, which can hold private data
    throw error instanceof SyntaxError ? new SyntaxError(`${at} is not valid JSON`) : error
  }
  if (!isObject(entry) || (RECORDS.has(entry['type'] as string) && !isObject(entry['data'])))
    throw invalid(`${at} is not a record`)
  return entry as { type: string; data: unknown }
}

/** The records of the lines that are not empty, and where each is. Adds every line to `read`. */
async function* parseLines(lines: Iterable<string> | AsyncIterable<string>, read?: string[]) {
  let number = 0
  for await (const line of lines) {
    const at = `Line ${++number}`
    // A file can start with a byte order mark, and a stream can give its lines as Buffers
    const text = String(line).trim()
    read?.push(text)
    if (text) yield { at, entry: parseLine(text, at) }
  }
}

/**
 * Import data from JSONL format, or from its lines, such as those of `exportLines()`
 *
 * With `strict`, it checks every line before it writes anything. It then holds the lines of a stream
 * in memory, and stops reading at the first one that it refuses.
 */
export async function importJSONL(
  provider: DigitalObjectsProvider,
  jsonl: string | AsyncIterable<string>,
  { strict = false }: RestoreOptions = {}
): Promise<RestoreResult> {
  const stats = { nouns: 0, verbs: 0, things: 0, actions: 0 }
  const skipped = new Map<string, number>()

  let lines = typeof jsonl === 'string' ? jsonl.split('\n') : jsonl
  if (strict) {
    const checked: string[] = []
    for await (const { at, entry } of parseLines(lines, checked)) {
      if (!RECORDS.has(entry.type))
        throw invalid(`${at} has the type "${typeName(entry.type)}", ${UNKNOWN}`)
      requireFields(entry.type, entry.data, at)
    }
    lines = checked
  }

  for await (const { at, entry } of parseLines(lines)) {
    switch (entry.type) {
      case 'noun': {
        const noun = entry.data as Noun
        await naming(`${at}, noun "${noun.name}"`, () => provider.defineNoun(nounDefinition(noun)))
        stats.nouns++
        break
      }
      case 'verb': {
        const verb = entry.data as Verb
        await naming(`${at}, verb "${verb.name}"`, () => provider.defineVerb(verbDefinition(verb)))
        stats.verbs++
        break
      }
      case 'thing': {
        const thing = entry.data as Thing
        await naming(`${at}, thing "${thing.id}"`, () =>
          putThing(provider, thing.noun, thing.data, thing.id)
        )
        stats.things++
        break
      }
      case 'action': {
        const action = entry.data as Action
        await naming(`${at}, action "${action.id}"`, () =>
          provider.perform(action.verb, action.subject, action.object, action.data)
        )
        stats.actions++
        break
      }
      default: {
        const type = typeName(entry.type)
        skipped.set(type, (skipped.get(type) ?? 0) + 1)
      }
    }
  }

  return withSkipped(stats, skipped)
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
  key: string,
  options?: RestoreOptions
): Promise<RestoreResult> {
  const obj = await r2.get(key)
  if (!obj) {
    throw new Error(`File not found: ${key}`)
  }

  const jsonl = await obj.text()
  return importJSONL(provider, jsonl, options)
}
