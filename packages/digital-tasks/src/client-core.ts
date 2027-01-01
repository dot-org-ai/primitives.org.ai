/** Client contracts for digital-tasks. The caller supplies the transport and endpoint. */

import type { WorkerType } from './types.js'

// ============================================================================
// Shared RPC types. The worker imports these as types only.
// ============================================================================

export type TaskStatus =
  | 'pending'
  | 'scheduled'
  | 'queued'
  | 'blocked'
  | 'in_progress'
  | 'completed'
  | 'failed'
  | 'cancelled'

export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent' | 'critical'

export interface WorkerRef {
  type: WorkerType
  id: string
  name?: string
}

export interface TaskDependency {
  type: 'blocked_by'
  taskId: string
  satisfied: boolean
}

export interface TaskProgress {
  percent: number
  step?: string
  updatedAt: Date
}

export interface TaskAssignment {
  worker: WorkerRef
  assignedAt: Date
}

export interface TaskData<TInput = unknown, TOutput = unknown> {
  id: string
  name: string
  description: string
  status: TaskStatus
  priority: TaskPriority
  input?: TInput
  output?: TOutput
  error?: string
  scheduledFor?: Date
  deadline?: Date
  createdAt: Date
  startedAt?: Date
  completedAt?: Date
  progress?: TaskProgress
  dependencies?: TaskDependency[]
  assignment?: TaskAssignment
  metadata?: Record<string, unknown>
}

export interface CreateTaskOptions<TInput = unknown> {
  id?: string
  name: string
  description: string
  priority?: TaskPriority
  input?: TInput
  scheduledFor?: Date
  deadline?: Date
  tags?: string[]
  metadata?: Record<string, unknown>
  dependencies?: string[]
}

export interface ScheduleOptions {
  priority?: TaskPriority
}

export interface ExecuteOptions {
  worker?: WorkerRef
}

/** Identify the attempt that produced a result. */
export interface AttemptOptions {
  /**
   * The `metadata.retryCount` of the started task, or 0 if it is absent.
   * The connection that started a task supplies this itself. Any other
   * connection needs it once the task has been retried.
   */
  attempt?: number
}

export interface ListOptions {
  status?: TaskStatus | TaskStatus[]
  priority?: TaskPriority
  tags?: string[]
  search?: string
  sortBy?: 'createdAt' | 'priority'
  sortOrder?: 'asc' | 'desc'
  limit?: number
  offset?: number
}

export interface EnqueueOptions {
  delaySeconds?: number
}

export interface TaskStats {
  total: number
  byStatus: Record<string, number>
  byPriority: Record<string, number>
}

// ============================================================================
// TaskServiceAPI - the RPC interface for the client
// ============================================================================

/**
 * The RPC API surface exposed by the digital-tasks worker.
 *
 * TaskServiceCore implements this contract and the RPC proxy exposes it to clients.
 */
export interface TaskServiceAPI {
  /** Create a new task */
  create(options: CreateTaskOptions): Promise<TaskData>

  /** Schedule a task for future execution */
  schedule(taskId: string, scheduledFor: Date, options?: ScheduleOptions): Promise<TaskData>

  /** Start task execution */
  execute(taskId: string, options?: ExecuteOptions): Promise<TaskData>

  /** Complete a task with output */
  complete(taskId: string, output: unknown, options?: AttemptOptions): Promise<TaskData>

  /** Fail a task with error */
  fail(taskId: string, error: string | Error, options?: AttemptOptions): Promise<TaskData>

  /** Get task status */
  getStatus(taskId: string): Promise<TaskData | null>

  /** Update task progress */
  updateProgress(
    taskId: string,
    percent: number,
    step?: string,
    options?: AttemptOptions
  ): Promise<TaskData>

  /** Cancel a task */
  cancel(taskId: string, reason?: string): Promise<boolean>

  /** List tasks with optional filtering */
  list(options?: ListOptions): Promise<TaskData[]>

  /** Get task statistics */
  getStats(): Promise<TaskStats>

  /** Retry a failed task */
  retry(taskId: string): Promise<TaskData>

  /** Get tasks that are ready for execution */
  getReadyTasks(): Promise<TaskData[]>

  /** Get tasks that depend on a given task */
  getDependants(taskId: string): Promise<TaskData[]>

  /** Enqueue a task for background processing */
  enqueue(taskId: string, options?: EnqueueOptions): Promise<TaskData>

  /** Dequeue and start the next task */
  dequeue(): Promise<TaskData | null>

  /** Execute a task with AI */
  executeWithAI(taskId: string): Promise<TaskData>
}

// ============================================================================
// Client Options
// ============================================================================

/**
 * Options for creating a task client
 */
export interface TaskClientOptions {
  /** Authentication token or API key */
  token?: string
  /** Custom headers to include with requests */
  headers?: Record<string, string>
}

/** Port through which the client reaches a worker. */
export interface TaskTransport<Client extends TaskServiceAPI = TaskServiceAPI> {
  connect(url: string, options?: TaskClientOptions): Client
}

/** Connect using the caller's transport, preserving its additional client features. */
export function createTaskClient<Client extends TaskServiceAPI>(
  transport: TaskTransport<Client>,
  url: string,
  options?: TaskClientOptions
): Client {
  return transport.connect(url, options)
}
