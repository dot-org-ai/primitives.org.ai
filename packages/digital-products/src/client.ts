/**
 * RPC Client for Digital Products
 *
 * Provides a typed RPC client that connects to the deployed
 * digital-products worker through the RPC adapter in `./transports/rpc`.
 *
 * @example
 * ```ts
 * import { createDigitalProductsClient } from 'digital-products/client'
 *
 * const client = createDigitalProductsClient('https://digital-products.workers.dev')
 * const product = await client.create({ name: 'My Product', description: 'A great product', version: '1.0.0' })
 * const feature = await client.addFeature(product.id, { name: 'Search', description: 'Full-text search' })
 * ```
 *
 * To supply a transport, use `digital-products/client/core`.
 *
 * @packageDocumentation
 */

export type { DigitalProductsAPI, DigitalProductsClientOptions } from './client-core.js'
export {
  default,
  createRpcDigitalProductsClient as createDigitalProductsClient,
} from './transports/rpc.js'
