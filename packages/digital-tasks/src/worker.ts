/**
 * Task Worker - provides task management via RPC
 *
 * This worker can be deployed to Cloudflare Workers or run locally via Miniflare.
 * It exposes TaskServiceCore via Workers RPC through the TaskService WorkerEntrypoint.
 *
 * Uses Cloudflare Workers RPC (WorkerEntrypoint, RpcTarget) for communication.
 * Uses Durable Objects for task state persistence.
 *
 * @packageDocumentation
 */

/// <reference types="@cloudflare/workers-types" />

import {
  blockers,
  isBlocking,
  isDue,
  isTerminal,
  priorityOrder,
  reconcile,
  validProgress,
  validScheduledTime,
} from './eligibility.js'
import { WorkerEntrypoint, RpcTarget, DurableObject } from 'cloudflare:workers'
import type {
  CreateTaskOptions,
  EnqueueOptions,
  ExecuteOptions,
  ListOptions,
  ScheduleOptions,
  TaskData,
  TaskServiceAPI,
  TaskStats,
  WorkerRef,
} from './client.js'

export type {
  CreateTaskOptions,
  EnqueueOptions,
  ExecuteOptions,
  ListOptions,
  ScheduleOptions,
  TaskAssignment,
  TaskData,
  TaskDependency,
  TaskPriority,
  TaskProgress,
  TaskStats,
  TaskStatus,
  WorkerRef,
} from './client.js'

// Cloudflare's generated RPC type narrows TaskData's unknown payloads to never.
// Expose the owner's public methods with their declared task return types.
type TaskStateStub = Pick<TaskStateDO, Exclude<keyof TaskStateDO, keyof DurableObject>> &
  Pick<DurableObjectStub, 'id' | 'name'>

export interface Env {
  TASK_STATE: Pick<DurableObjectNamespace, 'idFromName' | 'idFromString' | 'newUniqueId'> & {
    get(id: DurableObjectId): TaskStateStub
  }
  TASK_QUEUE?: Queue
  AI?: { run(model: string, inputs: unknown): Promise<unknown> }
}

type TaskPlan =
  | ({ action: 'schedule'; scheduledFor: Date } & ScheduleOptions)
  | ({ action: 'enqueue' } & EnqueueOptions)

type TaskOutcome = { status: 'completed'; output: unknown } | { status: 'failed'; error: string }
type TaskLookup = (id: string) => TaskData | undefined

interface Denied {
  denied: string
}

function requireTask(result: TaskData | Denied): TaskData {
  if ('denied' in result) throw new Error(result.denied)
  return result
}

function waiting(task: TaskData): boolean {
  return ['pending', 'scheduled', 'queued', 'blocked'].includes(task.status)
}

function executionBlock(task: TaskData, now: Date): string | undefined {
  if (task.status === 'in_progress') return `Task ${task.id} is already in progress`
  if (!waiting(task)) return `Cannot execute ${task.status} task`
  if (task.status === 'blocked' || task.dependencies?.some(isBlocking))
    return `Task ${task.id} is blocked by dependencies`
  if (!isDue(task, now)) return 'Task is scheduled for later'
  return undefined
}

function retryCount(task: TaskData): number | null {
  const count = task.metadata?.['retryCount'] ?? 0
  return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : null
}

function dependencyFailure(task: TaskData, get: TaskLookup): string | undefined {
  if (task.metadata?.['failOnDependencyFailure'] !== true) return
  const failed = task.dependencies?.find(({ taskId }) => get(taskId)?.status === 'failed')
  if (failed) return `dependency ${failed.taskId} failed`
  return undefined
}

function retryFailedTask(task: TaskData, get: TaskLookup): TaskData | Denied {
  if (task.status !== 'failed') return { denied: 'Cannot retry task that is not failed' }
  const failure = dependencyFailure(task, get)
  if (failure) return { denied: failure }
  const previous = retryCount(task)
  const maximum = task.metadata?.['maxRetries'] ?? Infinity
  if (
    previous === null ||
    typeof maximum !== 'number' ||
    (maximum !== Infinity && !Number.isSafeInteger(maximum)) ||
    maximum < 0
  ) {
    return { denied: 'Invalid retry metadata' }
  }
  if (previous >= maximum || previous === Number.MAX_SAFE_INTEGER)
    return { denied: `Task ${task.id} has exceeded max retries (${maximum})` }

  // Omit the previous attempt's fields from both the cache and the persisted value.
  const next: TaskData = {
    ...task,
    status: 'pending',
    metadata: { ...task.metadata, retryCount: previous + 1 },
  }
  delete next.error
  delete next.startedAt
  delete next.completedAt
  delete next.progress
  delete next.output
  delete next.assignment
  return next
}

function resolveDependencies(task: TaskData, get: TaskLookup): TaskData {
  if (!waiting(task) || !task.dependencies?.length) return task
  const dependencies = reconcile(
    task.dependencies,
    (link) => get(link.taskId)?.status === 'completed'
  )
  const error = dependencyFailure(task, get)
  if (error) return { ...task, dependencies, status: 'failed', error, completedAt: new Date() }
  // Queued and explicitly scheduled tasks keep their place while blocked.
  let status = task.status
  if (status === 'blocked' || status === 'pending') {
    status = dependencies.some(isBlocking) ? 'blocked' : task.scheduledFor ? 'scheduled' : 'pending'
  }
  return dependencies !== task.dependencies || status !== task.status
    ? { ...task, dependencies, status }
    : task
}

// ============================================================================
// TaskStateDO - Durable Object for task persistence
// ============================================================================

/**
 * Durable Object for persisting task state
 *
 * Uses a single DO instance to store all tasks for simplicity.
 * In production, you might shard by project or date.
 */
export class TaskStateDO extends DurableObject<Env> {
  private readonly tasks = new Map<string, TaskData>()
  private readonly dependants = new Map<string, Set<string>>()
  private queue = new Set<string>()
  private readonly ready: Promise<void>

  constructor(state: DurableObjectState, env: Env) {
    super(state, env)
    this.ready = this.#restore()
  }

  async #restore(): Promise<void> {
    const stored = await this.ctx.storage.list<TaskData>({ prefix: 'task:' })
    const order = await this.ctx.storage.get<string[]>('queue')
    for (const id of order ?? []) {
      if (stored.get(`task:${id}`)?.status === 'queued') this.queue.add(id)
    }
    for (const task of stored.values()) {
      // Normalize older serialized dates once. Storage and RPC preserve Date objects.
      for (const key of [
        'createdAt',
        'startedAt',
        'completedAt',
        'scheduledFor',
        'deadline',
      ] as const) {
        const value = task[key]
        if (value !== undefined && !(value instanceof Date)) task[key] = new Date(value)
      }
      if (task.progress) task.progress.updatedAt = new Date(task.progress.updatedAt)
      if (task.assignment) task.assignment.assignedAt = new Date(task.assignment.assignedAt)
      this.#remember(task)
      // Recover tasks saved before the old two-write enqueue recorded their order.
      if (task.status === 'queued') this.queue.add(task.id)
    }
    // Older owners wrote outcomes and notified children in separate RPCs.
    await this.#commit([...this.tasks.values()])
  }

  #remember(task: TaskData) {
    // Dependency IDs are fixed at creation. Only their satisfaction can change.
    if (!this.tasks.has(task.id)) {
      for (const { taskId } of task.dependencies ?? []) {
        const children = this.dependants.get(taskId) ?? new Set<string>()
        children.add(task.id)
        this.dependants.set(taskId, children)
      }
    }
    this.tasks.set(task.id, task)
  }

  async createTask(options: CreateTaskOptions): Promise<TaskData | Denied> {
    await this.ready

    const id = options.id || `task_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
    if (typeof id !== 'string') return { denied: 'Invalid task ID' }
    if (this.tasks.has(id)) return { denied: `Task ${id} already exists` }
    if (options.scheduledFor !== undefined && !validScheduledTime(options.scheduledFor))
      return { denied: 'Invalid scheduled time' }
    const now = new Date()

    const dependencies = options.dependencies?.length ? blockers(options.dependencies) : undefined
    return this.#persist({
      id,
      name: options.name,
      description: options.description,
      status: dependencies?.length ? 'blocked' : options.scheduledFor ? 'scheduled' : 'pending',
      priority: options.priority ?? 'normal',
      createdAt: now,
      ...(options.input !== undefined && { input: options.input }),
      ...(options.scheduledFor !== undefined && { scheduledFor: options.scheduledFor }),
      ...(options.deadline !== undefined && { deadline: options.deadline }),
      ...(dependencies?.length && { dependencies }),
      metadata: {
        ...options.metadata,
        ...(options.tags && { tags: options.tags }),
        name: options.name,
      },
    })
  }

  async getTask(id: string): Promise<TaskData | null> {
    await this.ready
    return this.tasks.get(id) ?? null
  }

  async #persist(task: TaskData): Promise<TaskData> {
    const changes = await this.#commit([task])
    return changes.get(task.id)!
  }

  async #commit(work: TaskData[]) {
    const changes = new Map<string, TaskData>()
    const get = (id: string) => changes.get(id) ?? this.tasks.get(id)
    // Resolve against staged outcomes, including chains of opt-in failures.
    for (const candidate of work) {
      const next = resolveDependencies(changes.get(candidate.id) ?? candidate, get)
      if (next === get(next.id)) continue
      changes.set(next.id, next)
      if (next.status === 'completed' || next.status === 'failed') {
        for (const id of this.dependants.get(next.id) ?? []) work.push(get(id)!)
      }
    }
    if (!changes.size) return changes

    let queue: Set<string> | undefined
    const entries: [string, TaskData | string[]][] = []
    for (const [id, task] of changes) {
      entries.push([`task:${id}`, task])
      const queued = task.status === 'queued'
      if (this.queue.has(id) === queued) continue
      queue ??= new Set(this.queue)
      if (queued) queue.add(id)
      else queue.delete(id)
    }
    if (queue) entries.push(['queue', [...queue]])

    // Storage operations hold the input gate. Publish the cache only once
    // the outcome, dependants and queue have all been accepted together.
    const limit = 128
    if (entries.length <= limit) {
      await this.ctx.storage.put(Object.fromEntries(entries))
    } else {
      await this.ctx.storage.transaction(async (tx) => {
        for (let i = 0; i < entries.length; i += limit) {
          await tx.put(Object.fromEntries(entries.slice(i, i + limit)))
        }
      })
    }
    for (const task of changes.values()) this.#remember(task)
    if (queue) this.queue = queue
    return changes
  }

  // Check and reserve the attempt in the owner turn, before returning to
  // the caller that runs the supplier. Competing clients see the new status.
  async transitionAttempt(
    id: string,
    action: 'execute' | 'retry',
    worker?: WorkerRef
  ): Promise<TaskData | Denied> {
    await this.ready
    const task = this.tasks.get(id)
    if (!task) return { denied: `Task ${id} not found` }
    if (action === 'retry') {
      const next = retryFailedTask(task, (id) => this.tasks.get(id))
      return 'denied' in next ? next : this.#persist(next)
    }
    if (action !== 'execute') return { denied: 'Unknown task action' }
    const now = new Date()
    const denied = executionBlock(task, now)
    return denied ? { denied } : this.#start(task, now, worker)
  }

  #start(task: TaskData, now: Date, worker?: WorkerRef): Promise<TaskData> {
    return this.#persist({
      ...task,
      status: 'in_progress',
      startedAt: now,
      ...(worker && { assignment: { worker, assignedAt: now } }),
    })
  }

  async finishTask(
    id: string,
    outcome: TaskOutcome,
    attempt?: number | null
  ): Promise<TaskData | Denied> {
    await this.ready
    const task = this.tasks.get(id)
    if (!task) return { denied: `Task ${id} not found` }
    if (attempt !== undefined && (task.status !== 'in_progress' || retryCount(task) !== attempt))
      return { denied: `Task ${id} execution attempt is no longer active` }

    const completedAt = new Date()
    if (outcome.status === 'completed') {
      if (task.status !== 'in_progress') return { denied: `Cannot complete ${task.status} task` }
      return this.#persist({ ...task, status: 'completed', output: outcome.output, completedAt })
    }
    if (outcome.status !== 'failed') return { denied: 'Unknown task outcome' }
    if (isTerminal(task.status)) return { denied: `Cannot fail ${task.status} task` }
    return this.#persist({ ...task, status: 'failed', error: outcome.error, completedAt })
  }

  async updateProgress(id: string, percent: number, step?: string): Promise<TaskData | Denied> {
    await this.ready
    const task = this.tasks.get(id)
    if (!task) return { denied: `Task ${id} not found` }
    if (task.status !== 'in_progress')
      return { denied: 'Cannot update progress of task that is not in progress' }
    if (!validProgress(percent)) return { denied: 'Progress percent must be between 0 and 100' }
    return this.#persist({
      ...task,
      progress: { percent, updatedAt: new Date(), ...(step !== undefined && { step }) },
    })
  }

  async cancelTask(id: string, reason?: string): Promise<boolean> {
    await this.ready
    const task = this.tasks.get(id)
    if (!task || isTerminal(task.status)) return false
    await this.#persist({
      ...task,
      status: 'cancelled',
      completedAt: new Date(),
      ...(reason && { metadata: { ...task.metadata, cancellationReason: reason } }),
    })
    return true
  }

  async listTasks(options: ListOptions = {}): Promise<TaskData[]> {
    await this.ready

    let results = Array.from(this.tasks.values())

    // Filter by status
    if (options.status) {
      const statuses = Array.isArray(options.status) ? options.status : [options.status]
      results = results.filter((t) => statuses.includes(t.status))
    }

    // Filter by priority
    if (options.priority) {
      results = results.filter((t) => t.priority === options.priority)
    }

    // Filter by tags
    if (options.tags && options.tags.length > 0) {
      results = results.filter((t) => {
        const taskTags = (t.metadata?.['tags'] as string[]) || []
        return options.tags!.some((tag) => taskTags.includes(tag))
      })
    }

    // Search by name/description
    if (options.search) {
      const search = options.search.toLowerCase()
      results = results.filter(
        (t) => t.name.toLowerCase().includes(search) || t.description.toLowerCase().includes(search)
      )
    }

    // Sort
    if (options.sortBy) {
      results.sort((a, b) => {
        let aVal: number
        let bVal: number

        switch (options.sortBy) {
          case 'createdAt':
            aVal = a.createdAt.getTime()
            bVal = b.createdAt.getTime()
            break
          case 'priority':
            aVal = priorityOrder[a.priority]
            bVal = priorityOrder[b.priority]
            break
          default:
            return 0
        }

        return options.sortOrder === 'desc' ? bVal - aVal : aVal - bVal
      })
    }

    // Pagination
    const offset = options.offset ?? 0
    const limit = options.limit ?? results.length
    return results.slice(offset, offset + limit)
  }

  async getStats(): Promise<TaskStats> {
    await this.ready

    const byStatus: Record<string, number> = {}
    const byPriority: Record<string, number> = {}

    for (const task of this.tasks.values()) {
      byStatus[task.status] = (byStatus[task.status] || 0) + 1
      byPriority[task.priority] = (byPriority[task.priority] || 0) + 1
    }

    return {
      total: this.tasks.size,
      byStatus,
      byPriority,
    }
  }

  async getReadyTasks(): Promise<TaskData[]> {
    await this.ready

    const now = new Date()
    return Array.from(this.tasks.values()).filter((task) => !executionBlock(task, now))
  }

  async getDependants(taskId: string): Promise<TaskData[]> {
    await this.ready
    return Array.from(this.dependants.get(taskId) ?? [], (id) => this.tasks.get(id)!)
  }

  async planTask(id: string, plan: TaskPlan): Promise<TaskData | Denied> {
    await this.ready
    const task = this.tasks.get(id)
    if (!task) return { denied: `Task ${id} not found` }
    if (!waiting(task)) return { denied: `Cannot ${plan.action} ${task.status} task` }
    if (plan.action === 'schedule') {
      const { scheduledFor, priority = task.priority } = plan
      if (!validScheduledTime(scheduledFor)) return { denied: 'Invalid scheduled time' }
      return this.#persist({ ...task, status: 'scheduled', scheduledFor, priority })
    }
    if (plan.action !== 'enqueue') return { denied: 'Unknown task action' }
    const queued: TaskData = { ...task, status: 'queued' }
    const delay = plan.delaySeconds
    if (delay !== undefined && delay !== 0) {
      const until = new Date(Date.now() + Math.ceil(delay * 1000))
      if (!Number.isFinite(delay) || delay < 0 || !validScheduledTime(until))
        return { denied: 'Invalid queue delay' }
      if (!task.scheduledFor || task.scheduledFor < until) queued.scheduledFor = until
      queued.metadata = { ...task.metadata, queueDelay: delay }
    }
    return this.#persist(queued)
  }

  /** Preserve the original void-returning Durable Object RPC. */
  async enqueue(taskId: string): Promise<void> {
    requireTask(await this.planTask(taskId, { action: 'enqueue' }))
  }

  async dequeue(): Promise<TaskData | null> {
    await this.ready
    const now = new Date()
    let next: TaskData | undefined
    for (const id of this.queue) {
      const task = this.tasks.get(id)
      if (!task || executionBlock(task, now)) continue
      // Set iteration preserves enqueue order for equal priorities.
      if (!next || priorityOrder[task.priority] > priorityOrder[next.priority]) next = task
    }
    return next ? this.#start(next, now) : null
  }
}

// ============================================================================
// TaskServiceCore - RpcTarget for task operations
// ============================================================================

/**
 * Core task service - extends RpcTarget so it can be passed over RPC
 *
 * Contains all task functionality: create, schedule, execute, complete, etc.
 */
export class TaskServiceCore extends RpcTarget implements TaskServiceAPI {
  private readonly env: Env
  private readonly doStub: TaskStateStub

  constructor(env: Env) {
    super()
    this.env = env
    this.doStub = env.TASK_STATE.get(env.TASK_STATE.idFromName('global'))
  }

  /**
   * Create a new task
   */
  async create(options: CreateTaskOptions): Promise<TaskData> {
    return requireTask(await this.doStub.createTask(options))
  }

  /**
   * Schedule a task for future execution
   */
  async schedule(taskId: string, scheduledFor: Date, options?: ScheduleOptions): Promise<TaskData> {
    return requireTask(
      await this.doStub.planTask(taskId, { ...options, action: 'schedule', scheduledFor })
    )
  }

  /**
   * Start task execution
   */
  async execute(taskId: string, options?: ExecuteOptions): Promise<TaskData> {
    return requireTask(await this.doStub.transitionAttempt(taskId, 'execute', options?.worker))
  }

  /**
   * Complete a task with output
   */
  async complete(taskId: string, output: unknown): Promise<TaskData> {
    return requireTask(await this.doStub.finishTask(taskId, { status: 'completed', output }))
  }

  /** Fail a waiting or running task. */
  async fail(taskId: string, error: string | Error): Promise<TaskData> {
    const message = error instanceof Error ? error.message : error
    return requireTask(await this.doStub.finishTask(taskId, { status: 'failed', error: message }))
  }

  /**
   * Get task status
   */
  async getStatus(taskId: string): Promise<TaskData | null> {
    return this.doStub.getTask(taskId)
  }

  /**
   * Update task progress
   */
  async updateProgress(taskId: string, percent: number, step?: string): Promise<TaskData> {
    return requireTask(await this.doStub.updateProgress(taskId, percent, step))
  }

  /** Cancel a waiting or running task. */
  async cancel(taskId: string, reason?: string): Promise<boolean> {
    return this.doStub.cancelTask(taskId, reason)
  }

  /**
   * List tasks with optional filtering
   */
  async list(options?: ListOptions): Promise<TaskData[]> {
    return this.doStub.listTasks(options)
  }

  /**
   * Get task statistics
   */
  async getStats(): Promise<TaskStats> {
    return this.doStub.getStats()
  }

  /**
   * Retry a failed task
   */
  async retry(taskId: string): Promise<TaskData> {
    return requireTask(await this.doStub.transitionAttempt(taskId, 'retry'))
  }

  /**
   * Get tasks that are ready for execution (not blocked)
   */
  async getReadyTasks(): Promise<TaskData[]> {
    return this.doStub.getReadyTasks()
  }

  /**
   * Get tasks that depend on a given task
   */
  async getDependants(taskId: string): Promise<TaskData[]> {
    return this.doStub.getDependants(taskId)
  }

  /**
   * Enqueue a task for background processing
   */
  async enqueue(taskId: string, options?: EnqueueOptions): Promise<TaskData> {
    return requireTask(await this.doStub.planTask(taskId, { ...options, action: 'enqueue' }))
  }

  /**
   * Dequeue and start the next task
   */
  async dequeue(): Promise<TaskData | null> {
    return this.doStub.dequeue()
  }

  /**
   * Execute a task with AI
   */
  async executeWithAI(taskId: string): Promise<TaskData> {
    const task = await this.execute(taskId)
    const outcome = await this.#runAI(task)
    return requireTask(await this.doStub.finishTask(taskId, outcome, retryCount(task)))
  }

  async #runAI(task: TaskData): Promise<TaskOutcome> {
    if (!this.env.AI) return { status: 'failed', error: 'AI binding unavailable' }

    const input = task.input as { text?: string; prompt?: string } | undefined
    const prompt = input?.text || input?.prompt || task.description
    let response: unknown
    try {
      response = await this.env.AI.run('@cf/meta/llama-3.1-8b-instruct', {
        prompt,
        max_tokens: 256,
      })
    } catch {
      // The provider error may include the prompt or private account details.
      return { status: 'failed', error: 'AI request failed' }
    }
    const output =
      typeof response === 'string'
        ? response
        : (response as { response?: unknown } | null)?.response
    if (typeof output !== 'string' || !output.trim())
      return { status: 'failed', error: 'AI returned no text' }
    return { status: 'completed', output }
  }
}

// ============================================================================
// TaskService - WorkerEntrypoint
// ============================================================================

/**
 * Main task service exposed via RPC as WorkerEntrypoint
 *
 * Usage:
 *   const tasks = await env.TASKS.connect()
 *   const task = await tasks.create({ name: 'My Task', description: 'Do something' })
 *   await tasks.execute(task.id)
 *   await tasks.complete(task.id, { result: 'done' })
 */
export class TaskService extends WorkerEntrypoint<Env> {
  connect(): TaskServiceCore {
    return new TaskServiceCore(this.env)
  }
}

// Export as default for WorkerEntrypoint pattern
export default TaskService

// Export aliases
export { TaskService as TaskWorker }
