/** Client contracts for autonomous-agents. The caller supplies the transport and endpoint. */

import type {
  AgentConfig,
  AgentState,
  AgentGoal,
  AgentMemory,
  ActionPlan,
  ActionResult,
  CoordinationPattern,
  CoordinationResult,
} from './worker.js'

// ==================== API Type ====================

/**
 * AgentServiceAPI - Type-safe interface matching AgentServiceCore RPC methods
 *
 * This interface mirrors all public methods on AgentServiceCore so that
 * the RPC client provides full type safety when calling remote methods.
 */
export interface AgentServiceAPI {
  // Agent Lifecycle
  create(config: AgentConfig): Promise<AgentState>
  get(agentId: string): Promise<AgentState | null>
  list(options?: { status?: string; limit?: number }): Promise<AgentState[]>
  terminate(agentId: string): Promise<boolean>

  // Goal Management
  setGoal(agentId: string, goal: Omit<AgentGoal, 'id' | 'status'>): Promise<AgentGoal>
  getGoals(agentId: string): Promise<AgentGoal[]>
  updateGoal(agentId: string, goalId: string, updates: Partial<AgentGoal>): Promise<AgentGoal>
  removeGoal(agentId: string, goalId: string): Promise<boolean>

  // Reasoning and Planning
  plan(agentId: string, objective?: string): Promise<ActionPlan>
  getPlan(agentId: string): Promise<ActionPlan | null>
  updatePlan(agentId: string, updates: Partial<ActionPlan>): Promise<ActionPlan>

  // Action Execution
  execute(agentId: string, action: string, params?: Record<string, unknown>): Promise<ActionResult>
  executeStep(agentId: string, stepId: string): Promise<ActionResult>
  executePlan(agentId: string): Promise<ActionResult[]>

  // Memory and Context
  getMemory(agentId: string): Promise<AgentMemory>
  updateMemory(agentId: string, updates: Partial<AgentMemory>): Promise<AgentMemory>
  addToMemory(
    agentId: string,
    type: 'shortTerm' | 'longTerm' | 'context',
    data: unknown
  ): Promise<void>
  clearMemory(agentId: string, type?: 'shortTerm' | 'longTerm' | 'context' | 'all'): Promise<void>

  // Multi-Agent Coordination
  coordinate(pattern: CoordinationPattern): Promise<CoordinationResult>
  broadcast(agentIds: string[], message: string): Promise<void>
  delegate(fromAgentId: string, toAgentId: string, task: string): Promise<ActionResult>
}

// ==================== Client Options ====================

/**
 * Options for creating an agent RPC client
 */
export interface AgentClientOptions {
  /** Authentication token or API key */
  token?: string
  /** Request timeout in milliseconds */
  timeout?: number
  /** Custom headers to include in requests */
  headers?: Record<string, string>
}

/** Port through which the client reaches a worker. */
export interface AgentTransport<Client extends AgentServiceAPI = AgentServiceAPI> {
  connect(url: string, options?: AgentClientOptions): Client
}

/** Connect using the caller's transport, preserving its additional client features. */
export function createAgentClient<Client extends AgentServiceAPI>(
  transport: AgentTransport<Client>,
  url: string,
  options?: AgentClientOptions
): Client {
  return transport.connect(url, options)
}
