/**
 * Workflows that are stored in a Durable Object and outlive its memory.
 *
 * A hosted workflow has no handler functions, because none can be called in the Worker of a
 * client. It is therefore plain data. Its timers are due times, which the alarm of the
 * object acts on, so they do not need the object to stay in memory.
 */

import { isTooLarge, tooLarge } from 'digital-objects/scope'
import { getNextCronDate, getNextCronDateInZone, parseCron } from '../cron-parser.js'
import { assertConvertible, intervalToMs, toCron } from '../every.js'
import { getLogger } from '../logger.js'
import { thrownError } from '@org.ai/types'
import type { HandlerFailure } from '../runtime.js'
import type { ScheduleInterval, WorkflowHistoryEntry } from '../types.js'
import { parseEvent, scheduleName } from '../workflow.js'
import {
  WorkflowEntry,
  notify,
  type Failure,
  type PendingEvent,
  type SerializableWorkflowDefinition,
  type WorkflowErrorRecord,
  type WorkflowRegistry,
  type WorkflowSummary,
} from './workflow-entry.js'

// Older entries are dropped, so that a workflow cannot fill the memory of the object. A
// Durable Object has 128 MB, and one RPC message can carry 32 MB.
export const MAX_HISTORY = 10_000
export const MAX_HISTORY_BYTES = 10_000_000

/** When the loaded workflows exceed this, those that were not used lately are released. */
const MAX_LOADED_BYTES = 32_000_000

/** How much `pages()` gives at a time, or one workflow if that is more */
const PAGE_BYTES = 8_000_000

/** What a workflow without any data takes, roughly */
const EMPTY_BYTES = 4000

/** Roughly the memory that a structured-cloneable value takes */
function sizeOf(value: unknown, seen = new Set<object>()): number {
  if (typeof value === 'string') return 16 + value.length * (/[\u0100-\uffff]/.test(value) ? 2 : 1)
  if (typeof value !== 'object' || value === null) return 8
  if (seen.has(value)) return 8
  seen.add(value)
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return 64 + value.byteLength
  let size = 32
  if (value instanceof Map || value instanceof Set) {
    for (const [key, item] of value.entries()) size += sizeOf(key, seen) + sizeOf(item, seen)
  } else if (Array.isArray(value)) {
    for (const item of value) size += 8 + sizeOf(item, seen)
  } else {
    for (const [key, item] of Object.entries(value)) size += sizeOf(key) + sizeOf(item, seen)
  }
  return size
}

/** An alarm cannot be set for a later time */
const MAX_DUE = Date.UTC(2189, 0)

/** When a schedule runs next. Undefined if it never does. */
interface Timing {
  next: number | undefined
  /** The converted description of a natural schedule */
  cron?: string
}

/** The failure of a schedule that could not be converted, the only kind there is here */
interface ConversionFailure extends HandlerFailure {
  index: number
}

/** Everything about a workflow except its history and delayed events, which have own keys */
interface StoredWorkflow {
  name: string
  declared: SerializableWorkflowDefinition | undefined
  initialContext: Record<string, unknown> | undefined
  context: Record<string, unknown>
  current: string | undefined
  createdAt: number
  started: boolean
  paused: boolean
  startedAt: number | undefined
  timings: Timing[]
  failures: { record: WorkflowErrorRecord; index: number | undefined }[]
  eventsEmitted: number
  eventsProcessed: number
  errorCount: number
  lastEventAt: Date | null
}

function nextCron(expression: string, timezone: string | undefined, from: number) {
  const cron = parseCron(expression)
  const date = new Date(from)
  const next =
    timezone === undefined
      ? getNextCronDate(cron, date)
      : getNextCronDateInZone(cron, timezone, date)
  if (!next) getLogger().warn(`[cron] Could not calculate next run for ${expression}`)
  return next?.getTime()
}

/** The next run after `now`. Runs that were missed since `due` are left out. */
function nextRun(interval: ScheduleInterval, due: number, now: number, cron?: string) {
  if (interval.type === 'cron') return nextCron(interval.expression, interval.timezone, now)
  if (interval.type === 'natural') return nextCron(cron!, undefined, now)
  const ms = intervalToMs(interval)
  const next = due + ms * (Math.floor((now - due) / ms) + 1)
  return next < MAX_DUE ? Math.max(Math.ceil(next), now + 1) : undefined
}

export class HostedWorkflow extends WorkflowEntry {
  #timings: Timing[] = []
  /** Identity of the latest start, so that a conversion begun before it is ignored */
  #start: object = {}
  /** Calls to listeners, held until the change they report is stored */
  #outbox: (() => unknown)[] = []

  constructor(...args: ConstructorParameters<typeof WorkflowEntry>) {
    super(...args)
    if (args[2]?.db) throw new Error('A hosted workflow cannot use a database of its client')
  }

  override schedule(event: string, data: unknown, delayMs: number): string {
    if (Date.now() + delayMs >= MAX_DUE) {
      throw new Error(`Invalid delay: ${delayMs}. It must end before the year 2189`)
    }
    return super.schedule(event, data, delayMs)
  }

  get delayed(): ReadonlyMap<string, PendingEvent> {
    return this.pending
  }

  get history(): WorkflowHistoryEntry[] {
    return this.instance.state.history
  }

  /** The time at which `runDue()` has something to do */
  get due(): number | undefined {
    if (this.paused) return undefined
    const times = [...this.pending.values()].map((event) => event.scheduledFor.getTime())
    if (this.started) times.push(...this.#timings.flatMap(({ next }) => next ?? []))
    return times.length ? times.reduce((a, b) => Math.min(a, b)) : undefined
  }

  /**
   * Send the delayed events and run the schedules that are due, each schedule once.
   * Returns true if there are natural schedules to convert first.
   */
  runDue(now: number): boolean {
    let unconverted = false
    for (const { id, event, data, scheduledFor } of this.pendingEvents()) {
      if (scheduledFor.getTime() > now) break
      this.pending.delete(id)
      this.instance.$.send(event, data)
    }
    this.#eachDue(now, (timing, interval) => {
      if (interval.type === 'natural' && !timing.cron) {
        unconverted = true
        return
      }
      this.history.push({ type: 'schedule', name: scheduleName(interval), timestamp: Date.now() })
      timing.next = nextRun(interval, timing.next!, now, timing.cron)
    })
    return unconverted
  }

  /** Convert natural schedules that `start()` left to the alarm, so that it need not wait. */
  async convertDue(now: number): Promise<void> {
    const conversions: Promise<void>[] = []
    this.#eachDue(now, (timing, { type }, index) => {
      if (type !== 'natural' || timing.cron) return
      const start = this.#start
      const failed = (error: unknown) => {
        if (this.#start !== start) return
        this.#timings[index] = { next: undefined }
        this.fail(this.#conversionFailure(index, error))
      }
      conversions.push(this.#convert(index).catch(failed))
    })
    await Promise.all(conversions)
  }

  /** Make the calls to listeners that waited for storage. */
  flush(): void {
    for (const call of this.#outbox.splice(0)) notify(call)
  }

  // ==================== Storage ====================

  toStored(): StoredWorkflow {
    return {
      name: this.name,
      declared: this.declared,
      initialContext: this.initialContext,
      context: this.instance.state.context,
      current: this.instance.state.current,
      createdAt: this.createdAt,
      started: this.started,
      paused: this.paused,
      startedAt: this.startedAt,
      timings: this.#timings,
      failures: this.failures.map(({ record, source }) => ({
        record,
        index: (source as ConversionFailure | undefined)?.index,
      })),
      eventsEmitted: this.eventsEmitted,
      eventsProcessed: this.eventsProcessed,
      errorCount: this.errorCount,
      lastEventAt: this.lastEventAt,
    }
  }

  static fromStored(id: string, stored: StoredWorkflow): HostedWorkflow {
    const { name, declared, initialContext } = stored
    const options = initialContext ? { context: initialContext } : {}
    return new HostedWorkflow(id, () => {}, options, name, declared)
  }

  /** Return to what is stored. Listeners stay. */
  load(stored: StoredWorkflow, delayed: PendingEvent[], history: WorkflowHistoryEntry[]): void {
    this.instance = this.build()
    this.replaceContext(stored.context)
    if (stored.current !== undefined) this.instance.state.current = stored.current
    for (const entry of history) this.history.push(entry)
    this.pending.clear()
    for (const event of delayed) this.pending.set(event.id, event)
    // A retry that still runs records its outcome in the failure that it began with
    const retrying = this.failures.filter((failure) => failure.retrying)
    this.failures = stored.failures.map(({ record, index }) => {
      if (index === undefined) return { record }
      const same = ({ record: old, source }: Failure) =>
        (source as ConversionFailure).index === index &&
        old.timestamp.getTime() === record.timestamp.getTime()
      return (
        retrying.find(same) ?? {
          record,
          source: this.#conversionFailure(index, new Error(record.message)),
        }
      )
    })
    this.createdAt = stored.createdAt
    this.started = stored.started
    this.paused = stored.paused
    this.startedAt = stored.startedAt
    this.#timings = stored.timings
    this.eventsEmitted = stored.eventsEmitted
    this.eventsProcessed = stored.eventsProcessed
    this.errorCount = stored.errorCount
    this.lastEventAt = stored.lastEventAt
    this.#outbox = []
  }

  // ==================== Internals ====================

  #eachDue(now: number, use: (timing: Timing, interval: ScheduleInterval, index: number) => void) {
    if (!this.started) return
    const { schedules } = this.instance.definition
    for (const [index, timing] of this.#timings.entries()) {
      if (timing.next !== undefined && timing.next <= now) {
        use(timing, schedules[index]!.interval, index)
      }
    }
  }

  async #convert(index: number): Promise<void> {
    const start = this.#start
    const { interval } = this.instance.definition.schedules[index]!
    if (interval.type !== 'natural') return
    try {
      const cron = await toCron(interval.description)
      const next = nextCron(cron, undefined, Date.now())
      if (this.#start === start) this.#timings[index] = { cron, next }
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause)
      const message = `Cannot convert the schedule "${interval.description}": ${reason}`
      throw new Error(message, { cause })
    }
  }

  #conversionFailure(index: number, error: unknown): ConversionFailure {
    const { interval } = this.instance.definition.schedules[index]!
    const retry = () => this.#convert(index)
    return { source: 'schedule', name: scheduleName(interval), error, retry, index }
  }

  protected override async startSchedules(): Promise<void> {
    const now = Date.now()
    this.#timings = this.instance.definition.schedules.map(({ interval }) => {
      if (interval.type !== 'natural') return { next: nextRun(interval, now, now) }
      assertConvertible(interval.description)
      return { next: now }
    })
    this.#start = {}
  }

  protected override sent(event: string, data: unknown): void {
    super.sent(event, data)
    // Declared events have no handler to wait for
    if (parseEvent(event)) this.eventsProcessed++
  }

  protected override processed(): void {}
  protected override arm(): void {}
  protected override disarm(): void {}

  protected override notify(call: () => unknown): void {
    this.#outbox.push(call)
  }
}

// ==================== Storage ====================

/** Fixed width, so that keys sort by number */
const pad = (n: number) => String(n).padStart(16, '0')

/** How long a workflow waits after an attempt to run its due work could not be stored */
const RETRY_MS = 60_000

/** The array whose first entries are stored, under the numbers that start at `from` */
interface SavedHistory {
  history: WorkflowHistoryEntry[]
  from: number
  /** One for each stored entry */
  sizes: number[]
  historyBytes: number
}

type SavedDelayed = Map<string, { key: string; size: number }>

/** What storage holds of a loaded workflow */
interface Saved extends SavedHistory {
  /** By event ID */
  delayed: SavedDelayed
  /** Everything together */
  bytes: number
}

/**
 * The workflows of one Durable Object. Keys:
 *
 * - `index:<number>` the ID of each workflow, in the order of creation
 * - `workflow:<id>` a {@link StoredWorkflow}
 * - `history:<id>:<number>` and `delayed:<id>:<number>`, so that both can outgrow one value
 * - `due:<time>:<id>` when the alarm has to look at a workflow
 *
 * Each `change()` is written completely or not at all, together with the alarm it needs.
 */
export class WorkflowStore implements WorkflowRegistry {
  readonly #storage: DurableObjectStorage
  readonly #kv: SyncKvStorage
  /** Numbers of the workflows that exist, and of those that are stored */
  #index: Map<string, number>
  readonly #stored = new Map<string, number>()
  readonly #dueKeys = new Map<string, string>()
  /** The one used last is at the end */
  readonly #loaded = new Map<string, HostedWorkflow>()
  readonly #saved = new Map<string, Saved>()
  /** Total of `#saved` */
  #bytes = 0
  /** The workflows that the operation of a `change()` has looked up so far */
  #touched: Set<string> | undefined
  /** What each `change()` in progress has looked up */
  readonly #active = new Set<ReadonlySet<string>>()
  /** When the alarm is set for. Undefined until this instance knows. */
  #alarm: number | null | undefined
  /** The time that the alarm was set to, which can be a little later than `#alarm` */
  #alarmSet: number | undefined
  /** The last time for which the alarm went off */
  #wentOff = 0

  constructor(storage: DurableObjectStorage) {
    this.#storage = storage
    this.#kv = storage.kv
    for (const [key, id] of this.#kv.list<string>({ prefix: 'index:' })) {
      this.#stored.set(id, Number(key.slice('index:'.length)))
    }
    for (const [key, id] of this.#kv.list<string>({ prefix: 'due:' })) this.#dueKeys.set(id, key)
    this.#index = new Map(this.#stored)
  }

  // ==================== WorkflowRegistry ====================

  get size(): number {
    return this.#index.size
  }

  has(id: string): boolean {
    return this.#index.has(id)
  }

  keys(): Iterable<string> {
    return [...this.#index.keys()]
  }

  *pages(): Iterable<HostedWorkflow[]> {
    let page: HostedWorkflow[] = []
    let bytes = 0
    for (const id of this.keys()) {
      const entry = this.get(id)
      if (!entry) continue
      page.push(entry)
      bytes += this.#saved.get(id)?.bytes ?? 0
      if (bytes < PAGE_BYTES) continue
      yield page
      page = []
      bytes = 0
    }
    if (page.length) yield page
  }

  /**
   * Writes each workflow before it reads the next, all in one transaction, so that they need not fit
   * in memory together. A `change()` around it has nothing left to write.
   */
  each<T>(operation: (entry: HostedWorkflow) => T): T[] {
    const touched = this.#touched
    const dueKeys = new Map(this.#dueKeys)
    const ids: string[] = []
    this.#touched = undefined
    try {
      const results = this.#storage.transactionSync(() => {
        const results: T[] = []
        for (const id of this.keys()) {
          const entry = this.get(id)
          if (!entry) continue
          ids.push(id)
          results.push(operation(entry))
          this.#write(id)()
        }
        return results
      })
      for (const id of ids) this.#loaded.get(id)?.flush()
      return results
    } catch (error) {
      this.#dueKeys.clear()
      for (const [id, key] of dueKeys) this.#dueKeys.set(id, key)
      this.#rollback(ids)
      throw error
    } finally {
      this.#touched = touched
    }
  }

  get(id: string): HostedWorkflow | undefined {
    if (!this.#index.has(id)) return undefined
    this.#touched?.add(id)
    const loaded = this.#loaded.get(id)
    if (!loaded) return this.#load(id)
    this.#loaded.delete(id)
    this.#loaded.set(id, loaded)
    return loaded
  }

  set(id: string, entry: WorkflowEntry): void {
    this.#index.set(id, ([...this.#index.values()].at(-1) ?? 0) + 1)
    this.#loaded.set(id, entry as HostedWorkflow)
    this.#touched?.add(id)
  }

  async destroy(id: string): Promise<boolean> {
    if (!this.#index.delete(id)) return false
    this.#touched?.add(id)
    const loaded = this.#loaded.get(id)
    this.#release(id)
    await loaded?.destroy()
    return true
  }

  /** Reads one value for each workflow that is not loaded, and keeps none of them. */
  *summaries(): Iterable<WorkflowSummary> {
    for (const id of this.keys()) {
      const loaded = this.#loaded.get(id)
      const stored = loaded ? undefined : this.#kv.get<StoredWorkflow>(`workflow:${id}`)
      if (loaded) yield loaded
      else if (stored) {
        const entry = HostedWorkflow.fromStored(id, stored)
        entry.load(stored, [], [])
        yield entry
      }
    }
  }

  // ==================== Changes ====================

  /**
   * Set the alarm again in a new instance. Local workerd forgets alarms when it restarts,
   * and ignores one for the time that it has stored, hence the extra millisecond.
   */
  async rearm(): Promise<void> {
    if (this.#alarm !== undefined) return
    this.#alarm = this.#nextDue()
    if (this.#alarm === null) return
    this.#alarmSet = this.#alarm + 1
    await this.#storage.setAlarm(this.#alarmSet)
  }

  /**
   * Store everything that an operation changes before returning its result. If it fails, or
   * the result cannot be stored, nothing has changed. The operation must look up all of its
   * workflows before it first waits.
   */
  async change<T>(operation: () => T | Promise<T>): Promise<T> {
    const touched = (this.#touched = new Set<string>())
    this.#active.add(touched)
    const begin = () => {
      try {
        return operation()
      } finally {
        this.#touched = undefined
      }
    }
    try {
      let result: T
      try {
        result = await begin()
      } catch (error) {
        this.#rollback([...touched])
        throw error
      }
      await this.#save([...touched])
      return result
    } finally {
      this.#active.delete(touched)
      this.#makeRoom()
    }
  }

  /** Run everything that is due, each workflow in a change of its own. */
  async runDue(): Promise<void> {
    const now = Date.now()
    // A new instance does not know the time. `rearm()` sets one millisecond after what is due.
    this.#wentOff = this.#alarmSet ?? (this.#nextDue() ?? 0) + 1
    this.#alarm = null
    const due = this.#kv.list<string>({ start: 'due:', end: `due:${pad(now + 1)}` })
    const unconverted: string[] = []
    for (const id of Array.from(due, ([, id]) => id)) {
      if (await this.#attempt(id, now, (entry) => entry.runDue(now))) unconverted.push(id)
    }
    // Side by side, as a conversion can take long
    await Promise.all(
      unconverted.map((id) => this.#attempt(id, now, (entry) => entry.convertDue(now)))
    )
    await this.#setAlarm()
  }

  /** Change a due workflow. If that cannot be stored, the alarm tries again later. */
  async #attempt<T>(
    id: string,
    now: number,
    operation: (entry: HostedWorkflow) => T | Promise<T>
  ): Promise<T | undefined> {
    try {
      return await this.change(() => {
        const entry = this.get(id)
        return entry && operation(entry)
      })
    } catch (error) {
      getLogger().error(
        `[workflow] Due events of ${id} could not be stored:`,
        thrownError(error, 'The storage')
      )
      this.#storage.transactionSync(() => this.#setDue(id, now + RETRY_MS))()
      return undefined
    }
  }

  async #save(ids: string[]): Promise<void> {
    try {
      const written = this.#storage.transactionSync(() => ids.map((id) => this.#write(id)))
      for (const remember of written) remember()
    } catch (error) {
      this.#rollback(ids)
      throw error
    }
    for (const id of ids) this.#loaded.get(id)?.flush()
    // Started without waiting since the transaction, so both reach the disk together
    await this.#setAlarm()
  }

  /** Forget changes that could not be stored. */
  #rollback(ids: string[]): void {
    for (const id of ids) {
      const number = this.#stored.get(id)
      if (number === undefined) {
        this.#index.delete(id)
        this.#release(id)
      } else {
        this.#index.set(id, number)
        if (this.#loaded.has(id)) this.#load(id)
      }
    }
    // A workflow that was deleted goes back to its place
    this.#index = new Map([...this.#index].sort(([, a], [, b]) => a - b))
  }

  /**
   * An alarm can go off before what it is for is due. workerd ignores a new alarm for the time
   * that just went off, so the next one is later, by as much as this one was early: with a clock
   * that stays behind, it then goes off when the workflow is due.
   */
  async #setAlarm(): Promise<void> {
    const time = this.#nextDue()
    if (time === this.#alarm) return
    this.#alarm = time
    if (time === null) await this.#storage.deleteAlarm()
    else {
      const early = time <= this.#wentOff ? time - Date.now() : 1
      this.#alarmSet = Math.max(time, this.#wentOff + Math.max(1, early))
      await this.#storage.setAlarm(this.#alarmSet)
    }
  }

  #nextDue(): number | null {
    const [first] = this.#kv.list({ prefix: 'due:', limit: 1 })
    return first ? Number(first[0].split(':')[1]) : null
  }

  // ==================== Memory ====================

  #remember(id: string, saved: Saved): void {
    this.#bytes += saved.bytes - (this.#saved.get(id)?.bytes ?? 0)
    this.#saved.set(id, saved)
  }

  #release(id: string): void {
    this.#bytes -= this.#saved.get(id)?.bytes ?? 0
    this.#saved.delete(id)
    this.#loaded.delete(id)
  }

  /** Release what was not used lately. Listeners and changes in progress need their workflow. */
  #makeRoom(needed?: string): void {
    for (const [id, entry] of this.#loaded) {
      if (this.#bytes <= MAX_LOADED_BYTES) return
      const used = id === needed || [...this.#active].some((touched) => touched.has(id))
      if (!used && !entry.observed) this.#release(id)
    }
  }

  // ==================== Reading and writing one workflow ====================

  #load(id: string): HostedWorkflow | undefined {
    const stored = this.#kv.get<StoredWorkflow>(`workflow:${id}`)
    if (!stored) return undefined
    const entry = this.#loaded.get(id) ?? HostedWorkflow.fromStored(id, stored)
    const delayed = [...this.#kv.list<PendingEvent>({ prefix: `delayed:${id}:` })]
    const history = [...this.#kv.list<WorkflowHistoryEntry>({ prefix: `history:${id}:` })]
    entry.load(
      stored,
      delayed.map(([, event]) => event),
      history.map(([, item]) => item)
    )
    const sizes = history.map(([, item]) => sizeOf(item))
    this.#remember(
      id,
      totalled(stored, {
        history: entry.history,
        from: history[0] ? numberOf(history[0][0]) : 0,
        sizes,
        historyBytes: sum(sizes),
        delayed: new Map(delayed.map(([key, event]) => [event.id, { key, size: sizeOf(event) }])),
      })
    )
    this.#loaded.set(id, entry)
    this.#makeRoom(id)
    return entry
  }

  /** Returns what to remember once the transaction has succeeded, as do the methods below. */
  #write(id: string): () => void {
    const entry = this.#loaded.get(id)
    const number = this.#index.get(id)
    if (number === undefined) return this.#erase(id)
    if (!entry) return () => {}

    if (!this.#stored.has(id)) this.#put(`index:${pad(number)}`, id)
    const stored = entry.toStored()
    this.#put(`workflow:${id}`, stored)
    const history = this.#writeHistory(id, entry.history)
    const delayed = this.#writeDelayed(id, entry.delayed)
    const due = this.#setDue(id, entry.due)
    return () => {
      this.#stored.set(id, number)
      this.#remember(id, totalled(stored, { ...history(), delayed }))
      due()
    }
  }

  #erase(id: string): () => void {
    const number = this.#stored.get(id)
    if (number === undefined) return () => {}
    this.#kv.delete(`index:${pad(number)}`)
    this.#kv.delete(`workflow:${id}`)
    this.#clear(`history:${id}:`)
    this.#clear(`delayed:${id}:`)
    const due = this.#setDue(id, undefined)
    return () => {
      this.#stored.delete(id)
      due()
    }
  }

  /** Append what is new, or replace everything after a restart, and drop the oldest entries. */
  #writeHistory(id: string, history: WorkflowHistoryEntry[]): () => SavedHistory {
    const key = (index: number) => `history:${id}:${pad(from + index)}`
    const saved = this.#saved.get(id)
    const same = saved?.history === history
    if (saved && !same) this.#clear(`history:${id}:`)
    const { from, sizes, historyBytes } = same ? saved : { from: 0, sizes: [], historyBytes: 0 }
    const old = sizes.length
    const added = history.slice(old).map((entry) => sizeOf(entry))

    let bytes = historyBytes + sum(added)
    let excess = 0
    while (
      history.length - excess > MAX_HISTORY ||
      (bytes > MAX_HISTORY_BYTES && history.length - excess > 1)
    ) {
      bytes -= excess < old ? sizes[excess]! : added[excess - old]!
      excess++
    }
    for (let i = 0; i < Math.min(old, excess); i++) this.#kv.delete(key(i))
    for (let i = Math.max(old, excess); i < history.length; i++) this.#put(key(i), history[i])
    return () => {
      history.splice(0, excess)
      const kept = [...sizes, ...added].slice(excess)
      return { history, from: from + excess, sizes: kept, historyBytes: bytes }
    }
  }

  #writeDelayed(id: string, delayed: ReadonlyMap<string, PendingEvent>): SavedDelayed {
    const saved = this.#saved.get(id)?.delayed ?? (new Map() as SavedDelayed)
    const written: SavedDelayed = new Map()
    const last = [...saved.values()].at(-1)
    let next = last ? numberOf(last.key) + 1 : 0
    for (const event of delayed.values()) {
      const known = saved.get(event.id)
      const key = known?.key ?? `delayed:${id}:${pad(next++)}`
      if (!known) this.#put(key, event)
      written.set(event.id, known ?? { key, size: sizeOf(event) })
    }
    for (const [event, { key }] of saved) if (!written.has(event)) this.#kv.delete(key)
    return written
  }

  /** Store one entry. If it is too large, the error names it. */
  #put(key: string, value: unknown): void {
    try {
      this.#kv.put(key, value)
    } catch (error) {
      throw isTooLarge(error) ? tooLarge(key) : error
    }
  }

  #setDue(id: string, time: number | undefined): () => void {
    const old = this.#dueKeys.get(id)
    const key = time === undefined ? undefined : `due:${pad(time)}:${id}`
    if (key === old) return () => {}
    if (old) this.#kv.delete(old)
    if (key) this.#put(key, id)
    return () => {
      if (key) this.#dueKeys.set(id, key)
      else this.#dueKeys.delete(id)
    }
  }

  #clear(prefix: string): void {
    for (const key of Array.from(this.#kv.list({ prefix }), ([key]) => key)) this.#kv.delete(key)
  }
}

const sum = (sizes: Iterable<number>) => {
  let total = 0
  for (const size of sizes) total += size
  return total
}

function totalled(stored: StoredWorkflow, saved: Omit<Saved, 'bytes'>): Saved {
  const delayed = sum([...saved.delayed.values()].map(({ size }) => size))
  return { ...saved, bytes: EMPTY_BYTES + sizeOf(stored) + saved.historyBytes + delayed }
}

/** The number at the end of a history or delayed key */
const numberOf = (key: string) => Number(key.slice(key.lastIndexOf(':') + 1))
