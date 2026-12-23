/** Client contracts for digital-workers. The caller supplies the transport and endpoint. */

import type { WorkerType } from './types.js'

// ==================== Types ====================

/** Worker instance status */
type WorkerInstanceStatus = 'spawning' | 'running' | 'paused' | 'terminated' | 'error'

/** Worker instance state */
interface WorkerInstance {
  id: string
  name: string
  status: WorkerInstanceStatus
  type: WorkerType
  tier?: string | undefined
  createdAt: Date
  updatedAt: Date
  metadata?: Record<string, unknown> | undefined
}

/** Message sent between workers */
interface WorkerMessage<T = unknown> {
  id: string
  from: string
  to: string
  type: string
  payload: T
  timestamp: Date
  acknowledged?: boolean
}

/** Worker spawn options */
interface SpawnOptions {
  name?: string
  type?: WorkerType
  tier?: string
  metadata?: Record<string, unknown>
  timeout?: number
}

/** Receive options */
interface ReceiveOptions {
  type?: string
  limit?: number
  acknowledged?: boolean
}

/** List options */
interface ListOptions {
  status?: WorkerInstanceStatus
  type?: WorkerType
  tier?: string
  limit?: number
  includeTerminated?: boolean
}

/** Set state options */
interface SetStateOptions {
  metadata?: Record<string, unknown>
}

/** Broadcast result */
interface BroadcastResult {
  workerId: string
  success: boolean
  messageId?: string | undefined
  error?: string | undefined
}

/** Coordination task */
interface CoordinationTask<T = unknown> {
  id: string
  type: 'fanout' | 'pipeline' | 'race' | 'consensus'
  workers: string[]
  status: 'pending' | 'running' | 'completed' | 'failed'
  result?: T | undefined
  errors?: Error[] | undefined
  /** How many workers must agree, if `consensus()` got a quorum. Without one, all must. */
  quorum?: number
}

/** Consensus options */
interface ConsensusOptions {
  /**
   * How many different workers must agree, from 1 to all of them. The task records it for whoever
   * counts the votes, because the service does not count them.
   */
  quorum?: number
}

// ==================== API Type ====================

/**
 * DigitalWorkersAPI - Type-safe interface matching DigitalWorkersServiceCore RPC methods
 *
 * This interface mirrors all public methods on DigitalWorkersServiceCore so that
 * the RPC client provides full type safety when calling remote methods.
 */
export interface DigitalWorkersAPI {
  // Worker Lifecycle Management
  spawn(options?: SpawnOptions): Promise<WorkerInstance>
  terminate(workerId: string): Promise<boolean>
  pause(workerId: string): Promise<boolean>
  resume(workerId: string): Promise<boolean>

  // Worker Communication / Messaging
  send<T = unknown>(
    fromId: string,
    toId: string,
    type: string,
    payload: T
  ): Promise<WorkerMessage<T>>
  receive<T = unknown>(workerId: string, options?: ReceiveOptions): Promise<WorkerMessage<T>[]>
  acknowledge(workerId: string, messageId: string): Promise<boolean>
  broadcast<T = unknown>(
    fromId: string,
    toIds: string[],
    type: string,
    payload: T
  ): Promise<BroadcastResult[]>

  // Worker State Management
  getState(workerId: string): Promise<WorkerInstance | null>
  setState(workerId: string, options: SetStateOptions): Promise<void>
  list(options?: ListOptions): Promise<WorkerInstance[]>

  // Worker Coordination Patterns
  fanOut<T = unknown>(
    coordinatorId: string,
    workerIds: string[],
    type: string,
    payload: T
  ): Promise<CoordinationTask<T>>
  pipeline<T = unknown>(workerIds: string[], type: string, payload: T): Promise<CoordinationTask<T>>
  race<T = unknown>(workerIds: string[], type: string, payload: T): Promise<CoordinationTask<T>>
  consensus<T = unknown>(
    workerIds: string[],
    type: string,
    payload: T,
    options?: ConsensusOptions
  ): Promise<CoordinationTask<T>>
  getTaskStatus<T = unknown>(taskId: string): Promise<CoordinationTask<T> | null>
}

// ==================== Client Options ====================

/**
 * Options for creating a digital workers RPC client
 */
export interface DigitalWorkersClientOptions {
  /** Authentication token or API key */
  token?: string
  /** Request timeout in milliseconds */
  timeout?: number
  /** Custom headers to include in requests */
  headers?: Record<string, string>
}

/** Remote methods always return a promise, including synchronous service methods. */
export type DigitalWorkersClientProxy = {
  [K in keyof DigitalWorkersAPI]: DigitalWorkersAPI[K] extends (...args: infer A) => infer R
    ? (...args: A) => Promise<Awaited<R>>
    : DigitalWorkersAPI[K]
}

/** Port through which the client reaches a worker. */
export interface DigitalWorkersTransport<
  Client extends DigitalWorkersClientProxy = DigitalWorkersClientProxy
> {
  connect(url: string, options?: DigitalWorkersClientOptions): Client
}

/** Connect using the caller's transport, preserving its additional client features. */
export function createDigitalWorkersClient<Client extends DigitalWorkersClientProxy>(
  transport: DigitalWorkersTransport<Client>,
  url: string,
  options?: DigitalWorkersClientOptions
): Client {
  return transport.connect(url, options)
}
