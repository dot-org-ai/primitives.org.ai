/**
 * Type definitions for digital-workers
 *
 * Digital workers (Agents and Humans) communicate through Actions that integrate
 * with the ai-workflows system. Worker actions (notify, ask, approve, decide)
 * are durable workflow actions with Actor/Object semantics.
 *
 * ## Key Concepts
 *
 * - **Worker**: Common interface for Agent and Human
 * - **Contacts**: How a worker can be reached (email, slack, phone, etc.)
 * - **Action**: Durable workflow action (notify, ask, approve, decide)
 * - **Team**: Group of workers with shared contacts
 * - **CapabilityTier**: Agent capability level (code, generative, agentic, human)
 *
 * @packageDocumentation
 */

import type { SimpleSchema } from 'ai-functions'
import type { Thing, ThingRef } from 'digital-objects'
import type { ThingRef as SchemaThingRef } from 'schema.org.ai'
import type { CapabilityTier, CapabilityProfile } from './capability-tiers.js'
import type { DeliveryOptions } from './transports.js'

// Import consolidated types from @org.ai/types
import type {
  Role,
  Team,
  Goal,
  Goals,
  KPI,
  OKR,
  TeamMember,
  KeyResult,
  WorkerKind,
} from '@org.ai/types'

// Re-export @org.ai/types types for convenience
export type { Role, Team, Goal, Goals, KPI, OKR, TeamMember, KeyResult }

// The schema.org.ai entities, which have a `$id` and a `$type`
export type { AgentType, HumanType, RoleType, TeamType, TaskType } from '@org.ai/types'

// Re-export digital-objects core types used by Worker/Role surfaces
export type { Thing, ThingRef }

// ============================================================================
// Identity (SVO co-design — aip-ttfk)
// ============================================================================

/**
 * IdentityRef — reference to an `id.org.ai` Identity record.
 *
 * Widened from the `string`-only placeholder introduced in aip-ttfk to the
 * `schema.org.ai` `ThingRef` shape now that the upstream package has shipped
 * (`schema.org.ai@^0.1.0`). Two shapes are accepted:
 *   - bare string `$id` (back-compat with the original `IdentityRef = string`)
 *   - `{ $id, $type, name? }` typed reference, so callers can route by class
 *     without first resolving the Identity record.
 *
 * Per the SVO co-design plan (`docs/plans/2026-05-05-svo-co-design.md`,
 * step 4), a `Worker` carries an `IdentityRef` so AuthBroker and
 * PaymentBroker can gate Tool invocations on the worker's scopes and
 * funding instruments. The typed form lets `Worker.resolve()` skip a
 * fetch when `$type` is already known.
 */
export type IdentityRef = SchemaThingRef

// ============================================================================
// Worker Types
// ============================================================================

/**
 * Who or what performs the work:
 *
 * - `code` - a deterministic handler, with no model involved
 * - `generative` - a single model call
 * - `agent` - a model working in a loop with tools
 * - `human` - a person
 *
 * Derived from the canonical `FunctionKind`, so the two cannot drift apart.
 */
export type WorkerType = WorkerKind

/**
 * Worker status
 */
export type WorkerStatus =
  | 'available' // Ready to accept work
  | 'busy' // Currently working
  | 'away' // Not available (break, offline)
  | 'offline' // Disconnected

// ============================================================================
// Contact Channel Types
// ============================================================================

/**
 * Contact channel names - how workers can be reached
 */
export type ContactChannel =
  | 'email' // Email communication
  | 'slack' // Slack workspace
  | 'teams' // Microsoft Teams
  | 'discord' // Discord server
  | 'phone' // Voice calls
  | 'sms' // SMS text messages
  | 'whatsapp' // WhatsApp messaging
  | 'telegram' // Telegram messaging
  | 'web' // Web UI/dashboard
  | 'api' // Programmatic API
  | 'webhook' // Webhook callbacks

/**
 * Email contact - simple string or config object
 */
export interface EmailContact {
  address: string
  name?: string
  verified?: boolean
}

/**
 * Slack contact - mention, channel, or config
 */
export interface SlackContact {
  workspace?: string
  user?: string
  channel?: string
  botToken?: string
}

/**
 * Teams contact
 */
export interface TeamsContact {
  tenant?: string
  user?: string
  team?: string
  channel?: string
}

/**
 * Discord contact
 */
export interface DiscordContact {
  server?: string
  user?: string
  channel?: string
}

/**
 * Phone contact
 */
export interface PhoneContact {
  number: string
  country?: string
  verified?: boolean
  voice?: string
  language?: string
}

/**
 * SMS contact
 */
export interface SmsContact {
  number: string
  verified?: boolean
}

/**
 * WhatsApp contact
 */
export interface WhatsAppContact {
  number: string
  verified?: boolean
}

/**
 * Telegram contact
 */
export interface TelegramContact {
  user?: string
  chat?: string
}

/**
 * Web UI contact
 */
export interface WebContact {
  url?: string
  userId?: string
  pushEnabled?: boolean
}

/**
 * API contact (for agents)
 */
export interface ApiContact {
  endpoint: string
  auth?: 'bearer' | 'api-key' | 'oauth' | 'none'
  version?: string
}

/**
 * Webhook contact
 */
export interface WebhookContact {
  url: string
  secret?: string
  events?: string[]
}

/**
 * Contacts - how a worker can be reached
 *
 * Each channel can be a simple string or a config object.
 *
 * @example
 * ```ts
 * contacts: {
 *   email: 'alice@company.com',
 *   slack: { workspace: 'acme', user: 'U123' },
 *   phone: '+1-555-1234',
 * }
 * ```
 */
export interface Contacts {
  email?: string | EmailContact
  slack?: string | SlackContact
  teams?: string | TeamsContact
  discord?: string | DiscordContact
  phone?: string | PhoneContact
  sms?: string | SmsContact
  whatsapp?: string | WhatsAppContact
  telegram?: string | TelegramContact
  web?: string | WebContact
  api?: string | ApiContact
  webhook?: string | WebhookContact
}

/**
 * Contact preferences for routing
 */
export interface ContactPreferences {
  primary?: ContactChannel
  urgent?: ContactChannel
  fallback?: ContactChannel[]
  quietHours?: {
    start: string
    end: string
    timezone?: string
  }
}

// ============================================================================
// Core Worker Interface
// ============================================================================

/**
 * Worker - common interface for Agent and Human
 *
 * Workers are execution entities that can perform tasks and be reached
 * through their configured contact channels.
 *
 * @example
 * ```ts
 * const alice: Worker = {
 *   id: 'user_alice',
 *   name: 'Alice',
 *   type: 'human',
 *   status: 'available',
 *   contacts: {
 *     email: 'alice@company.com',
 *     slack: { workspace: 'acme', user: 'U123' },
 *     phone: '+1-555-1234',
 *   },
 * }
 * ```
 */
export interface Worker {
  id: string
  name: string
  type: WorkerType
  status: WorkerStatus
  contacts: Contacts
  preferences?: ContactPreferences
  role?: WorkerRole
  teams?: string[]
  skills?: string[]
  tools?: string[]
  /** Capability tier (code, generative, agentic, human) */
  capabilityTier?: CapabilityTier
  /** Full capability profile for detailed configuration */
  capabilityProfile?: CapabilityProfile
  /**
   * Reference to this Worker's `id.org.ai` Identity record (DID + scopes +
   * payment instruments). Optional for backward compatibility — populated
   * by deployments that have wired up an `id.org.ai` AuthBroker/
   * PaymentBroker. SVO co-design step 4 (aip-ttfk).
   */
  identity?: IdentityRef
  /**
   * Optional Verb-dispatch port. When present, `digital-workers` action
   * verbs (`ask`, …) route to this dispatcher INSTEAD of channel delivery.
   *
   * This is the seam that lets Layer 5 packages fill the Worker port:
   *   - `autonomous-agents.agentAsWorker(agent)` attaches a dispatcher that
   *     routes `ask` through `ai-functions.generateObject` with the Agent's
   *     role/goals as system context (preserving the prior
   *     `autonomous-agents.ask` semantics).
   *   - `human-in-the-loop.personAsWorker(person)` attaches a dispatcher that
   *     surfaces the Human lifecycle (claim / progress / resolve / escalate)
   *     plus channel delivery.
   *
   * When absent, the verbs fall back to channel routing (the original
   * behaviour). A `Role` target resolves to its current filler's dispatcher
   * at dispatch time. PRD: route-layer5-through-digital-workers (aip-qozi).
   */
  dispatch?: WorkerDispatcher
  metadata?: Record<string, unknown>
}

// ============================================================================
// Worker Dispatch Port (PRD: route Layer 5 through digital-workers — aip-qozi)
// ============================================================================

/**
 * Input to a Worker dispatcher's `ask` verb.
 *
 * Carries the same payload `digital-workers.ask` resolves from its
 * `(target, question, options)` arguments, so a dispatcher receives exactly
 * what the caller intended without re-deriving it.
 */
export interface WorkerAskInput {
  /** The question to route to the Worker. */
  question: string
  /** Optional structured-response schema (forwarded to the LLM / lifecycle). */
  schema?: SimpleSchema
  /** Optional context object (becomes system context for an Agent filler). */
  context?: Record<string, unknown>
  /** Optional timeout in milliseconds. 0 or `Infinity` means no limit. */
  timeout?: number
  /**
   * The channels that the caller asked for. The dispatcher chooses the channel, so it may use
   * another. `personAsWorker()` of human-in-the-loop always uses its own channel adapter.
   */
  via?: ContactChannel | ContactChannel[]
}

/**
 * Result returned by a Worker dispatcher's `ask` verb.
 */
export interface WorkerAskOutput<T = string> {
  /** The Worker's answer. */
  answer: T
  /**
   * Who actually answered. For an Agent filler this is the agent Worker; for
   * a Role this is the resolved filler. `digital-workers.ask` uses this to
   * populate `AskResult.answeredBy` when the dispatcher supplies it.
   */
  answeredBy?: WorkerRef
}

/**
 * Input to a Worker dispatcher's `approve` verb.
 *
 * Mirrors the `(request, target, options)` shape that `digital-workers.approve`
 * resolves so a dispatcher receives exactly what the caller intended.
 */
export interface WorkerApproveInput {
  /** The thing being requested for approval (rendered to the human). */
  request: string
  /** Optional context object (decision pros/cons, deadline, etc.). */
  context?: Record<string, unknown>
  /** Optional timeout in milliseconds (becomes the lifecycle SLA window). 0 means no limit. */
  timeout?: number
  /** Whether rejection or timeout should escalate to the next tier. */
  escalate?: boolean
  /**
   * The channels that the caller asked for. The dispatcher chooses the channel, so it may use
   * another. `personAsWorker()` of human-in-the-loop always uses its own channel adapter.
   */
  via?: ContactChannel | ContactChannel[]
}

/**
 * Result returned by a Worker dispatcher's `approve` verb.
 */
export interface WorkerApproveOutput {
  /** Whether the request was approved (`true`) or rejected (`false`). */
  approved: boolean
  /** Free-form notes captured alongside the decision. */
  notes?: string
  /**
   * Who actually decided. For an Agent filler this is the agent Worker; for a
   * Person this is the resolver. `digital-workers.approve` uses this to
   * populate `ApprovalResult.approvedBy` when the dispatcher supplies it.
   */
  approvedBy?: WorkerRef
  /**
   * Set when nobody decided, and `approved` is the default that the host chose for that.
   * Then `approvedBy` is not set.
   */
  byDefault?: true
}

/**
 * Input to a Worker dispatcher's `notify` verb.
 *
 * Mirrors the `(target, message, options)` shape that `digital-workers.notify`
 * resolves so a dispatcher receives exactly what the caller intended.
 */
export interface WorkerNotifyInput {
  /** The notification body. */
  message: string
  /** Priority hint forwarded to the channel adapter. */
  priority?: 'low' | 'normal' | 'high' | 'urgent'
  /** Free-form metadata forwarded to the channel adapter. */
  metadata?: Record<string, unknown>
  /**
   * The channels that the caller asked for. The dispatcher chooses the channel, so it may use
   * another. `personAsWorker()` of human-in-the-loop always uses its own channel adapter.
   */
  via?: ContactChannel | ContactChannel[]
}

/**
 * Result returned by a Worker dispatcher's `notify` verb.
 *
 * `notify` is fire-and-forget — the result simply signals whether the filler
 * accepted the message. `digital-workers.notify` adds delivery metadata
 * (channel, recipients, messageId) around this.
 */
export interface WorkerNotifyOutput {
  /** Whether the dispatcher accepted the message for delivery. */
  sent: boolean
  /** Optional notes — e.g. why a notify was no-oped by an Agent filler. */
  notes?: string
}

/**
 * Input to a Worker dispatcher's `do` verb.
 *
 * Carries the payload `digital-workers.do` resolves from its
 * `(task, options)` arguments.
 */
export interface WorkerDoInput {
  /** The task description. */
  task: string
  /** Optional context object (passed into the LLM / lifecycle). */
  context?: Record<string, unknown>
  /** Optional structured-response schema. */
  schema?: SimpleSchema
  /** Optional timeout in milliseconds. 0 or `Infinity` means no limit. */
  timeout?: number
}

/**
 * Result returned by a Worker dispatcher's `do` verb.
 */
export interface WorkerDoOutput<T = unknown> {
  /** The task result. */
  result: T
  /** Who actually executed the task. */
  doneBy?: WorkerRef
}

/**
 * Input to a Worker dispatcher's `decide` verb.
 */
export interface WorkerDecideInput<T = string> {
  /** The options to choose between. */
  options: T[]
  /** Optional context, passed into the LLM / lifecycle. */
  context?: string | Record<string, unknown>
  /** Optional structured-response schema (override). */
  schema?: SimpleSchema
  /** Optional timeout in milliseconds. 0 or `Infinity` means no limit. */
  timeout?: number
}

/**
 * Result returned by a Worker dispatcher's `decide` verb.
 */
export interface WorkerDecideOutput<T = string> {
  /** The chosen option. */
  decision: T
  /** Who made the decision. */
  decidedBy?: WorkerRef
  /** Why, if the worker says so */
  reasoning?: string
  /** How sure the worker is, from 0 to 1, if it says so */
  confidence?: number
}

/**
 * Input to a Worker dispatcher's `generate` verb.
 */
export interface WorkerGenerateInput {
  /** The generation prompt. */
  prompt: string
  /** Optional structured-response schema. */
  schema?: SimpleSchema
  /** Optional system prompt override. */
  system?: string
  /** Optional context. */
  context?: Record<string, unknown>
  /** Optional timeout in milliseconds. 0 or `Infinity` means no limit. */
  timeout?: number
}

/**
 * Result returned by a Worker dispatcher's `generate` verb.
 */
export interface WorkerGenerateOutput<T = unknown> {
  /** The generated content. */
  content: T
  /** Who generated it. */
  generatedBy?: WorkerRef
}

/**
 * Input to a Worker dispatcher's `is` verb.
 */
export interface WorkerIsInput {
  /** The value being checked. */
  value: unknown
  /** Type name or schema to validate against. */
  type: string | SimpleSchema
  /** Optional context. */
  context?: Record<string, unknown>
  /** Optional timeout in milliseconds. 0 or `Infinity` means no limit. */
  timeout?: number
}

/**
 * Result returned by a Worker dispatcher's `is` verb.
 */
export interface WorkerIsOutput {
  /** Whether the value matches the type. */
  valid: boolean
  /** Who made the determination. */
  checkedBy?: WorkerRef
}

/**
 * WorkerDispatcher — the runtime Verb-dispatch port a Worker filler satisfies.
 *
 * The **contract that the Agent-as-Worker and Person-as-Worker adapters
 * implement**. A dispatcher is a thin, kind-specific strategy: `digital-workers`
 * owns the target/channel-resolution pipeline and the verb-specific result
 * shaping; the dispatcher owns *how the answer/decision/delivery is produced*
 * (LLM call vs. Human lifecycle).
 *
 * Verbs were added in slices: the tracer (aip-qozi) formalised `ask`; the
 * channel-verbs slice (aip-9l4r) added `approve` + `notify`; the LLM-shape
 * verbs slice (aip-2q19) added `do` + `decide` + `generate` + `is`. Every verb
 * other than `ask` is OPTIONAL on the contract so callers carrying older
 * dispatchers (and tests that stub only the verbs they need) keep
 * type-checking; `digital-workers.<verb>` falls back to its legacy routing
 * when the dispatcher does not implement the verb.
 */
export interface WorkerDispatcher {
  /** Route a question to the underlying filler and await its answer. */
  ask<T = string>(input: WorkerAskInput): Promise<WorkerAskOutput<T>>
  /** Route an approval request and await the approve/reject decision. */
  approve?(input: WorkerApproveInput): Promise<WorkerApproveOutput>
  /** Deliver a notification to the underlying filler (no required response). */
  notify?(input: WorkerNotifyInput): Promise<WorkerNotifyOutput>
  /** Route a task to the underlying filler for execution. */
  do?<T = unknown>(input: WorkerDoInput): Promise<WorkerDoOutput<T>>
  /** Route a multi-option decision to the underlying filler. */
  decide?<T = string>(input: WorkerDecideInput<T>): Promise<WorkerDecideOutput<T>>
  /** Route a content-generation request to the underlying filler. */
  generate?<T = unknown>(input: WorkerGenerateInput): Promise<WorkerGenerateOutput<T>>
  /** Route a type-check request to the underlying filler. */
  is?(input: WorkerIsInput): Promise<WorkerIsOutput>
}

/**
 * Worker reference - lightweight reference
 */
export interface WorkerRef {
  id: string
  type?: WorkerType
  name?: string
  role?: string
  /** Capability tier for routing decisions */
  capabilityTier?: CapabilityTier
}

// ============================================================================
// Team Interface
// ============================================================================

/**
 * WorkerTeam - group of workers with shared contacts
 *
 * This is the digital-workers team interface that includes
 * worker-specific contact channels. For the base Team type,
 * use Team from @org.ai/types.
 *
 * @example
 * ```ts
 * const engineering: WorkerTeam = {
 *   id: 'team_eng',
 *   name: 'Engineering',
 *   members: [alice, bob, deployBot],
 *   contacts: {
 *     slack: '#engineering',
 *     email: 'eng@company.com',
 *   },
 * }
 * ```
 */
export interface WorkerTeam {
  /** Team identifier */
  id: string
  /** Team name */
  name: string
  /** Team description */
  description?: string
  /** Team members as WorkerRefs */
  members: WorkerRef[]
  /** Worker-specific contact channels */
  contacts: Contacts
  /** Team lead as WorkerRef */
  lead?: WorkerRef
  /** Team goals */
  goals?: string[]
  /** Additional metadata */
  metadata?: Record<string, unknown>
}

// ============================================================================
// Action Types - Workflow Integration
// ============================================================================

/**
 * Worker action types
 *
 * These are the actions that can be performed on/by workers.
 * They integrate with ai-workflows as durable actions.
 */
export type WorkerAction = 'notify' | 'ask' | 'approve' | 'decide' | 'do'

/**
 * Base action data - integrates with ai-workflows ActionData
 *
 * Every worker action has:
 * - actor: Who is performing/initiating the action
 * - object: Who/what is being acted upon
 * - action: The action type
 * - via: Channel(s) to use
 */
export interface WorkerActionData {
  /** Who is performing/initiating the action */
  actor: WorkerRef | string
  /** Who/what is being acted upon */
  object: Worker | Team | WorkerRef | string
  /** The action being performed */
  action: WorkerAction
  /** Channel(s) to use */
  via?: ContactChannel | ContactChannel[]
  /** Action status */
  status?: 'pending' | 'active' | 'completed' | 'failed'
  /** Additional metadata */
  metadata?: Record<string, unknown>
}

/**
 * Notify action data
 *
 * @example
 * ```ts
 * await $.do('Worker.notify', {
 *   actor: system,
 *   object: alice,
 *   message: 'Deployment complete',
 *   via: 'slack',
 * })
 * ```
 */
export interface NotifyActionData extends WorkerActionData {
  action: 'notify'
  message: string
  priority?: 'low' | 'normal' | 'high' | 'urgent'
  /** See `NotifyOptions` */
  fallback?: boolean
  /** See `NotifyOptions` */
  timeout?: number
}

/**
 * Ask action data
 *
 * @example
 * ```ts
 * const answer = await $.do('Worker.ask', {
 *   actor: system,
 *   object: alice,
 *   question: 'What is the priority?',
 *   via: 'slack',
 *   schema: { priority: 'low | normal | high' },
 * })
 * ```
 */
export interface AskActionData extends WorkerActionData {
  action: 'ask'
  question: string
  schema?: SimpleSchema
  context?: Record<string, unknown>
  timeout?: number
}

/**
 * Approve action data
 *
 * @example
 * ```ts
 * const result = await $.do('Worker.approve', {
 *   actor: system,
 *   object: manager,
 *   request: 'Expense: $500 for AWS',
 *   via: 'slack',
 * })
 * ```
 */
export interface ApproveActionData extends WorkerActionData {
  action: 'approve'
  request: string
  context?: Record<string, unknown>
  timeout?: number
  escalate?: boolean
}

/**
 * Decide action data
 *
 * If `object` is text, it names the subject, and the AI decides. If it is a worker, that
 * worker decides.
 *
 * @example
 * ```ts
 * const decision = await $.do('Worker.decide', {
 *   actor: 'ai',
 *   object: 'technology choice',
 *   options: ['React', 'Vue', 'Svelte'],
 *   criteria: ['DX', 'Performance', 'Ecosystem'],
 * })
 * ```
 */
export interface DecideActionData extends WorkerActionData {
  action: 'decide'
  options: unknown[]
  context?: string | Record<string, unknown>
  criteria?: string[]
  includeReasoning?: boolean
}

/**
 * Do action data - give a task to the worker in `object`, which needs a `do` dispatcher
 *
 * @example
 * ```ts
 * const result = await $.do('Worker.do', {
 *   actor: system,
 *   object: deployBot,
 *   instruction: 'Deploy v2.1.0 to production',
 * })
 * ```
 */
export interface DoActionData extends WorkerActionData {
  action: 'do'
  instruction: string
  timeout?: number
  /** @deprecated Has no effect. A repeat could do half-finished work twice. */
  maxRetries?: number
}

// ============================================================================
// Action Results
// ============================================================================

/**
 * Notify result
 */
export interface NotifyResult {
  sent: boolean
  via: ContactChannel[]
  recipients?: WorkerRef[]
  sentAt?: Date
  messageId?: string
  delivery?: Array<{
    channel: ContactChannel
    status: 'sent' | 'delivered' | 'failed'
    error?: string
  }>
  /** What the `notify` dispatcher of the worker says about it, such as why nothing was sent */
  notes?: string
}

/**
 * What is known about a request that nobody has answered yet
 */
export interface PendingRequest {
  /** Whether a transport accepted it. If not, nobody will see it, unless it has a `requestId`. */
  sent: boolean
  /** If not sent, why each channel could not be used */
  reason?: string
  /**
   * The ID that the transport sent with it, to match the answer when that arrives. With
   * `sent: false`, the transport took too long, and the request may still arrive.
   */
  requestId?: string
}

/**
 * Ask result
 */
export interface AskResult<T = string> {
  /** Only an answer if there is no `pending` */
  answer: T
  answeredBy?: WorkerRef
  answeredAt?: Date
  via?: ContactChannel
  /** Set when nobody has answered yet, as on a channel such as Slack or email */
  pending?: PendingRequest
}

/**
 * Approve result
 */
export interface ApprovalResult {
  /** `false` is a refusal, unless `pending` or `byDefault` says that nobody has decided */
  approved: boolean
  approvedBy?: WorkerRef
  /**
   * Set when nobody decided, and `approved` is the default that the host chose for that.
   * Then `approvedBy` is not set.
   */
  byDefault?: true
  approvedAt?: Date
  notes?: string
  via?: ContactChannel
  /** Set when nobody has decided yet, as on a channel such as Slack or email */
  pending?: PendingRequest
}

/**
 * Decide result
 */
export interface DecideResult<T = string> {
  choice: T
  reasoning: string
  /** From 0 to 1. Absent when a worker decided and did not say how sure it was. */
  confidence?: number
  alternatives?: Array<{ option: T; score: number }>
}

/**
 * Do result
 */
export interface DoResult<T = unknown> {
  result: T
  success: boolean
  error?: string
  duration?: number
  steps?: Array<{
    action: string
    result: unknown
    timestamp: Date
  }>
}

// ============================================================================
// Worker Verbs - Following ai-database Verb pattern
// ============================================================================

/**
 * Worker verbs following the ai-database conjugation pattern
 *
 * Each verb has:
 * - action: Base form (notify, ask, approve, decide)
 * - actor: Who does it (notifier, asker, approver, decider)
 * - activity: Gerund (notifying, asking, approving, deciding)
 * - reverse: Past forms (notifiedAt, notifiedBy, askedAt, etc.)
 */
export const WorkerVerbs = {
  notify: {
    action: 'notify',
    actor: 'notifier',
    act: 'notifies',
    activity: 'notifying',
    result: 'notification',
    reverse: { at: 'notifiedAt', by: 'notifiedBy', via: 'notifiedVia' },
  },
  ask: {
    action: 'ask',
    actor: 'asker',
    act: 'asks',
    activity: 'asking',
    result: 'question',
    reverse: { at: 'askedAt', by: 'askedBy', via: 'askedVia' },
  },
  approve: {
    action: 'approve',
    actor: 'approver',
    act: 'approves',
    activity: 'approving',
    result: 'approval',
    reverse: { at: 'approvedAt', by: 'approvedBy', via: 'approvedVia' },
    inverse: 'reject',
  },
  decide: {
    action: 'decide',
    actor: 'decider',
    act: 'decides',
    activity: 'deciding',
    result: 'decision',
    reverse: { at: 'decidedAt', by: 'decidedBy' },
  },
  do: {
    action: 'do',
    actor: 'doer',
    act: 'does',
    activity: 'doing',
    result: 'task',
    reverse: { at: 'doneAt', by: 'doneBy' },
  },
} as const

// ============================================================================
// Workflow Integration Types
// ============================================================================

/**
 * Worker event names for workflow registration
 *
 * These events can be handled via $.on.Worker.notify, $.on.Worker.ask, etc.
 */
export type WorkerEvent =
  | 'Worker.notify'
  | 'Worker.ask'
  | 'Worker.approve'
  | 'Worker.decide'
  | 'Worker.do'
  // Result events
  | 'Worker.notified'
  | 'Worker.answered'
  | 'Worker.approved'
  | 'Worker.rejected'
  | 'Worker.decided'
  | 'Worker.done'
  | 'Worker.failed'

/**
 * Worker context extension for WorkflowContext
 *
 * Provides convenience methods on $ for worker actions.
 *
 * @example
 * ```ts
 * Workflow($ => {
 *   $.on.Expense.submitted(async (expense, $) => {
 *     // Use worker actions via $
 *     await $.notify(finance, `New expense: ${expense.amount}`)
 *
 *     const approval = await $.approve(expense.description, manager, {
 *       via: 'slack',
 *       context: { amount: expense.amount },
 *     })
 *
 *     if (approval.approved) {
 *       await $.notify(expense.submitter, 'Your expense was approved!')
 *     }
 *   })
 * })
 * ```
 */
export interface WorkerContext {
  /**
   * Send a notification to a worker/team
   */
  notify(
    target: Worker | Team | WorkerRef | string,
    message: string,
    options?: NotifyOptions & DeliveryOptions
  ): Promise<NotifyResult>

  /**
   * Ask a question to a worker/team
   */
  ask<T = string>(
    target: Worker | Team | WorkerRef | string,
    question: string,
    options?: AskOptions & DeliveryOptions
  ): Promise<AskResult<T>>

  /**
   * Request approval from a worker/team
   */
  approve(
    request: string,
    target: Worker | Team | WorkerRef | string,
    options?: ApproveOptions & DeliveryOptions
  ): Promise<ApprovalResult>

  /**
   * Make a decision (AI or human)
   */
  decide<T = string>(options: DecideOptions<T>): Promise<DecideResult<T>>
}

// ============================================================================
// Action Options
// ============================================================================

/**
 * Base options for worker actions
 */
export interface ActionOptions {
  /** The channels to use. A worker with its own dispatcher receives them, but may use others. */
  via?: ContactChannel | ContactChannel[]
  /** Milliseconds until an answer comes too late. 0 or `Infinity` means no limit. */
  timeout?: number
  context?: Record<string, unknown>
}

/**
 * Notify options
 */
export interface NotifyOptions extends ActionOptions {
  priority?: 'low' | 'normal' | 'high' | 'urgent'
  /**
   * If no chosen channel works, try the others that have a transport, one by one, until one
   * does. A worker with its own `notify` dispatcher picks its channels itself.
   */
  fallback?: boolean
  /**
   * Milliseconds that each channel may take. 0 or `Infinity` means no limit. After it, the
   * channel counts as failed, but the message may still arrive, so with `fallback` the worker
   * may get it twice. If a dispatcher takes longer, `notify()` rejects.
   */
  timeout?: number
  metadata?: Record<string, unknown>
  /** @deprecated Has no effect. Use `metadata` for details that the recipient may see. */
  context?: Record<string, unknown>
}

/**
 * Ask options
 */
export interface AskOptions extends ActionOptions {
  schema?: SimpleSchema
}

/**
 * Approve options
 */
export interface ApproveOptions extends ActionOptions {
  escalate?: boolean
}

/**
 * Decide options
 */
export interface DecideOptions<T = string> {
  options: T[]
  context?: string | Record<string, unknown>
  criteria?: string[]
  includeReasoning?: boolean
}

// ============================================================================
// Role and Goals
// ============================================================================

/**
 * OrgRole — a slot in an org structure (e.g., 'CEO', 'PDM') filled by a
 * specific Person or Agent.
 *
 * SVO co-design step 4 (aip-ttfk). This is the Noun-extending Role from
 * `docs/plans/2026-05-05-svo-co-design.md`: a `Thing` whose data records
 * the slot's current `filler` and an optional `fallbackChain` for when
 * the filler is unavailable. A `Worker` whose `id` references an
 * `OrgRole` resolves to the current filler at invocation time.
 *
 * NAMING NOTE: the design doc calls this type `Role`, but `Role` is
 * already imported from `@org.ai/types` and re-exported above as a different
 * concept (a job-description-shaped HR Role with skills, permissions,
 * responsibilities). Renamed here to `OrgRole` to avoid the collision;
 * see the aip-ttfk bead comment for the surfaced conflict.
 *
 * @example
 * ```ts
 * const ceo: OrgRole = {
 *   id: 'role_ceo',
 *   noun: 'OrgRole',
 *   data: {
 *     $type: 'Role',
 *     name: 'CEO',
 *     filler: 'person_priya',
 *     fallbackChain: ['person_alex'],
 *   },
 *   createdAt: new Date(),
 *   updatedAt: new Date(),
 * }
 * ```
 */
export type OrgRole = Thing<{
  $type: 'Role'
  /** Display name of the slot (e.g., 'CEO', 'PDM') */
  name: string
  /** Current filler — a Person or Agent ThingRef */
  filler: ThingRef
  /** Fallback fillers tried in order if `filler` is unavailable */
  fallbackChain?: ThingRef[]
}>

/**
 * WorkerRole - extends Role from @org.ai/types with worker-specific requirements
 *
 * Inherits all fields from the base Role type (id, name, description, skills,
 * permissions, tools, outputs, type, department, etc.) and makes responsibilities
 * required for worker role definitions.
 *
 * @example
 * ```ts
 * const engineerRole: WorkerRole = {
 *   id: 'role_engineer',
 *   name: 'Software Engineer',
 *   description: 'Builds and maintains software',
 *   skills: ['typescript', 'react', 'node'],
 *   responsibilities: ['write code', 'review PRs', 'fix bugs'],
 * }
 * ```
 */
export interface WorkerRole extends Role {
  /** List of responsibilities (required for worker roles) */
  responsibilities: string[]
}

/**
 * WorkerGoals - categorized goals with metrics
 *
 * Organizes goals by timeframe (short-term, long-term, strategic)
 * and includes associated KPI metrics for tracking.
 *
 * Note: Goals in @org.ai/types is a simpler type (Goal[]). WorkerGoals
 * provides additional structure for worker/team goal planning
 * with string-based goals for simplicity.
 */
export interface WorkerGoals {
  /** Short-term goals (days to weeks) */
  shortTerm: string[]
  /** Long-term goals (months to year) */
  longTerm: string[]
  /** Strategic goals (multi-year vision) */
  strategic?: string[]
  /** Associated KPI metrics */
  metrics?: WorkerKPI[]
}

/**
 * WorkerKPI - simplified KPI for worker goals
 *
 * A simpler KPI interface used in WorkerGoals.metrics.
 * For the full KPI type with id, category, history, etc.,
 * use KPI from @org.ai/types.
 */
export interface WorkerKPI {
  /** KPI name */
  name: string
  /** Description of what this measures */
  description: string
  /** Current value */
  current: number
  /** Target value */
  target: number
  /** Unit of measurement */
  unit: string
  /** Trend direction */
  trend?: 'up' | 'down' | 'stable'
  /** Measurement period */
  period?: string
}

/**
 * WorkerOKR - worker-specific OKR definition
 *
 * Uses WorkerRef for owner and simplified key results with
 * required `current` and `target` fields for progress tracking.
 * For the full @org.ai/types OKR with `id`, `status`, `period`, etc.,
 * import OKR from '@org.ai/types' directly.
 */
export interface WorkerOKR {
  /** The objective - what you want to achieve */
  objective: string
  /** Measurable key results */
  keyResults: Array<{
    name: string
    current: number
    target: number
    unit: string
  }>
  /** Owner as WorkerRef */
  owner?: WorkerRef
  /** Due date */
  dueDate?: Date
  /** Overall progress percentage */
  progress?: number
}

// ============================================================================
// Utility Types
// ============================================================================

/**
 * RoleTarget — an org-structure slot that resolves to its current filler at
 * dispatch time (per `CONTEXT.md`: "A Role is filled by a Person or Agent; a
 * Worker referencing a Role resolves to its current filler at invocation
 * time").
 *
 * `digital-workers.ask(role, …)` calls `resolveWorker()` once, at dispatch,
 * then dispatches to the resolved filler Worker. This keeps org-structure
 * changes from breaking callsites. The resolver may be sync or async.
 *
 * The `$type: 'Role'` discriminant lets `resolveTarget` distinguish a Role
 * from a plain `Worker`/`Team` without structural ambiguity.
 */
export interface RoleTarget {
  $type: 'Role'
  /** Display name of the slot (e.g. 'CEO', 'PDM'). */
  name?: string
  /** Resolve the slot to its current filler Worker at dispatch time. */
  resolveWorker(): Worker | Promise<Worker>
}

/**
 * Target for an action - Worker, Team, or reference.
 *
 * A `Worker` carrying a `dispatch` port (e.g. an Agent or Person filler from a
 * Layer 5 adapter) routes through that port; everything else falls back to
 * channel routing.
 */
export type ActionTarget = Worker | Team | WorkerRef | string

/**
 * Target accepted by the `ask` verb — an `ActionTarget` plus a `RoleTarget`
 * slot that resolves to its current filler at dispatch time.
 *
 * `ask` was the tracer for the Layer-5-through-digital-workers PRD (aip-qozi);
 * `approve` and `notify` widen here too in slice aip-9l4r.
 */
export type AskTarget = ActionTarget | RoleTarget

/**
 * Target accepted by the `approve` verb — an `ActionTarget` plus a
 * `RoleTarget` slot. Role resolution happens at dispatch time so org-structure
 * changes do not break approve callsites. PRD aip-qozi slice aip-9l4r.
 */
export type ApproveTarget = ActionTarget | RoleTarget

/**
 * Target accepted by the `notify` verb — an `ActionTarget` plus a
 * `RoleTarget` slot. Role resolution happens at dispatch time so org-structure
 * changes do not break notify callsites. PRD aip-qozi slice aip-9l4r.
 */
export type NotifyTarget = ActionTarget | RoleTarget

/**
 * Union of all action data types
 */
export type AnyWorkerActionData =
  | NotifyActionData
  | AskActionData
  | ApproveActionData
  | DecideActionData
  | DoActionData

// ============================================================================
// Backwards Compatibility Aliases
// ============================================================================

/**
 * @deprecated Use DecideResult instead
 */
export type Decision<T = string> = DecideResult<T>

/**
 * @deprecated Use DoResult instead
 */
export type TaskResult<T = unknown> = DoResult<T>

/**
 * @deprecated Use ApproveOptions instead
 */
export type ApprovalOptions = ApproveOptions

/**
 * Options for task execution
 */
export interface DoOptions {
  maxRetries?: number
  /** Milliseconds that each attempt may take. 0 or `Infinity` means no limit. */
  timeout?: number
  /** @deprecated Has no effect: the call always waits for the result. */
  background?: boolean
  context?: Record<string, unknown>
}

// ============================================================================
// Generation Types
// ============================================================================

/**
 * Content type for generation
 */
export type GenerationType = 'text' | 'code' | 'structured' | 'image' | 'video' | 'audio'

/**
 * Options for content generation
 */
export interface GenerateOptions {
  type?: GenerationType
  model?: string
  instructions?: string
  schema?: SimpleSchema
  maxTokens?: number
  temperature?: number
  /** Has no effect yet */
  format?: string
  /** The programming language, for the type 'code' only */
  language?: string
}

/**
 * Result of content generation
 */
export interface GenerateResult<T = string> {
  content: T
  type: GenerationType
  model?: string
  tokensUsed?: number
  cached?: boolean
  metadata?: Record<string, unknown>
}

// ============================================================================
// Type Checking Types
// ============================================================================

/**
 * Options for type checking
 */
export interface IsOptions {
  coerce?: boolean
  strict?: boolean
  /** Has no effect yet */
  errorMessages?: Record<string, string>
}

/**
 * Result of type checking
 */
export interface TypeCheckResult<T = unknown> {
  valid: boolean
  value?: T
  errors?: string[]
  coerced?: boolean
}

// ============================================================================
// Team Alias - Backwards Compatibility
// ============================================================================

// WorkerTeam is now the primary type that extends Team from @org.ai/types
// The base Team type is re-exported from @org.ai/types
