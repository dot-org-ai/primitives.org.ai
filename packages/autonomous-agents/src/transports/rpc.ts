import { RPC, http, type RPCProxy } from 'rpc.do'
import {
  createAgentClient,
  type AgentClientOptions,
  type AgentServiceAPI,
  type AgentTransport,
} from '../client-core.js'

export const rpcTransport: AgentTransport<RPCProxy<AgentServiceAPI>> = {
  connect(url, options) {
    return RPC<AgentServiceAPI>(http(url, options?.token))
  },
}

export const DEFAULT_AGENT_URL = 'https://autonomous-agents.workers.dev'

/**
 * Create a typed RPC client for the autonomous-agents worker
 *
 * @param url - The URL of the deployed autonomous-agents worker
 * @param options - Optional client configuration
 * @returns A typed RPC client with all AgentServiceCore methods
 *
 * @example
 * ```ts
 * import { createAgentClient } from 'autonomous-agents/client'
 *
 * // Connect to production
 * const client = createAgentClient('https://autonomous-agents.workers.dev')
 *
 * // Create an agent
 * const agent = await client.create({
 *   name: 'Research Agent',
 *   model: 'claude-sonnet',
 *   role: 'researcher',
 * })
 *
 * // Set a goal
 * await client.setGoal(agent.id, {
 *   description: 'Research quantum computing advances',
 *   priority: 'high',
 * })
 *
 * // Generate and execute a plan
 * const plan = await client.plan(agent.id)
 * const results = await client.executePlan(agent.id)
 *
 * // Multi-agent coordination
 * const agent2 = await client.create({ name: 'Writer Agent', role: 'writer' })
 * const coordination = await client.coordinate({
 *   type: 'sequential',
 *   agents: [agent.id, agent2.id],
 *   goal: 'Research and write a report on quantum computing',
 * })
 * ```
 */
export function createRpcAgentClient(
  url: string = DEFAULT_AGENT_URL,
  options?: AgentClientOptions
): RPCProxy<AgentServiceAPI> {
  return createAgentClient(rpcTransport, url, options)
}

/**
 * Default client instance connected to the production autonomous-agents worker
 *
 * @example
 * ```ts
 * import client from 'autonomous-agents/client'
 *
 * const agent = await client.create({ name: 'MyAgent' })
 * ```
 */
const client = createRpcAgentClient()

export default client
