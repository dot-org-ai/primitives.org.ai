/**
 * Approval request functionality for digital workers
 *
 * IMPORTANT: Worker Routing vs LLM Content Generation
 * ---------------------------------------------------
 * This module provides real approval workflows, NOT LLM-generated approval content.
 *
 * - `digital-workers.approve()` - Routes approval requests to Workers (Humans
 *   or AI Agents) via communication channels and waits for actual approval.
 *
 * - `ai-functions.approve()` - Generates approval request content via LLM
 *   for use in human interaction UIs.
 *
 * Use digital-workers when you need:
 * - Real approval workflows with actual approvers
 * - Routing to specific people via Slack, email, SMS
 * - Approval audit trails (who, when, via what channel)
 * - Multi-approver workflows (any/all must approve)
 *
 * Use ai-functions when you need:
 * - LLM-generated approval request content
 * - Generating UI/UX for approval flows
 * - Approval request templates
 *
 * @module
 */

import { askOverChannels, lateRequestId, TookTooLong } from './channels.js'
import { generateRequestId } from './utils/id.js'
import type {
  Worker,
  WorkerRef,
  PendingRequest,
  ActionTarget,
  ApproveTarget,
  RoleTarget,
  ContactChannel,
  ApprovalResult,
  ApprovalOptions,
  Contacts,
} from './types.js'
import { checkDelay, startTimer, withinTime } from './delay.js'
import {
  channelToTransport,
  resolveAddress,
  sendViaTransport,
  transportsOf,
  type DeliveryOptions,
  type Transports,
} from './transports.js'

/**
 * Route an approval request to a Worker (Human or AI Agent) and wait for response.
 *
 * **Key Difference from ai-functions.approve():**
 * Unlike `ai-functions.approve()` which generates approval request content
 * using the LLM, this function routes the request to an actual approver via
 * real communication channels (Slack, email, SMS) and waits for their response.
 *
 * This is a **workflow approval primitive**, not a content generation primitive.
 *
 * @param request - What is being requested for approval
 * @param target - The worker or team to request approval from (routes to their channels)
 * @param options - Approval options including channel, timeout, and context
 * @returns Promise resolving to approval result with metadata (who approved, when, notes)
 *
 * @example
 * ```ts
 * // Request approval from a human via Slack
 * const result = await approve('Expense: $500 for AWS', manager, {
 *   via: 'slack',
 *   context: { amount: 500, category: 'Infrastructure' },
 * })
 *
 * if (result.approved) {
 *   console.log(`Approved by ${result.approvedBy?.name} at ${result.approvedAt}`)
 * }
 *
 * // Request approval from a team (routes to lead or available member)
 * const result = await approve('Deploy v2.1.0 to production', opsTeam, {
 *   via: 'slack',
 * })
 * ```
 *
 * @see {@link ai-functions#approve} for LLM-generated approval request content
 * @see {@link approve.all} for multi-approver workflows (all must approve)
 * @see {@link approve.any} for multi-approver workflows (any can approve)
 */
export async function approve(
  request: string,
  target: ApproveTarget,
  options: ApprovalOptions & DeliveryOptions = {}
): Promise<ApprovalResult> {
  checkDelay('timeout', options.timeout)
  return requestApproval(request, target, options)
}

/** `approve()`, with an optional time after which nobody is asked and no answer counts */
async function requestApproval(
  request: string,
  target: ApproveTarget,
  options: ApprovalOptions & DeliveryOptions,
  deadline?: Date
): Promise<ApprovalResult> {
  const { via, context, escalate = false } = options
  const transports = transportsOf(options)
  /** Read just before the request goes out, because what comes before takes time too */
  const timeLeft = () => (deadline ? millisecondsUntil(deadline) : options.timeout)

  // Resolve a Role slot to its current filler before dispatching. Per
  // CONTEXT.md a Role resolves to its Person/Agent filler at invocation time.
  const resolved = await resolveRoleTarget(target)

  // If the resolved target is a Worker filling the Worker port (Person or
  // Agent adapter), and that filler implements the `approve` verb, route
  // through it. The dispatcher decides HOW the decision is produced (full
  // Human lifecycle for a Person, policy-gated LLM auto-decide for an Agent)
  // while digital-workers owns target resolution + result shaping.
  const dispatcher = getDispatcher(resolved)
  if (dispatcher?.approve) {
    const approver = workerToRef(resolved as Worker)
    const timeout = timeLeft()
    const out = await dispatcher.approve({
      request,
      ...(via !== undefined && { via }),
      ...(context !== undefined && { context }),
      ...(timeout !== undefined && { timeout }),
      escalate,
    })

    return {
      approved: out.approved,
      ...(out.byDefault ? { byDefault: true } : { approvedBy: out.approvedBy ?? approver }),
      approvedAt: new Date(),
      ...(out.notes !== undefined && { notes: out.notes }),
    }
  }

  // Otherwise fall back to channel routing (the original behaviour).
  // Resolve target to get contacts and approver info
  const { contacts, approver } = resolveTarget(resolved)

  // The same ID on every channel, because one that failed may still have delivered it
  const requestId = generateRequestId('apr')
  const response = await askOverChannels('to get an approval', via, contacts, (channel) =>
    withinTime(
      sendApprovalRequest(channel, request, contacts, transports, {
        timeLeft,
        ...(context !== undefined && { context }),
        approver,
        escalate,
        requestId,
      }),
      options.timeout,
      new TookTooLong(channel, options.timeout, requestId)
    )
  )

  return {
    approved: response.approved,
    approvedBy: approver,
    approvedAt: new Date(),
    ...(response.notes !== undefined && { notes: response.notes }),
    via: response.channel,
    pending: response.pending,
  }
}

/**
 * Request approval with structured decision context
 *
 * @example
 * ```ts
 * const result = await approve.withContext(
 *   'Migrate to new database',
 *   cto,
 *   {
 *     pros: ['Better performance', 'Lower cost'],
 *     cons: ['Migration effort', 'Downtime required'],
 *     risks: ['Data loss', 'Service disruption'],
 *     mitigations: ['Backup strategy', 'Staged rollout'],
 *   },
 *   { via: 'email' }
 * )
 * ```
 */
approve.withContext = async (
  request: string,
  target: ApproveTarget,
  decision: {
    pros?: string[]
    cons?: string[]
    risks?: string[]
    mitigations?: string[]
    alternatives?: string[]
  },
  options: ApprovalOptions & DeliveryOptions = {}
): Promise<ApprovalResult> => {
  return approve(request, target, {
    ...options,
    context: {
      ...options.context,
      decision,
    },
  })
}

/**
 * Request batch approval for multiple items
 *
 * @example
 * ```ts
 * const results = await approve.batch([
 *   'Expense: $500 for AWS',
 *   'Expense: $200 for office supplies',
 *   'Expense: $1000 for conference ticket',
 * ], finance, { via: 'email' })
 *
 * const approved = results.filter(r => r.approved)
 * ```
 */
approve.batch = async (
  requests: string[],
  target: ApproveTarget,
  options: ApprovalOptions & DeliveryOptions = {}
): Promise<ApprovalResult[]> => {
  return Promise.all(requests.map((request) => approve(request, target, options)))
}

/**
 * Request approval with a deadline
 *
 * An approval at or after the deadline does not count, and this waits no longer than that.
 * Nobody is asked when the deadline passes before the request goes out.
 *
 * On a channel, such as Slack, this returns when the request is sent, as `approve()` does. Who
 * handles the answer must then compare it with the deadline, which is in the context.
 *
 * The answer must be here before the deadline, not only in the store. If a worker, such as one
 * from `personAsWorker()`, records an approval in time but its store returns after the deadline,
 * this throws while the store says approved. Before you ask again, look in the store.
 *
 * @throws {Error} With the name `TimeoutError`, when the deadline has passed. If the worker or
 *   the channel failed after the deadline, `cause` is that error. An earlier one is thrown as is.
 * @throws {RangeError} When the deadline is not a valid date
 *
 * @example
 * ```ts
 * const result = await approve.withDeadline(
 *   'Release v2.0',
 *   manager,
 *   new Date('2024-01-15T17:00:00Z'),
 *   { via: 'slack' }
 * )
 * ```
 */
approve.withDeadline = async (
  request: string,
  target: ApproveTarget,
  deadline: Date,
  options: ApprovalOptions & DeliveryOptions = {}
): Promise<ApprovalResult> => {
  if (Number.isNaN(deadline.getTime())) throw new RangeError('The deadline must be a valid date')
  millisecondsUntil(deadline)
  const context = { ...options.context, deadline: deadline.toISOString() }
  return beforeDeadline(
    requestApproval(request, target, { ...options, context }, deadline),
    deadline
  )
}

/** An approval that came too late. Its name is public, but the class is not. */
class DeadlineError extends Error {
  override name = 'TimeoutError'
  constructor(deadline: Date, options?: ErrorOptions) {
    super(`The approval timed out at its deadline, ${deadline.toISOString()}`, options)
  }
}

/** The time until a deadline, which is more than 0. Throws when the deadline has passed. */
function millisecondsUntil(deadline: Date): number {
  const left = deadline.getTime() - Date.now()
  if (left > 0) return left
  throw new DeadlineError(deadline)
}

/** Wait for a result until a deadline. What comes later is ignored, also when it is an error. */
async function beforeDeadline<T>(pending: Promise<T>, deadline: Date): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const passed = new Promise<never>((_, reject) => {
    // Again if the deadline is further away than a timer can be, or the timer ran early
    const wait = () => {
      const left = deadline.getTime() - Date.now()
      if (left > 0) timer = startTimer(wait, left)
      else reject(new DeadlineError(deadline))
    }
    wait()
  })
  try {
    const result = await Promise.race([pending, passed])
    millisecondsUntil(deadline)
    return result
  } catch (error) {
    if (error instanceof DeadlineError || Date.now() < deadline.getTime()) throw error
    throw new DeadlineError(deadline, { cause: error })
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/**
 * Request approval from multiple approvers (any one can approve)
 *
 * Returns the first approval that is not by default. A refusal, a default, a pending answer or
 * an error does not stop another approver from approving, so without such an approval this
 * waits for every approver. Then the result is:
 *
 * - the first request that was sent, with `pending`, while somebody can still approve
 * - otherwise the first refusal that is not by default
 * - otherwise a default, with `byDefault`: an approval before a refusal
 * - otherwise `pending` with `sent: false`: nobody will see the request
 *
 * `notes` of a refusal or a default name who could not be reached.
 *
 * `approvals` has what each approver answered so far, in the order of `targets`, without those
 * whose request failed. Several people can have a request, each with its own `requestId`.
 * A request that took too long may still arrive, so it is there too, with `sent: false` and its
 * `requestId`.
 *
 * @throws If every request fails, with the error of the first. If some may still arrive, it is
 *   the first of those errors, with `requestId`, and all of them are in its `approvals`.
 *
 * @example
 * ```ts
 * const result = await approve.any(
 *   'Urgent: Production fix',
 *   [alice, bob, charlie],
 *   { via: 'slack' }
 * )
 * ```
 */
approve.any = async (
  request: string,
  targets: ApproveTarget[],
  options: ApprovalOptions & DeliveryOptions = {}
): Promise<ApprovalResult & { approvals: ApprovalResult[] }> => {
  if (targets.length === 0) throw new Error('approve.any() needs at least one approver')

  const answers: ApprovalResult[] = []
  const byTarget: Array<ApprovalResult | undefined> = targets.map(() => undefined)
  const approvals = () => byTarget.filter((result) => result !== undefined)
  const missed: string[] = []
  const requests = targets.map(async (target, i) => {
    try {
      const result = await approve(request, target, options)
      byTarget[i] = result
      if (result.approved && !result.byDefault) return result
      answers.push(result)
      if (result.pending?.sent === false) missed.push(notReached(target, result.pending.reason))
    } catch (error) {
      const failed = notAsked(target, error)
      if (failed.pending?.requestId) byTarget[i] = failed
      missed.push(notReached(target, failed.pending?.reason))
      throw error
    }
    throw new Error('Not approved')
  })
  try {
    const approval = await Promise.any(requests)
    return { ...approval, approvals: approvals() }
  } catch (error) {
    const decided = answers.filter((answer) => !answer.pending)
    const verdict =
      decided.find((answer) => !answer.byDefault) ??
      decided.find((answer) => answer.approved) ??
      decided[0]
    const answer = answers.find((answer) => answer.pending?.sent) ?? verdict ?? answers[0]
    if (!answer) throw firstError((error as AggregateError).errors, approvals())
    if (answer !== verdict || missed.length === 0) {
      return { ...answer, approvals: approvals() }
    }
    const notes = [answer.notes, `not reached: ${missed.join(', ')}`].filter(Boolean).join('; ')
    return { ...answer, notes, approvals: approvals() }
  }
}

/**
 * Request approval from multiple approvers (all must approve)
 *
 * If nobody refused but somebody has not answered yet, the result has `pending`, with the
 * first request that was sent. All of them are in `approvals`. `notes` name who could not be
 * reached, and without them the approval can never be complete. If a request took too long, it
 * may still arrive: it has `sent: false` and its `requestId` in `approvals`.
 *
 * @throws If every request fails, with the error of the first. If some may still arrive, it is
 *   the first of those errors, with `requestId`, and all of them are in its `approvals`.
 *
 * @example
 * ```ts
 * const result = await approve.all(
 *   'Major infrastructure change',
 *   [cto, vpe, securityLead],
 *   { via: 'email' }
 * )
 * ```
 */
approve.all = async (
  request: string,
  targets: ApproveTarget[],
  options: ApprovalOptions & DeliveryOptions = {}
): Promise<ApprovalResult & { approvals: ApprovalResult[] }> => {
  if (targets.length === 0) throw new Error('approve.all() needs at least one approver')

  const settled = await Promise.allSettled(
    targets.map((target) => approve(request, target, options))
  )
  // The others may have the request already, so one that failed must not hide theirs
  const results = settled.map((s, i) =>
    s.status === 'fulfilled' ? s.value : notAsked(targets[i]!, s.reason)
  )
  const errors = settled.flatMap((s) => (s.status === 'rejected' ? [s.reason as unknown] : []))
  if (errors.length === targets.length) {
    throw firstError(
      errors,
      results.filter(({ pending }) => pending?.requestId)
    )
  }

  const rejections = results.filter((r) => !r.approved && !r.pending && !r.byDefault).length
  const defaults = results.filter((r) => r.byDefault).length
  const waiting = results.filter((r) => r.pending?.sent)
  const missed = targets.flatMap((target, i) => {
    const pending = results[i]?.pending
    return pending?.sent === false ? [notReached(target, pending.reason)] : []
  })
  const counts = [
    ...(rejections ? [`${rejections} rejection(s)`] : []),
    ...(waiting.length ? [`${waiting.length} pending`] : []),
    ...(defaults ? [`${defaults} by default`] : []),
    ...(missed.length ? [`not reached: ${missed.join(', ')}`] : []),
  ]
  // One refusal decides, whoever else has not answered
  const refused = results.some((r) => !r.approved && !r.pending)
  const open = waiting[0] ?? results.find((r) => r.pending)
  const pending = refused ? undefined : open?.pending

  return {
    approved: results.every((r) => r.approved),
    ...(pending && { pending }),
    ...(defaults && !rejections && !pending && { byDefault: true }),
    approvedAt: new Date(),
    notes: counts.join(', ') || 'All approvers approved',
    approvals: results,
  }
}

// ============================================================================
// Internal Helpers
// ============================================================================

/** The result of a request that failed. It has its ID if it may still arrive. */
function notAsked(target: ApproveTarget, error: unknown): ApprovalResult {
  const reason = error instanceof Error ? error.message : String(error)
  const requestId = lateRequestId(error)
  return {
    approved: false,
    notes: notReached(target, reason),
    pending: { sent: false, reason, ...(requestId !== undefined && { requestId }) },
  }
}

/** What to throw when every request failed: an error with the IDs of `late` requests, if any */
function firstError(errors: unknown[], late: ApprovalResult[]): unknown {
  const error = errors.find((error) => lateRequestId(error) !== undefined)
  return error instanceof Error ? Object.assign(error, { approvals: late }) : errors[0]
}

/** Who could not be reached, and why */
function notReached(target: ApproveTarget, reason: string | undefined): string {
  const who =
    typeof target === 'string' ? target : target.name ?? ('id' in target ? target.id : 'a role')
  return `${who} (${reason})`
}

/**
 * Type guard: is this target a Role slot that must resolve to a filler?
 */
function isRoleTarget(target: ApproveTarget): target is RoleTarget {
  return (
    typeof target === 'object' &&
    target !== null &&
    (target as { $type?: unknown }).$type === 'Role' &&
    typeof (target as RoleTarget).resolveWorker === 'function'
  )
}

/**
 * Resolve a Role slot to its current filler Worker at dispatch time. Any other
 * target kind passes through unchanged.
 */
async function resolveRoleTarget(target: ApproveTarget): Promise<ActionTarget> {
  if (isRoleTarget(target)) {
    return target.resolveWorker()
  }
  return target
}

/**
 * Return the dispatcher attached to a Worker target, if any. Only `Worker`
 * objects carry a `dispatch` port; strings, refs, and teams never do.
 */
function getDispatcher(target: ActionTarget) {
  if (typeof target === 'object' && target !== null && 'dispatch' in target) {
    return (target as Worker).dispatch
  }
  return undefined
}

/**
 * Build a lightweight WorkerRef from a Worker for result attribution.
 */
function workerToRef(worker: Worker): WorkerRef {
  return { id: worker.id, type: worker.type, name: worker.name }
}

/**
 * Resolve an action target to contacts and approver.
 *
 * Called only after `resolveRoleTarget`, so the input is never a `RoleTarget`.
 */
function resolveTarget(target: ActionTarget): {
  contacts: Contacts
  approver: WorkerRef
} {
  if (typeof target === 'string') {
    return {
      contacts: {},
      approver: { id: target },
    }
  }

  if ('contacts' in target) {
    // Worker or Team
    let approver: WorkerRef
    if ('members' in target) {
      // Team - use lead or first member
      approver = target.lead ?? target.members[0] ?? { id: target.id }
    } else {
      // Worker
      approver = { id: target.id, type: target.type, name: target.name }
    }

    return {
      contacts: target.contacts,
      approver,
    }
  }

  // WorkerRef
  return {
    contacts: {},
    approver: target,
  }
}

/**
 * Send an approval request to a channel and wait for response
 */
async function sendApprovalRequest(
  channel: ContactChannel,
  request: string,
  contacts: Contacts,
  transports: Transports,
  options: {
    timeLeft: () => number | undefined
    context?: Record<string, unknown>
    approver: WorkerRef
    escalate?: boolean
    requestId: string
  }
): Promise<{ approved: boolean; notes?: string; pending: PendingRequest }> {
  const contact = contacts[channel]

  if (!contact) {
    throw new Error(`No ${channel} contact configured`)
  }

  const transport = channelToTransport(channel)
  const address = resolveAddress(contacts, channel)

  // If transport is registered, use it for real delivery
  if (transports.has(transport) && address) {
    const { requestId } = options
    const timeout = options.timeLeft()

    const payload = {
      to: address.value,
      body: request,
      type: 'approval' as const,
      priority: 'normal' as const,
      threadId: requestId,
      actions: [
        { id: 'approve', label: 'Approve', style: 'primary' as const, value: true },
        { id: 'reject', label: 'Reject', style: 'danger' as const, value: false },
      ],
      metadata: {
        ...options.context,
        approver: options.approver,
        escalate: options.escalate,
        // Last, so that a requestId in the context cannot replace this request's own ID
        requestId,
      },
      ...(timeout !== undefined && { timeout }),
    }

    const result = await sendViaTransport(transport, payload, undefined, transports)

    if (result.success) {
      // For real transports, we need to wait for a response
      // This would integrate with the runtime's HumanRequestProcessor
      // For now, return pending state - the response comes via webhook
      return {
        approved: false,
        notes: `Approval request sent via ${transport}. Awaiting response. Request ID: ${requestId}`,
        pending: { sent: true, requestId },
      }
    } else {
      throw new Error(`Failed to send approval request via ${transport}: ${result.error}`)
    }
  }

  // No transport registered - return pending state
  // In a real workflow, this would be processed when a transport is configured
  // or the runtime handles the request via HumanRequestProcessor
  return {
    approved: false,
    notes: `Approval request pending - no transport registered for ${channel}. Configure a transport handler to enable real delivery.`,
    pending: { sent: false },
  }
}
