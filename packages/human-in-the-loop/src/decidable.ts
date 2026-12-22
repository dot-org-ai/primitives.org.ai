import type { HumanRequest, HumanRequestStatus } from './types.js'

const OPEN: readonly HumanRequestStatus[] = ['pending', 'in_progress', 'escalated']

/**
 * Throw unless a person may still decide the request.
 *
 * The timeout runs from the creation of the request, or from its escalation,
 * which asks another person. A timeout of 0 means no deadline.
 */
export function assertDecidable(request: HumanRequest): void {
  const { id, status, timeout } = request
  if (timeout) {
    const deadline = (request.escalatedAt ?? request.createdAt).getTime() + timeout
    if (!(Date.now() < deadline)) throw new Error(`Request ${id} timed out after ${timeout}ms`)
  }
  if (!OPEN.includes(status)) throw new Error(`Request ${id} is already ${status}`)
}
