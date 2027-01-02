/**
 * createInvocationHandle — runtime factory that mints an
 * {@link InvocationHandle} and starts the cascade walker.
 *
 * Round-6 status: the walker now performs **real LLM dispatch for Generative
 * FunctionRefs** via `ai-functions.generateObject` (see
 * {@link ./cascade-walker.ts}). Code Functions execute their inline handlers.
 * Agentic Functions run a model with its tools, and Human Functions wait for
 * `handle.clarify()`.
 *
 * The runtime keeps the FSM-transition emissions inline (so the state-machine
 * narrative reads top-to-bottom in this file); per-step cascade events are
 * emitted by `runCascade` against the same handle.
 *
 * TODO(round 7+): replace the in-process walker with the
 *   `ai-workflows` `DurableExecutionAdapter` + CF Workflows backend per
 *   ADR-0004. The replacement walker:
 *     - enqueues the cascade as a durable workflow
 *     - bridges workflow signals → `handle.emit(...)`
 *     - wires `handle.onClarify` / `onCancel` / `onDispute` to workflow
 *       signal dispatch
 *     - persists FSM state through `WorkflowRuntime` per
 *       `ai-workflows/src/runtime.ts`
 *
 * @packageDocumentation
 */

import { checkDelay } from 'digital-workers/delay'
import type { ServiceInstance } from '../service.js'
import { CascadeFailedError, runCascade } from './cascade-walker.js'
import { ClarificationInbox } from './clarification-inbox.js'
import {
  captureDisputeTerms,
  followDispute,
  openDispute,
  type DisputeCase,
  type DisputeOpening,
} from './dispute.js'
import type { ClarificationResponse, InvocationEvent } from './invocation-event.js'
import { InvocationHandleImpl, type InvocationHandle } from './handle.js'
import { refuseUnsupported, type InvokeOpts } from './invoke-opts.js'
import { asksApproval, hasSkippedReview } from './sign-off.js'
import { copyOutput } from './copy-output.js'
import { prepareDelivery } from './verify-delivery.js'
import { canTransition, type InvocationState } from './invocation-state.js'

// ============================================================================
// ID minting
// ============================================================================

/**
 * Mint a fresh invocation `$id`. Format: `'inv:<base36-time>-<base36-rand>'`.
 * Replaced with a tenant-scoped MDXLD id in the durable adapter.
 */
function mintInvocationId(): string {
  const t = Date.now().toString(36)
  const r = Math.floor(Math.random() * 0xffffff).toString(36)
  return `inv:${t}-${r}`
}

// ============================================================================
// Public factory
// ============================================================================

/**
 * Mint a typed {@link InvocationHandle} and (asynchronously) start the
 * cascade walker. Returns synchronously so the caller can subscribe to
 * `handle.events` before the first event fires.
 *
 * Generative cascade steps trigger real LLM calls via `ai-functions`; Code
 * steps invoke their inline handlers; Human steps wait for `handle.clarify()`.
 *
 * @throws If `clarificationTimeout` is negative or NaN, or for an `idempotencyKey`, `budget` or
 *   `priority`, which nothing implements
 */
export function createInvocationHandle<TIn, TOut>(
  svc: ServiceInstance<TIn, TOut>,
  input: TIn,
  opts?: InvokeOpts
): InvocationHandle<TOut> {
  refuseUnsupported(opts)
  checkDelay('clarificationTimeout', opts?.clarificationTimeout)
  const handle = new InvocationHandleImpl<TOut>(mintInvocationId())
  const terms = captureDisputeTerms(svc, opts)
  const capture = opts?.delivery && prepareDelivery(svc, handle, opts.delivery)

  // Per-invocation rendezvous shared between the cascade walker (registers
  // pending clarification request ids) and `handle.clarify(...)` (delivers
  // the matching response). Lives for the lifetime of this invocation.
  const inbox = new ClarificationInbox()
  const cancellation = new AbortController()
  // Before the first tick, so that a caller can cancel at once
  wireBuyerControls(handle, inbox, terms, cancellation)

  // Kick off on next-tick so the caller has a chance to attach a `for await`
  // consumer before any events fire.
  queueMicrotask(() => {
    void driveInvocation(svc, input, handle, inbox, cancellation.signal, opts, capture)
  })

  return handle
}

// ============================================================================
// FSM driver — wraps runCascade with state-changed emissions + buyer hooks
// ============================================================================

/**
 * Helper: emit a `state-changed` event after asserting the transition is
 * legal under the FSM. Throws on illegal transitions so a future durable
 * walker fails loudly during development rather than silently advancing.
 */
function transition<TOut>(handle: InvocationHandleImpl<TOut>, to: InvocationState): void {
  if (!canTransition(handle.state, to)) {
    throw new Error(`illegal FSM transition: ${handle.state} → ${to}`)
  }
  handle.emit({ kind: 'state-changed', state: to, at: new Date() })
}

/** Emit the legal transitions from the handle's state to the dispute's state. */
function advanceDispute<TOut>(handle: InvocationHandleImpl<TOut>, to: DisputeCase['state']): void {
  if (handle.state === 'DELIVERED' || handle.state === 'ACCEPTED') transition(handle, 'DISPUTED')
  if (handle.state === 'DISPUTED' && to !== 'DISPUTED') {
    transition(handle, 'ESCALATED_TO_HUMAN_REVIEW')
  }
  if (handle.state !== to) transition(handle, to)
}

/**
 * Wire the buyer-control hooks. Cancel drives the FSM directly and aborts the
 * cascade; `dispute` opens a stored case that waits for a reviewer; `clarify`
 * delivers into the per-invocation inbox so a paused human-step walker can
 * resume.
 * TODO(round 9): replace the in-memory inbox with workflow-signal dispatch.
 */
function wireBuyerControls<TOut>(
  handle: InvocationHandleImpl<TOut>,
  inbox: ClarificationInbox,
  terms: DisputeOpening,
  cancellation: AbortController
): void {
  handle.onClarify = async (response: ClarificationResponse): Promise<void> => {
    // Unmatched delivery (no pending request, already resolved/timed out)
    // is silently dropped — the caller's `handle.clarify(...)` resolves
    // either way.
    inbox.deliver(response)
  }
  handle.onNoReader = (requestId) => inbox.rejectUnread(requestId)
  handle.onCancel = async (reason?: string): Promise<void> => {
    if (canTransition(handle.state, 'CANCELLED')) {
      transition(handle, 'CANCELLED')
      handle.emit({
        kind: 'failed',
        reason: 'external-failure',
        detail: reason ?? 'caller cancelled',
      })
      cancellation.abort()
    }
  }
  handle.onDispute = async (reason: string): Promise<void> => {
    if (handle.state !== 'DISPUTED' && !canTransition(handle.state, 'DISPUTED')) return
    // The stored case drives the handle, including rulings made elsewhere.
    followDispute(handle.id, ({ state }) => advanceDispute(handle, state))
    await openDispute(handle.id, terms, reason)
  }
}

/**
 * Drive an invocation through the FSM happy path, delegating cascade
 * execution to {@link runCascade} for the DELIVERING phase. Settles the
 * handle's `result` Deferred via the terminal `'delivered'` / `'failed'`
 * event. After `signal` aborts, `handle.cancel()` has settled the handle, so
 * this emits nothing more.
 */
async function driveInvocation<TIn, TOut>(
  svc: ServiceInstance<TIn, TOut>,
  input: TIn,
  handle: InvocationHandleImpl<TOut>,
  inbox: ClarificationInbox,
  signal: AbortSignal,
  opts?: InvokeOpts,
  capture?: (output: TOut) => TOut
): Promise<void> {
  if (signal.aborted) return
  try {
    // Forward-progress through the onboarding/active states.
    transition(handle, 'ONBOARDING')
    transition(handle, 'ACTIVE')
    transition(handle, 'DELIVERING')

    // Real cascade execution — generative steps dispatch to ai-functions;
    // human steps park on the shared `inbox` until `handle.clarify(...)`
    // delivers the matching response.
    const payload = await runCascade<TIn, TOut>({
      service: svc,
      input,
      emit: (event) => {
        if (signal.aborted) return
        if (capture && event.kind === 'preview-available') {
          handle.emit({ ...event, payload: copyOutput(event.payload) })
        } else {
          handle.emit(event)
        }
      },
      inbox,
      signal,
      ...(opts?.tenantRef !== undefined ? { tenantRef: opts.tenantRef } : {}),
      ...(opts?.clarificationTimeout !== undefined && {
        clarificationTimeout: opts.clarificationTimeout,
      }),
    })
    if (signal.aborted) return

    // QUALITY_REVIEW → DELIVERED.
    transition(handle, 'QUALITY_REVIEW')
    // Use the captured value for every reader, even if the producer used getters.
    const delivered = capture ? capture(payload) : payload
    transition(handle, 'DELIVERED')

    // A person has approved what needed one. Neither `svc.evaluators` nor another agent is asked
    // here, so there is no `evaluator-signoff`.
    const reviewExpected =
      svc.evaluators !== undefined || svc.binding.cascade.some(hasSkippedReview)
    const deliveredEvent: InvocationEvent<TOut> = {
      kind: 'delivered',
      payload: delivered,
      ...(reviewExpected && { notReviewed: true }),
    }
    handle.copyPayload = !!capture || svc.binding.cascade.some((fn) => asksApproval(fn, svc))
    handle.emit(deliveredEvent)
  } catch (err) {
    if (signal.aborted) return
    const detail = err instanceof Error ? err.message : String(err)
    if (canTransition(handle.state, 'FAILED')) {
      handle.emit({ kind: 'state-changed', state: 'FAILED', at: new Date() })
    }
    const reason = err instanceof CascadeFailedError ? err.reason : 'external-failure'
    handle.emit({ kind: 'failed', reason, detail })
  }
}
