/**
 * RPC Client for Digital Workers
 *
 * Provides a typed RPC client that connects to the deployed
 * digital-workers worker through the RPC adapter in `./transports/rpc`.
 *
 * @example
 * ```ts
 * import { createDigitalWorkersClient } from 'digital-workers/client'
 *
 * const client = createDigitalWorkersClient('https://digital-workers.workers.dev')
 * const worker = await client.spawn({ name: 'my-agent', type: 'agent' })
 * await client.send(worker.id, otherWorkerId, 'task', { data: 'hello' })
 * ```
 *
 * To supply a transport, use `digital-workers/client/core`.
 *
 * @packageDocumentation
 */

export type { DigitalWorkersAPI, DigitalWorkersClientOptions } from './client-core.js'
export {
  default,
  createRpcDigitalWorkersClient as createDigitalWorkersClient,
} from './transports/rpc.js'
