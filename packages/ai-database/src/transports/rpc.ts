import {
  RPC,
  http,
  type RPCProxy,
  type SqlQuery,
  type RemoteStorage,
  type RemoteCollections,
  type DatabaseSchema as RpcDatabaseSchema,
  type RpcSchema,
} from 'rpc.do'
import {
  createDatabaseClient,
  type DatabaseClientOptions,
  type DatabaseServiceAPI,
  type DatabaseTransport,
} from '../client-core.js'

/**
 * DO Client features available on RPC proxy
 * This mirrors the DOClientFeatures interface from rpc.do which is not exported
 */
interface DOClientFeatures {
  /** Tagged template SQL query */
  sql: <R = Record<string, unknown>>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ) => SqlQuery<R>
  /** Remote storage access */
  storage: RemoteStorage
  /** Remote collection access (MongoDB-style) */
  collection: RemoteCollections
  /** Get database schema */
  dbSchema: () => Promise<RpcDatabaseSchema>
  /** Get full RPC schema */
  schema: () => Promise<RpcSchema>
}

/**
 * Type for the AI Database RPC client
 */
export type DatabaseClient = RPCProxy<DatabaseServiceAPI> & DOClientFeatures

export const rpcTransport: DatabaseTransport<DatabaseClient> = {
  connect(url, options) {
    return RPC<DatabaseServiceAPI>(http(url, options?.token))
  },
}

export const DEFAULT_DATABASE_URL = 'https://ai-database.workers.dev'

/**
 * Create a typed RPC client for the ai-database worker
 *
 * @param url - The URL of the deployed ai-database worker
 * @param options - Optional client configuration
 * @returns A typed RPC client with all DatabaseService methods
 *
 * @example
 * ```ts
 * import { createDatabaseClient } from 'ai-database/client'
 *
 * // Connect to production
 * const client = createDatabaseClient('https://ai-database.workers.dev')
 *
 * // Connect to a namespace
 * const service = client.connect('my-namespace')
 *
 * // CRUD operations
 * const post = await service.create('Post', { title: 'Hello', content: 'World' })
 * const posts = await service.list('Post', { limit: 10 })
 * const found = await service.get('Post', post.$id)
 *
 * // Search
 * const results = await service.search('Post', 'hello')
 * const semantic = await service.semanticSearch('Post', 'greeting posts')
 *
 * // Relationships
 * await service.relate('Post', post.$id, 'author', 'User', userId)
 * const authors = await service.related('Post', post.$id, 'author')
 *
 * // Events
 * await service.emit({ event: 'Post.published', actor: userId, object: post.$id })
 * const events = await service.listEvents({ event: 'Post.published' })
 * ```
 */
export function createRpcDatabaseClient(
  url: string = DEFAULT_DATABASE_URL,
  options?: DatabaseClientOptions
): DatabaseClient {
  return createDatabaseClient(rpcTransport, url, options)
}

/**
 * Default client instance connected to the production ai-database worker
 *
 * @example
 * ```ts
 * import client from 'ai-database/client'
 *
 * const service = client.connect('my-namespace')
 * const post = await service.create('Post', { title: 'Hello' })
 * ```
 */
const client = createRpcDatabaseClient()

export default client
