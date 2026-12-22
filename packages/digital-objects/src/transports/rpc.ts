import {
  RPC,
  http,
  type RPCProxy,
  type SqlQuery,
  type RemoteStorage,
  type RemoteCollections,
  type DatabaseSchema,
  type RpcSchema,
} from 'rpc.do'
import {
  createDigitalObjectsClient,
  type DigitalObjectsClientOptions,
  type DigitalObjectsTransport,
  type DigitalObjectsAPI,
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
  dbSchema: () => Promise<DatabaseSchema>
  /** Get full RPC schema */
  schema: () => Promise<RpcSchema>
}

/**
 * Type for the Digital Objects RPC client
 */
export type DigitalObjectsClient = RPCProxy<DigitalObjectsAPI> & DOClientFeatures

export const rpcTransport: DigitalObjectsTransport<DigitalObjectsClient> = {
  connect(url, options) {
    return RPC<DigitalObjectsAPI>(http(url, options?.token))
  },
}

export const DEFAULT_DIGITAL_OBJECTS_URL = 'https://digital-objects.workers.dev'

/** Connect to a digital-objects worker using RPC over HTTP. */
export function createRpcDigitalObjectsClient(
  url: string = DEFAULT_DIGITAL_OBJECTS_URL,
  options?: DigitalObjectsClientOptions
): DigitalObjectsClient {
  return createDigitalObjectsClient(rpcTransport, url, options)
}

const client = createRpcDigitalObjectsClient()
export default client
