/**
 * InvokeOpts — options accepted by `service.invoke()` per v3 §5.
 *
 * Carries the buyer-facing knobs the v3 design pinned: `worker` (the buyer
 * Worker — Person / Agent / Role per commerce topology), `idempotencyKey`,
 * `budget` and `priority` (which nothing reads yet), and `tenantRef` (logical tenant for
 * isolation per ADR-0007).
 *
 * The shape stays small and string-keyed — additional fields land additively.
 *
 * @packageDocumentation
 */

import type { Money } from 'business-as-code/finance'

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
  /**
   * Buyer Worker the invocation runs on behalf of. Used by the FSM to
   * attribute cost, route HITL clarifications back to the originating buyer,
   * and apply earned-autonomy policies.
   */
  worker?: WorkerRef
  /**
   * A key that identifies the request. **Nothing reads it**: each `invoke()`
   * starts a new invocation, also with a key that was used before. To avoid
   * paying twice for one request, keep the first handle and use it again.
   */
  idempotencyKey?: string
  /**
   * What the caller intends to spend on the invocation. **Nothing enforces
   * it**: the runtime does not read this field, so an invocation can cost more.
   * The `'cost-incurred'` events report what it costs as it runs.
   */
  budget?: Money
  /**
   * How urgent the invocation is. **Nothing reads it**: there is no queue, and
   * each invocation starts at once.
   */
  priority?: 'low' | 'normal' | 'high'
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
