import type { AnswerOptions, HumanRequest, HumanRequestStatus } from './types.js'

const OPEN: readonly HumanRequestStatus[] = ['pending', 'in_progress', 'escalated']

/** When the timeout of a request passes, in milliseconds, or Infinity without one */
function deadlineOf({ timeout, escalatedAt, createdAt }: HumanRequest): number {
  // A store may return the date as it was serialized
  return timeout ? new Date(escalatedAt ?? createdAt).getTime() + timeout : Infinity
}

/**
 * Throw unless a person may still decide the request, and, when `answer` says who
 * answers, unless that is the current assignee.
 *
 * The timeout runs from the creation of the request, or from its escalation,
 * which asks another person. A timeout of 0 means no deadline.
 */
export function assertDecidable(request: HumanRequest, answer?: AnswerOptions): void {
  const { id, status, timeout, assignee } = request
  if (!(Date.now() < deadlineOf(request))) {
    throw new Error(`Request ${id} timed out after ${timeout}ms`)
  }
  if (!OPEN.includes(status)) throw new Error(`Request ${id} is already ${status}`)
  if (answer) {
    const { respondedBy } = answer
    const asked = Array.isArray(assignee) ? assignee : [assignee]
    // An untyped caller can pass undefined, which must not match a missing assignee
    if (!respondedBy || !asked.includes(respondedBy)) {
      throw new Error(`Request ${id} is not assigned to '${respondedBy}'`)
    }
  }
}

/** Throw if the request is decided or cancelled. One that only timed out may be escalated. */
export function assertEscalatable(request: HumanRequest): void {
  const { id, status, response, rejectionReason, completedAt } = request
  let closed: HumanRequestStatus | undefined =
    status === 'timeout' || OPEN.includes(status) ? undefined : status
  if (status === 'timeout') {
    // The timeout may have overwritten a decision. A response without one is a draft.
    if (rejectionReason != null) closed = 'rejected'
    else if (response != null && isBeforeDeadline(completedAt, request)) closed = 'completed'
  }
  if (closed) throw new Error(`Request ${id} is already ${closed}`)
}

/**
 * How a request was closed between two reads, when a write of ours in between has
 * overwritten its status. Undefined if it was not closed, or has only timed out.
 */
export function closedBetween(
  before: HumanRequest,
  after: HumanRequest
): 'completed' | 'rejected' | 'cancelled' | undefined {
  const { completedAt, response, rejectionReason } = after
  if (!completedAt || sameTime(completedAt, before.completedAt)) return undefined
  if (rejectionReason != null) return 'rejected'
  // The store timed it out. A response that came meanwhile is then a draft.
  if (!isBeforeDeadline(completedAt, before)) return undefined
  if (before.response == null) {
    // A task may be completed without output, which some stores keep as a key
    const isEmpty = response === undefined && 'response' in after && !('response' in before)
    if (response != null || isEmpty) return 'completed'
  }
  // Without a response that is certainly new, keep it closed, but never as an approval
  return 'cancelled'
}

/** Whether a person closed the request, because a timeout cannot come before the deadline */
function isBeforeDeadline(closedAt: Date | undefined, request: HumanRequest): boolean {
  return closedAt !== undefined && new Date(closedAt).getTime() < deadlineOf(request)
}

export function sameTime(a: Date | undefined, b: Date | undefined): boolean {
  if (!a || !b) return !a && !b
  return new Date(a).getTime() === new Date(b).getTime()
}
