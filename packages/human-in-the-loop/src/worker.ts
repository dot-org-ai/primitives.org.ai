/**
 * Worker Export - HumanReviewService WorkerEntrypoint
 *
 * Provides HumanReviewWorker (WorkerEntrypoint with open() method),
 * HumanReviewServiceCore (RpcTarget with review service methods) and
 * HumanReviewStateDO (the Durable Object that stores one scope's reviews).
 *
 * @packageDocumentation
 */

/// <reference types="@cloudflare/workers-types" />

import { DurableObject, WorkerEntrypoint, RpcTarget } from 'cloudflare:workers'
import { dateAfter } from 'digital-workers/delay'
import { bindOwner, putEntries, type Scope, type ScopeGrant } from 'digital-objects/scope'

export type { Scope, ScopeGrant } from 'digital-objects/scope'

// Cloudflare's generated RPC type narrows unknown payloads to never.
type ReviewStateStub = Pick<
  HumanReviewStateDO,
  Exclude<keyof HumanReviewStateDO, keyof DurableObject>
>

/**
 * Environment bindings for the HumanReviewWorker
 */
export interface Env {
  AI?: Ai
  HUMAN_REVIEW_STATE: Pick<DurableObjectNamespace, 'idFromName'> & {
    get(id: DurableObjectId): ReviewStateStub
  }
  /** The scope that HumanReviewWorker serves. It refuses connections when this is absent. */
  HUMAN_REVIEW_SCOPE?: Scope
  /**
   * Delete a review this many days after it was closed, with its decision and feedback. Without it,
   * all are kept. Open reviews are never deleted.
   */
  HUMAN_REVIEW_RETENTION_DAYS?: number | string
}

// Type definitions matching the test file expectations
type ReviewRequestType = 'approval' | 'question' | 'task' | 'decision' | 'review'
type ReviewRequestStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'rejected'
  | 'escalated'
  | 'timeout'
  | 'cancelled'
type ReviewPriority = 'low' | 'normal' | 'high' | 'critical'

interface ReviewRequest {
  id: string
  type: ReviewRequestType
  status: ReviewRequestStatus
  priority: ReviewPriority
  title: string
  description: string
  content: unknown
  assignee?: string | string[]
  role?: string
  team?: string
  createdAt: Date
  updatedAt: Date
  /** The review can no longer be decided from this time on */
  expiresAt?: Date
  completedAt?: Date
  respondedBy?: string
  response?: unknown
  rejectionReason?: string
  escalatedTo?: string
  escalatedAt?: Date
  metadata?: Record<string, unknown>
}

interface ReviewDecision {
  requestId: string
  decision: 'approved' | 'rejected'
  decidedBy: string
  decidedAt: Date
  comments?: string
  conditions?: string[]
  feedback?: string
}

interface ReviewFeedback {
  id: string
  requestId: string
  feedbackBy: string
  feedbackAt: Date
  rating?: number
  comments: string
  suggestions?: string[]
  tags?: string[]
}

interface QueueFilters {
  status?: ReviewRequestStatus[]
  priority?: ReviewPriority[]
  assignee?: string[]
  role?: string[]
  team?: string[]
  type?: ReviewRequestType[]
}

interface QueueOptions {
  filters?: QueueFilters
  limit?: number
  offset?: number
  sortBy?: 'createdAt' | 'priority' | 'updatedAt'
  sortDirection?: 'asc' | 'desc'
}

interface EscalationOptions {
  to: string
  reason?: string
  priority?: ReviewPriority
  notifyVia?: ('slack' | 'email' | 'sms' | 'web')[]
}

interface RequestReviewParams {
  type: ReviewRequestType
  title: string
  description: string
  content: unknown
  assignee?: string | string[]
  role?: string
  team?: string
  priority?: ReviewPriority
  /** Milliseconds in which the review can be decided. 0 or absent means no limit. */
  timeout?: number
  metadata?: Record<string, unknown>
}

interface ApproveParams {
  decidedBy: string
  comments?: string
  conditions?: string[]
}

interface RejectParams {
  decidedBy: string
  reason: string
  feedback?: string
}

interface AddFeedbackParams {
  requestId: string
  feedbackBy: string
  rating?: number
  comments: string
  suggestions?: string[]
  tags?: string[]
}

interface QueueStats {
  total: number
  pending: number
  inProgress: number
  completed: number
  rejected: number
  escalated: number
  byPriority: Record<string, number>
  avgResponseTime?: number
}

// Valid types and priorities for validation
const VALID_TYPES: ReviewRequestType[] = ['approval', 'question', 'task', 'decision', 'review']
const VALID_PRIORITIES: ReviewPriority[] = ['low', 'normal', 'high', 'critical']

/** Statuses that updateStatus() may set. Only approve() and reject() record a decision. */
const SETTABLE_STATUSES: ReviewRequestStatus[] = [
  'pending',
  'in_progress',
  'escalated',
  'timeout',
  'cancelled',
]
const CLOSED_STATUSES: ReviewRequestStatus[] = ['completed', 'rejected', 'timeout', 'cancelled']

// Priority order for sorting (higher number = higher priority)
const PRIORITY_ORDER: Record<ReviewPriority, number> = {
  low: 1,
  normal: 2,
  high: 3,
  critical: 4,
}

interface Denied {
  denied: string
}

/** Everything known about one review, stored as one value so that each change is atomic. */
interface ReviewRecord {
  request: ReviewRequest
  /** Who may decide now: anyone if absent. Assignment and escalation replace it. */
  holder?: string | string[]
  decision?: ReviewDecision
  feedback: ReviewFeedback[]
}

function notHolder({ request, holder }: ReviewRecord, actor: string): Denied | undefined {
  if (holder === undefined || [holder].flat().includes(actor)) return undefined
  return { denied: `Request ${request.id} is assigned to another reviewer` }
}

/** The request as it is now. Nothing runs at the deadline, so readers apply it. */
function current({ request }: ReviewRecord): ReviewRequest {
  const { status, expiresAt } = request
  if (!expiresAt || CLOSED_STATUSES.includes(status) || Date.now() < expiresAt.getTime()) {
    return request
  }
  return { ...request, status: 'timeout' }
}

function closed(record: ReviewRecord): Denied | undefined {
  const { id, status } = current(record)
  return CLOSED_STATUSES.includes(status)
    ? { denied: `Request already ${status}: ${id}` }
    : undefined
}

/** When a review was closed or, if it has a deadline, will be. Undefined if it can stay open. */
function closesAt({ request }: ReviewRecord): number | undefined {
  const { status, completedAt, updatedAt, expiresAt } = request
  return (CLOSED_STATUSES.includes(status) ? completedAt ?? updatedAt : expiresAt)?.getTime()
}

/** Reviews can be large, so only a few are read at once */
const PAGE = 32
const DAY = 86_400_000

const isName = (value: unknown) => typeof value === 'string' && value.trim() !== ''

function invalidReviewers(assignee: unknown): Denied | undefined {
  const names: unknown[] = Array.isArray(assignee) ? assignee : [assignee]
  if (names.length > 0 && names.every(isName)) return undefined
  return { denied: 'Name at least one reviewer, and no empty names' }
}

function undecidable(record: ReviewRecord, decidedBy: string): Denied | undefined {
  if (!isName(decidedBy)) return { denied: 'decidedBy is required' }
  return closed(record) ?? notHolder(record, decidedBy)
}

/**
 * Durable Object that owns every review in one scope.
 *
 * The host selects the instance, so nothing here accepts or reports a scope.
 * Each check and its write happen in one owner turn. Refusals are returned
 * because an exception would break the caller's stub.
 *
 * Open reviews are in memory, and stored under `review:`. Closed ones are stored under `closed:` and
 * read when they are asked for.
 */
export class HumanReviewStateDO extends DurableObject<Env> {
  readonly #reviews = new Map<string, ReviewRecord>()
  #restored: Promise<void> | undefined

  constructor(state: DurableObjectState, env: Env) {
    super(state, env)
    // The first call reports a failure
    this.#ready.catch(() => {})
  }

  /** Reads storage once. If that fails, the next call tries again. */
  get #ready(): Promise<void> {
    return (this.#restored ??= this.#restore().catch((error: unknown) => {
      this.#restored = undefined
      throw error
    }))
  }

  async #restore(): Promise<void> {
    for await (const page of this.#pages('review:')) {
      // Closed by an older version, which stored all here, or by a deadline
      const past: ReviewRecord[] = []
      for (const record of page) {
        if (closed(record)) past.push(record)
        else this.#reviews.set(record.request.id, record)
      }
      if (past.length > 0) await this.#store('closed', past)
    }
    const days = this.#retention && this.#retention / DAY
    if ((await this.ctx.storage.get<number>('retention')) === days) return
    // The alarm finds what is due with the new setting
    if (days === undefined) {
      await this.ctx.storage.delete('retention')
      return
    }
    await this.ctx.storage.setAlarm(Date.now())
    await this.ctx.storage.put('retention', days)
  }

  /** In milliseconds */
  get #retention(): number | undefined {
    const days = this.env.HUMAN_REVIEW_RETENTION_DAYS
    if (days === undefined) return undefined
    if (!(Number(days) > 0 && Number(days) < Infinity)) {
      throw new Error(`HUMAN_REVIEW_RETENTION_DAYS must be a number above 0, not "${days}"`)
    }
    return Number(days) * DAY
  }

  async *#pages(prefix: 'review:' | 'closed:'): AsyncGenerator<ReviewRecord[]> {
    let last: string | undefined
    do {
      const page: Map<string, ReviewRecord> = await this.ctx.storage.list<ReviewRecord>({
        prefix,
        limit: PAGE,
        ...(last !== undefined && { startAfter: last }),
      })
      yield [...page.values()]
      last = page.size === PAGE ? [...page.keys()].at(-1) : undefined
    } while (last !== undefined)
  }

  /** Deletes the closed reviews whose retention is over */
  override async alarm(): Promise<void> {
    await this.#ready
    const retention = this.#retention
    if (retention === undefined) return
    const now = Date.now()
    let next = Infinity
    const isDue = (record: ReviewRecord) => {
      const due = (closesAt(record) ?? Infinity) + retention
      if (due > now) next = Math.min(next, due)
      return due <= now
    }
    for await (const page of this.#pages('closed:')) {
      const due = page.filter(isDue).map(({ request }) => `closed:${request.id}`)
      if (due.length > 0) await this.ctx.storage.delete(due)
    }
    // A review whose deadline has passed since the start is still here
    for (const [id, record] of this.#reviews) {
      if (!isDue(record)) continue
      await this.ctx.storage.delete(`review:${id}`)
      this.#reviews.delete(id)
    }
    // It reads all closed reviews, so not for each of them
    const pause = Math.min(retention, DAY)
    if (next < Infinity) await this.ctx.storage.setAlarm(Math.max(next, now + pause))
  }

  async #find(id: string): Promise<ReviewRecord | Denied> {
    return (await this.#read(id)) ?? { denied: `Request not found: ${id}` }
  }

  async #read(id: string): Promise<ReviewRecord | undefined> {
    await this.#ready
    return this.#reviews.get(id) ?? (await this.ctx.storage.get<ReviewRecord>(`closed:${id}`))
  }

  async #store(place: 'review' | 'closed', records: ReviewRecord[]): Promise<void> {
    const { storage } = this.ctx
    const keys = (prefix: string) => records.map(({ request }) => `${prefix}:${request.id}`)
    await storage.transaction(async (tx) => {
      const entries = keys(place).map((key, n): [string, ReviewRecord] => [key, records[n]!])
      await putEntries(tx, entries, storage)
      if (place === 'closed') await tx.delete(keys('review'))
    })
  }

  // Storage operations hold the input gate. Publish the cache only after the write.
  async #save(record: ReviewRecord): Promise<void> {
    const { id } = record.request
    // Once, because a deadline can pass during the write
    const isClosed = closed(record) !== undefined
    await this.#store(isClosed ? 'closed' : 'review', [record])
    if (isClosed) this.#reviews.delete(id)
    else this.#reviews.set(id, record)

    const retention = this.#retention
    const closing = closesAt(record)
    if (retention === undefined || closing === undefined) return
    const alarm = await this.ctx.storage.getAlarm()
    const due = closing + retention
    if (alarm === null || due < alarm) await this.ctx.storage.setAlarm(due)
  }

  async #update(
    record: ReviewRecord,
    updates: Partial<ReviewRequest>,
    rest: Partial<ReviewRecord> = {}
  ): Promise<ReviewRequest> {
    const request = { ...record.request, ...updates, updatedAt: new Date() }
    await this.#save({ ...record, ...rest, request })
    return request
  }

  async requestReview(params: RequestReviewParams): Promise<ReviewRequest | Denied> {
    await this.#ready
    if (!params.title || params.title.trim() === '') return { denied: 'Title is required' }
    if (!params.type || !VALID_TYPES.includes(params.type)) {
      return {
        denied: `Invalid request type: ${params.type}. Must be one of: ${VALID_TYPES.join(', ')}`,
      }
    }
    if (params.priority && !VALID_PRIORITIES.includes(params.priority)) {
      return {
        denied: `Invalid priority: ${params.priority}. Must be one of: ${VALID_PRIORITIES.join(
          ', '
        )}`,
      }
    }
    const { type, title, description, content, assignee, role, team, metadata } = params
    const refused = assignee === undefined ? undefined : invalidReviewers(assignee)
    if (refused) return refused
    const now = new Date()
    const timeout = params.timeout ?? 0
    if (typeof timeout !== 'number' || !(timeout >= 0)) {
      return { denied: `Invalid timeout: ${timeout}. Must be a number of milliseconds` }
    }
    const request: ReviewRequest = {
      id: `req_${crypto.randomUUID()}`,
      type,
      status: 'pending',
      priority: params.priority || 'normal',
      title,
      description,
      content,
      createdAt: now,
      updatedAt: now,
      ...(assignee !== undefined && { assignee }),
      ...(role !== undefined && { role }),
      ...(team !== undefined && { team }),
      ...(metadata !== undefined && { metadata }),
      ...(timeout > 0 && timeout !== Infinity && { expiresAt: dateAfter(now, timeout) }),
    }
    await this.#save({
      request,
      feedback: [],
      ...(assignee !== undefined && { holder: assignee }),
    })
    return request
  }

  async getRequest(id: string): Promise<ReviewRequest | null> {
    const record = await this.#read(id)
    return record ? current(record) : null
  }

  async approve(id: string, params: ApproveParams): Promise<ReviewDecision | Denied> {
    const record = await this.#find(id)
    if ('denied' in record) return record
    const refused = undecidable(record, params.decidedBy)
    if (refused) return refused
    const { decidedBy, comments, conditions } = params
    const decidedAt = new Date()
    const decision: ReviewDecision = {
      requestId: id,
      decision: 'approved',
      decidedBy,
      decidedAt,
      ...(comments !== undefined && { comments }),
      ...(conditions !== undefined && { conditions }),
    }
    await this.#update(
      record,
      {
        status: 'completed',
        respondedBy: decidedBy,
        completedAt: decidedAt,
        response: { approved: true, comments, conditions },
      },
      { decision }
    )
    return decision
  }

  async reject(id: string, params: RejectParams): Promise<ReviewDecision | Denied> {
    const record = await this.#find(id)
    if ('denied' in record) return record
    const refused = undecidable(record, params.decidedBy)
    if (refused) return refused
    const { decidedBy, reason, feedback } = params
    if (!reason || reason.trim() === '') return { denied: 'Rejection reason is required' }
    const decidedAt = new Date()
    const decision: ReviewDecision = {
      requestId: id,
      decision: 'rejected',
      decidedBy,
      decidedAt,
      comments: reason,
      ...(feedback !== undefined && { feedback }),
    }
    await this.#update(
      record,
      {
        status: 'rejected',
        respondedBy: decidedBy,
        completedAt: decidedAt,
        rejectionReason: reason,
        response: { approved: false, reason, feedback },
      },
      { decision }
    )
    return decision
  }

  async getDecision(id: string): Promise<ReviewDecision | null> {
    return (await this.#read(id))?.decision ?? null
  }

  async escalate(id: string, options: EscalationOptions): Promise<ReviewRequest | Denied> {
    const record = await this.#find(id)
    if ('denied' in record) return record
    const { to, priority } = options
    return (
      invalidReviewers(to) ??
      closed(record) ??
      this.#update(
        record,
        {
          status: 'escalated',
          escalatedTo: to,
          escalatedAt: new Date(),
          ...(priority !== undefined && { priority }),
        },
        { holder: to }
      )
    )
  }

  async assign(id: string, assignee: string | string[]): Promise<ReviewRequest | Denied> {
    const record = await this.#find(id)
    if ('denied' in record) return record
    return (
      invalidReviewers(assignee) ??
      closed(record) ??
      this.#update(record, { assignee }, { holder: assignee })
    )
  }

  async updateStatus(
    id: string,
    status: ReviewRequestStatus,
    respondedBy?: string
  ): Promise<ReviewRequest | Denied> {
    const record = await this.#find(id)
    if ('denied' in record) return record
    const refused =
      closed(record) ?? (respondedBy === undefined ? undefined : notHolder(record, respondedBy))
    if (refused) return refused
    if (!SETTABLE_STATUSES.includes(status)) {
      return {
        denied: `Invalid status: ${status}. Must be one of: ${SETTABLE_STATUSES.join(
          ', '
        )}. Use approve() or reject() to record a decision`,
      }
    }
    return this.#update(record, {
      status,
      ...(respondedBy !== undefined && { respondedBy }),
    })
  }

  async addFeedback(params: AddFeedbackParams): Promise<ReviewFeedback | Denied> {
    const { requestId, feedbackBy, comments, rating, suggestions, tags } = params
    const record = await this.#find(requestId)
    if ('denied' in record) return record
    if (!comments || comments.trim() === '') return { denied: 'Feedback comments are required' }
    if (rating !== undefined && (rating < 1 || rating > 5))
      return { denied: 'Rating must be between 1 and 5' }
    const feedback: ReviewFeedback = {
      id: `fb_${crypto.randomUUID()}`,
      requestId,
      feedbackBy,
      feedbackAt: new Date(),
      comments,
      ...(rating !== undefined && { rating }),
      ...(suggestions !== undefined && { suggestions }),
      ...(tags !== undefined && { tags }),
    }
    await this.#save({ ...record, feedback: [...record.feedback, feedback] })
    return feedback
  }

  async listFeedback(id: string): Promise<ReviewFeedback[]> {
    return (await this.#read(id))?.feedback ?? []
  }

  async getQueue(options?: QueueOptions): Promise<ReviewRequest[]> {
    await this.#ready
    const wanted = options?.filters?.status
    const results = this.#filter(Array.from(this.#reviews.values(), current), options?.filters)
    if (!wanted?.length || wanted.some((status) => CLOSED_STATUSES.includes(status))) {
      for await (const page of this.#pages('closed:'))
        results.push(...this.#filter(page.map(current), options?.filters))
    }
    return this.#sorted(results, options)
  }

  #filter(results: ReviewRequest[], filters?: QueueFilters): ReviewRequest[] {
    if (filters) {
      const { status, priority, assignee, role, team, type } = filters

      if (status && status.length > 0) {
        results = results.filter((r) => status.includes(r.status))
      }
      if (priority && priority.length > 0) {
        results = results.filter((r) => priority.includes(r.priority))
      }
      if (type && type.length > 0) {
        results = results.filter((r) => type.includes(r.type))
      }
      if (assignee && assignee.length > 0) {
        results = results.filter((r) => {
          if (!r.assignee) return false
          const assignees = Array.isArray(r.assignee) ? r.assignee : [r.assignee]
          return assignees.some((a) => assignee.includes(a))
        })
      }
      if (role && role.length > 0) {
        results = results.filter((r) => r.role && role.includes(r.role))
      }
      if (team && team.length > 0) {
        results = results.filter((r) => r.team && team.includes(r.team))
      }
    }

    return results
  }

  #sorted(results: ReviewRequest[], options?: QueueOptions): ReviewRequest[] {
    const sortBy = options?.sortBy || 'createdAt'
    const sortDirection = options?.sortDirection || 'desc'

    results.sort((a, b) => {
      let comparison = 0
      if (sortBy === 'createdAt') {
        comparison = a.createdAt.getTime() - b.createdAt.getTime()
      } else if (sortBy === 'updatedAt') {
        comparison = a.updatedAt.getTime() - b.updatedAt.getTime()
      } else if (sortBy === 'priority') {
        comparison = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]
      }
      return sortDirection === 'desc' ? -comparison : comparison
    })

    // Apply offset and limit
    if (options?.offset && options.offset > 0) {
      results = results.slice(options.offset)
    }
    if (options?.limit && options.limit > 0) {
      results = results.slice(0, options.limit)
    }

    return results
  }

  async getQueueStats(): Promise<QueueStats> {
    await this.#ready
    let total = 0
    const byPriority: Record<string, number> = {
      low: 0,
      normal: 0,
      high: 0,
      critical: 0,
    }

    let pending = 0
    let inProgress = 0
    let completed = 0
    let rejected = 0
    let escalated = 0
    let totalResponseTime = 0
    let completedCount = 0

    const count = (r: ReviewRequest) => {
      total++
      byPriority[r.priority] = (byPriority[r.priority] || 0) + 1

      switch (r.status) {
        case 'pending':
          pending++
          break
        case 'in_progress':
          inProgress++
          break
        case 'completed':
          completed++
          if (r.completedAt) {
            totalResponseTime += r.completedAt.getTime() - r.createdAt.getTime()
            completedCount++
          }
          break
        case 'rejected':
          rejected++
          break
        case 'escalated':
          escalated++
          break
      }
    }
    for (const record of this.#reviews.values()) count(current(record))
    for await (const page of this.#pages('closed:'))
      for (const record of page) count(current(record))

    const stats: QueueStats = {
      total,
      pending,
      inProgress,
      completed,
      rejected,
      escalated,
      byPriority,
    }

    if (completedCount > 0) {
      stats.avgResponseTime = totalResponseTime / completedCount
    }

    return stats
  }
}

function accepted<T extends object>(result: T | Denied): T {
  if ('denied' in result) throw new Error(result.denied)
  return result
}

/**
 * HumanReviewServiceCore - RpcTarget that provides human review operations
 *
 * The host supplies a grant from configuration or an authenticated session.
 * The scope stays fixed for the connection and access is checked on every call.
 */
export class HumanReviewServiceCore extends RpcTarget {
  readonly #owner: () => Promise<ReviewStateStub>

  constructor(env: Env, grant: ScopeGrant) {
    super()
    const binding = 'HUMAN_REVIEW_STATE to HumanReviewStateDO'
    this.#owner = bindOwner<ReviewStateStub>(env.HUMAN_REVIEW_STATE, grant, binding)
  }

  /** Create a new review request */
  async requestReview(params: RequestReviewParams): Promise<ReviewRequest> {
    return accepted(await (await this.#owner()).requestReview(params))
  }

  /** Approve a request as its current reviewer */
  async approve(requestId: string, params: ApproveParams): Promise<ReviewDecision> {
    return accepted(await (await this.#owner()).approve(requestId, params))
  }

  /** Reject a request as its current reviewer */
  async reject(requestId: string, params: RejectParams): Promise<ReviewDecision> {
    return accepted(await (await this.#owner()).reject(requestId, params))
  }

  /** Move a request to a higher authority, who becomes its only reviewer */
  async escalate(requestId: string, options: EscalationOptions): Promise<ReviewRequest> {
    return accepted(await (await this.#owner()).escalate(requestId, options))
  }

  /** Get the review queue with optional filtering */
  async getQueue(options?: QueueOptions): Promise<ReviewRequest[]> {
    return (await this.#owner()).getQueue(options)
  }

  /** Add feedback to a request */
  async addFeedback(params: AddFeedbackParams): Promise<ReviewFeedback> {
    return accepted(await (await this.#owner()).addFeedback(params))
  }

  /** Get the decision for a request */
  async getDecision(requestId: string): Promise<ReviewDecision | null> {
    return (await this.#owner()).getDecision(requestId)
  }

  /** Get a request by ID */
  async getRequest(requestId: string): Promise<ReviewRequest | null> {
    return (await this.#owner()).getRequest(requestId)
  }

  /** List all feedback for a request */
  async listFeedback(requestId: string): Promise<ReviewFeedback[]> {
    return (await this.#owner()).listFeedback(requestId)
  }

  /**
   * Update the status of an open request
   *
   * It cannot complete or reject a request: only `approve()` and `reject()` do, and
   * they record the decision. A cancelled or timed out request stays closed.
   */
  async updateStatus(
    requestId: string,
    status: ReviewRequestStatus,
    respondedBy?: string
  ): Promise<ReviewRequest> {
    return accepted(await (await this.#owner()).updateStatus(requestId, status, respondedBy))
  }

  /** Assign an open request to one or more users, replacing its current reviewers */
  async assign(requestId: string, assignee: string | string[]): Promise<ReviewRequest> {
    return accepted(await (await this.#owner()).assign(requestId, assignee))
  }

  /** Get queue statistics */
  async getQueueStats(): Promise<QueueStats> {
    return (await this.#owner()).getQueueStats()
  }
}

/**
 * HumanReviewWorker - WorkerEntrypoint for human review service
 *
 * Extends WorkerEntrypoint to provide RPC access to HumanReviewServiceCore.
 * The open() method returns an RpcTarget that can be used via Service Bindings.
 * It serves the single scope in the HUMAN_REVIEW_SCOPE variable. A host with several
 * tenants constructs HumanReviewServiceCore with each authenticated caller's grant.
 *
 * Usage:
 * ```ts
 * // In another worker with a service binding
 * const service = env.HUMAN_REVIEW.open()
 * const request = await service.requestReview({...})
 * ```
 */
export class HumanReviewWorker extends WorkerEntrypoint<Env> {
  /**
   * Returns an RpcTarget that provides human review service methods.
   * Takes no arguments. A caller must not be able to choose a scope.
   * This is the method to call over a service binding.
   */
  open(): HumanReviewServiceCore {
    return this.connect()
  }

  /**
   * @deprecated Use `open()`. This works only on a direct instance: on a service
   * binding `connect` is the built-in method that opens a TCP socket, so the call
   * never reaches this class.
   */
  connect(): HumanReviewServiceCore {
    const scope = this.env.HUMAN_REVIEW_SCOPE
    if (!scope) throw new Error('missing_scope: set the HUMAN_REVIEW_SCOPE variable')
    return new HumanReviewServiceCore(this.env, { scope })
  }
}

// Default export for wrangler
export default HumanReviewWorker
