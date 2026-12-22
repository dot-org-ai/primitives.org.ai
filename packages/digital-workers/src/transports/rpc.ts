import { RPC, http, type RPCProxy } from 'rpc.do'
import {
  createDigitalWorkersClient,
  type DigitalWorkersClientOptions,
  type DigitalWorkersAPI,
  type DigitalWorkersTransport,
} from '../client-core.js'

export const rpcTransport: DigitalWorkersTransport<RPCProxy<DigitalWorkersAPI>> = {
  connect(url, options) {
    return RPC<DigitalWorkersAPI>(http(url, options?.token))
  },
}

export const DEFAULT_DIGITAL_WORKERS_URL = 'https://digital-workers.workers.dev'

/**
 * Create a typed RPC client for the digital-workers worker
 *
 * @param url - The URL of the deployed digital-workers worker
 * @param options - Optional client configuration
 * @returns A typed RPC client with all DigitalWorkersServiceCore methods
 *
 * @example
 * ```ts
 * import { createDigitalWorkersClient } from 'digital-workers/client'
 *
 * // Connect to production
 * const client = createDigitalWorkersClient('https://digital-workers.workers.dev')
 *
 * // Spawn and manage workers
 * const agent = await client.spawn({ name: 'my-agent', type: 'agent' })
 * const human = await client.spawn({ name: 'reviewer', type: 'human' })
 *
 * // Send messages between workers
 * await client.send(agent.id, human.id, 'review-request', { content: 'Please review' })
 * const messages = await client.receive(human.id, { type: 'review-request' })
 *
 * // Coordinate multiple workers
 * const task = await client.fanOut(agent.id, [worker1.id, worker2.id], 'process', data)
 * const status = await client.getTaskStatus(task.id)
 * ```
 */
export function createRpcDigitalWorkersClient(
  url: string = DEFAULT_DIGITAL_WORKERS_URL,
  options?: DigitalWorkersClientOptions
): RPCProxy<DigitalWorkersAPI> {
  return createDigitalWorkersClient(rpcTransport, url, options)
}

/**
 * Default client instance connected to the production digital-workers worker
 *
 * @example
 * ```ts
 * import client from 'digital-workers/client'
 *
 * const worker = await client.spawn({ name: 'my-agent' })
 * ```
 */
const client = createRpcDigitalWorkersClient()

export default client
