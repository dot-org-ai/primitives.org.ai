/**
 * ClickHouse-backed Durable Promise Provider
 *
 * Uses @mdxdb/clickhouse as the persistence layer for DurablePromise.
 * Provides full durability, crash recovery, and observability.
 *
 * @packageDocumentation
 */

import {
  ACTION_STATUSES,
  isTerminalActionStatus,
  type ActionStatusType,
} from 'digital-objects/action-status'
import { asyncLocal } from './async-local.js'
import { quote } from './ch-adapter.js'
import type {
  ExecutionPriority,
  DurableActionData,
  DurableActionStore,
  DurablePromiseOptions,
  BatchScheduler,
} from './durable-promise.js'
import { DurablePromise, getCurrentContext, setBatchScheduler } from './durable-promise.js'
import { Semaphore } from './memory-provider.js'
import { EntityNotFoundError } from './errors.js'
import { outsideContext } from './execution-context.js'
import { logError, logInfo } from './logger.js'
import { thrownError } from '@org.ai/types'
import { rejectPrototypeKeys, ValidationError } from './validation.js'

// =============================================================================
// Types
// =============================================================================

/**
 * ClickHouse action row structure (minimal fields needed)
 */
interface ActionRow {
  id: string
  ns: string
  actor: string
  act: string
  action: string
  activity: string
  object: string
  objectData: Record<string, unknown>
  status: ActionStatusType
  progress: number
  total: number
  result: Record<string, unknown>
  error: string
  data: Record<string, unknown>
  meta: Record<string, unknown>
  priority: number
  batch: string
  batchIndex: number
  batchTotal: number
  dependencies: string[]
  scheduledAt: string | null
  startedAt: string | null
  completedAt: string | null
  createdAt: string
  updatedAt: string
}

/**
 * Executor interface for ClickHouse operations
 */
export interface ClickHouseExecutor {
  query<T = unknown>(sql: string): Promise<T[]>
  command(sql: string): Promise<void>
  insert<T>(table: string, values: T[]): Promise<void>
  close(): Promise<void>
}

/**
 * Configuration for the ClickHouse durable provider
 */
export interface ClickHouseDurableConfig {
  /** ClickHouse executor instance */
  executor: ClickHouseExecutor

  /** Default namespace for actions */
  namespace?: string

  /** Concurrency limits by priority tier */
  concurrency?: {
    priority?: number
    standard?: number
    flex?: number
    batch?: number
  }

  /** Batch window in milliseconds */
  batchWindow?: number

  /** Maximum batch size before auto-flush */
  maxBatchSize?: number

  /** Poll interval for checking action status (ms) */
  pollInterval?: number

  /** Auto-recover pending actions on start */
  autoRecover?: boolean
}

/**
 * Priority tier to numeric priority mapping
 * Lower number = higher priority
 */
const PRIORITY_MAP: Record<ExecutionPriority, number> = {
  priority: 1,
  standard: 5,
  flex: 7,
  batch: 9,
}

/**
 * Numeric priority to tier mapping
 */
const PRIORITY_REVERSE: Record<number, ExecutionPriority> = {
  1: 'priority',
  5: 'standard',
  7: 'flex',
  9: 'batch',
}

function invalid(name: string, value: unknown): ValidationError {
  return new ValidationError(`Invalid ${name}`, 'Input', name, value)
}

/** The executor takes no parameters, so text goes into the SQL as a string literal */
function stringLiteral(name: string, value: unknown): string {
  if (typeof value !== 'string') throw invalid(name, value)
  return quote(value)
}

interface NewAction {
  id: string
  method: string
  args?: unknown[]
  priority: ExecutionPriority
  actor?: string
  dependsOn?: string[]
  deferUntil?: Date
  meta?: Record<string, unknown>
}

function fromPromise({ actor, objectData, meta }: DurableActionData, id: string): NewAction {
  const { method, args, priority, dependsOn, deferUntil } = objectData
  return {
    ...{ id, method, priority, actor, dependsOn },
    ...(args && { args }),
    ...(deferUntil && { deferUntil: new Date(deferUntil) }),
    ...(meta && { meta }),
  }
}

// =============================================================================
// ClickHouse Durable Provider
// =============================================================================

/**
 * ClickHouse-backed provider for durable promises
 *
 * @example
 * ```ts
 * import { createClickHouseDatabase } from '@mdxdb/clickhouse'
 * import { ClickHouseDurableProvider } from 'ai-database'
 *
 * const db = await createClickHouseDatabase({ url: 'http://localhost:8123' })
 * const provider = new ClickHouseDurableProvider({
 *   executor: db.getExecutor(),
 *   namespace: 'myapp.example.com',
 * })
 *
 * // It keeps the actions of these promises
 * const report = provider.createPromise({ method: 'report.write', executor: () => write() })
 * await withContext({ provider, actor: 'ann' }, async () => {
 *   await durable('report.send', () => send())
 * })
 * ```
 */
export class ClickHouseDurableProvider implements BatchScheduler, DurableActionStore {
  private readonly executor: ClickHouseExecutor
  private readonly namespace: string
  /** The condition that every query needs */
  private readonly scope: string
  private readonly semaphores: Record<ExecutionPriority, Semaphore>
  private readonly config: Required<Omit<ClickHouseDurableConfig, 'executor'>>

  // Batch queue
  private readonly batchQueue: Map<string, DurablePromise<unknown>> = new Map()
  private batchTimer: ReturnType<typeof setTimeout> | null = null
  /** Promises that are not in the batch yet, because their row is still being saved */
  private readonly joining = new Set<Promise<void>>()
  /** The batches whose work has not ended */
  private readonly running = new Set<Promise<void>>()
  /** Set in the work of a batch of this provider */
  private readonly inBatch = asyncLocal<true>()
  /** The last change of each action that has not ended */
  private readonly changes = new Map<string, Promise<unknown>>()

  // Tracking
  private pendingCount = 0
  private activeCount = 0
  private completedCount = 0
  private failedCount = 0

  constructor(config: ClickHouseDurableConfig) {
    this.executor = config.executor
    this.namespace = config.namespace ?? 'default'
    this.scope = `ns = ${stringLiteral('namespace', this.namespace)}`

    this.config = {
      namespace: this.namespace,
      concurrency: {
        priority: config.concurrency?.priority ?? 50,
        standard: config.concurrency?.standard ?? 20,
        flex: config.concurrency?.flex ?? 10,
        batch: config.concurrency?.batch ?? 1000,
      },
      batchWindow: config.batchWindow ?? 60000,
      maxBatchSize: config.maxBatchSize ?? 10000,
      pollInterval: config.pollInterval ?? 1000,
      autoRecover: config.autoRecover ?? true,
    }

    // Initialize semaphores
    this.semaphores = {
      priority: new Semaphore(this.config.concurrency.priority!),
      standard: new Semaphore(this.config.concurrency.standard!),
      flex: new Semaphore(this.config.concurrency.flex!),
      batch: new Semaphore(this.config.concurrency.batch!),
    }

    // Register as global batch scheduler
    setBatchScheduler(this)

    // Auto-recover on init
    if (this.config.autoRecover) {
      this.recover().catch((err) =>
        logError('Auto-recover failed:', thrownError(err, 'The storage'))
      )
    }
  }

  // ===========================================================================
  // Action Creation
  // ===========================================================================

  /**
   * Create an action in ClickHouse
   */
  async createAction(options: NewAction): Promise<ActionRow>
  /** As a DurablePromise calls it */
  async createAction(data: DurableActionData, id: string): Promise<ActionRow>
  async createAction(given: NewAction | DurableActionData, id?: string): Promise<ActionRow> {
    const options = 'objectData' in given ? fromPromise(given, id!) : given
    rejectPrototypeKeys([options.args, options.meta], 'action')
    const now = new Date().toISOString()
    const verb = this.parseVerb(options.method)

    const action: Partial<ActionRow> = {
      id: options.id,
      ns: this.namespace,
      actor: options.actor ?? getCurrentContext()?.actor ?? 'system',
      act: verb,
      action: `${verb}s`,
      activity: `${verb}ing`,
      object: options.method,
      objectData: {
        method: options.method,
        args: options.args,
      },
      status: 'pending',
      progress: 0,
      total: 1,
      result: {},
      error: '',
      data: {},
      meta: options.meta ?? {},
      priority: PRIORITY_MAP[options.priority],
      batch: '',
      batchIndex: 0,
      batchTotal: 0,
      dependencies: options.dependsOn ?? [],
      scheduledAt: options.deferUntil?.toISOString() ?? null,
      startedAt: null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
    }

    await this.executor.insert('Actions', [action])
    this.pendingCount++

    return action as ActionRow
  }

  /**
   * A change reads the row and writes a whole new one. Those of one action wait for each other here,
   * so that none writes back what another has changed.
   */
  private async inTurn<T>(id: string, change: () => Promise<T>): Promise<T> {
    const before = this.changes.get(id)
    const turn = (async () => {
      await before?.catch(() => {})
      return change()
    })()
    this.changes.set(id, turn)
    try {
      return await turn
    } finally {
      if (this.changes.get(id) === turn) this.changes.delete(id)
    }
  }

  /**
   * Update action status
   */
  async updateAction(
    id: string,
    updates: Partial<
      Pick<ActionRow, 'status' | 'progress' | 'result' | 'error' | 'startedAt' | 'completedAt'>
    >
  ): Promise<void> {
    return this.inTurn(id, () => this.writeUpdate(id, updates))
  }

  private async writeUpdate(
    id: string,
    updates: Parameters<ClickHouseDurableProvider['updateAction']>[1]
  ): Promise<void> {
    rejectPrototypeKeys(updates, 'action')
    const now = new Date().toISOString()

    // Get existing action
    const rows = await this.executor.query<ActionRow>(
      `SELECT * FROM Actions FINAL WHERE ${this.scope} AND id = ${stringLiteral('id', id)}
       ORDER BY updatedAt DESC LIMIT 1`
    )

    if (rows.length === 0) {
      throw new EntityNotFoundError('Action', id, 'resume')
    }

    const existing = rows[0]!

    // Track status changes
    if (updates.status && updates.status !== existing.status) {
      if (existing.status === 'pending') this.pendingCount--
      if (existing.status === 'active') this.activeCount--

      if (updates.status === 'active') this.activeCount++
      if (updates.status === 'completed') this.completedCount++
      if (updates.status === 'failed') this.failedCount++
    }

    // Insert new row with updates (ReplacingMergeTree will handle dedup)
    await this.executor.insert('Actions', [
      {
        ...existing,
        ...(updates.status === 'active' && { startedAt: now }),
        ...(updates.status && isTerminalActionStatus(updates.status) && { completedAt: now }),
        ...updates,
        updatedAt: now,
      },
    ])
  }

  /**
   * Cancel an action that has not finished
   */
  async cancelAction(id: string): Promise<void> {
    await this.inTurn(id, async () => {
      const action = await this.getAction(id)
      if (!action) throw new EntityNotFoundError('Action', id, 'cancelAction')
      if (isTerminalActionStatus(action.status)) {
        throw new Error(`Cannot cancel finished action: ${id}`)
      }
      await this.writeUpdate(id, { status: 'cancelled' })
    })
  }

  /**
   * Set a failed action back to pending. This does not run its work.
   */
  async retryAction(id: string): Promise<void> {
    await this.inTurn(id, async () => {
      const action = await this.getAction(id)
      if (!action) throw new EntityNotFoundError('Action', id, 'retryAction')
      if (action.status !== 'failed') throw new Error(`Can only retry failed actions: ${id}`)
      await this.writeUpdate(id, {
        status: 'pending',
        error: '',
        startedAt: null,
        completedAt: null,
      })
    })
  }

  /**
   * Get action by ID
   */
  async getAction(id: string): Promise<ActionRow | null> {
    const rows = await this.executor.query<ActionRow>(
      `SELECT * FROM Actions FINAL WHERE ${this.scope} AND id = ${stringLiteral('id', id)}
       ORDER BY updatedAt DESC LIMIT 1`
    )
    return rows[0] ?? null
  }

  /**
   * List actions by status
   */
  async listActions(
    options: {
      status?: ActionRow['status'] | ActionRow['status'][]
      priority?: ExecutionPriority
      limit?: number
    } = {}
  ): Promise<ActionRow[]> {
    const conditions: string[] = [this.scope]

    if (options.status !== undefined) {
      const statuses = [options.status].flat()
      if (statuses.length === 0) return []
      for (const status of statuses) {
        if (!ACTION_STATUSES.includes(status)) throw invalid('status', status)
      }
      conditions.push(`status IN (${statuses.map((status) => quote(status)).join(', ')})`)
    }

    if (options.priority) {
      if (!Object.hasOwn(PRIORITY_MAP, options.priority)) {
        throw invalid('priority', options.priority)
      }
      conditions.push(`priority = ${PRIORITY_MAP[options.priority]}`)
    }

    const count = options.limit ?? Infinity
    if (count !== Infinity && (!Number.isSafeInteger(count) || count < 0)) {
      throw invalid('limit', count)
    }
    const limit = count !== Infinity ? `LIMIT ${count}` : ''

    return this.executor.query<ActionRow>(
      `SELECT * FROM Actions FINAL WHERE ${conditions.join(
        ' AND '
      )} ORDER BY createdAt ASC ${limit}`
    )
  }

  // ===========================================================================
  // Batch Scheduler Interface
  // ===========================================================================

  /**
   * Add a promise to the batch queue
   */
  enqueue(promise: DurablePromise<unknown>): void {
    this.batchQueue.set(promise.actionId, promise)
    this.startBatchTimer()

    if (this.batchQueue.size >= this.config.maxBatchSize) {
      outsideContext(() => this.runBatch())
    }
  }

  willEnqueue(joining: Promise<void>): void {
    this.joining.add(joining)
    const end = () => this.joining.delete(joining)
    joining.then(end, end)
  }

  /**
   * Get pending count
   */
  get pending(): number {
    return this.batchQueue.size + this.pendingCount
  }

  /**
   * Do the work of all batch promises made before. Returns when the work is done. It does not wait for
   * a batch that runs already, so work can call it.
   *
   * At most `concurrency.batch` of them work at the same time. Work that waits for another batch
   * promise keeps its place, so if such work takes all places, it can wait forever. Name the other
   * promise in `dependsOn` instead: that wait takes no place.
   */
  async flush(): Promise<void> {
    // First those that are ready, because a store can take long to save another, or never answer
    const ready = this.runBatch()
    await Promise.allSettled(this.joining)
    await Promise.all([ready, this.runBatch()])
  }

  private async runBatch(): Promise<void> {
    if (this.batchTimer) {
      clearTimeout(this.batchTimer)
      this.batchTimer = null
    }

    const promises = Array.from(this.batchQueue.values())
    this.batchQueue.clear()

    if (promises.length === 0) return

    const start = () => this.workOn(promises)
    const { storage } = this.inBatch
    const batch = storage ? storage.run(true, start) : start()
    this.running.add(batch)
    try {
      await batch
    } finally {
      this.running.delete(batch)
    }
  }

  private async workOn(promises: DurablePromise<unknown>[]): Promise<void> {
    // Group by method prefix (provider)
    const groups = new Map<string, DurablePromise<unknown>[]>()
    for (const promise of promises) {
      const provider = promise.method.split('.')[0] ?? 'default'
      const existing = groups.get(provider) ?? []
      existing.push(promise)
      groups.set(provider, existing)
    }

    // Update batch metadata in ClickHouse
    for (const [provider, batch] of groups) {
      const batchId = crypto.randomUUID()

      try {
        for (let i = 0; i < batch.length; i++) {
          const { actionId } = batch[i]!
          await this.inTurn(actionId, async () => {
            // The new row replaces the old one, so it needs every column
            const action = await this.getAction(actionId)
            // Its promise can have another store
            if (!action) return
            await this.executor.insert('Actions', [
              {
                ...action,
                batch: batchId,
                batchIndex: i,
                batchTotal: batch.length,
                updatedAt: new Date().toISOString(),
              },
            ])
          })
        }
        logInfo(`Batch ${batchId}: ${batch.length} ${provider} operations queued`)
      } catch (error) {
        // The work does not depend on it
        logError(`Batch ${batchId} was not recorded:`, thrownError(error, 'The storage'))
      }
    }

    await Promise.all(
      promises.map((promise) => promise.run((work) => this.semaphores.batch.run(work)))
    )
  }

  private startBatchTimer(): void {
    if (this.batchTimer) return

    // The batch also holds promises of other calls
    this.batchTimer = outsideContext(() =>
      setTimeout(async () => {
        this.batchTimer = null
        await this.runBatch()
      }, this.config.batchWindow)
    )
  }

  // ===========================================================================
  // Recovery
  // ===========================================================================

  /**
   * Recover pending/active actions from ClickHouse after crash
   */
  async recover(): Promise<number> {
    const actions = await this.listActions({
      status: ['pending', 'active'],
    })

    logInfo(`Recovering ${actions.length} actions from ClickHouse`)

    let recovered = 0
    for (const action of actions) {
      // Mark active as failed (we don't know if it completed)
      if (action.status === 'active') {
        await this.updateAction(action.id, {
          status: 'failed',
          error: 'Recovered after crash - execution interrupted',
          completedAt: new Date().toISOString(),
        })
        recovered++
      }
      // Pending actions can be retried
      else if (action.status === 'pending') {
        this.pendingCount++
      }
    }

    return recovered
  }

  /**
   * Retry failed actions
   */
  async retryFailed(filter?: { method?: string; since?: Date }): Promise<number> {
    const conditions: string[] = [this.scope, `status = 'failed'`]

    if (filter?.method) {
      conditions.push(`object = ${stringLiteral('method', filter.method)}`)
    }

    if (filter?.since) {
      if (!(filter.since instanceof Date)) throw invalid('since', filter.since)
      conditions.push(`completedAt > ${quote(filter.since.toISOString())}`)
    }

    const failed = await this.executor.query<ActionRow>(
      `SELECT * FROM Actions FINAL WHERE ${conditions.join(' AND ')}`
    )

    for (const action of failed) {
      await this.updateAction(action.id, {
        status: 'pending',
        error: '',
        completedAt: null,
      })
    }

    return failed.length
  }

  // ===========================================================================
  // Context
  // ===========================================================================

  /**
   * Create a DurablePromise with ClickHouse persistence
   */
  createPromise<T>(options: Omit<DurablePromiseOptions<T>, 'provider'>): DurablePromise<T> {
    return new DurablePromise({ ...options, provider: this })
  }

  // ===========================================================================
  // Stats
  // ===========================================================================

  /**
   * Get current statistics
   */
  async getStats(): Promise<{
    pending: number
    active: number
    completed: number
    failed: number
    byPriority: Record<ExecutionPriority, { pending: number; active: number; completed: number }>
    batchQueue: number
  }> {
    // Query ClickHouse for accurate counts
    const statusCounts = await this.executor.query<{
      status: string
      priority: number
      count: string
    }>(
      `SELECT status, priority, count() as count FROM Actions FINAL WHERE ${this.scope} GROUP BY status, priority`
    )

    const byPriority: Record<
      ExecutionPriority,
      { pending: number; active: number; completed: number }
    > = {
      priority: { pending: 0, active: 0, completed: 0 },
      standard: { pending: 0, active: 0, completed: 0 },
      flex: { pending: 0, active: 0, completed: 0 },
      batch: { pending: 0, active: 0, completed: 0 },
    }

    let pending = 0
    let active = 0
    let completed = 0
    let failed = 0

    for (const row of statusCounts) {
      const count = parseInt(row.count, 10)
      const tier = PRIORITY_REVERSE[row.priority] ?? 'standard'

      if (row.status === 'pending') {
        pending += count
        byPriority[tier].pending += count
      } else if (row.status === 'active') {
        active += count
        byPriority[tier].active += count
      } else if (row.status === 'completed') {
        completed += count
        byPriority[tier].completed += count
      } else if (row.status === 'failed') {
        failed += count
      }
    }

    return {
      pending,
      active,
      completed,
      failed,
      byPriority,
      batchQueue: this.batchQueue.size,
    }
  }

  // ===========================================================================
  // Helpers
  // ===========================================================================

  private parseVerb(method: string): string {
    const parts = method.split('.')
    return parts[parts.length - 1] ?? 'process'
  }

  // ===========================================================================
  // Cleanup
  // ===========================================================================

  /**
   * Do the work of all batch promises made before, wait for batches that run already, and stop being
   * the scheduler.
   *
   * If the work of a batch calls this, it starts the remaining work and returns without waiting for
   * any, because its own batch is one of those it would wait for. In a runtime without
   * AsyncLocalStorage (browsers, and Workers without the flag "nodejs_compat" or "nodejs_als") it
   * cannot tell who calls. There it waits for the work that it starts, as flush() does, and not for
   * batches that run already. So if the work of a batch calls it there while all places are taken, it
   * can hang.
   *
   * A callback of a batch promise counts as its work: `promise.then(() => provider.close())` returns
   * without waiting for other work of the same batch. To wait for it, write
   * `await promise; await provider.close()`.
   */
  async close(): Promise<void> {
    if (this.batchTimer) {
      clearTimeout(this.batchTimer)
      this.batchTimer = null
    }

    const { storage } = this.inBatch
    if (storage?.getStore()) {
      void this.flush()
    } else {
      await this.flush()
      while (storage && this.running.size > 0) await Promise.allSettled(this.running)
    }

    setBatchScheduler(null)
  }
}

// =============================================================================
// Factory
// =============================================================================

/**
 * Create a ClickHouse durable provider
 */
export function createClickHouseDurableProvider(
  config: ClickHouseDurableConfig
): ClickHouseDurableProvider {
  return new ClickHouseDurableProvider(config)
}
