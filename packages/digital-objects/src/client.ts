/**
 * RPC Client for Digital Objects
 *
 * Provides a typed RPC client that connects to the deployed
 * digital-objects worker using rpc.do for remote procedure calls.
 *
 * @example
 * ```ts
 * import { createDigitalObjectsClient } from 'digital-objects/client'
 *
 * const client = createDigitalObjectsClient('https://digital-objects.workers.dev')
 * const post = await client.create('Post', { title: 'Hello World' })
 * const found = await client.get(post.id)
 * ```
 *
 * To supply a transport, use `digital-objects/client/core`.
 *
 * @packageDocumentation
 */

export type { DigitalObjectsClientOptions, DigitalObjectsAPI } from './client-core.js'
export {
  default,
  createRpcDigitalObjectsClient as createDigitalObjectsClient,
  type DigitalObjectsClient,
} from './transports/rpc.js'
