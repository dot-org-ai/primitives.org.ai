/**
 * RPC Client for digital-tools worker
 *
 * Connects to a deployed digital-tools worker using rpc.do,
 * providing a fully typed client for tool discovery, execution,
 * and MCP conversion.
 *
 * @example
 * ```ts
 * import { createToolClient } from 'digital-tools/client'
 *
 * const client = createToolClient('https://digital-tools.workers.dev')
 * const tools = await client.list()
 * const result = await client.executeTool('data.json.parse', { text: '{}' })
 * ```
 *
 * To supply a transport, use `digital-tools/client/core`.
 *
 * @packageDocumentation
 */

export type { ToolClientOptions, ToolServiceAPI } from './client-core.js'
export { default, createRpcToolClient as createToolClient } from './transports/rpc.js'
