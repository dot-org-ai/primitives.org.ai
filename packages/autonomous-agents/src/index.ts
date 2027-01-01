/**
 * autonomous-agents - Primitives for building and orchestrating autonomous AI agents
 *
 * This package provides primitives for creating autonomous AI agents that can:
 * - Execute tasks and make decisions
 * - Work in teams with other agents and humans
 * - Track goals and metrics (KPIs, OKRs)
 * - Request approvals and human oversight
 * - Operate within defined roles and responsibilities
 *
 * @example
 * ```ts
 * import { Agent, Role, Team, Goals } from 'autonomous-agents'
 *
 * // Create a role
 * const productManager = Role({
 *   name: 'Product Manager',
 *   description: 'Manages product strategy and roadmap',
 *   skills: ['product strategy', 'user research', 'roadmap planning'],
 * })
 *
 * // Create an agent
 * const agent = Agent({
 *   name: 'ProductAgent',
 *   role: productManager,
 *   mode: 'autonomous',
 *   goals: [
 *     { id: 'g1', description: 'Define Q1 roadmap', target: '100%' }
 *   ],
 * })
 *
 * // Execute tasks
 * const result = await agent.do('Create product brief for feature X')
 *
 * // Make decisions
 * const choice = await agent.decide(['A', 'B', 'C'], 'Which feature to prioritize?')
 *
 * // Open a request. It returns `pending` and tells nobody, whatever the approver and channel are.
 * // To deliver it and collect the decision, use `approve` from `digital-workers`.
 * const approval = await agent.approve({
 *   title: 'Budget Request',
 *   description: 'Request $50k for research',
 *   data: { amount: 50000 },
 * })
 * ```
 *
 * @packageDocumentation
 */

// Core types
export type {
  Agent as AgentType,
  AgentConfig,
  AgentMode,
  AgentStatus,
  AgentHistoryEntry,
  Role as RoleType,
  Team as TeamType,
  TeamMember,
  Goal,
  GoalsConfig,
  KPI,
  OKR,
  KeyResult,
  Priority,
  ApprovalRequest,
  ApprovalResult,
  ApprovalStatus,
  NotificationOptions,
  CommunicationChannel,
} from './types.js'

// Re-export consolidated @org.ai/types shared types for consumers
// Use these for interoperability with other packages in the ecosystem
export type {
  GoalPriority,
  GoalStatus,
  GoalCategory,
  KPITrend,
  KPIFrequency,
  KPICategory,
  KPIHistoryEntry,
  OKRStatus,
  KeyResultStatus,
  MemberType,
  MemberStatus,
  MemberAvailability,
} from '@org.ai/types'

// Re-export @org.ai/types types with Org prefix for explicit interoperability
// These are the canonical types from @org.ai/types, different from the agent-specific types above
export type {
  OrgRole,
  OrgTeam,
  OrgTeamMember,
  OrgChannel,
  OrgGoal,
  OrgGoals,
  OrgGoalPriority,
  OrgGoalStatus,
  OrgKPI,
  OrgOKR,
  OrgKeyResult,
} from './types.js'

// Agent creation and management
export { Agent } from './agent.js'

// One run of an agent
export {
  AGENT_SESSION_STATUSES,
  AgentSession,
  endAgentSession,
  startAgentSession,
  type AgentSessionStatus,
  type AgentSessionUsage,
  type EndAgentSessionInput,
  type StartAgentSessionInput,
} from './session.js'

// Role definitions
export {
  Role,
  Roles,
  hasPermission,
  hasSkill,
  getPermissions,
  getSkills,
  mergeRoles,
} from './role.js'

// Team collaboration
export {
  Team,
  type TeamInstance,
  createTeamMember,
  teamMemberFromAgent,
  calculateTeamCapacity,
  getTeamSkills,
  teamHasSkill,
  findBestMemberForTask,
} from './team.js'

// Goals and objectives
export {
  Goals,
  type GoalsInstance,
  createGoal,
  createGoalWithSubgoals,
  isGoalOverdue,
  getOverdueGoals,
  getGoalsDueSoon,
  getGoalsByStatus,
  getTimeRemaining,
} from './goals.js'

// Metrics and performance tracking
export {
  kpi,
  kpis,
  okr,
  okrs,
  type KPIInstance,
  type KPIsCollection,
  type OKRInstance,
  type OKRsCollection,
  createKeyResult,
  updateKeyResultStatus,
} from './metrics.js'

// Standalone action primitives
// These can be used independently or through an Agent instance
export {
  doAction as do,
  doAction,
  ask,
  decide,
  approve,
  executeApproval,
  generate,
  is,
  notify,
  warnDeprecatedOnce,
  __resetDeprecationNotices,
} from './actions.js'

// Shared ask-dispatch builder (parity-critical generateObject construction).
// The Agent-as-Worker adapter (`agentAsWorker`) lives on the `./worker`
// subpath because it depends on the Cloudflare WorkerEntrypoint module.
export {
  buildAskGenerateOptions,
  runAsk,
  DEFAULT_ASK_SCHEMA,
  DEFAULT_ASK_SYSTEM,
} from './ask-dispatch.js'
