/**
 * Helper functions for common human-in-the-loop patterns
 */

import type {
  Role as RoleType,
  Team as TeamType,
  Goal as GoalType,
  KPI as KPIType,
  OKR as OKRType,
} from '@org.ai/types'
import { warnDeprecatedOnce, resetDeprecationTelemetry } from 'digital-workers/deprecation'
import type { Human as HumanType, ApprovalResponse, Notification } from './types.js'
import { Human } from './human.js'

/**
 * Create a default Human instance for convenience
 */
const defaultHuman = Human()

// ============================================================================
// Deprecation telemetry (PRD aip-qozi, consolidated in aip-chuu)
// ============================================================================

// Re-export the shared telemetry surface so existing callers
// (`import { warnDeprecatedOnce } from '../src/helpers.js'`) keep working
// while the canonical home of the helper is `digital-workers/deprecation`.
export { warnDeprecatedOnce } from 'digital-workers/deprecation'

/**
 * Reset the one-time deprecation tracker (test-only).
 *
 * @internal Legacy alias retained so existing tests keep compiling; new
 * tests should import `resetDeprecationTelemetry` directly from
 * `digital-workers/deprecation`.
 */
export function __resetDeprecationNotices(): void {
  resetDeprecationTelemetry()
}

/**
 * Define a human role
 *
 * @example
 * ```ts
 * const techLead = defineRole({
 *   id: 'tech-lead',
 *   name: 'Tech Lead',
 *   description: 'Technical leadership role',
 *   skills: ['code-review', 'architecture'],
 *   escalateTo: 'engineering-manager',
 * })
 * ```
 */
export function defineRole(role: RoleType): RoleType {
  return defaultHuman.defineRole(role)
}

/**
 * Define a team
 *
 * @example
 * ```ts
 * const engineering = defineTeam({
 *   id: 'engineering',
 *   name: 'Engineering Team',
 *   members: [{ id: 'alice', name: 'Alice', type: 'human' }],
 * })
 * ```
 */
export function defineTeam(team: TeamType): TeamType {
  return defaultHuman.defineTeam(team)
}

/**
 * Define goals for a team or individual. Returns what you give, and stores nothing.
 *
 * @example
 * ```ts
 * const q1Goals = defineGoals([{
 *   id: 'q1-2024',
 *   name: 'Q1 Goals',
 *   description: 'Launch v2.0 and improve performance',
 *   target: 100,
 *   progress: 0,
 *   status: 'not-started',
 *   targetDate: new Date('2024-03-31'),
 * }])
 * ```
 */
export function defineGoals(goals: GoalType[]): GoalType[] {
  return defaultHuman.defineGoals(goals)
}

/**
 * Request approval from a human.
 *
 * @deprecated Import `approve` from `digital-workers` and dispatch through
 * `personAsWorker(person)` instead. The Verb actions are now dispatched
 * through the unified Worker port; this re-export keeps the existing
 * `human-in-the-loop` lifecycle semantics but will be removed in the next
 * minor release. PRD: route Layer 5 through digital-workers (aip-qozi).
 *
 * @example
 * ```ts
 * const result = await approve({
 *   title: 'Deploy to production',
 *   description: 'Deploy v2.0.0 to production',
 *   subject: 'Production Deployment',
 *   input: { version: '2.0.0', environment: 'prod' },
 *   assignee: 'tech-lead@example.com',
 *   priority: 'high',
 * })
 *
 * if (result.approved) {
 *   await deploy()
 * }
 * ```
 */
export async function approve<TData = unknown>(params: {
  title: string
  description: string
  subject: string
  input: TData
  assignee?: string | string[]
  role?: string
  team?: string
  priority?: 'low' | 'normal' | 'high' | 'critical'
  timeout?: number
  escalatesTo?: string | string[]
  requiresApproval?: boolean
  approvers?: string[]
  metadata?: Record<string, unknown>
}): Promise<ApprovalResponse> {
  warnDeprecatedOnce(
    'human-in-the-loop.approve',
    "[human-in-the-loop] DEPRECATED: `approve` is now dispatched through the unified Worker port. Import `approve` from 'digital-workers' and dispatch through `personAsWorker(person)`. This re-export will be removed in the next minor release."
  )
  return defaultHuman.approve(params)
}

/**
 * Ask a question to a human.
 *
 * @deprecated Import `ask` from `digital-workers` and dispatch through
 * `personAsWorker(person)` instead. The Verb actions are now dispatched
 * through the unified Worker port; this re-export keeps the existing
 * `human-in-the-loop` lifecycle semantics but will be removed in the next
 * minor release. PRD: route Layer 5 through digital-workers (aip-qozi).
 *
 * @example
 * ```ts
 * import { ask } from 'digital-workers'
 * import { personAsWorker } from 'human-in-the-loop'
 *
 * const answer = await ask(personAsWorker(priya, { resolve }), 'Approve refund?')
 * ```
 */
export async function ask(params: {
  title: string
  question: string
  context?: unknown
  assignee?: string | string[]
  role?: string
  team?: string
  priority?: 'low' | 'normal' | 'high' | 'critical'
  timeout?: number
  suggestions?: string[]
  metadata?: Record<string, unknown>
}): Promise<string> {
  warnDeprecatedOnce(
    'human-in-the-loop.ask',
    "[human-in-the-loop] DEPRECATED: `ask` is now dispatched through the unified Worker port. Import `ask` from 'digital-workers' and dispatch through `personAsWorker(person)`. This re-export will be removed in the next minor release."
  )
  return defaultHuman.ask(params)
}

/**
 * Request a human to perform a task
 *
 * This uses the digital-workers interface for humans
 *
 * @example
 * ```ts
 * const result = await do({
 *   title: 'Review code',
 *   instructions: 'Review the PR and provide feedback',
 *   input: { prUrl: 'https://github.com/...' },
 *   assignee: 'senior-dev@example.com',
 * })
 * ```
 */
export async function do_<TInput = unknown, TOutput = unknown>(params: {
  title: string
  instructions: string
  input: TInput
  assignee?: string | string[]
  role?: string
  team?: string
  priority?: 'low' | 'normal' | 'high' | 'critical'
  timeout?: number
  tools?: any[]
  estimatedEffort?: string
  metadata?: Record<string, unknown>
}): Promise<TOutput> {
  warnDeprecatedOnce(
    'human-in-the-loop.do',
    "[human-in-the-loop] DEPRECATED: `do` is now dispatched through the unified Worker port. Import `do` from 'digital-workers' and dispatch through `personAsWorker(person)`. This re-export will be removed in the next minor release."
  )
  return defaultHuman.do(params)
}

// Export as 'do' for the API, but define as 'do_' to avoid reserved keyword
export { do_ as do }

/**
 * Request a human to make a decision
 *
 * @example
 * ```ts
 * const choice = await decide({
 *   title: 'Pick deployment strategy',
 *   options: ['blue-green', 'canary', 'rolling'],
 *   context: { risk: 'high', users: 100000 },
 *   assignee: 'devops-lead@example.com',
 * })
 * ```
 */
export async function decide<TOptions extends string = string>(params: {
  title: string
  description?: string
  options: TOptions[]
  context?: unknown
  assignee?: string | string[]
  role?: string
  team?: string
  priority?: 'low' | 'normal' | 'high' | 'critical'
  timeout?: number
  criteria?: string[]
  metadata?: Record<string, unknown>
}): Promise<TOptions> {
  warnDeprecatedOnce(
    'human-in-the-loop.decide',
    "[human-in-the-loop] DEPRECATED: `decide` is now dispatched through the unified Worker port. Import `decide` from 'digital-workers' and dispatch through `personAsWorker(person)`. This re-export will be removed in the next minor release."
  )
  return defaultHuman.decide(params)
}

/**
 * Request generation/content creation from a human
 *
 * This is a specialized form of do() for content generation
 *
 * @example
 * ```ts
 * const content = await generate({
 *   title: 'Write blog post',
 *   instructions: 'Write a blog post about our new feature',
 *   input: { topic: 'AI Assistant', targetAudience: 'developers' },
 *   assignee: 'content-writer@example.com',
 * })
 * ```
 */
export async function generate<TInput = unknown>(params: {
  title: string
  instructions: string
  input: TInput
  assignee?: string | string[]
  role?: string
  team?: string
  priority?: 'low' | 'normal' | 'high' | 'critical'
  timeout?: number
  metadata?: Record<string, unknown>
}): Promise<string> {
  warnDeprecatedOnce(
    'human-in-the-loop.generate',
    "[human-in-the-loop] DEPRECATED: `generate` is now dispatched through the unified Worker port. Import `generate` from 'digital-workers' and dispatch through `personAsWorker(person)`. This re-export will be removed in the next minor release."
  )
  return defaultHuman.do<TInput, string>(params)
}

/**
 * Type checking/validation request
 *
 * Ask a human to validate data or check type compliance
 *
 * @example
 * ```ts
 * const valid = await is({
 *   title: 'Validate user data',
 *   question: 'Is this user data valid and complete?',
 *   input: userData,
 *   assignee: 'data-specialist@example.com',
 * })
 * ```
 */
export async function is(params: {
  title: string
  question: string
  input: unknown
  assignee?: string | string[]
  role?: string
  team?: string
  priority?: 'low' | 'normal' | 'high' | 'critical'
  timeout?: number
  metadata?: Record<string, unknown>
}): Promise<boolean> {
  warnDeprecatedOnce(
    'human-in-the-loop.is',
    "[human-in-the-loop] DEPRECATED: `is` is now dispatched through the unified Worker port. Import `is` from 'digital-workers' and dispatch through `personAsWorker(person)`. This re-export will be removed in the next minor release."
  )
  const result = await defaultHuman.decide<'true' | 'false'>({
    title: params.title,
    description: params.question,
    options: ['true', 'false'],
    context: params.input,
    ...(params.assignee !== undefined && { assignee: params.assignee }),
    ...(params.role !== undefined && { role: params.role }),
    ...(params.team !== undefined && { team: params.team }),
    ...(params.priority !== undefined && { priority: params.priority }),
    ...(params.timeout !== undefined && { timeout: params.timeout }),
    ...(params.metadata !== undefined && { metadata: params.metadata }),
  })

  return result === 'true'
}

/**
 * Send a notification to a human
 *
 * @example
 * ```ts
 * await notify({
 *   type: 'info',
 *   title: 'Deployment complete',
 *   message: 'Version 2.0.0 deployed successfully',
 *   recipient: 'team@example.com',
 *   channels: ['slack', 'email'],
 * })
 * ```
 */
export async function notify(params: {
  type: 'info' | 'warning' | 'error' | 'success'
  title: string
  message: string
  recipient: string | string[]
  channels?: ('slack' | 'email' | 'sms' | 'web')[]
  priority?: 'low' | 'normal' | 'high' | 'critical'
  data?: unknown
}): Promise<Notification> {
  warnDeprecatedOnce(
    'human-in-the-loop.notify',
    "[human-in-the-loop] DEPRECATED: `notify` is now dispatched through the unified Worker port. Import `notify` from 'digital-workers' and dispatch through `personAsWorker(person)`. This re-export will be removed in the next minor release."
  )
  return defaultHuman.notify(params)
}

/**
 * Track Key Performance Indicators. Returns what you give, and stores nothing.
 *
 * @example
 * ```ts
 * kpis({
 *   id: 'monthly-revenue',
 *   name: 'Monthly Revenue',
 *   value: 150000,
 *   target: 200000,
 *   unit: 'USD',
 *   trend: 'up',
 * })
 * ```
 */
export function kpis(kpi: KPIType): KPIType {
  return defaultHuman.trackKPIs(kpi)
}

/**
 * Define Objectives and Key Results. Returns what you give, and stores nothing.
 *
 * @example
 * ```ts
 * okrs({
 *   id: 'q1-2024-growth',
 *   objective: 'Accelerate user growth',
 *   keyResults: [
 *     {
 *       description: 'Increase active users by 50%',
 *       progress: 0.3,
 *       current: 13000,
 *       target: 15000,
 *     },
 *     {
 *       description: 'Achieve 95% customer satisfaction',
 *       progress: 0.85,
 *       current: 0.93,
 *       target: 0.95,
 *     },
 *   ],
 *   period: 'Q1 2024',
 *   owner: 'ceo@example.com',
 * })
 * ```
 */
export function okrs(okr: OKRType): OKRType {
  return defaultHuman.defineOKRs(okr)
}

/**
 * Register a human worker in the system
 *
 * @example
 * ```ts
 * const alice = registerHuman({
 *   id: 'alice',
 *   name: 'Alice Smith',
 *   email: 'alice@example.com',
 *   roles: ['tech-lead', 'developer'],
 *   teams: ['engineering', 'frontend'],
 *   channels: {
 *     slack: 'U012AB3CD', // The Slack user ID, not @alice
 *     email: 'alice@example.com',
 *   },
 * })
 * ```
 */
export function registerHuman(human: HumanType): HumanType {
  return defaultHuman.registerHuman(human)
}

/**
 * Get the default Human manager instance
 *
 * Use this to access the underlying HumanManager for advanced operations
 */
export function getDefaultHuman(): ReturnType<typeof Human> {
  return defaultHuman
}
