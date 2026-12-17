/**
 * Task Queue - In-memory task queue implementation
 *
 * Provides task queuing, assignment, and execution management.
 *
 * @packageDocumentation
 */

import type {
  AnyTask,
  TaskQueue,
  TaskQueueOptions,
  TaskQuery,
  TaskStatus,
  TaskPriority,
  UpdateTaskOptions,
  WorkerRef,
  TaskQueueStats,
  TaskEvent,
} from './types.js'

import {
  isBlocking,
  isDue,
  isTerminal,
  priorityOrder,
  reconcile,
  validProgress,
} from './eligibility.js'

const statusEvent: Record<TaskStatus, TaskEvent['type']> = {
  pending: 'progress',
  queued: 'progress',
  assigned: 'assigned',
  in_progress: 'started',
  blocked: 'blocked',
  review: 'progress',
  completed: 'completed',
  failed: 'failed',
  cancelled: 'cancelled',
}

function awaitingStart(status: TaskStatus): boolean {
  return status === 'pending' || status === 'queued' || status === 'assigned'
}

function eligible(task: AnyTask, worker: WorkerRef): boolean {
  const allowed = task.allowedWorkers
  if (allowed && !allowed.includes('any') && !allowed.includes(worker.type)) return false
  return isDue(task, new Date()) && !task.dependencies?.some(isBlocking)
}

function canClaim(task: AnyTask, worker: WorkerRef): boolean {
  return (
    !task.assignment &&
    (task.status === 'pending' || task.status === 'queued') &&
    eligible(task, worker)
  )
}

function assign(worker: WorkerRef): UpdateTaskOptions {
  return {
    assignment: { worker, assignedAt: new Date() },
    event: { type: 'assigned', actor: worker, message: `Assigned to ${worker.name || worker.id}` },
  }
}

/**
 * In-memory task queue implementation
 */
class InMemoryTaskQueue implements TaskQueue {
  private readonly tasks = new Map<string, AnyTask>()

  async add(task: AnyTask): Promise<void> {
    if (this.tasks.has(task.id)) return

    // A prerequisite can finish before its dependant is added.
    if (task.dependencies?.some(isBlocking)) {
      const dependencies = reconcile(
        task.dependencies,
        (dep) => dep.satisfied || this.tasks.get(dep.taskId)?.status === 'completed'
      )
      const released = task.status === 'blocked' && !dependencies.some(isBlocking)
      const status = released ? 'queued' : task.status
      task = { ...task, dependencies, status }
    }
    const tool = task.tool ?? task.function
    this.applyUpdate(task, {
      event: { type: 'created', message: `Task created: ${tool?.name ?? task.id}` },
    })
    // Imported results are already terminal and never transition through complete().
    if (task.status === 'completed') this.releaseDependants(task.id)
  }

  async get(id: string): Promise<AnyTask | undefined> {
    return this.tasks.get(id)
  }

  async update(id: string, options: UpdateTaskOptions): Promise<AnyTask | undefined> {
    const task = this.tasks.get(id)
    if (
      task &&
      isTerminal(task.status) &&
      (options.status || options.assignment || options.progress)
    )
      return task
    if (options.progress?.percent !== undefined && !validProgress(options.progress.percent))
      throw new RangeError('Progress percent must be between 0 and 100')
    return task && this.applyUpdate(task, options)
  }

  private applyUpdate(task: AnyTask, options: UpdateTaskOptions, starter?: WorkerRef): AnyTask {
    const { event, progress, metadata, status, assignment, priority } = options
    const events = [...(task.events ?? [])]
    const timestamp = new Date()
    const record = (entry: Omit<TaskEvent, 'id' | 'timestamp'>) => {
      events.push({ ...entry, id: `evt_${timestamp.getTime()}_${events.length}`, timestamp })
    }
    if (event) record(event)
    if (status && status !== task.status) {
      // A direct start records an assignment and a start. A detailed outcome
      // already describes its transition and must not generate a second event.
      const type =
        status === 'queued' && task.status === 'blocked' ? 'unblocked' : statusEvent[status]
      if (type !== event?.type) {
        record({
          type,
          ...(starter && { actor: starter }),
          message: starter
            ? `Started by ${starter.name || starter.id}`
            : `Status changed from ${task.status} to ${status}`,
        })
      }
    }

    const updated: AnyTask = {
      ...task,
      ...(starter && { startedAt: timestamp }),
      ...(status && { status }),
      ...(status && isTerminal(status) && { completedAt: task.completedAt ?? timestamp }),
      ...(priority && { priority }),
      ...(assignment && { assignment }),
      ...(progress && {
        progress: { percent: 0, ...task.progress, ...progress, updatedAt: timestamp },
      }),
      ...(metadata && { metadata: { ...task.metadata, ...metadata } }),
      events,
    }
    this.tasks.set(task.id, updated)
    if (status === 'completed') this.releaseDependants(task.id)
    return updated
  }

  async remove(id: string): Promise<boolean> {
    return this.tasks.delete(id)
  }

  async query(options: TaskQuery): Promise<AnyTask[]> {
    let results = Array.from(this.tasks.values())

    // Filter by status
    if (options.status) {
      const statuses = Array.isArray(options.status) ? options.status : [options.status]
      results = results.filter((t) => statuses.includes(t.status))
    }

    // Filter by priority
    if (options.priority) {
      const priorities = Array.isArray(options.priority) ? options.priority : [options.priority]
      results = results.filter((t) => priorities.includes(t.priority))
    }

    // Filter by function type (reads `tool` with fallback to legacy `function`)
    if (options.functionType) {
      results = results.filter((t) => (t.tool ?? t.function)?.type === options.functionType)
    }

    // Filter by assigned worker
    if (options.assignedTo) {
      results = results.filter((t) => t.assignment?.worker.id === options.assignedTo)
    }

    // Filter by tags
    if (options.tags && options.tags.length > 0) {
      results = results.filter((t) => t.tags && options.tags!.some((tag) => t.tags!.includes(tag)))
    }

    // Filter by project
    if (options.projectId) {
      results = results.filter((t) => t.projectId === options.projectId)
    }

    // Filter by parent
    if (options.parentId) {
      results = results.filter((t) => t.parentId === options.parentId)
    }

    // Text search (reads `tool` with fallback to legacy `function`)
    if (options.search) {
      const search = options.search.toLowerCase()
      results = results.filter((t) => {
        const tool = t.tool ?? t.function
        if (!tool) return false
        return (
          tool.name.toLowerCase().includes(search) ||
          tool.description?.toLowerCase().includes(search)
        )
      })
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
          case 'deadline':
            aVal = a.deadline?.getTime() || Infinity
            bVal = b.deadline?.getTime() || Infinity
            break
          case 'status':
            aVal = a.status.charCodeAt(0)
            bVal = b.status.charCodeAt(0)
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
    results = results.slice(offset, offset + limit)

    return results
  }

  async getNextForWorker(worker: WorkerRef): Promise<AnyTask | undefined> {
    const queuedTasks = await this.query({
      status: ['pending', 'queued'],
      sortBy: 'priority',
      sortOrder: 'desc',
    })

    // A concurrent claim can invalidate a candidate while the query is pending.
    for (const { id } of queuedTasks) {
      const task = this.tasks.get(id)
      if (task && canClaim(task, worker)) return task
    }

    return undefined
  }

  async claim(taskId: string, worker: WorkerRef): Promise<boolean> {
    // Keep the eligibility check and assignment in one synchronous turn of this queue.
    const task = this.tasks.get(taskId)
    if (!task || !canClaim(task, worker)) return false
    this.applyUpdate(task, { ...assign(worker), status: 'assigned' })

    return true
  }

  start(taskId: string, worker: WorkerRef): AnyTask | undefined {
    const task = this.tasks.get(taskId)
    if (!task) return undefined
    if (!task.assignment) {
      if (!canClaim(task, worker)) return undefined
      return this.applyUpdate(task, { ...assign(worker), status: 'in_progress' }, worker)
    }

    const owner = task.assignment.worker
    if (owner.id !== worker.id || owner.type !== worker.type || !eligible(task, worker))
      return undefined
    if (task.status === 'in_progress') return task
    // Completing the final dependency requeues a task while retaining its owner.
    if (!awaitingStart(task.status)) return undefined
    return this.applyUpdate(task, { status: 'in_progress' }, owner)
  }

  async complete(taskId: string, output: unknown): Promise<void> {
    const task = this.tasks.get(taskId)
    if (!task || isTerminal(task.status)) return
    const completedAt = new Date()
    this.applyUpdate(
      { ...task, output: { value: output, producedAt: completedAt }, completedAt },
      {
        status: 'completed',
        event: {
          type: 'completed',
          message: 'Task completed successfully',
          data: { output },
          ...(task.assignment && { actor: task.assignment.worker }),
        },
      }
    )
  }

  private releaseDependants(taskId: string): void {
    for (const other of this.tasks.values()) {
      if (!other.dependencies) continue
      const dependencies = reconcile(
        other.dependencies,
        (dep) => dep.satisfied || dep.taskId === taskId
      )
      if (dependencies === other.dependencies) continue
      const released = other.status === 'blocked' && !dependencies.some(isBlocking)
      const updated = { ...other, dependencies }
      if (released) {
        this.applyUpdate(updated, {
          status: 'queued',
          event: { type: 'unblocked', message: 'All dependencies satisfied' },
        })
      } else {
        this.tasks.set(other.id, updated)
      }
    }
  }

  async fail(taskId: string, cause: string | Error): Promise<void> {
    const task = this.tasks.get(taskId)
    if (!task || isTerminal(task.status)) return
    const error = cause instanceof Error ? cause.message : cause
    this.applyUpdate(
      {
        ...task,
        error,
        ...(cause instanceof Error && { errorDetails: { stack: cause.stack } }),
      },
      {
        status: 'failed',
        event: {
          type: 'failed',
          message: `Task failed: ${error}`,
          data: { error },
          ...(task.assignment && { actor: task.assignment.worker }),
        },
      }
    )
  }

  async stats(): Promise<TaskQueueStats> {
    const tasks = Array.from(this.tasks.values())

    const byStatus: Record<TaskStatus, number> = {
      pending: 0,
      queued: 0,
      assigned: 0,
      in_progress: 0,
      blocked: 0,
      review: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
    }

    const byPriority: Record<TaskPriority, number> = {
      low: 0,
      normal: 0,
      high: 0,
      urgent: 0,
      critical: 0,
    }

    let totalWaitTime = 0
    let waitTimeCount = 0
    let totalCompletionTime = 0
    let completionTimeCount = 0

    for (const task of tasks) {
      byStatus[task.status]++
      byPriority[task.priority]++

      if (task.startedAt && task.createdAt) {
        totalWaitTime += task.startedAt.getTime() - task.createdAt.getTime()
        waitTimeCount++
      }

      if (task.completedAt && task.startedAt) {
        totalCompletionTime += task.completedAt.getTime() - task.startedAt.getTime()
        completionTimeCount++
      }
    }

    const stats: TaskQueueStats = {
      total: tasks.length,
      byStatus,
      byPriority,
    }
    if (waitTimeCount > 0) {
      stats.avgWaitTime = totalWaitTime / waitTimeCount
    }
    if (completionTimeCount > 0) {
      stats.avgCompletionTime = totalCompletionTime / completionTimeCount
    }
    return stats
  }
}

/**
 * Global task queue instance
 */
const defaultQueue = new InMemoryTaskQueue()
export const taskQueue: TaskQueue = defaultQueue

/** Claim and start in one turn. An active owner's retry returns the same task. */
export async function startTask(taskId: string, worker: WorkerRef): Promise<AnyTask | undefined> {
  return defaultQueue.start(taskId, worker)
}

/**
 * Create an independent in-memory queue. The options argument remains for
 * compatibility. This queue has no executor or persistent backend.
 */
export function createTaskQueue(_options?: TaskQueueOptions): TaskQueue {
  return new InMemoryTaskQueue()
}
