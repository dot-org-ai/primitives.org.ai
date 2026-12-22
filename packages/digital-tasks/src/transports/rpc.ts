import { RPC, http } from 'rpc.do'
import {
  createTaskClient,
  type TaskClientOptions,
  type TaskServiceAPI,
  type TaskTransport,
} from '../client-core.js'

export const rpcTransport: TaskTransport<TaskServiceAPI> = {
  connect(url, options) {
    return RPC<TaskServiceAPI>(http(url, options?.token))
  },
}

export const DEFAULT_TASK_URL = 'https://digital-tasks.workers.dev'

/**
 * Create a typed RPC client for the digital-tasks worker.
 *
 * @param url - The URL of the deployed digital-tasks worker
 * @param options - Optional configuration (auth token, custom headers)
 * @returns A fully typed RPC client proxy
 *
 * @example
 * ```ts
 * import { createTaskClient } from 'digital-tasks/client'
 *
 * // Connect to a deployed worker
 * const tasks = createTaskClient('https://digital-tasks.workers.dev')
 *
 * // Create and manage tasks
 * const task = await tasks.create({
 *   name: 'Analyze data',
 *   description: 'Run data analysis pipeline',
 *   priority: 'high',
 * })
 *
 * // Execute the task
 * await tasks.execute(task.id)
 *
 * // Track progress
 * await tasks.updateProgress(task.id, 50, 'Processing...')
 *
 * // Complete with output
 * await tasks.complete(task.id, { results: [1, 2, 3] })
 *
 * // List all completed tasks
 * const completed = await tasks.list({ status: 'completed' })
 * ```
 *
 * @example
 * ```ts
 * // With authentication
 * const tasks = createTaskClient('https://digital-tasks.workers.dev', {
 *   token: 'my-api-key',
 * })
 * ```
 */
export function createRpcTaskClient(
  url: string = DEFAULT_TASK_URL,
  options?: TaskClientOptions
): TaskServiceAPI {
  return createTaskClient(rpcTransport, url, options)
}

/**
 * Default task client connected to digital-tasks.workers.dev
 *
 * @example
 * ```ts
 * import client from 'digital-tasks/client'
 *
 * const task = await client.create({
 *   name: 'Quick task',
 *   description: 'A task using the default client',
 * })
 * ```
 */
const client = createRpcTaskClient()

export default client
