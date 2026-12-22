import type { AnswerOptions, HumanRequest, HumanRequestStatus } from './types.js'

const OPEN: readonly HumanRequestStatus[] = ['pending', 'in_progress', 'escalated']

/**
 * Throw unless a person may still decide the request, and, when `answer` says who
 * answers, unless that is the current assignee.
 *
 * The timeout runs from the creation of the request, or from its escalation,
 * which asks another person. A timeout of 0 means no deadline.
 */
export function assertDecidable(request: HumanRequest, answer?: AnswerOptions): void {
  const { id, status, timeout, assignee } = request
  if (timeout) {
    const deadline = (request.escalatedAt ?? request.createdAt).getTime() + timeout
    if (!(Date.now() < deadline)) throw new Error(`Request ${id} timed out after ${timeout}ms`)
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
export function assertEscalatable({ id, status }: HumanRequest): void {
  if (status !== 'timeout' && !OPEN.includes(status)) {
    throw new Error(`Request ${id} is already ${status}`)
  }
}
