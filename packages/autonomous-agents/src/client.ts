/**
 * RPC Client for Autonomous Agents
 *
 * Provides a typed RPC client that connects to the deployed
 * autonomous-agents worker through the RPC adapter in `./transports/rpc`.
 *
 * @example
 * ```ts
 * import { createAgentClient } from 'autonomous-agents/client'
 *
 * const client = createAgentClient('https://autonomous-agents.workers.dev')
 * const agent = await client.create({ name: 'Research Agent', model: 'claude-sonnet' })
 * await client.setGoal(agent.id, { description: 'Research topic X', priority: 'high' })
 * const plan = await client.plan(agent.id)
 * ```
 *
 * To supply a transport, use `autonomous-agents/client/core`.
 *
 * @packageDocumentation
 */

export type { AgentServiceAPI, AgentClientOptions } from './client-core.js'
export { default, createRpcAgentClient as createAgentClient } from './transports/rpc.js'
