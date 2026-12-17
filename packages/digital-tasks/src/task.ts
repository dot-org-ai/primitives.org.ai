/**
 * Task - Core task creation and management functions
 *
 * @packageDocumentation
 */

import type { Task, AnyTask, CreateTaskOptions, WorkerRef, TaskResult, TaskEvent } from './types.js'
import { blockers, isTerminal, validScheduledTime } from './eligibility.js'
import { taskQueue } from './queue.js'
export { startTask } from './queue.js'

/**
 * Generate a unique task ID
 */
function generateTaskId(): string {
  return `task_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
}

/**
 * Create a new task from a function definition
 *
 * @example
 * ```ts
 * const task = await createTask({
 *   tool: {
 *     type: 'generative',
 *     name: 'summarize',
 *     args: { text: 'The text to summarize' },
 *     output: 'string',
 *     promptTemplate: 'Summarize: {{text}}',
 *   },
 *   input: { text: 'Long article content...' },
 *   priority: 'high',
 * })
 * ```
 */
export async function createTask<TInput = unknown, TOutput = unknown>(
  options: CreateTaskOptions<TInput, TOutput>
): Promise<Task<TInput, TOutput>> {
  return createTaskWithId(generateTaskId(), options)
}

/** @internal Project tasks have stable IDs before they enter the queue. */
export async function createTaskWithId<TInput = unknown, TOutput = unknown>(
  id: string,
  options: CreateTaskOptions<TInput, TOutput>
): Promise<Task<TInput, TOutput>> {
  const now = new Date()

  // Resolve the underlying Tool from either `tool` (preferred) or
  // the legacy `function` alias. Exactly one path is required; throw
  // a clear error if neither is set so callers see this at runtime.
  const tool = options.tool ?? options.function
  if (!tool) {
    throw new Error("createTask requires a 'tool' (preferred) or legacy 'function' option")
  }

  // Determine allowed workers from the Tool's function type
  let allowedWorkers = options.allowedWorkers
  if (!allowedWorkers) {
    const funcType = tool.type
    if (funcType === 'human') {
      allowedWorkers = ['human']
    } else if (funcType === 'agentic') {
      allowedWorkers = ['agent']
    } else {
      allowedWorkers = ['any']
    }
  }

  const task: Task<TInput, TOutput> = {
    id,
    $type: 'Task',
    // Action supertype: every Task is an Action of some Verb. Default
    // the verb to the underlying Tool's name when not supplied.
    verb: tool.name,
    // Tool is the canonical field (CONTEXT.md). The legacy `function`
    // alias is populated alongside for the duration of the deprecation
    // window so older readers continue to work.
    tool,
    function: tool,
    status: options.scheduledFor ? 'pending' : 'queued',
    priority: options.priority || 'normal',
    allowedWorkers,
    createdAt: now,
    events: [],
  }
  if (options.input !== undefined) {
    task.input = options.input
  }
  if (options.dependencies?.length) {
    task.dependencies = blockers(options.dependencies)
  }
  if (options.scheduledFor !== undefined) {
    if (!validScheduledTime(options.scheduledFor)) throw new Error('Invalid scheduled time')
    task.scheduledFor = options.scheduledFor
  }
  if (options.deadline !== undefined) {
    task.deadline = options.deadline
  }
  if (options.timeout !== undefined) {
    task.timeout = options.timeout
  }
  if (options.tags !== undefined) {
    task.tags = options.tags
  }
  if (options.parentId !== undefined) {
    task.parentId = options.parentId
  }
  if (options.projectId !== undefined) {
    task.projectId = options.projectId
  }
  if (options.metadata !== undefined) {
    task.metadata = options.metadata
  }
  // Issue-shaped fields (SVO co-design)
  if (options.title !== undefined) {
    task.title = options.title
  }
  if (options.body !== undefined) {
    task.body = options.body
  }
  if (options.labels !== undefined) {
    task.labels = options.labels
  }
  if (options.project !== undefined) {
    task.project = options.project
  }
  if (options.assignees !== undefined) {
    task.assignees = options.assignees
  }

  // Auto-assign if specified (single primary worker takes precedence)
  const primaryAssignee = options.assignTo ?? options.assignees?.[0]
  if (primaryAssignee) {
    task.assignment = {
      worker: primaryAssignee,
      assignedAt: now,
    }
    task.status = 'assigned'
  }

  if (task.dependencies?.length) task.status = 'blocked'
  await taskQueue.add(task)
  const stored = await taskQueue.get(id)
  if (!stored) throw new Error(`Task "${id}" removed during creation`)
  return stored
}

/**
 * Get a task by ID
 */
export async function getTask(id: string): Promise<AnyTask | undefined> {
  return taskQueue.get(id)
}

/**
 * Update task progress
 */
export async function updateProgress(
  taskId: string,
  percent: number,
  step?: string
): Promise<AnyTask | undefined> {
  return taskQueue.update(taskId, {
    progress: { percent, ...(step !== undefined && { step }) },
    event: {
      type: 'progress',
      message: step || `Progress: ${percent}%`,
      data: { percent, step },
    },
  })
}

function taskResult<TOutput>(
  taskId: string,
  task: AnyTask | undefined,
  outputFormat: 'value' | 'stored' = 'value'
): TaskResult<TOutput> {
  if (!task) {
    return {
      taskId,
      success: false,
      error: { code: 'TASK_NOT_FOUND', message: `Task "${taskId}" not found` },
    }
  }
  if (task.status === 'cancelled') {
    return {
      taskId,
      success: false,
      error: { code: 'TASK_CANCELLED', message: 'Task was cancelled' },
    }
  }
  const completedAt = task.completedAt ?? task.createdAt
  const startedAt = task.startedAt ?? completedAt
  const metadata = {
    duration: completedAt.getTime() - startedAt.getTime(),
    startedAt,
    completedAt,
    ...(task.assignment && { worker: task.assignment.worker }),
  }
  if (task.status === 'failed') {
    return {
      taskId,
      success: false,
      error: {
        code: 'TASK_FAILED',
        message: task.error ?? 'Task failed',
        ...(task.errorDetails && { details: task.errorDetails }),
      },
      metadata,
    }
  }
  // waitForTask exposes the queue's envelope. Imported tasks may already have raw output.
  const output =
    outputFormat === 'value' && task.output?.producedAt instanceof Date && 'value' in task.output
      ? task.output.value
      : task.output
  return { taskId, success: true, output, metadata }
}

/** Complete a task with output. */
export async function completeTask<TOutput>(
  taskId: string,
  output: TOutput
): Promise<TaskResult<TOutput>> {
  await taskQueue.complete(taskId, output)
  return taskResult(taskId, await taskQueue.get(taskId))
}

/** Fail a task with error. */
export async function failTask(taskId: string, error: string | Error): Promise<TaskResult> {
  await taskQueue.fail(taskId, error)
  return taskResult(taskId, await taskQueue.get(taskId))
}

/**
 * Cancel a task
 */
export async function cancelTask(taskId: string, reason?: string): Promise<boolean> {
  const task = await taskQueue.update(taskId, {
    status: 'cancelled',
    event: {
      type: 'cancelled',
      message: reason || 'Task cancelled',
    },
  })

  return task?.status === 'cancelled'
}

/**
 * Add a comment to a task
 */
export async function addComment(
  taskId: string,
  comment: string,
  author?: WorkerRef
): Promise<AnyTask | undefined> {
  const event: Omit<TaskEvent, 'id' | 'timestamp'> = {
    type: 'comment',
    message: comment,
  }
  if (author !== undefined) {
    event.actor = author
  }
  return taskQueue.update(taskId, { event })
}

/**
 * Create a subtask
 */
export async function createSubtask<TInput = unknown, TOutput = unknown>(
  parentTaskId: string,
  options: Omit<CreateTaskOptions<TInput, TOutput>, 'parentId'>
): Promise<Task<TInput, TOutput>> {
  return createTask({
    ...options,
    parentId: parentTaskId,
  })
}

/**
 * Get subtasks of a task
 */
export async function getSubtasks(parentTaskId: string): Promise<AnyTask[]> {
  return taskQueue.query({ parentId: parentTaskId })
}

/**
 * Wait for a task to complete
 */
export async function waitForTask(
  taskId: string,
  options?: { timeout?: number; pollInterval?: number }
): Promise<TaskResult> {
  const timeout = options?.timeout ?? 5 * 60 * 1000 // 5 minutes
  const pollInterval = options?.pollInterval ?? 1000 // 1 second

  const startTime = Date.now()

  while (Date.now() - startTime < timeout) {
    const task = await taskQueue.get(taskId)
    if (!task || isTerminal(task.status)) return taskResult(taskId, task, 'stored')

    // Wait before polling again
    await new Promise((resolve) => setTimeout(resolve, pollInterval))
  }

  return {
    taskId,
    success: false,
    error: {
      code: 'TIMEOUT',
      message: `Task did not complete within ${timeout}ms`,
    },
  }
}
