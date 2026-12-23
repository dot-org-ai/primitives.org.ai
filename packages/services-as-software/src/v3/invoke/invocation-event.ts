/**
 * InvocationEvent — typed discriminated union streamed on
 * `InvocationHandle.events` (per v3 §5).
 *
 * The handle's `events` is the single observation seam during a live
 * invocation. Each event narrows on `kind`; consumers can render a
 * customer-runtime UI, capture cost, append to an audit log, or react to
 * mid-cascade signals (clarification request, evaluator sign-off, preview
 * payload) without touching internal cascade state.
 *
 * The union is **locked** — no `| string` escape on `failed.reason`. If a new
 * failure mode is needed, extend the union here so consumers narrow correctly
 * (and the FSM's failure-trigger handler is updated in the same change).
 *
 * @packageDocumentation
 */

import type { Money } from 'business-as-code/finance'

import type { Schema } from '../types.js'
import type { InvocationState } from './invocation-state.js'

// ============================================================================
// Clarification round-trip shapes
// ============================================================================

/**
 * Question dispatched to the buyer when the cascade pauses for clarification.
 *
 * `id` correlates the request with the eventual {@link ClarificationResponse}
 * delivered via `handle.clarify()`. `choices` (when present) renders as a
 * picker; `schema` (when present) renders as a typed form. Both omitted →
 * free-text response.
 *
 * `TOut` is carried so a future `schema` could be narrowed against the
 * Service's output type; today it stays `Schema<unknown>` to keep the surface
 * small.
 */
export interface ClarificationRequest<_TOut = unknown> {
  /** Stable id correlating request → response. */
  id: string
  /** Human-readable prompt rendered to the buyer. */
  question: string
  /** Optional enum of choices; renders as a single-select picker. */
  choices?: string[]
  /**
   * The `choice` that refuses, for a question without `choices`. Any other
   * choice or payload of the person is taken as their work, and delivered or
   * given to the next step. So offer this to the person.
   */
  refuseWith?: 'reject'
  /** Optional Standard-Schema validator; renders as a typed form. */
  schema?: Schema<unknown>
  /**
   * The output that the person approves or refuses, for a step that needs a
   * sign-off or a human step that is an approval. The request then has the
   * choices `'approve'` and `'reject'`. It is a copy: a change of it has no
   * effect on what is delivered.
   */
  output?: unknown
}

/**
 * Buyer's reply to a {@link ClarificationRequest}. Delivered via
 * `handle.clarify()`; the runtime correlates by `requestId`.
 *
 * Exactly one of `choice` (when the request offered `choices`) or `payload`
 * (when the request offered a `schema` or free-text) is meaningful.
 */
export interface ClarificationResponse {
  /** {@link ClarificationRequest.id} this response answers. */
  requestId: string
  /**
   * Selected enum value; required when the request offered `choices`. Also
   * without them, `'reject'` refuses, and `'approve'` alone changes nothing.
   * Case and spaces around it do not matter for `'reject'`, but do for
   * `'approve'`.
   */
  choice?: string
  /**
   * Typed payload validating against the request's `schema` (or free text).
   * With the choice `'reject'` it is the reason. An approval ignores it.
   */
  payload?: unknown
}

// ============================================================================
// Event union
// ============================================================================

/**
 * Discriminated union of every event the runtime may emit on
 * `InvocationHandle.events`. Narrow with `switch (ev.kind)`.
 *
 * Per v3 §5 the union is locked (no `| string` escape on `failed.reason`).
 *
 * - `state-changed`        — FSM transition; `state` is the new state, `at`
 *                            the wall-clock timestamp the transition fired.
 * - `cascade-progress`     — a cascade {@link FunctionRef} reports progress;
 *                            `pct` is `0..100`. Multiple events per Function.
 *                            `skipped` is set for a human step in autonomous
 *                            mode, which asks nobody.
 * - `cost-incurred`        — a cascade step cost `costUsd` US dollars, not
 *                            rounded. Use it to add up and compare. It is the
 *                            amount that the provider reported, or else that
 *                            of the price list. Input tokens from a cache
 *                            have their own price if the list has one; tokens
 *                            written to a cache count as normal input.
 *                            `cost` has the same cost, rounded, but its amount
 *                            is **not in the smallest unit of the currency** as
 *                            that of every other {@link Money}. It is in
 *                            millionths of a cent: `100_000_000n` is 1 US
 *                            dollar.
 *                            `functionRef` (when present) attributes it to a
 *                            cascade step; `model` (when present) attributes
 *                            it to the LLM that incurred the cost so
 *                            subscribers can break costs out per-model
 *                            (round-12 follow-up). `estimated` is set when
 *                            the provider reported neither the usage nor the
 *                            cost of a call. The amount is then a guess, with $0.001
 *                            for a call without any usage.
 * - `preview-available`    — a partial {@link TOut} payload is ready for a
 *                            named slot (the customer-runtime can render
 *                            previews mid-cascade).
 * - `clarification-needed` — the cascade has paused; the runtime is awaiting
 *                            `handle.clarify(...)`: a human step asks, or
 *                            another step needs a sign-off of its `output`.
 * - `evaluator-signoff`    — an EvaluatorPanel persona returned a verdict.
 *                            `'approve'` and `'reject'` are load-bearing;
 *                            `'advisory'` denotes an informational sign-off
 *                            that does not block downstream cascade steps.
 *                            `invoke()` asks no reviewer yet, so it does not
 *                            emit this event.
 * - `delivered`            — terminal-success event carrying the final
 *                            `TOut`; the handle's `result` resolves with it.
 *                            `notReviewed` is set when the service has
 *                            `evaluators`, or an agentic step with the
 *                            `signOff` `'self'`, `'peer'` or `'panel'`,
 *                            because nothing does these reviews yet.
 * - `failed`               — terminal-failure event; the handle's `result`
 *                            rejects with the reason + detail. A refused
 *                            sign-off has `'evaluator-blocked'`. Nothing emits
 *                            the reason `'budget-exceeded'` yet, because no
 *                            budget is enforced.
 */
export type InvocationEvent<TOut> =
  | { kind: 'state-changed'; state: InvocationState; at: Date }
  | { kind: 'cascade-progress'; functionRef: string; pct: number; skipped?: true }
  | {
      kind: 'cost-incurred'
      /** In US dollars, not rounded. It can be an estimate: see `estimated` and the price list. */
      costUsd: number
      /** In millionths of a cent, not in the smallest unit of the currency: `100_000_000n` is 1 US dollar */
      cost: Money
      functionRef?: string
      model?: string
      estimated?: true
    }
  | { kind: 'preview-available'; slot: string; payload: Partial<TOut> }
  | { kind: 'clarification-needed'; request: ClarificationRequest<TOut> }
  | {
      kind: 'evaluator-signoff'
      reviewer: string
      verdict: 'approve' | 'reject' | 'advisory'
      rationale: string
    }
  | { kind: 'delivered'; payload: TOut; notReviewed?: true }
  | {
      kind: 'failed'
      reason: 'timeout' | 'evaluator-blocked' | 'budget-exceeded' | 'external-failure'
      detail: string
    }
