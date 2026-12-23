/**
 * Core types for human-in-the-loop workflows
 */

import type { AIFunctionDefinition, JSONSchema } from 'ai-functions'
import type { Action } from 'digital-objects'
import type { Worker } from 'digital-workers'
import type { Task } from 'digital-tasks'

// Re-export consolidated types from @org.ai/types
export type { Role, Team, Goal, Goals, KPI, OKR, KeyResult } from '@org.ai/types'

// Import for internal use
import type { KPI, OKR } from '@org.ai/types'

/**
 * KPIs - legacy alias for KPI (kept for backward compatibility)
 * @deprecated Use KPI from '@org.ai/types' instead
 */
export type KPIs = KPI

/**
 * OKRs - legacy alias for OKR (kept for backward compatibility)
 * @deprecated Use OKR from '@org.ai/types' instead
 */
export type OKRs = OKR

/**
 * Status of a human interaction request
 */
export type HumanRequestStatus =
  | 'pending' // Waiting for human response
  | 'in_progress' // Being handled by a human
  | 'completed' // Completed successfully
  | 'rejected' // Rejected or declined
  | 'timeout' // Timed out waiting for response
  | 'escalated' // Escalated to higher authority
  | 'cancelled' // Cancelled before completion

/**
 * Priority level for human requests
 */
export type Priority = 'low' | 'normal' | 'high' | 'critical'

/**
 * Human worker/assignee - human-specific extension with contact channels
 */
export interface Human {
  /** Unique identifier */
  id: string
  /** Display name */
  name: string
  /** Email address */
  email?: string
  /** Assigned roles */
  roles?: string[]
  /** Teams the human belongs to */
  teams?: string[]
  /** Contact channels - human-specific for notifications */
  channels?: {
    slack?: string
    email?: string
    sms?: string
    web?: boolean
  }
}

/**
 * Base human request
 */
export interface HumanRequest<TInput = unknown, TOutput = unknown> {
  /** Request ID */
  id: string
  /**
   * Request type (legacy verbose naming — kept for backward compatibility).
   *
   * @deprecated Use `RequestKind` from `request-lifecycle` for new code.
   * The canonical single-word verbs (`approve | ask | do | decide | review |
   * notify`) match the Cascade execution model. Use `legacyKindToRequestKind`
   * to convert these values to the canonical form.
   */
  type: 'approval' | 'question' | 'task' | 'decision' | 'review' | 'notification'
  /** Request status */
  status: HumanRequestStatus
  /** Priority level */
  priority: Priority
  /** Title or summary */
  title: string
  /** Detailed description */
  description: string
  /** Input data for the request */
  input: TInput
  /** Expected output schema */
  outputSchema?: JSONSchema
  /** Who should handle this */
  assignee?: string | string[]
  /** Assigned role */
  role?: string
  /** Assigned team */
  team?: string
  /** Escalation path */
  escalatesTo?: string | string[]
  /** Timeout in milliseconds. A later response is refused. 0 means no deadline. */
  timeout?: number
  /** When the request was created */
  createdAt: Date
  /** When it was last escalated. The timeout starts again from here. */
  escalatedAt?: Date
  /** When it was last updated */
  updatedAt: Date
  /** When it was completed */
  completedAt?: Date
  /** Who responded */
  respondedBy?: string
  /** The response */
  response?: TOutput
  /** Rejection reason */
  rejectionReason?: string
  /** Additional metadata */
  metadata?: Record<string, unknown>
}

/**
 * Approval request
 */
export interface ApprovalRequest<TData = unknown> extends HumanRequest<TData, ApprovalResponse> {
  type: 'approval'
  /** What is being approved */
  subject: string
  /** Default is approve required */
  requiresApproval?: boolean
  /** Approval chain (multiple approvers) */
  approvers?: string[]
  /** Current approver index */
  currentApproverIndex?: number
}

/**
 * Approval response
 */
export interface ApprovalResponse {
  /** Whether approved */
  approved: boolean
  /** Comments from approver */
  comments?: string
  /** Conditions or requirements */
  conditions?: string[]
}

/**
 * Question request
 */
export interface QuestionRequest
  extends HumanRequest<{ question: string; context?: unknown }, string> {
  type: 'question'
  /** The question */
  question: string
  /** Additional context */
  context?: unknown
  /** Suggested answers */
  suggestions?: string[]
}

/**
 * Task request
 */
export interface TaskRequest<TInput = unknown, TOutput = unknown>
  extends HumanRequest<TInput, TOutput> {
  type: 'task'
  /** Task instructions */
  instructions: string
  /** Required tools/resources */
  tools?: AIFunctionDefinition[]
  /** Estimated effort */
  estimatedEffort?: string
}

/**
 * Decision request
 */
export interface DecisionRequest<TOptions extends string = string>
  extends HumanRequest<{ options: TOptions[]; context?: unknown }, TOptions> {
  type: 'decision'
  /** Available options */
  options: TOptions[]
  /** Decision context */
  context?: unknown
  /** Criteria for decision */
  criteria?: string[]
}

/**
 * Review request
 */
export interface ReviewRequest<TContent = unknown> extends HumanRequest<TContent, ReviewResponse> {
  type: 'review'
  /** Content to review */
  content: TContent
  /** Review criteria/checklist */
  criteria?: string[]
  /** Review type */
  reviewType?: 'code' | 'content' | 'design' | 'data' | 'other'
}

/**
 * Review response
 */
export interface ReviewResponse {
  /** Whether approved */
  approved: boolean
  /** Review comments */
  comments: string
  /** Required changes */
  changes?: string[]
  /** Rating (1-5) */
  rating?: number
}

/**
 * Notification
 */
export interface Notification {
  /** Notification ID */
  id: string
  /** Notification type */
  type: 'info' | 'warning' | 'error' | 'success'
  /** Title */
  title: string
  /** Message */
  message: string
  /** Recipient(s) */
  recipient: string | string[]
  /** Channel(s) to use */
  channels?: ('slack' | 'email' | 'sms' | 'web')[]
  /** Priority */
  priority?: Priority
  /** Additional data */
  data?: unknown
  /** When created */
  createdAt: Date
  /** Whether it was sent. `Human.notify()` sends nothing, so it says `false`. */
  sent?: boolean
  /** When delivered */
  deliveredAt?: Date
  /** Whether read */
  read?: boolean
}

/**
 * Review queue for managing pending human requests
 */
export interface ReviewQueue<T extends HumanRequest = HumanRequest> {
  /** Queue identifier */
  id: string
  /** Queue name */
  name: string
  /** Queue description */
  description?: string
  /** Items in the queue */
  items: T[]
  /** Queue filters */
  filters?: {
    status?: HumanRequestStatus[]
    priority?: Priority[]
    assignee?: string[]
    role?: string[]
    team?: string[]
  }
  /** Sort order */
  sortBy?: 'createdAt' | 'priority' | 'updatedAt'
  /** Sort direction */
  sortDirection?: 'asc' | 'desc'
}

/**
 * Escalation policy
 */
export interface EscalationPolicy {
  /** Policy ID */
  id: string
  /** Policy name */
  name: string
  /** When to escalate */
  conditions: {
    /** Escalate if no response after N milliseconds */
    timeout?: number
    /** Escalate on rejection */
    onRejection?: boolean
    /** Escalate if priority is at or above */
    minPriority?: Priority
  }
  /** Escalation path */
  escalationPath: Array<{
    /** Who to escalate to */
    assignee: string
    /** After how long (cumulative) */
    afterMs: number
    /** Notify via these channels */
    notifyVia?: ('slack' | 'email' | 'sms' | 'web')[]
  }>
}

/**
 * Approval workflow configuration
 */
export interface ApprovalWorkflow {
  /** Workflow ID */
  id: string
  /** Workflow name */
  name: string
  /** Workflow steps */
  steps: Array<{
    /** Step name */
    name: string
    /** Required role */
    role?: string
    /** Required approvers */
    approvers: string[]
    /** All must approve or just one */
    requireAll?: boolean
    /** Auto-approve after timeout */
    autoApproveAfter?: number
  }>
  /** Current step index */
  currentStep?: number
  /** Workflow status */
  status?: 'pending' | 'in_progress' | 'completed' | 'rejected'
}

/** Who answers a request */
export interface AnswerOptions {
  /**
   * The person who answers, as the caller has authenticated them. The answer is refused
   * unless this is exactly the current `assignee`, or one of them.
   */
  respondedBy: string
}

/**
 * Human-in-the-loop store interface
 *
 * `HumanManager` checks a request before it calls `complete()`, `reject()` or
 * `escalate()`, but only the store can check and write in one step. A store that several
 * callers or processes share must therefore refuse, in the same transaction as the write:
 *
 * - a decision on a request that is closed, or whose timeout has passed;
 * - an answer by someone who is not the assignee, when `answer` says who answers;
 * - an escalation of a request that is completed, rejected or cancelled.
 *
 * Set `completedAt` with every decision. The manager uses it to notice that an
 * escalation or a timeout overwrote one. One that is not before the deadline counts as a
 * timeout, and a response that is saved then as a draft.
 */
export interface HumanStore {
  /** Create a new request */
  create<T extends HumanRequest>(request: Omit<T, 'id' | 'createdAt' | 'updatedAt'>): Promise<T>

  /** Get a request by ID */
  get<T extends HumanRequest>(id: string): Promise<T | null>

  /** Update a request */
  update<T extends HumanRequest>(id: string, updates: Partial<T>): Promise<T>

  /** List requests with filters */
  list<T extends HumanRequest>(filters?: ReviewQueue['filters'], limit?: number): Promise<T[]>

  /** Complete a request */
  complete<T extends HumanRequest>(
    id: string,
    response: T['response'],
    answer?: AnswerOptions
  ): Promise<T>

  /** Reject a request */
  reject(id: string, reason: string, answer?: AnswerOptions): Promise<HumanRequest>

  /** Escalate a request */
  escalate(id: string, to: string): Promise<HumanRequest>

  /** Cancel a request */
  cancel(id: string): Promise<HumanRequest>
}

/**
 * Retry configuration options
 */
export interface RetryOptions {
  /** Maximum number of retries */
  maxRetries?: number
  /** Backoff configuration */
  backoff?: {
    /** Base delay in milliseconds */
    baseDelayMs?: number
    /** Multiplier for each retry (default: 2) */
    multiplier?: number
    /** Maximum delay cap in milliseconds */
    maxDelayMs?: number
    /** Jitter factor (0-1) for randomization */
    jitterFactor?: number
  }
  /** Error types that should trigger a retry */
  retryableErrors?: string[]
}

/**
 * Circuit breaker configuration
 */
export interface CircuitBreakerOptions {
  /** Number of failures before opening circuit */
  failureThreshold?: number
  /** Time in ms before attempting to close circuit */
  resetTimeoutMs?: number
  /** Maximum attempts allowed in half-open state */
  halfOpenMaxAttempts?: number
}

/**
 * SLA configuration options
 */
export interface SLAOptions {
  /** Default deadline in milliseconds */
  deadlineMs?: number
  /** Warning threshold in milliseconds before deadline */
  warningThresholdMs?: number
  /** Priority-based SLA tiers */
  tiers?: Record<Priority, { deadlineMs: number }>
}

// ============================================================================
// Channel Adapter (SVO co-design step 7 — aip-gvh0)
// ============================================================================

/**
 * Identity reference — opaque pointer to an `id.org.ai` Identity record.
 *
 * String alias for now (matches `digital-workers.IdentityRef`); resolves to
 * an upstream Identity (DID + scopes + payment instruments) once the
 * `id.org.ai` submodule lands a typed surface. Re-declared here to avoid
 * a hard import cycle through `digital-workers` for adapter-only callers.
 */
export type IdentityRef = string

/**
 * Channel kinds shipped with the digital-workers ecosystem.
 *
 * Per the SVO co-design (`docs/plans/2026-05-05-svo-co-design.md` §
 * `human-in-the-loop.ChannelAdapter`) the following channel kinds are
 * planned. Only `chat-sdk` is implemented in this package — other
 * channels are reserved for sub-packages (`@org.ai/hitl-expo`,
 * `@org.ai/hitl-slack`, etc.).
 */
export type ChannelKind = 'chat-sdk' | 'web' | 'expo' | 'email' | 'slack' | 'teams'

/**
 * Subscription handle returned by `dispatch` and `receive`.
 *
 * Follows the standard `unsubscribe()` pattern. `dispatch` returns one
 * tied to the dispatched Task (so the caller can cancel a pending
 * surface); `receive` returns one tied to the registered listener
 * (so the caller can stop listening).
 */
export interface Subscription {
  /** Stop listening / cancel the surfaced Task. Idempotent. */
  unsubscribe(): void
  /** Whether this subscription is still active. */
  readonly closed: boolean
}

/**
 * Channel adapter port.
 *
 * A `ChannelAdapter` is a concrete way a Worker is reached — Vercel
 * Chat SDK (default for humans), web, mobile (Expo), email, Slack,
 * Teams, agent runtime. It satisfies the dispatch/receive surface for
 * a `digital-tasks.Task`.
 *
 * SVO co-design step 7 (aip-gvh0). The package owns this port; the
 * Chat SDK adapter ships as the default `chat-sdk` implementation.
 *
 * @example
 * ```ts
 * import { defaultChannelAdapter } from 'human-in-the-loop'
 *
 * const sub = await defaultChannelAdapter.dispatch(task, worker)
 * defaultChannelAdapter.receive((response) => {
 *   if (response.verb === 'approved') doStuff(response)
 * })
 * ```
 */
export interface ChannelAdapter {
  /** Discriminator for adapter selection / registry lookup. */
  readonly kind: ChannelKind

  /**
   * Surface a Task to a Worker on this channel.
   *
   * Implementations push the Task body through the channel-native
   * primitive (Chat SDK thread.post, email send, web push, etc.) and
   * return a `Subscription` the caller can use to cancel the surfaced
   * item before the Worker responds.
   */
  dispatch(task: Task, worker: Worker): Promise<Subscription>

  /**
   * Register a listener for Worker responses on this channel.
   *
   * Each Worker response comes through as an `Action` (e.g. `verb=
   * 'approved'`, `verb='commented'`, `verb='replied'`) whose `subject`
   * is the responding Worker's ThingRef and `cause` points at the
   * dispatched Task's Action id. The caller should match `cause` back
   * to its outstanding Tasks to correlate.
   */
  receive(callback: (response: Action) => void | Promise<void>): Subscription
}

// ============================================================================
// Human Options
// ============================================================================

/**
 * Options for human interactions
 */
export interface HumanOptions {
  /** Storage backend */
  store?: HumanStore
  /** Default timeout in milliseconds */
  defaultTimeout?: number
  /** Default priority */
  defaultPriority?: Priority
  /** Escalation policies */
  escalationPolicies?: EscalationPolicy[]
  /** Auto-escalate on timeout */
  autoEscalate?: boolean
  /**
   * Called once for each request of `approve()`, `ask()`, `do()`, `decide()` and `review()`, when
   * it is stored. Use it to tell the assignee. It is not called again after an escalation.
   *
   * It gets a copy, so that a change to it does not change the stored request. Functions and
   * instances of classes are not copied: they are the same ones as in the request.
   *
   * The call does not wait for it. When it throws or rejects, the request stays open, because
   * somebody can still find it with `getQueue()`. The error goes to `console.error`, and is the
   * `cause` of the error if the request times out. To retry, or to handle an error in another
   * way, catch it in the callback.
   */
  onRequest?: (request: HumanRequest) => void | Promise<void>
  /** Retry configuration */
  retry?: RetryOptions
  /** Circuit breaker configuration */
  circuitBreaker?: CircuitBreakerOptions
  /** SLA tracking configuration */
  sla?: SLAOptions
}
