import { RPC, http, type RPCProxy } from 'rpc.do'
import {
  createDigitalProductsClient,
  type DigitalProductsClientOptions,
  type DigitalProductsAPI,
  type DigitalProductsTransport,
} from '../client-core.js'

export const rpcTransport: DigitalProductsTransport<RPCProxy<DigitalProductsAPI>> = {
  connect(url, options) {
    return RPC<DigitalProductsAPI>(http(url, options?.token))
  },
}

export const DEFAULT_DIGITAL_PRODUCTS_URL = 'https://digital-products.workers.dev'

/**
 * Create a typed RPC client for the digital-products worker
 *
 * @param url - The URL of the deployed digital-products worker
 * @param options - Optional client configuration
 * @returns A typed RPC client with all ProductServiceCore methods
 *
 * @example
 * ```ts
 * import { createDigitalProductsClient } from 'digital-products/client'
 *
 * // Connect to production
 * const client = createDigitalProductsClient('https://digital-products.workers.dev')
 *
 * // Create a product
 * const product = await client.create({
 *   name: 'My API',
 *   description: 'A powerful API service',
 *   version: '1.0.0',
 * })
 *
 * // Add features
 * await client.addFeature(product.id, { name: 'Rate Limiting', description: 'API rate limiting' })
 * await client.addFeature(product.id, { name: 'Analytics', description: 'Usage analytics' })
 *
 * // Publish a version
 * await client.publish(product.id, '1.0.0', 'Initial release')
 *
 * // Create a bundle
 * const bundle = await client.compose('Enterprise Bundle', [product.id, otherProduct.id])
 * ```
 */
export function createRpcDigitalProductsClient(
  url: string = DEFAULT_DIGITAL_PRODUCTS_URL,
  options?: DigitalProductsClientOptions
): RPCProxy<DigitalProductsAPI> {
  return createDigitalProductsClient(rpcTransport, url, options)
}

/**
 * Default client instance connected to the production digital-products worker
 *
 * @example
 * ```ts
 * import client from 'digital-products/client'
 *
 * const product = await client.create({ name: 'My Product', description: 'Great', version: '1.0.0' })
 * ```
 */
const client = createRpcDigitalProductsClient()

export default client
