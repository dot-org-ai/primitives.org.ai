/**
 * Which steps of a cascade need the approval of a person, and which name a review that nothing does yet.
 *
 * @packageDocumentation
 */

import type { FunctionRef, HumanFunctionRef } from 'digital-tools'
import type { ClarificationResponse } from './invocation-event.js'
import type { ServiceInstance } from '../service.js'

/** The reviews of `signOff` that the runtime does not do yet */
const NOT_DONE = ['self', 'peer', 'panel']

/** What a person can answer when a step needs a sign-off */
export const SIGN_OFF_CHOICES = ['approve', 'reject'] as const

/**
 * Whether an answer refuses. It takes a refusal as people write it, such as `'Reject '`, because what
 * is not a refusal can be delivered. An approval has to be exactly `'approve'`.
 */
export function isRefusal({ choice }: ClarificationResponse): boolean {
  return typeof choice === 'string' && choice.trim().toLowerCase() === 'reject'
}

/**
 * Whether a person has to approve the output of this step before anything else gets it.
 *
 * Where a step says two things, the stricter one counts: `signOff: 'none'` does not release the output
 * of a `manual` or `supervised` step, and a value that does not exist needs a person too. A `human`
 * step is the work of a person already.
 */
export function needsSignOff(
  fn: FunctionRef,
  service: Pick<ServiceInstance<unknown, unknown>, 'oversight'>
): boolean {
  if (fn.kind === 'human') return false
  const modes = [fn.kind === 'agentic' ? fn.mode : undefined, fn.oversight?.mode].filter(Boolean)
  if (fn.kind !== 'agentic') return modes.some((mode) => mode !== 'autonomous')
  // The types require a mode. Without one, that of the service counts.
  if (modes.length === 0) modes.push(service.oversight?.mode)
  const { signOff = 'none' } = fn
  return (
    modes.some((mode) => mode !== 'autonomous') ||
    (signOff !== 'none' && !NOT_DONE.includes(signOff))
  )
}

/**
 * Whether a human step only approves or refuses what it gets. The law can ask for a person who does
 * the work, or for one who signs. The stricter reading counts, also for a rationale that does not
 * exist: only the choice `'approve'` goes on.
 */
export function isApproval({ rationale }: HumanFunctionRef): boolean {
  return !['physical', 'trust', 'premium'].includes(rationale)
}

/** Whether this step asks a person to approve an output */
export function asksApproval(
  fn: FunctionRef,
  service: Pick<ServiceInstance<unknown, unknown>, 'oversight'>
): boolean {
  if (fn.kind !== 'human') return needsSignOff(fn, service)
  return isApproval(fn) && fn.oversight?.mode !== 'autonomous'
}

/** Whether this step names a review by the agent itself, another agent or a panel. Nothing does it. */
export function hasSkippedReview(fn: FunctionRef): boolean {
  return fn.kind === 'agentic' && fn.signOff !== undefined && NOT_DONE.includes(fn.signOff)
}
