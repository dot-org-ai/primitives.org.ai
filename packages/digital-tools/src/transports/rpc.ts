import { RPC, http, type RPCProxy } from 'rpc.do'
import {
  createToolClient,
  type ToolClientOptions,
  type ToolTransport,
  type ToolServiceAPI,
} from '../client-core.js'

export const rpcTransport: ToolTransport<RPCProxy<ToolServiceAPI>> = {
  connect(url, options) {
    return RPC<ToolServiceAPI>(http(url, options?.token))
  },
}

export const DEFAULT_TOOL_WORKER_URL = 'https://digital-tools.workers.dev'

/** Connect to a digital-tools worker using RPC over HTTP. */
export function createRpcToolClient(
  url: string = DEFAULT_TOOL_WORKER_URL,
  options?: ToolClientOptions
): RPCProxy<ToolServiceAPI> {
  return createToolClient(rpcTransport, url, options)
}

const client = createRpcToolClient()
export default client
