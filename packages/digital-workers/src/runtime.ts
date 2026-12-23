/**
 * Runtime Integration for Human Request Processing
 *
 * Connects transport adapters (Slack, Email, etc.) to a request store and
 * provides orchestration for approval workflows, questions, and notifications.
 *
 * The HumanRequestProcessor is the central coordinator that:
 * - Sends requests via configured transports
 * - Tracks request state in a store
 * - Handles webhook callbacks from transports
 * - Notifies when requests complete or timeout
 *
 * @packageDocumentation
 */

import { noopLogger, type Logger } from './logger.js'
import { checkDelay, dateAfter, startInterval, startTimer, withinTime } from './delay.js'
import type { Transport, DeliveryResult } from './transports.js'
import type { WorkerRef } from './types.js'
import type { SlackTransport, SlackWebhookRequest } from './transports/slack.js'
import type { EmailTransport } from './transports/email.js'
import { MAX_CHOICES } from './transports/slack.js'
import { generateApprovalEmail, parseApprovalReply } from './transports/email.js'
import {
  escapeSlackText,
  limitSlackText,
  MAX_SLACK_TEXT,
  withoutBroadcasts,
} from './utils/slack-text.js'
import { emailAddress, isOneAddress, isVerifiedSender, UNVERIFIED_SENDER } from './utils/address.js'

// =============================================================================
// Request Types
// =============================================================================

/**
 * Status of a human request
 */
export type RequestStatus = 'pending' | 'completed' | 'expired' | 'cancelled' | 'failed'

/**
 * Type of human request
 */
export type RequestType = 'approval' | 'question' | 'notification'

/**
 * Result of a completed request
 */
export interface RequestResult {
  /** Whether the request was approved (for approval type) */
  approved?: boolean
  /** Answer to a question (for question type) */
  answer?: unknown
  /** Who responded to the request */
  respondedBy?: WorkerRef
  /** When the response was received */
  respondedAt?: Date
  /** Additional notes from the responder */
  notes?: string
  /** The channel used for the response */
  via?: Transport
}

/**
 * A human request tracked by the runtime
 */
export interface HumanRequest {
  /** Unique request identifier */
  id: string
  /** Type of request */
  type: RequestType
  /** Target for the request (channel, email, etc.) */
  target: string
  /** Slack user IDs or email addresses of the people who may respond */
  responders?: string[]
  /** Request content/message */
  content: string
  /** The answers that a question offered */
  choices?: string[]
  /** Current status */
  status: RequestStatus
  /** Transport used to send the request */
  transport: Transport
  /** External message ID from the transport */
  externalId?: string
  /** Who initiated the request */
  requestedBy?: WorkerRef
  /** Additional context for the request */
  context?: Record<string, unknown>
  /** Channel to notify requestor of result */
  notifyChannel?: string
  /** When the request was created */
  createdAt: Date
  /** When the request was completed */
  completedAt?: Date
  /** When the request expires */
  expiresAt?: Date
  /** Result of the request (when completed) */
  result?: RequestResult
}

/**
 * Data for creating a new request
 */
export interface CreateRequestData {
  type: RequestType
  target: string
  responders?: string[]
  content: string
  choices?: string[]
  transport: Transport
  requestedBy?: WorkerRef
  context?: Record<string, unknown>
  notifyChannel?: string
  expiresAt?: Date
}

/**
 * Data for updating a request
 */
export interface UpdateRequestData {
  status?: RequestStatus
  externalId?: string
  result?: RequestResult
  completedAt?: Date
}

// =============================================================================
// Request Store Interface
// =============================================================================

/**
 * Store interface for persisting human requests
 */
export interface HumanRequestStore {
  /** Create a new request */
  create(data: CreateRequestData): Promise<HumanRequest>
  /** Get a request by ID */
  get(id: string): Promise<HumanRequest | undefined>
  /** Update a request */
  update(id: string, data: UpdateRequestData): Promise<HumanRequest | undefined>
  /**
   * Update a request only if its status is `pending`, checking and writing in one step,
   * such as `UPDATE ... WHERE id = ? AND status = 'pending'`. Returns undefined, and writes
   * nothing, if it is not.
   *
   * Implement this when several processors share the store, such as one per web request.
   * Without it, each processor records one decision per request, but two processors can
   * both record one.
   */
  updatePending?(id: string, data: UpdateRequestData): Promise<HumanRequest | undefined>
  /** Find a request by external ID (transport message ID) */
  findByExternalId(externalId: string): Promise<HumanRequest | undefined>
  /** List all pending requests */
  listPending(): Promise<HumanRequest[]>
  /** List expired requests that need processing */
  listExpired(): Promise<HumanRequest[]>
}

// =============================================================================
// In-Memory Request Store
// =============================================================================

/**
 * In-memory implementation of HumanRequestStore
 *
 * Suitable for development and testing. For production, implement
 * a store backed by Durable Objects, KV, or a database.
 */
export class InMemoryRequestStore implements HumanRequestStore {
  private requests = new Map<string, HumanRequest>()
  private externalIdIndex = new Map<string, string>()
  private counter = 0

  private generateId(): string {
    this.counter++
    return `req_${Date.now()}_${this.counter.toString().padStart(4, '0')}`
  }

  async create(data: CreateRequestData): Promise<HumanRequest> {
    const id = this.generateId()
    const request: HumanRequest = {
      id,
      type: data.type,
      target: data.target,
      content: data.content,
      status: 'pending',
      transport: data.transport,
      createdAt: new Date(),
    }

    if (data.responders !== undefined) {
      request.responders = data.responders
    }
    if (data.choices !== undefined) {
      request.choices = data.choices
    }
    if (data.requestedBy !== undefined) {
      request.requestedBy = data.requestedBy
    }
    if (data.context !== undefined) {
      request.context = data.context
    }
    if (data.notifyChannel !== undefined) {
      request.notifyChannel = data.notifyChannel
    }
    if (data.expiresAt !== undefined) {
      request.expiresAt = data.expiresAt
    }

    this.requests.set(id, request)
    return request
  }

  async get(id: string): Promise<HumanRequest | undefined> {
    return this.requests.get(id)
  }

  async update(id: string, data: UpdateRequestData): Promise<HumanRequest | undefined> {
    const request = this.requests.get(id)
    if (!request) {
      return undefined
    }

    if (data.status !== undefined) {
      request.status = data.status
    }
    if (data.externalId !== undefined) {
      request.externalId = data.externalId
      this.externalIdIndex.set(data.externalId, id)
    }
    if (data.result !== undefined) {
      request.result = data.result
    }
    if (data.completedAt !== undefined) {
      request.completedAt = data.completedAt
    }

    // Auto-set completedAt when status becomes terminal
    if (data.status === 'completed' || data.status === 'expired' || data.status === 'cancelled') {
      if (!request.completedAt) {
        request.completedAt = new Date()
      }
    }

    this.requests.set(id, request)
    return request
  }

  async updatePending(id: string, data: UpdateRequestData): Promise<HumanRequest | undefined> {
    // Nothing may be awaited between the check and the write
    return this.requests.get(id)?.status === 'pending' ? this.update(id, data) : undefined
  }

  async findByExternalId(externalId: string): Promise<HumanRequest | undefined> {
    const requestId = this.externalIdIndex.get(externalId)
    if (!requestId) {
      return undefined
    }
    return this.requests.get(requestId)
  }

  async listPending(): Promise<HumanRequest[]> {
    const pending: HumanRequest[] = []
    for (const request of this.requests.values()) {
      if (request.status === 'pending') {
        pending.push(request)
      }
    }
    return pending
  }

  async listExpired(): Promise<HumanRequest[]> {
    const now = new Date()
    const expired: HumanRequest[] = []
    for (const request of this.requests.values()) {
      if (request.status === 'pending' && request.expiresAt && request.expiresAt <= now) {
        expired.push(request)
      }
    }
    return expired
  }
}

// =============================================================================
// Processor Types
// =============================================================================

/**
 * Supported transport adapters
 */
export interface TransportAdapters {
  slack?: SlackTransport
  email?: EmailTransport
}

/**
 * Result of submitting a request
 */
export interface SubmitResult {
  success: boolean
  requestId?: string
  externalId?: string
  error?: string
}

/**
 * Data for submitting a new request
 */
export interface SubmitRequestData {
  type: RequestType
  target: string
  /**
   * Who may respond: Slack user IDs such as `U012AB3CD`, or email addresses.
   *
   * Defaults to the target when that is one Slack user or email address. An approval
   * sent to a Slack channel needs this, because seeing a request in a channel does
   * not make a person an approver.
   */
  responders?: string[]
  content: string
  /** Up to 5 answers to a question sent to Slack, each shown as a button */
  choices?: string[]
  transport: Transport
  context?: Record<string, unknown>
  requestedBy?: WorkerRef
  notifyChannel?: string
  /** Milliseconds until a response comes too late. Must be more than 0. */
  timeout?: number
}

/**
 * Webhook payload for processing responses
 */
export interface WebhookPayload {
  type: 'approval_response' | 'question_response' | 'email_reply'
  requestId: string
  approved?: boolean
  answer?: unknown
  respondedBy?: WorkerRef
  notes?: string
  /** The From header of an `email_reply` */
  from?: string
  /**
   * The domain in `from`, set only when your own mail server or provider reports that this
   * message passed DMARC for it. Without it, or with any other domain, the email decides
   * nothing. Never read it from an Authentication-Results header that your own server did
   * not add, because the sender can write one.
   */
  verifiedDomain?: string
  content?: string
}

/**
 * Result of processing a webhook
 */
export interface WebhookResult {
  success: boolean
  requestId?: string
  error?: string
  /** Why the requestor was not told about a decision that was recorded */
  noticeError?: string
}

/**
 * Callback data when a request completes
 */
export interface CompleteCallbackData {
  requestId: string
  request: HumanRequest
  result: RequestResult
  /** Why the requestor was not told, when `notifyRequestor` is set and the notice failed */
  noticeError?: string
}

/**
 * Callback data when a request times out
 */
export interface TimeoutCallbackData {
  requestId: string
  request: HumanRequest
}

/**
 * Result of cancelling a request
 */
export interface CancelResult {
  success: boolean
  error?: string
}

/**
 * Configuration for HumanRequestProcessor
 */
export interface ProcessorConfig {
  /** Request store for persistence */
  store: HumanRequestStore
  /** Transport adapters */
  transports: TransportAdapters
  /** Callback when a request completes */
  onComplete?: (data: CompleteCallbackData) => void | Promise<void>
  /** Callback when a request times out */
  onTimeout?: (data: TimeoutCallbackData) => void | Promise<void>
  /**
   * Whether to tell `notifyChannel` about results, on Slack. When that fails, the decision
   * still counts, and the result of `handleWebhook()` and `onComplete` have a `noticeError`.
   */
  notifyRequestor?: boolean
  /** Interval for checking expired requests (ms). `Infinity` turns the checks off, and 0 checks all the time. */
  checkIntervalMs?: number
  /**
   * How long to wait for a store without `updatePending()` to record a decision (ms, 30
   * seconds by default). After that, `handleWebhook()` and `cancelRequest()` return
   * `success: false`. If the write had started, it may still arrive: this processor then
   * refuses every other decision at once until the store answers, and calls `onComplete` when
   * it does.
   *
   * It also limits the read before `onComplete`, for every store. If that read fails or takes
   * longer, `onComplete` gets the request as it was read before, with the decision added.
   *
   * For a store with `updatePending()`, the check for expired requests logs a call that takes
   * longer, but waits on. For every store, it logs a `listExpired()` that takes longer, ignores
   * its answer and asks again at the next interval.
   *
   * `Infinity` or 0 means no limit. The longest limit is 2^31 - 1, almost 25 days.
   */
  storeTimeoutMs?: number
  /**
   * Hears when the check for expired requests fails, for one request or altogether. The check
   * goes on with the others and tries again at the next interval. It also hears when
   * `onComplete` or `onTimeout` throws. The decision or the expiry still counts then, and the
   * callback does not run again. Without a logger, nothing reports such a failure.
   */
  logger?: Logger
}

// =============================================================================
// Human Request Processor
// =============================================================================

/**
 * Human Request Processor
 *
 * Coordinates between transport adapters and the request store to
 * handle approval workflows, questions, and notifications.
 *
 * @example
 * ```ts
 * const processor = createHumanRequestProcessor({
 *   store: new InMemoryRequestStore(),
 *   transports: {
 *     slack: createSlackTransport({ botToken, signingSecret }),
 *     email: createEmailTransport({ apiKey }),
 *   },
 *   onComplete: (data) => {
 *     console.log(`Request ${data.requestId} completed:`, data.result)
 *   },
 * })
 *
 * // Submit a request
 * const result = await processor.submitRequest({
 *   type: 'approval',
 *   target: '#approvals',
 *   responders: ['U012AB3CD', 'U045EF6GH'],
 *   content: 'Approve deployment?',
 *   transport: 'slack',
 * })
 *
 * // Handle the button click. Only the responders can decide.
 * await processor.handleSlackWebhook({ headers, body })
 * ```
 */
export class HumanRequestProcessor {
  private store: HumanRequestStore
  private transports: TransportAdapters
  private onCompleteCallback: ((data: CompleteCallbackData) => void | Promise<void>) | null
  private onTimeoutCallback: ((data: TimeoutCallbackData) => void | Promise<void>) | null
  private notifyRequestor: boolean
  private checkIntervalMs: number
  private timeoutChecker: ReturnType<typeof setInterval> | null = null
  private destroyed = false
  /** Each settles when another attempt to close the request may start. See `close()`. */
  private closing = new Map<string, Promise<void>>()
  /** Requests with a write that the store has not answered in time */
  private openWrites = new Set<string>()
  /** Requests that the timeout checker is expiring */
  private expiring = new Set<string>()
  private storeTimeoutMs: number
  private logger: Logger

  constructor(config: ProcessorConfig) {
    this.store = config.store
    this.transports = config.transports
    this.onCompleteCallback = config.onComplete ?? null
    this.onTimeoutCallback = config.onTimeout ?? null
    this.notifyRequestor = config.notifyRequestor ?? false
    this.logger = config.logger ?? noopLogger
    this.checkIntervalMs = config.checkIntervalMs ?? 30000
    this.storeTimeoutMs = config.storeTimeoutMs ?? 30000
    checkDelay('checkIntervalMs', this.checkIntervalMs)
    checkDelay('storeTimeoutMs', this.storeTimeoutMs)
    if (this.storeTimeoutMs === 0) this.storeTimeoutMs = Infinity

    // Start timeout checker if onTimeout callback is provided
    if (this.onTimeoutCallback) {
      this.startTimeoutChecker()
    }
  }

  /**
   * Submit a new human request via the specified transport
   */
  async submitRequest(data: SubmitRequestData): Promise<SubmitResult> {
    // Validate transport is configured
    const transport = this.getTransport(data.transport)
    if (!transport) {
      return {
        success: false,
        error: `Transport '${data.transport}' not configured`,
      }
    }

    const problem = respondersProblem(data) ?? choicesProblem(data)
    if (problem) return { success: false, error: problem }

    // Calculate expiration time if timeout specified
    let expiresAt: Date | undefined
    try {
      checkDelay('timeout', data.timeout)
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
    // The time left until a deadline is 0 when it has passed, so 0 must not mean no limit here
    if (data.timeout === 0) {
      return {
        success: false,
        error:
          'A request with timeout 0 expires at once. For no limit, use Infinity or no timeout.',
      }
    }
    // JSON turns Infinity into null
    if (data.timeout != null && data.timeout !== Infinity) {
      expiresAt = dateAfter(new Date(), data.timeout)
    }

    // Create request in store
    const createData: CreateRequestData = {
      type: data.type,
      target: data.target,
      content: data.content,
      transport: data.transport,
    }
    const responders = data.transport === 'slack' ? respondersOf(data) : data.responders
    if (responders !== undefined) {
      createData.responders = responders
    }
    if (data.choices !== undefined) {
      createData.choices = data.choices
    }
    if (data.requestedBy !== undefined) {
      createData.requestedBy = data.requestedBy
    }
    if (data.context !== undefined) {
      createData.context = data.context
    }
    if (data.notifyChannel !== undefined) {
      createData.notifyChannel = data.notifyChannel
    }
    if (expiresAt !== undefined) {
      createData.expiresAt = expiresAt
    }

    const request = await this.store.create(createData)
    if (expiresAt && Date.now() >= expiresAt.getTime()) {
      await this.close(request.id, { status: 'expired', completedAt: new Date() })
      const error = `Request '${request.id}' expired before it was sent`
      return { success: false, requestId: request.id, error }
    }

    // Send via transport
    let deliveryResult: DeliveryResult

    try {
      deliveryResult = await this.sendViaTransport(
        data.transport,
        transport,
        request,
        // Not from the request, because a store may not keep them
        data.choices
      )
    } catch (error) {
      // Update request status to failed
      await this.close(request.id, { status: 'failed' })
      return {
        success: false,
        requestId: request.id,
        error: error instanceof Error ? error.message : String(error),
      }
    }

    if (!deliveryResult.success) {
      // Update request status to failed
      await this.close(request.id, { status: 'failed' })
      const errorResult: SubmitResult = {
        success: false,
        requestId: request.id,
      }
      if (deliveryResult.error) {
        errorResult.error = deliveryResult.error
      }
      return errorResult
    }

    // Update request with external ID
    if (deliveryResult.messageId) {
      await this.store.update(request.id, {
        externalId: deliveryResult.messageId,
      })
    }

    const successResult: SubmitResult = {
      success: true,
      requestId: request.id,
    }
    if (deliveryResult.messageId) {
      successResult.externalId = deliveryResult.messageId
    }
    return successResult
  }

  /**
   * Handle a webhook callback from a transport
   *
   * An approval completes only on a clear decision. Otherwise the request stays
   * pending and the result says why, so that the approver can be asked again.
   *
   * The response must come from a person who was asked: one of the `responders`, or
   * else the one Slack user or email address in `target`. Other responses leave the
   * request pending. A question sent to a Slack channel without `responders` may be
   * answered by anyone.
   *
   * A response at or after `expiresAt` decides nothing. It expires the request, if
   * the timeout checker has not done so yet.
   *
   * An `email_reply` counts only with `verifiedDomain`, because a From header can be forged.
   *
   * This method trusts `respondedBy` and `verifiedDomain`. For Slack, call
   * `handleSlackWebhook()`, which verifies the click. An `approval_response` to an email
   * request without `responders` is not checked, so check who may decide before you pass one.
   */
  async handleWebhook(transport: Transport, payload: WebhookPayload): Promise<WebhookResult> {
    const { requestId } = payload

    // Find the request
    const request = await this.store.get(requestId)
    if (!request) {
      return {
        success: false,
        requestId,
        error: `Request '${requestId}' not found`,
      }
    }

    // Check if already completed
    if (request.status !== 'pending') {
      return {
        success: false,
        requestId,
        error: `Request '${requestId}' already completed with status '${request.status}'`,
      }
    }

    if (hasExpired(request)) {
      await this.expire(request)
      return {
        success: false,
        requestId,
        error: `Request '${requestId}' expired at ${
          new Date(request.expiresAt!).toJSON() ?? 'an unknown time'
        }`,
      }
    }

    // Build result based on payload type
    let result: RequestResult

    if (payload.type === 'email_reply') {
      const refuse = (error: string): WebhookResult => ({ success: false, requestId, error })
      const from = emailAddress(payload.from)
      const asked = respondersOf(request) ?? []
      if (request.transport !== 'email' || !from || !includesAddress(asked, from)) {
        return refuse(`Reply to request '${requestId}' is not from the person who was asked`)
      }
      if (!isVerifiedSender(payload)) {
        return refuse(
          `Reply to request '${requestId}' decides nothing, because ${UNVERIFIED_SENDER}`
        )
      }
      result = { via: transport, respondedAt: new Date(), respondedBy: { id: payload.from! } }

      if (request.type === 'approval') {
        const data = {
          requestId,
          request: request.content,
          ...(request.context !== undefined && { context: request.context }),
        }
        const sent =
          this.transports.email?.renderApprovalRequest(data) ??
          generateApprovalEmail(request.content, data)
        const reply = parseApprovalReply(
          {
            from: payload.from!,
            verifiedDomain: payload.verifiedDomain!,
            to: '',
            subject: '',
            text: payload.content ?? '',
          },
          // The sender is configured, and the target is who the application chose to ask
          { sent: { ...sent, to: request.target } }
        )
        if (reply.requestId !== undefined && reply.requestId !== requestId) {
          return refuse(`Reply names request '${reply.requestId}', not '${requestId}'`)
        }
        if (reply.approved === undefined) {
          return refuse(`Reply to request '${requestId}' has no clear decision. Ask again.`)
        }
        result.approved = reply.approved
        if (reply.notes !== undefined) result.notes = reply.notes
      } else {
        result.answer = payload.content ?? ''
      }
    } else if (!mayRespond(request, payload.respondedBy?.id)) {
      return {
        success: false,
        requestId,
        error: `Response to request '${requestId}' is not from a person who was asked`,
      }
    } else if (request.type === 'approval' && typeof payload.approved !== 'boolean') {
      return {
        success: false,
        requestId,
        error: `Response to request '${requestId}' has no clear decision. Ask again.`,
      }
    } else {
      result = {
        respondedAt: new Date(),
        via: transport,
      }
      if (payload.approved !== undefined) {
        result.approved = payload.approved
      }
      if (payload.answer !== undefined) {
        result.answer = payload.answer
      }
      if (payload.respondedBy !== undefined) {
        result.respondedBy = payload.respondedBy
      }
      if (payload.notes !== undefined) {
        result.notes = payload.notes
      }
    }

    let noticeError: string | undefined
    const completion: Completion = { status: 'completed', result, completedAt: new Date() }
    const refusal = await this.close(requestId, completion, async () => {
      noticeError = await this.announce(request, completion)
    })
    if (refusal) return { success: false, requestId, error: refusal.error }
    return { success: true, requestId, ...(noticeError !== undefined && { noticeError }) }
  }

  /**
   * Handle a click on a button that this processor sent to Slack
   *
   * Verifies Slack's signature, then records the decision or answer if the person who
   * clicked was asked. Pass the body exactly as received.
   */
  async handleSlackWebhook(request: SlackWebhookRequest): Promise<WebhookResult> {
    const slack = this.transports.slack
    if (!slack) return { success: false, error: "Transport 'slack' not configured" }

    const click = await slack.handleWebhook(request)
    if (!click.success || !click.userId) {
      return { success: false, error: click.error ?? 'The Slack payload names no user' }
    }
    const value = (click.value ?? {}) as { requestId?: unknown; action?: unknown; choice?: unknown }
    const { requestId, action, choice } = value
    const respondedBy: WorkerRef = { id: click.userId }

    if (typeof requestId === 'string' && (action === 'approve' || action === 'reject')) {
      const approved = action === 'approve'
      return this.handleWebhook('slack', {
        type: 'approval_response',
        requestId,
        approved,
        respondedBy,
      })
    }
    if (typeof requestId === 'string' && choice !== undefined) {
      return this.handleWebhook('slack', {
        type: 'question_response',
        requestId,
        answer: choice,
        respondedBy,
      })
    }
    return { success: false, error: 'The Slack button does not belong to a request' }
  }

  /**
   * Get a request by ID
   */
  async getRequest(requestId: string): Promise<HumanRequest | undefined> {
    return this.store.get(requestId)
  }

  /**
   * Cancel a pending request
   */
  async cancelRequest(requestId: string): Promise<CancelResult> {
    const request = await this.store.get(requestId)
    if (!request) {
      return {
        success: false,
        error: `Request '${requestId}' not found`,
      }
    }

    if (request.status !== 'pending') {
      return {
        success: false,
        error: `Request '${requestId}' already completed with status '${request.status}'`,
      }
    }

    const refusal = await this.close(requestId, { status: 'cancelled', completedAt: new Date() })
    return refusal ? { success: false, error: refusal.error } : { success: true }
  }

  /**
   * Stop the processor and clean up resources
   */
  destroy(): void {
    this.destroyed = true
    if (this.timeoutChecker !== null) {
      clearInterval(this.timeoutChecker)
      this.timeoutChecker = null
    }
  }

  // ===========================================================================
  // Private Methods
  // ===========================================================================

  /**
   * Close a request, unless something else closed it first
   *
   * @param onClosed - Runs after this call closed it, also when that is after the time limit
   * @returns Why this call did not close it, or undefined if it did
   */
  private async close(
    id: string,
    data: UpdateRequestData,
    onClosed?: () => Promise<void>
  ): Promise<NotClosed | undefined> {
    const alreadyClosed = (request?: HumanRequest): NotClosed => ({
      error: `Request '${id}' already completed with status '${request?.status}'`,
      isDecided: true,
    })

    if (this.store.updatePending) {
      // A store from the host may return null, as databases do
      const updated = await this.store.updatePending(id, data)
      if (updated == null) return alreadyClosed(await this.store.get(id))
      await onClosed?.()
      return undefined
    }

    const stillOpen = (): NotClosed => ({
      error: `This was not recorded, because an earlier change to request '${id}' is still open: the store has not answered. Do not try again before the store answers, and check the status of the request then.`,
    })
    if (this.openWrites.has(id)) return stillOpen()

    let timer: ReturnType<typeof setTimeout> | undefined
    let hasTimedOut = false
    let isWriting = false
    const timeout = new Promise<undefined>((resolve) => {
      timer = startTimer(() => {
        hasTimedOut = true
        if (isWriting) this.openWrites.add(id)
        resolve(undefined)
      }, this.storeTimeoutMs)
    })
    const notRecorded: NotClosed = {
      error: `The store did not answer in time, so this was not recorded for request '${id}'. Try again.`,
    }

    // One at a time, so that each sees what the previous one wrote
    const previous = this.closing.get(id)
    const attempt = (async (): Promise<NotClosed | undefined> => {
      await previous
      if (this.openWrites.has(id)) return stillOpen()
      if (hasTimedOut) return notRecorded
      const request = await Promise.race([this.store.get(id), timeout])
      // Nothing may be written after the caller was told that nothing was
      if (hasTimedOut) return notRecorded
      if (request?.status !== 'pending') return alreadyClosed(request)
      isWriting = true
      try {
        await this.store.update(id, data)
      } finally {
        this.openWrites.delete(id)
      }
      return undefined
    })()
    const turn = Promise.race([attempt, timeout]).then(
      () => {},
      () => {}
    )
    this.closing.set(id, turn)
    void turn.then(() => {
      if (this.closing.get(id) === turn) this.closing.delete(id)
    })

    let done: { refusal: NotClosed | undefined } | undefined
    try {
      done = await Promise.race([attempt.then((refusal) => ({ refusal })), timeout])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
    if (done) {
      if (!done.refusal) await onClosed?.()
      return done.refusal
    }
    if (!isWriting) return notRecorded
    attempt.then((refusal) => (refusal ? undefined : onClosed?.())).catch(() => {})
    return {
      error: `The store did not answer in time. The change to request '${id}' may still be recorded, so check its status.`,
    }
  }

  private getTransport(transport: Transport): SlackTransport | EmailTransport | undefined {
    switch (transport) {
      case 'slack':
        return this.transports.slack
      case 'email':
        return this.transports.email
      default:
        return undefined
    }
  }

  private async sendViaTransport(
    transportName: Transport,
    transport: SlackTransport | EmailTransport,
    request: HumanRequest,
    choices?: string[]
  ): Promise<DeliveryResult> {
    if (transportName === 'slack') {
      const slackTransport = transport as SlackTransport
      if (request.type === 'approval') {
        const options: {
          requestId: string
          context?: Record<string, unknown>
        } = { requestId: request.id }
        if (request.context !== undefined) {
          options.context = request.context
        }
        return slackTransport.sendApprovalRequest(request.target, request.content, options)
      } else if (request.type === 'question') {
        return slackTransport.sendQuestion(request.target, request.content, {
          requestId: request.id,
          ...(choices !== undefined && { choices }),
        })
      } else {
        return slackTransport.sendNotification(request.target, request.content)
      }
    }

    if (transportName === 'email') {
      const emailTransport = transport as EmailTransport
      if (request.type === 'approval') {
        const options: {
          to: string
          request: string
          requestId: string
          context?: Record<string, unknown>
        } = {
          to: request.target,
          request: request.content,
          requestId: request.id,
        }
        if (request.context !== undefined) {
          options.context = request.context
        }
        return emailTransport.sendApprovalRequest(options)
      } else {
        return emailTransport.sendNotification({
          to: request.target,
          message: request.content,
        })
      }
    }

    return {
      success: false,
      transport: transportName,
      error: `Unsupported transport: ${transportName}`,
    }
  }

  /**
   * Tell the requestor and the host about a result
   *
   * @returns Why the requestor could not be told, if so
   */
  private async announce(
    request: HumanRequest,
    completion: Completion
  ): Promise<string | undefined> {
    const { result } = completion
    const noticeError = await this.notifyRequestorOfResult(request, result)
    if (this.onCompleteCallback) {
      const recorded = await this.readRecorded(request.id)
      try {
        await this.onCompleteCallback({
          requestId: request.id,
          request: recorded ?? { ...request, ...completion },
          result,
          ...(noticeError !== undefined && { noticeError }),
        })
      } catch (error) {
        this.report('The onComplete callback failed', error, { requestId: request.id })
      }
    }
    return noticeError
  }

  /**
   * Read a request whose decision is recorded, so that a store that fails or hangs cannot
   * hide the decision
   *
   * @returns undefined if the store did not return the request in time
   */
  private async readRecorded(id: string): Promise<HumanRequest | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<undefined>((resolve) => {
      timer = startTimer(() => resolve(undefined), this.storeTimeoutMs)
    })
    try {
      return (await Promise.race([this.store.get(id), timeout])) ?? undefined
    } catch {
      return undefined
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }

  /** @returns Why the requestor could not be told, if so */
  private async notifyRequestorOfResult(
    request: HumanRequest,
    result: RequestResult
  ): Promise<string | undefined> {
    if (!this.notifyRequestor || !request.notifyChannel) return undefined
    const { slack } = this.transports
    if (!slack) return "Transport 'slack' not configured"
    try {
      const message = resultMessage(request, result)
      const { success, error } = await slack.sendNotification(request.notifyChannel, message)
      return success ? undefined : error ?? 'The notice was not delivered'
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
  }

  /**
   * @param onRecorded - Runs when the store has recorded it, before `onTimeout`
   * @returns Why this call did not expire the request, or undefined if it did
   */
  private async expire(
    request: HumanRequest,
    onRecorded?: () => void
  ): Promise<NotClosed | undefined> {
    return this.close(request.id, { status: 'expired', completedAt: new Date() }, async () => {
      onRecorded?.()
      try {
        await this.onTimeoutCallback?.({ requestId: request.id, request })
      } catch (error) {
        this.report('The onTimeout callback failed', error, { requestId: request.id })
      }
    })
  }

  /** Log an error that no caller can receive. A logger that fails, also later, changes nothing. */
  private report(message: string, error: unknown, meta?: object): void {
    try {
      const cause = error instanceof Error ? error : new Error(String(error))
      const logged: unknown = this.logger.error(message, cause, ...(meta ? [meta] : []))
      // An async logger. Without this, its failure ends a Node process.
      Promise.resolve(logged).catch(() => {})
    } catch {
      // There is nowhere else to report it
    }
  }

  /**
   * Log it when a store with updatePending() takes too long to expire a request. The checker
   * waits on and tries again, so it is logged for the first attempt only. Without
   * updatePending(), `close()` has a limit of its own.
   *
   * @returns Stops watching
   */
  private watchStore(requestId: string): () => void {
    if (!this.store.updatePending || this.expiring.has(requestId)) return () => {}
    const timer = startTimer(() => {
      // A later attempt may have worked
      if (this.destroyed || !this.expiring.has(requestId)) return
      const error = new Error(`The store has not answered for ${this.storeTimeoutMs} ms`)
      this.report('Could not expire a request yet', error, { requestId })
    }, this.storeTimeoutMs)
    return () => {
      if (timer !== undefined) clearTimeout(timer)
    }
  }

  private startTimeoutChecker(): void {
    const checker = startInterval(async () => {
      if (this.destroyed) {
        return
      }

      let overdue: HumanRequest[]
      try {
        const limit = this.storeTimeoutMs
        const message = `The store has not answered for ${limit} ms`
        overdue = await withinTime(this.store.listExpired(), limit, message)
      } catch (error) {
        if (!this.destroyed) this.report('Could not look for expired requests', error)
        return
      }

      // First those that no earlier run still waits for, so that one that hangs holds up no other
      const isWaiting = ({ id }: HumanRequest) => this.expiring.has(id)
      const inOrder = [...overdue.filter((r) => !isWaiting(r)), ...overdue.filter(isWaiting)]
      for (const request of inOrder) {
        const { id: requestId } = request
        // Another attempt would only wait for the one that is under way
        if (this.closing.has(requestId) || this.openWrites.has(requestId)) continue
        const stopWatching = this.watchStore(requestId)
        this.expiring.add(requestId)
        try {
          const refusal = await this.expire(request, stopWatching)
          if (refusal && !refusal.isDecided) throw new Error(refusal.error)
        } catch (error) {
          this.report('Could not expire a request', error, { requestId })
        } finally {
          stopWatching()
          this.expiring.delete(requestId)
        }
      }
    }, this.checkIntervalMs)
    this.timeoutChecker = checker ?? null
  }
}

/** Why a request was not closed. If `isDecided`, something else had closed it. */
interface NotClosed {
  error: string
  isDecided?: true
}

/** What the store records about a decision */
type Completion = Required<Pick<HumanRequest, 'result' | 'completedAt'>> & { status: 'completed' }

/** Leaves most of a notice to the answer or notes */
const MAX_REQUEST_LENGTH = 1000

/** What the person who made a request is told about its result */
function resultMessage(request: HumanRequest, { approved, answer, notes }: RequestResult) {
  // It may have notified a channel when it was sent, but not again
  const content = limitSlackText(withoutBroadcasts(request.content), MAX_REQUEST_LENGTH)
  const complete = (message: string, text: string) =>
    message + limitSlackText(escapeSlackText(text), MAX_SLACK_TEXT - message.length)

  if (request.type === 'approval') {
    const message = `Your request "${content}" was ${approved ? 'approved' : 'rejected'}`
    return notes ? complete(`${message}: `, notes) : message
  }
  const kind = request.type === 'question' ? 'question' : 'request'
  const message = `Your ${kind} "${content}" was answered`
  if (!['string', 'number', 'boolean'].includes(typeof answer) || answer === '') return message
  return complete(`${message}: `, String(answer))
}

/** Whether the deadline has passed. A deadline that cannot be read counts as passed. */
function hasExpired({ expiresAt }: HumanRequest): boolean {
  // A store may return the date as it was serialized
  return expiresAt != null && !(Date.now() < new Date(expiresAt).getTime())
}

type Addressed = Pick<HumanRequest, 'type' | 'target' | 'transport' | 'responders'>

// Names such as @ann can be changed by their owner, so only IDs identify a person.
const SLACK_USER_ID = /^[UW][A-Z0-9_]+$/

/** The people who were asked, or undefined when the request does not say */
function respondersOf(request: Addressed): string[] | undefined {
  if (request.responders) return request.responders
  const { transport, target } = request
  const one = transport === 'email' || (transport === 'slack' && SLACK_USER_ID.test(target))
  return one ? [target] : undefined
}

/** Why nobody could respond to a request, if so */
function respondersProblem(request: Addressed): string | undefined {
  const { type, transport, target, responders } = request
  if (transport === 'email' && type !== 'notification' && !responders && !isOneAddress(target)) {
    return `Nobody could answer the request to '${target}', which is not one email address. Set \`responders\` to the people who may.`
  }
  const needed = responders !== undefined || (transport === 'slack' && type === 'approval')
  if (needed && !respondersOf(request)?.length) {
    return `Nobody could answer the request to '${target}'. Set \`responders\` to the people who may.`
  }
  for (const responder of responders ?? []) {
    const valid =
      transport === 'slack' ? SLACK_USER_ID.test(responder) : emailAddress(responder) !== undefined
    if (!valid) {
      const kind = transport === 'slack' ? 'a Slack user ID such as U012AB3CD' : 'an email address'
      return `Responder "${responder}" is not ${kind}`
    }
  }
  return undefined
}

/** Why a request could not show its choices, if so */
function choicesProblem({ type, transport, choices }: SubmitRequestData): string | undefined {
  if (!choices?.length) return undefined
  if (type !== 'question' || transport !== 'slack') {
    return 'Only a question sent to Slack can have `choices`. Write them in `content` instead.'
  }
  // Slack would show the first ones only
  return choices.length > MAX_CHOICES
    ? `A question can have at most ${MAX_CHOICES} choices, not ${choices.length}`
    : undefined
}

/** Whether a response that is not an email reply comes from a person who was asked */
function mayRespond(request: Addressed, id: string | undefined): boolean {
  if (request.transport === 'email') {
    const from = emailAddress(id)
    return !request.responders || (!!from && includesAddress(request.responders, from))
  }
  const asked = respondersOf(request)
  if (!asked) return request.type !== 'approval'
  return id !== undefined && asked.includes(id)
}

function includesAddress(addresses: string[], address: string): boolean {
  return addresses.some((candidate) => emailAddress(candidate) === address)
}

// =============================================================================
// Factory Functions
// =============================================================================

/**
 * Create a HumanRequestProcessor instance
 *
 * @example
 * ```ts
 * const processor = createHumanRequestProcessor({
 *   store: new InMemoryRequestStore(),
 *   transports: {
 *     slack: createSlackTransport({ botToken, signingSecret }),
 *   },
 *   onComplete: (data) => console.log('Completed:', data),
 *   onTimeout: (data) => console.log('Timed out:', data),
 * })
 * ```
 */
export function createHumanRequestProcessor(config: ProcessorConfig): HumanRequestProcessor {
  return new HumanRequestProcessor(config)
}
