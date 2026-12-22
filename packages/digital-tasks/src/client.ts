/**
 * RPC Client for digital-tasks
 *
 * Connects to a deployed digital-tasks worker through the RPC adapter,
 * providing a fully typed client for remote task management.
 *
 * @example
 * ```ts
 * import { createTaskClient } from 'digital-tasks/client'
 *
 * const tasks = createTaskClient('https://digital-tasks.workers.dev')
 * const task = await tasks.create({ name: 'My Task', description: 'Do something', priority: 'high' })
 * await tasks.execute(task.id)
 * await tasks.complete(task.id, { result: 'done' })
 * ```
 *
 * To supply a transport, use `digital-tasks/client/core`.
 *
 * @packageDocumentation
 */

export type {
  TaskStatus,
  TaskPriority,
  WorkerRef,
  TaskDependency,
  TaskProgress,
  TaskAssignment,
  TaskData,
  CreateTaskOptions,
  ScheduleOptions,
  ExecuteOptions,
  AttemptOptions,
  ListOptions,
  EnqueueOptions,
  TaskStats,
  TaskServiceAPI,
  TaskClientOptions,
} from './client-core.js'
export { default, createRpcTaskClient as createTaskClient } from './transports/rpc.js'
