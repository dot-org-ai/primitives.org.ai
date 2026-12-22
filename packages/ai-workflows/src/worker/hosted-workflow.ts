/**
 * Workflows that are stored in a Durable Object and outlive its memory.
 *
 * A hosted workflow has no handler functions, because none can be called in the Worker of a
 * client. It is therefore plain data. Its timers are due times, which the alarm of the
 * object acts on, so they do not need the object to stay in memory.
 */

import { getNextCronDate, getNextCronDateInZone, parseCron } from '../cron-parser.js'
import { assertConvertible, intervalToMs, toCron } from '../every.js'
import { getLogger } from '../logger.js'
import type { HandlerFailure } from '../runtime.js'
import type { ScheduleInterval, WorkflowHistoryEntry } from '../types.js'
import { parseEvent, scheduleName } from '../workflow.js'
import {
  WorkflowEntry,
  notify,
  type PendingEvent,
  type SerializableWorkflowDefinition,
  type WorkflowErrorRecord,
  type WorkflowRegistry,
} from './workflow-entry.js'

/** Older entries are dropped, so that a schedule cannot fill the memory of the object. */
export const MAX_HISTORY = 10_000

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
    this.failures = stored.failures.map(({ record, index }) => ({
      record,
      ...(index !== undefined && {
        source: this.#conversionFailure(index, new Error(record.message)),
      }),
    }))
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

/** What storage holds of a loaded workflow */
interface Saved {
  /** The array whose entries are stored under the numbers `from` up to `to` */
  history: WorkflowHistoryEntry[] | undefined
  from: number
  to: number
  /** Event ID to key */
  delayed: Map<string, string>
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
  readonly #loaded = new Map<string, HostedWorkflow>()
  readonly #saved = new Map<string, Saved>()
  /** The workflows that the operation of a `change()` has looked up so far */
  #touched: Set<string> | undefined
  /** When the alarm is set for. Undefined until this instance knows. */
  #alarm: number | null | undefined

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

  *values(): Iterable<HostedWorkflow> {
    for (const id of this.keys()) {
      const entry = this.get(id)
      if (entry) yield entry
    }
  }

  get(id: string): HostedWorkflow | undefined {
    if (!this.#index.has(id)) return undefined
    this.#touched?.add(id)
    return this.#loaded.get(id) ?? this.#load(id)
  }

  set(id: string, entry: WorkflowEntry): void {
    this.#index.set(id, ([...this.#index.values()].at(-1) ?? 0) + 1)
    this.#loaded.set(id, entry as HostedWorkflow)
    this.#touched?.add(id)
  }

  delete(id: string): boolean {
    this.#touched?.add(id)
    this.#loaded.delete(id)
    return this.#index.delete(id)
  }

  clear(): void {
    for (const id of this.keys()) this.delete(id)
  }

  // ==================== Changes ====================

  /**
   * Set the alarm again in a new instance. Local workerd forgets alarms when it restarts,
   * and ignores one for the time that it has stored, hence the extra millisecond.
   */
  async rearm(): Promise<void> {
    if (this.#alarm !== undefined) return
    this.#alarm = this.#nextDue()
    if (this.#alarm !== null) await this.#storage.setAlarm(this.#alarm + 1)
  }

  /**
   * Store everything that an operation changes before returning its result. If it fails, or
   * the result cannot be stored, nothing has changed. The operation must look up all of its
   * workflows before it first waits.
   */
  async change<T>(operation: () => T | Promise<T>): Promise<T> {
    const touched = (this.#touched = new Set<string>())
    const begin = () => {
      try {
        return operation()
      } finally {
        this.#touched = undefined
      }
    }
    let result: T
    try {
      result = await begin()
    } catch (error) {
      this.#rollback([...touched])
      throw error
    }
    await this.#save([...touched])
    return result
  }

  /** Run everything that is due, each workflow in a change of its own. */
  async runDue(): Promise<void> {
    const now = Date.now()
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
      getLogger().error(`[workflow] Due events of ${id} could not be stored:`, error)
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
        this.#loaded.delete(id)
      } else {
        this.#index.set(id, number)
        if (this.#loaded.has(id)) this.#load(id)
      }
    }
    // A workflow that was deleted goes back to its place
    this.#index = new Map([...this.#index].sort(([, a], [, b]) => a - b))
  }

  async #setAlarm(): Promise<void> {
    const time = this.#nextDue()
    if (time === this.#alarm) return
    this.#alarm = time
    if (time === null) await this.#storage.deleteAlarm()
    else await this.#storage.setAlarm(time)
  }

  #nextDue(): number | null {
    const [first] = this.#kv.list({ prefix: 'due:', limit: 1 })
    return first ? Number(first[0].split(':')[1]) : null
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
    const from = history[0] ? numberOf(history[0][0]) : 0
    this.#saved.set(id, {
      history: entry.history,
      from,
      to: from + history.length,
      delayed: new Map(delayed.map(([key, event]) => [event.id, key])),
    })
    this.#loaded.set(id, entry)
    return entry
  }

  /** Returns what to remember once the transaction has succeeded, as do the methods below. */
  #write(id: string): () => void {
    const entry = this.#loaded.get(id)
    const number = this.#index.get(id)
    if (!entry || number === undefined) return this.#erase(id)

    if (!this.#stored.has(id)) this.#kv.put(`index:${pad(number)}`, id)
    this.#kv.put(`workflow:${id}`, entry.toStored())
    const history = this.#writeHistory(id, entry.history)
    const delayed = this.#writeDelayed(id, entry.delayed)
    const due = this.#setDue(id, entry.due)
    return () => {
      this.#stored.set(id, number)
      this.#saved.set(id, { ...history(), delayed })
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
      this.#saved.delete(id)
      due()
    }
  }

  /** Append what is new, or replace everything after a restart, and drop the oldest entries. */
  #writeHistory(id: string, history: WorkflowHistoryEntry[]): () => Omit<Saved, 'delayed'> {
    const key = (n: number) => `history:${id}:${pad(n)}`
    const saved = this.#saved.get(id)
    const same = saved?.history === history
    if (saved && !same) this.#clear(`history:${id}:`)
    const { from, to } = same ? saved : { from: 0, to: 0 }
    const excess = Math.max(0, history.length - MAX_HISTORY)
    for (let n = from; n < Math.min(to, from + excess); n++) this.#kv.delete(key(n))
    for (let n = Math.max(to, from + excess); n < from + history.length; n++) {
      this.#kv.put(key(n), history[n - from])
    }
    return () => {
      const end = from + history.length
      history.splice(0, excess)
      return { history, from: from + excess, to: end }
    }
  }

  #writeDelayed(id: string, delayed: ReadonlyMap<string, PendingEvent>): Map<string, string> {
    const saved = this.#saved.get(id)?.delayed ?? new Map<string, string>()
    const keys = new Map<string, string>()
    const last = [...saved.values()].at(-1)
    let next = last ? numberOf(last) + 1 : 0
    for (const event of delayed.values()) {
      const key = saved.get(event.id) ?? `delayed:${id}:${pad(next++)}`
      if (!saved.has(event.id)) this.#kv.put(key, event)
      keys.set(event.id, key)
    }
    for (const [event, key] of saved) if (!keys.has(event)) this.#kv.delete(key)
    return keys
  }

  #setDue(id: string, time: number | undefined): () => void {
    const old = this.#dueKeys.get(id)
    const key = time === undefined ? undefined : `due:${pad(time)}:${id}`
    if (key === old) return () => {}
    if (old) this.#kv.delete(old)
    if (key) this.#kv.put(key, id)
    return () => {
      if (key) this.#dueKeys.set(id, key)
      else this.#dueKeys.delete(id)
    }
  }

  #clear(prefix: string): void {
    for (const key of Array.from(this.#kv.list({ prefix }), ([key]) => key)) this.#kv.delete(key)
  }
}

/** The number at the end of a history or delayed key */
const numberOf = (key: string) => Number(key.slice(key.lastIndexOf(':') + 1))
