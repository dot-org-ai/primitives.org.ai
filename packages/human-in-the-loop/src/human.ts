/**
 * Human-in-the-loop primitives implementation
 */

import { printableCause } from './printable-cause.js'
import type { Role, Team, Goal, KPI, OKR } from '@org.ai/types'
import type {
  AnswerOptions,
  Human as HumanType,
  HumanOptions,
  HumanStore,
  ApprovalRequest,
  ApprovalResponse,
  QuestionRequest,
  TaskRequest,
  DecisionRequest,
  ReviewRequest,
  ReviewResponse,
  Notification,
  ReviewQueue,
  EscalationPolicy,
  ApprovalWorkflow,
  Priority,
  HumanRequest,
  RetryOptions,
  CircuitBreakerOptions,
  SLAOptions,
} from './types.js'
import { limitOrZero, MAX_DELAY_MS } from 'digital-workers/delay'
import { assertDecidable, assertEscalatable, closedBetween, sameTime } from './decidable.js'
import { deepCopy } from './deep-copy.js'
import { InMemoryHumanStore } from './store.js'
import { HumanRetryPolicy, HumanCircuitBreaker, SLATracker } from './timeout-retry.js'

/**
 * Human-in-the-loop manager
 *
 * Provides primitives for integrating human oversight and intervention
 * in AI workflows.
 *
 * @example
 * ```ts
 * const human = Human({
 *   defaultTimeout: 3600000, // 1 hour
 *   autoEscalate: true,
 * })
 *
 * // Request approval
 * const approval = await human.approve({
 *   title: 'Deploy to production',
 *   description: 'Approve deployment of v2.0.0',
 *   subject: 'Production Deployment',
 *   assignee: 'tech-lead@example.com',
 *   priority: 'high',
 * })
 *
 * if (approval.approved) {
 *   await deploy()
 * }
 * ```
 */
export class HumanManager {
  private store: HumanStore
  private options: Required<
    Omit<HumanOptions, 'retry' | 'circuitBreaker' | 'sla' | 'onRequest'>
  > & {
    onRequest?: NonNullable<HumanOptions['onRequest']>
    retry?: RetryOptions
    circuitBreaker?: CircuitBreakerOptions
    sla?: SLAOptions
  }
  private roles = new Map<string, Role>()
  private teams = new Map<string, Team>()
  private humans = new Map<string, HumanType>()
  private escalationPolicies = new Map<string, EscalationPolicy>()
  private workflows = new Map<string, ApprovalWorkflow>()

  // Timeout/Retry components
  private retryPolicy?: HumanRetryPolicy
  private circuitBreaker?: HumanCircuitBreaker
  private slaTracker?: SLATracker

  constructor(options: HumanOptions = {}) {
    this.store = options.store || new InMemoryHumanStore()
    this.options = {
      store: this.store,
      defaultTimeout: limitOrZero('defaultTimeout', options.defaultTimeout), // No timeout by default
      defaultPriority: options.defaultPriority || 'normal',
      escalationPolicies: options.escalationPolicies || [],
      autoEscalate: options.autoEscalate ?? false,
      ...(options.onRequest !== undefined && { onRequest: options.onRequest }),
      ...(options.retry !== undefined && { retry: options.retry }),
      ...(options.circuitBreaker !== undefined && { circuitBreaker: options.circuitBreaker }),
      ...(options.sla !== undefined && { sla: options.sla }),
    }

    // Register escalation policies
    for (const policy of this.options.escalationPolicies) {
      this.escalationPolicies.set(policy.id, policy)
    }

    // Initialize retry/circuit breaker/SLA components
    this.initializeRetryComponents(options)
  }

  /**
   * Initialize timeout/retry components based on options
   */
  private initializeRetryComponents(options: HumanOptions): void {
    // Initialize retry policy
    if (options.retry) {
      this.retryPolicy = new HumanRetryPolicy({
        maxRetries: options.retry.maxRetries ?? 5,
        ...(options.retry.retryableErrors !== undefined && {
          retryableErrors: options.retry.retryableErrors,
        }),
      })
    }

    // Initialize circuit breaker
    if (options.circuitBreaker) {
      this.circuitBreaker = new HumanCircuitBreaker({
        failureThreshold: options.circuitBreaker.failureThreshold ?? 5,
        ...(options.circuitBreaker.resetTimeoutMs !== undefined && {
          resetTimeoutMs: options.circuitBreaker.resetTimeoutMs,
        }),
        ...(options.circuitBreaker.halfOpenMaxAttempts !== undefined && {
          halfOpenMaxAttempts: options.circuitBreaker.halfOpenMaxAttempts,
        }),
      })
    }

    // Initialize SLA tracker
    if (options.sla) {
      this.slaTracker = new SLATracker({
        ...(options.sla.deadlineMs !== undefined && { deadlineMs: options.sla.deadlineMs }),
        ...(options.sla.warningThresholdMs !== undefined && {
          warningThresholdMs: options.sla.warningThresholdMs,
        }),
        ...(options.sla.tiers !== undefined && { tiers: options.sla.tiers }),
        onWarning: (requestId, ctx) => {
          // Could be extended to emit events or call callbacks
          console.warn(`SLA warning for request ${requestId}: ${ctx.remainingMs}ms remaining`)
        },
        onViolation: (requestId) => {
          console.error(`SLA violated for request ${requestId}`)
        },
      })
    }
  }

  /**
   * Get the retry policy instance
   */
  getRetryPolicy(): HumanRetryPolicy | undefined {
    return this.retryPolicy
  }

  /**
   * Get the circuit breaker instance
   */
  getCircuitBreaker(): HumanCircuitBreaker | undefined {
    return this.circuitBreaker
  }

  /**
   * Get the SLA tracker instance
   */
  getSLATracker(): SLATracker | undefined {
    return this.slaTracker
  }

  /**
   * Define a role
   */
  defineRole(role: Role): Role {
    this.roles.set(role.id, role)
    return role
  }

  /**
   * Get a role by ID
   */
  getRole(id: string): Role | undefined {
    return this.roles.get(id)
  }

  /**
   * Define a team
   */
  defineTeam(team: Team): Team {
    this.teams.set(team.id, team)
    return team
  }

  /**
   * Get a team by ID
   */
  getTeam(id: string): Team | undefined {
    return this.teams.get(id)
  }

  /**
   * Register a human worker
   */
  registerHuman(human: HumanType): HumanType {
    this.humans.set(human.id, human)
    return human
  }

  /**
   * Get a human by ID
   */
  getHuman(id: string): HumanType | undefined {
    return this.humans.get(id)
  }

  /**
   * Request approval from a human
   *
   * Stores the request and waits for the answer. It tells the assignee only through
   * the option `onRequest`.
   *
   * @example
   * ```ts
   * const result = await human.approve({
   *   title: 'Approve expense',
   *   description: 'Employee expense claim for $150',
   *   subject: 'Expense Claim #1234',
   *   input: { amount: 150, category: 'Travel' },
   *   assignee: 'manager@example.com',
   *   priority: 'normal',
   * })
   * ```
   */
  async approve<TData = unknown>(params: {
    title: string
    description: string
    subject: string
    input: TData
    assignee?: string | string[]
    role?: string
    team?: string
    priority?: Priority
    timeout?: number
    escalatesTo?: string | string[]
    requiresApproval?: boolean
    approvers?: string[]
    metadata?: Record<string, unknown>
  }): Promise<ApprovalResponse> {
    const request = await this.store.create<ApprovalRequest<TData>>({
      type: 'approval',
      status: 'pending',
      title: params.title,
      description: params.description,
      subject: params.subject,
      input: params.input,
      ...(params.assignee !== undefined && { assignee: params.assignee }),
      ...(params.role !== undefined && { role: params.role }),
      ...(params.team !== undefined && { team: params.team }),
      priority: params.priority || this.options.defaultPriority,
      timeout: this.timeoutFor(params.timeout),
      ...(params.escalatesTo !== undefined && { escalatesTo: params.escalatesTo }),
      requiresApproval: params.requiresApproval ?? true,
      ...(params.approvers !== undefined && { approvers: params.approvers }),
      currentApproverIndex: 0,
      ...(params.metadata !== undefined && { metadata: params.metadata }),
    })

    return this.waitForResponse<ApprovalRequest<TData>, ApprovalResponse>(request)
  }

  /**
   * Ask a question to a human
   *
   * Stores the request and waits for the answer. It tells the assignee only through
   * the option `onRequest`.
   *
   * @example
   * ```ts
   * const answer = await human.ask({
   *   title: 'Product naming',
   *   question: 'What should we name the new feature?',
   *   context: { feature: 'AI Assistant' },
   *   assignee: 'product-manager@example.com',
   * })
   * ```
   */
  async ask(params: {
    title: string
    question: string
    context?: unknown
    assignee?: string | string[]
    role?: string
    team?: string
    priority?: Priority
    timeout?: number
    suggestions?: string[]
    metadata?: Record<string, unknown>
  }): Promise<string> {
    const request = await this.store.create<QuestionRequest>({
      type: 'question',
      status: 'pending',
      title: params.title,
      description: params.question,
      question: params.question,
      input: { question: params.question, context: params.context },
      ...(params.context !== undefined && { context: params.context }),
      ...(params.suggestions !== undefined && { suggestions: params.suggestions }),
      ...(params.assignee !== undefined && { assignee: params.assignee }),
      ...(params.role !== undefined && { role: params.role }),
      ...(params.team !== undefined && { team: params.team }),
      priority: params.priority || this.options.defaultPriority,
      timeout: this.timeoutFor(params.timeout),
      ...(params.metadata !== undefined && { metadata: params.metadata }),
    })

    return this.waitForResponse<QuestionRequest, string>(request)
  }

  /**
   * Request a human to perform a task
   *
   * Stores the request and waits for the answer. It tells the assignee only through
   * the option `onRequest`.
   *
   * @example
   * ```ts
   * const result = await human.do({
   *   title: 'Review code',
   *   instructions: 'Review the PR and provide feedback',
   *   input: { prUrl: 'https://github.com/...' },
   *   assignee: 'senior-dev@example.com',
   * })
   * ```
   */
  async do<TInput = unknown, TOutput = unknown>(params: {
    title: string
    instructions: string
    input: TInput
    assignee?: string | string[]
    role?: string
    team?: string
    priority?: Priority
    timeout?: number
    tools?: any[]
    estimatedEffort?: string
    metadata?: Record<string, unknown>
  }): Promise<TOutput> {
    const request = await this.store.create<TaskRequest<TInput, TOutput>>({
      type: 'task',
      status: 'pending',
      title: params.title,
      description: params.instructions,
      instructions: params.instructions,
      input: params.input,
      ...(params.assignee !== undefined && { assignee: params.assignee }),
      ...(params.role !== undefined && { role: params.role }),
      ...(params.team !== undefined && { team: params.team }),
      priority: params.priority || this.options.defaultPriority,
      timeout: this.timeoutFor(params.timeout),
      ...(params.tools !== undefined && { tools: params.tools }),
      ...(params.estimatedEffort !== undefined && { estimatedEffort: params.estimatedEffort }),
      ...(params.metadata !== undefined && { metadata: params.metadata }),
    })

    return this.waitForResponse<TaskRequest<TInput, TOutput>, TOutput>(request)
  }

  /**
   * Request a human to make a decision
   *
   * Stores the request and waits for the answer. It tells the assignee only through
   * the option `onRequest`.
   *
   * @example
   * ```ts
   * const choice = await human.decide({
   *   title: 'Pick deployment strategy',
   *   options: ['blue-green', 'canary', 'rolling'],
   *   context: { risk: 'high', users: 100000 },
   *   assignee: 'devops-lead@example.com',
   * })
   * ```
   */
  async decide<TOptions extends string = string>(params: {
    title: string
    description?: string
    options: TOptions[]
    context?: unknown
    assignee?: string | string[]
    role?: string
    team?: string
    priority?: Priority
    timeout?: number
    criteria?: string[]
    metadata?: Record<string, unknown>
  }): Promise<TOptions> {
    const request = await this.store.create<DecisionRequest<TOptions>>({
      type: 'decision',
      status: 'pending',
      title: params.title,
      description: params.description || `Choose from: ${params.options.join(', ')}`,
      input: { options: params.options, context: params.context },
      options: params.options,
      ...(params.context !== undefined && { context: params.context }),
      ...(params.criteria !== undefined && { criteria: params.criteria }),
      ...(params.assignee !== undefined && { assignee: params.assignee }),
      ...(params.role !== undefined && { role: params.role }),
      ...(params.team !== undefined && { team: params.team }),
      priority: params.priority || this.options.defaultPriority,
      timeout: this.timeoutFor(params.timeout),
      ...(params.metadata !== undefined && { metadata: params.metadata }),
    })

    return this.waitForResponse<DecisionRequest<TOptions>, TOptions>(request)
  }

  /**
   * Request a human to review content
   *
   * Stores the request and waits for the answer. It tells the assignee only through
   * the option `onRequest`.
   *
   * @example
   * ```ts
   * const review = await human.review({
   *   title: 'Review blog post',
   *   content: { title: 'My Post', body: '...' },
   *   reviewType: 'content',
   *   criteria: ['Grammar', 'Tone', 'Accuracy'],
   *   assignee: 'editor@example.com',
   * })
   * ```
   */
  async review<TContent = unknown>(params: {
    title: string
    description?: string
    content: TContent
    reviewType?: 'code' | 'content' | 'design' | 'data' | 'other'
    criteria?: string[]
    assignee?: string | string[]
    role?: string
    team?: string
    priority?: Priority
    timeout?: number
    metadata?: Record<string, unknown>
  }): Promise<ReviewResponse> {
    const request = await this.store.create<ReviewRequest<TContent>>({
      type: 'review',
      status: 'pending',
      title: params.title,
      description: params.description || `Review requested: ${params.reviewType || 'other'}`,
      input: params.content,
      content: params.content,
      ...(params.reviewType !== undefined && { reviewType: params.reviewType }),
      ...(params.criteria !== undefined && { criteria: params.criteria }),
      ...(params.assignee !== undefined && { assignee: params.assignee }),
      ...(params.role !== undefined && { role: params.role }),
      ...(params.team !== undefined && { team: params.team }),
      priority: params.priority || this.options.defaultPriority,
      timeout: this.timeoutFor(params.timeout),
      ...(params.metadata !== undefined && { metadata: params.metadata }),
    })

    return this.waitForResponse<ReviewRequest<TContent>, ReviewResponse>(request)
  }

  /**
   * Make the record of a notification. Nothing is sent or stored, and `sent` is `false`.
   * To send one, call `notify()` of `digital-workers` with a worker of `personAsWorker()`.
   *
   * @example
   * ```ts
   * await human.notify({
   *   type: 'info',
   *   title: 'Deployment complete',
   *   message: 'Version 2.0.0 deployed successfully',
   *   recipient: 'team@example.com',
   *   channels: ['slack', 'email'],
   * })
   * ```
   */
  async notify(params: {
    type: 'info' | 'warning' | 'error' | 'success'
    title: string
    message: string
    recipient: string | string[]
    channels?: ('slack' | 'email' | 'sms' | 'web')[]
    priority?: Priority
    data?: unknown
  }): Promise<Notification> {
    const notification: Notification = {
      id: `notif_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      type: params.type,
      title: params.title,
      message: params.message,
      recipient: params.recipient,
      ...(params.channels !== undefined && { channels: params.channels }),
      ...(params.priority !== undefined && { priority: params.priority }),
      ...(params.data !== undefined && { data: params.data }),
      createdAt: new Date(),
      sent: false,
    }

    return notification
  }

  /**
   * Get a review queue
   *
   * @example
   * ```ts
   * const queue = await human.getQueue({
   *   name: 'Pending Approvals',
   *   filters: {
   *     status: ['pending'],
   *     priority: ['high', 'critical'],
   *   },
   * })
   * ```
   */
  async getQueue(params: {
    name: string
    description?: string
    filters?: ReviewQueue['filters']
    sortBy?: 'createdAt' | 'priority' | 'updatedAt'
    sortDirection?: 'asc' | 'desc'
    limit?: number
  }): Promise<ReviewQueue> {
    const items = await this.store.list(params.filters, params.limit)

    return {
      id: `queue_${Date.now()}`,
      name: params.name,
      ...(params.description !== undefined && { description: params.description }),
      items,
      ...(params.filters !== undefined && { filters: params.filters }),
      ...(params.sortBy !== undefined && { sortBy: params.sortBy }),
      ...(params.sortDirection !== undefined && { sortDirection: params.sortDirection }),
    }
  }

  /**
   * Get a request by ID
   */
  async getRequest<T extends HumanRequest = HumanRequest>(id: string): Promise<T | null> {
    return this.store.get<T>(id)
  }

  /**
   * Complete a request with a response
   *
   * Pass `respondedBy` to accept the answer only from the current assignee. Without it,
   * anyone who can call this can answer, also the person asked before an escalation.
   *
   * @throws If the request is closed, its timeout has passed, or it is assigned to
   * someone else than `respondedBy`
   */
  async completeRequest<T extends HumanRequest = HumanRequest>(
    id: string,
    response: T['response'],
    answer?: AnswerOptions
  ): Promise<T> {
    assertDecidable(await this.find(id), answer)
    return this.store.complete<T>(id, response, answer)
  }

  /**
   * Reject a request
   *
   * Pass `respondedBy` to accept the refusal only from the current assignee.
   *
   * @throws If the request is closed, its timeout has passed, or it is assigned to
   * someone else than `respondedBy`
   */
  async rejectRequest(id: string, reason: string, answer?: AnswerOptions): Promise<HumanRequest> {
    assertDecidable(await this.find(id), answer)
    return this.store.reject(id, reason, answer)
  }

  /**
   * Escalate a request, which starts its timeout again for the new assignee
   *
   * A request that has only timed out can be escalated.
   *
   * @throws If the request is completed, rejected or cancelled
   */
  async escalateRequest(id: string, to: string): Promise<HumanRequest> {
    return this.escalate(await this.find(id), to)
  }

  private async escalate(before: HumanRequest, to: string): Promise<HumanRequest> {
    assertEscalatable(before)
    const { id } = before
    const escalated = await this.store.escalate(id, to)

    // A store from the host may not check the status, and overwrite a decision made since
    const status = closedBetween(before, escalated)
    if (status) {
      const { assignee, escalatedAt } = before
      await this.store.update(id, { status, assignee, escalatedAt } as Partial<HumanRequest>)
      throw new Error(`Request ${id} is already ${status}`)
    }
    // It may also not record the time, or keep that of the first escalation
    return this.store.update(id, { escalatedAt: new Date() })
  }

  /**
   * Cancel a request
   */
  async cancelRequest(id: string): Promise<HumanRequest> {
    return this.store.cancel(id)
  }

  /**
   * Define or update goals. Returns what you give, and stores nothing.
   */
  defineGoals(goals: Goal[]): Goal[] {
    return goals
  }

  /**
   * Track KPIs. Returns what you give, and stores nothing.
   */
  trackKPIs(kpi: KPI): KPI {
    return kpi
  }

  /**
   * Define or update OKRs. Returns what you give, and stores nothing.
   */
  defineOKRs(okr: OKR): OKR {
    return okr
  }

  /**
   * Create an approval workflow
   */
  createWorkflow(workflow: ApprovalWorkflow): ApprovalWorkflow {
    this.workflows.set(workflow.id, workflow)
    return workflow
  }

  /**
   * Get a workflow by ID
   */
  getWorkflow(id: string): ApprovalWorkflow | undefined {
    return this.workflows.get(id)
  }

  /** The timeout to store with a request, where 0 means none. The default replaces 0. */
  private timeoutFor(timeout: number | undefined): number {
    const limit = limitOrZero('timeout', timeout)
    return timeout === Infinity ? 0 : limit || this.options.defaultTimeout
  }

  private async find(id: string): Promise<HumanRequest> {
    const request = await this.store.get(id)
    if (!request) throw new Error(`Request not found: ${id}`)
    // Copied, because a store may change the object that it returned
    return { ...request }
  }

  /**
   * Wait for a human response by polling the store
   *
   * A real implementation would use webhooks, WebSockets or events. The last look at the
   * store comes after the timeout, so that an answer since the previous one still counts.
   */
  private async waitForResponse<TRequest extends HumanRequest, TResponse>(
    created: TRequest
  ): Promise<TResponse> {
    const { id, timeout } = created
    const deadline = timeout && timeout > 0 ? Date.now() + timeout : Infinity
    const timedOut = new Error(`Request ${id} timed out after ${timeout}ms`)
    // Not awaited: an answer can arrive before the callback ends, or although it failed
    void this.announce(created, timedOut)

    while (true) {
      const isLast = Date.now() >= deadline
      const request = await noLaterThan(deadline + LAST_LOOK_MS, this.store.get(id), timedOut)
      if (!request) throw new Error(`Request ${id} not found`)
      if (isDecided(request)) return request.response as TResponse
      if (isLast) return this.expire<TResponse>({ ...request }, timedOut)

      // Wait before polling again
      const wait = Math.max(0, Math.min(POLL_INTERVAL_MS, deadline - Date.now()))
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }

  /** Call `onRequest`. Its error is logged, and is the `cause` if the request then times out. */
  private async announce(request: HumanRequest, timedOut: Error): Promise<void> {
    try {
      // Spread, because a store may return an instance of a class, which `deepCopy()` shares
      await this.options.onRequest?.(deepCopy({ ...request }))
    } catch (error) {
      timedOut.cause = error
      console.error(
        `[human-in-the-loop] onRequest failed for request ${request.id}:`,
        printableCause(error)
      )
    }
  }

  /**
   * Escalate a request that nobody answered in time, or mark it as timed out
   *
   * @returns The answer, if one arrived meanwhile
   * @throws If none did
   */
  private async expire<TResponse>(request: HumanRequest, timedOut: Error): Promise<TResponse> {
    const { id, status, escalatesTo } = request
    const to = Array.isArray(escalatesTo) ? escalatesTo[0] : escalatesTo
    let error = timedOut

    // If it was escalated while we waited, the new assignee still has time to answer
    if (status !== 'escalated') {
      try {
        const write: Promise<unknown> =
          this.options.autoEscalate && to ? this.escalate(request, to) : this.markTimedOut(request)
        // A slow write goes on, but the caller does not wait for it
        await noLaterThan(Date.now() + LAST_LOOK_MS, write, timedOut)
      } catch (cause) {
        error = cause as Error
      }
    }

    const latest = await noLaterThan(Date.now() + LAST_LOOK_MS, this.store.get(id), error)
    if (latest && isDecided(latest)) return latest.response as TResponse
    throw error
  }

  private async markTimedOut(request: HumanRequest): Promise<void> {
    const { id, escalatedAt } = request
    const marked = await this.store.update(id, { status: 'timeout' })
    // The store may have accepted a decision or an escalation since we looked
    const status =
      closedBetween(request, marked) ??
      (sameTime(marked.escalatedAt, escalatedAt) ? undefined : 'escalated')
    if (status) await this.store.update(id, { status })
  }
}

const POLL_INTERVAL_MS = 1000

/** How long each use of the store may take after the timeout, before the caller hears of it */
const LAST_LOOK_MS = 1000

/** Wait for a promise until a time, and throw the error if it takes longer */
async function noLaterThan<T>(time: number, promise: Promise<T>, error: Error): Promise<T> {
  const delay = time - Date.now()
  if (delay > MAX_DELAY_MS) return promise
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(error), Math.max(0, delay))
  })
  try {
    return await Promise.race([promise, limit])
  } finally {
    clearTimeout(timer)
  }
}

/** Whether there is an answer to return. Throws if the request was refused or cancelled. */
function isDecided({ id, status, rejectionReason }: HumanRequest): boolean {
  if (status === 'rejected') throw new Error(`Request ${id} was rejected: ${rejectionReason}`)
  if (status === 'cancelled') throw new Error(`Request ${id} was cancelled`)
  return status === 'completed'
}

/**
 * Create a Human-in-the-loop manager instance
 *
 * @example
 * ```ts
 * import { Human } from 'human-in-the-loop'
 *
 * const human = Human({
 *   defaultTimeout: 3600000, // 1 hour
 *   autoEscalate: true,
 * })
 * ```
 */
export function Human(options?: HumanOptions): HumanManager {
  return new HumanManager(options)
}
