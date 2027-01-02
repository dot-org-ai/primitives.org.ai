/**
 * InvokeOpts — options accepted by `service.invoke()` per v3 §5.
 *
 * Carries the buyer-facing knobs the v3 design pinned: `worker` (the buyer
 * Worker — Person / Agent / Role per commerce topology) and `tenantRef` (logical
 * tenant for isolation per ADR-0007). `invoke()` throws for `idempotencyKey`,
 * `budget` and `priority`, which v3 §5 has too, because nothing implements them.
 *
 * The shape stays small and string-keyed — additional fields land additively.
 *
 * @packageDocumentation
 */

import type { DeliveryAssignment } from './verify-delivery.js'

// ============================================================================
// WorkerRef — loose for now
// ============================================================================

/**
 * Reference to the buyer Worker (Person / Agent / Role) on whose behalf the
 * invocation runs. Loose `string` today (typically an MDXLD `$id` like
 * `'worker:person:alice'` or `'worker:agent:nightly-bookkeeper'`); tightens to
 * a branded type once `digital-workers` ships its `WorkerRef` brand.
 *
 * TODO(future): replace with the branded `WorkerRef` from `digital-workers`.
 */
export type WorkerRef = string

// ============================================================================
// InvokeOpts
// ============================================================================

/**
 * Options accepted by `service.invoke(input, opts)`.
 *
 * All fields optional — the runtime falls back to context defaults
 * (`AsyncLocalStorage` per `ai-functions` `withContext`) when omitted.
 */
export interface InvokeOpts {
  /** Bind the actual output to this assignment for a later verifyDelivery() check in this process. */
  delivery?: DeliveryAssignment
  /**
   * Buyer Worker the invocation runs on behalf of. Used by the FSM to
   * attribute cost, route HITL clarifications back to the originating buyer,
   * and apply earned-autonomy policies.
   */
  worker?: WorkerRef
  /**
   * Logical tenant the invocation runs under (per ADR-0007). When omitted,
   * resolved from context.
   */
  tenantRef?: string
  /**
   * How many milliseconds each human step, and each step that needs a sign-off,
   * waits for `handle.clarify()`. Then the invocation fails with the reason
   * `'timeout'`. **By default only 30
   * seconds**, so set it when a person has to answer. `0` or `Infinity` means
   * no limit, and a longer time than about 25 days is cut to that. A negative
   * number or `NaN` is refused. Whatever the limit is, the invocation fails
   * when nobody reads `handle.events` in the first five seconds of a question.
   *
   * The wait lives in this process: it does not survive a restart.
   */
  clarificationTimeout?: number
}

/** What `invoke()` cannot do, with what a caller can do instead */
const REFUSED = {
  idempotencyKey:
    'Each call starts a new invocation, also with the same key. ' +
    'Keep the first handle and use it again.',
  budget:
    'Nothing stops an invocation at a cost. ' +
    "Add up `costUsd` of the 'cost-incurred' events, and call handle.cancel() when it costs too much.",
  priority: 'There is no queue: each invocation starts at once.',
}

/** @throws For an option that would promise something that nothing does */
export function refuseUnsupported(opts: InvokeOpts | undefined): void {
  for (const [name, reason] of Object.entries(REFUSED)) {
    if ((opts as Record<string, unknown> | undefined)?.[name] == null) continue
    throw new Error(`invoke() does not support \`${name}\`. ${reason}`)
  }
}
