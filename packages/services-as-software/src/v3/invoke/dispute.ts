/**
 * Dispute resolution for a delivered invocation.
 *
 * A dispute waits in `ESCALATED_TO_HUMAN_REVIEW` until an independent,
 * authorized reviewer rules on named evidence. A ruling without a refund
 * closes it. A refund also needs proof of payment. A review that expires
 * returns the invocation to `DISPUTED` (ADR-0008), and the dispute can then be
 * escalated again.
 *
 * Every function takes the invocation `$id` and reads the configured
 * {@link DisputeRepo}, so a new process can settle a dispute without the
 * original handle.
 *
 * @packageDocumentation
 */

import { resolveOutcomeAmount, type Money } from 'business-as-code/finance'
import type { ThingRef } from 'digital-objects'

import { snapshot } from '../service/reverify-policy.js'
import type { ServiceInstance } from '../service.js'
import type { Duration } from '../shapes/types.js'
import {
  InMemoryDisputeRepo,
  type DisputeDecision,
  type DisputeDecisionInput,
  type DisputeReceipt,
  type DisputeRemedy,
  type DisputeRepo,
  type DisputeReview,
  type DisputeTerms,
  type ServiceDispute,
} from './dispute-repo.js'
import type { InvocationState } from './invocation-state.js'
import type { InvokeOpts } from './invoke-opts.js'

// ============================================================================
// Case + errors
// ============================================================================

/** A dispute with its records, and the state they put the invocation in. */
export interface DisputeCase {
  readonly state: Extract<
    InvocationState,
    'DISPUTED' | 'ESCALATED_TO_HUMAN_REVIEW' | 'REFUNDED' | 'CLOSED'
  >
  readonly dispute: ServiceDispute
  /** Oldest first. Only the last can be decided. */
  readonly reviews: readonly DisputeReview[]
  readonly decision?: DisputeDecision
  readonly receipt?: DisputeReceipt
}

/**
 * - `NOT_FOUND`          — the invocation has no dispute.
 * - `NOT_UNDER_REVIEW`   — the ruling answers another review, or no refund was ordered.
 * - `REVIEW_EXPIRED`     — the review deadline passed.
 * - `INVALID_EVIDENCE`   — the ruling is incomplete or repeats a reference.
 * - `NOT_INDEPENDENT`    — the reviewer is a party to the dispute.
 * - `UNAUTHORIZED`       — the {@link DisputeAuthority} did not affirm it.
 * - `REMEDY_NOT_AGREED`  — the remedy is outside the terms at invocation.
 * - `ALREADY_DECIDED`    — a different ruling or receipt is on record.
 * - `DUPLICATE_EVIDENCE` — the receipt settled another dispute.
 */
export type DisputeErrorCode =
  | 'NOT_FOUND'
  | 'NOT_UNDER_REVIEW'
  | 'REVIEW_EXPIRED'
  | 'INVALID_EVIDENCE'
  | 'NOT_INDEPENDENT'
  | 'UNAUTHORIZED'
  | 'REMEDY_NOT_AGREED'
  | 'ALREADY_DECIDED'
  | 'DUPLICATE_EVIDENCE'

export class DisputeError extends Error {
  constructor(readonly code: DisputeErrorCode, detail: string) {
    super(`DisputeError(${code}): ${detail}`)
    this.name = 'DisputeError'
  }
}

// ============================================================================
// Host configuration
// ============================================================================

/**
 * Host checks that this package cannot make. Each must resolve to `true`.
 * The default affirms nothing, so disputes stay pending until configured.
 */
export interface DisputeAuthority {
  /**
   * Confirm the authenticated reviewer may rule on this service and tenant,
   * is not another name for a party, and that the evidence is genuine.
   */
  authorizeDecision(
    decision: DisputeDecisionInput,
    current: DisputeCase
  ): boolean | Promise<boolean>
  /** Confirm from an independent record that the receipt paid this refund. */
  confirmRemedy(receiptRef: ThingRef, current: DisputeCase): boolean | Promise<boolean>
}

const denyAll: DisputeAuthority = {
  authorizeDecision: () => false,
  confirmRemedy: () => false,
}

let activeRepo: DisputeRepo = new InMemoryDisputeRepo()
let activeAuthority: DisputeAuthority = denyAll

export function getDisputeRepo(): DisputeRepo {
  return activeRepo
}

/** Replace the process-local default. Pending disputes need a durable repo. */
export function configureDisputeRepo(repo: DisputeRepo): void {
  activeRepo = repo
}

export function configureDisputeAuthority(authority: DisputeAuthority): void {
  activeAuthority = authority
}

/** Test seam. Drops stored disputes, live handles and the authority. */
export function __resetDisputesForTests(): void {
  activeRepo = new InMemoryDisputeRepo()
  activeAuthority = denyAll
  followers.clear()
}

// ============================================================================
// Terms
// ============================================================================

const UNIT_MS = { seconds: 1_000, minutes: 60_000, hours: 3_600_000, days: 86_400_000 }

/** ADR-0008 default and hard ceiling for `ESCALATED_TO_HUMAN_REVIEW`. */
const DEFAULT_REVIEW_WINDOW = 14 * UNIT_MS.days
const MAX_REVIEW_WINDOW = 30 * UNIT_MS.days

/** Milliseconds allowed for a review. Throws outside the ADR-0008 limits. */
export function reviewWindow(duration: Duration | undefined): number {
  if (duration === undefined) return DEFAULT_REVIEW_WINDOW
  const window = duration.value * UNIT_MS[duration.unit]
  if (!(window > 0 && window <= MAX_REVIEW_WINDOW)) {
    throw new RangeError(
      'oversight.maxDwell.ESCALATED_TO_HUMAN_REVIEW must be positive and at most 30 days.'
    )
  }
  return window
}

export type DisputeOpening = Omit<ServiceDispute, '$id' | '$type' | 'invocationRef' | 'openedAt'>

/** Capture the parties and terms when the service is invoked. */
export function captureDisputeTerms(
  svc: Pick<
    ServiceInstance<unknown, unknown>,
    '$id' | 'outcomeContract' | 'refundContract' | 'oversight'
  >,
  opts?: InvokeOpts
): DisputeOpening {
  const { outcomeContract, refundContract } = svc
  const amount = outcomeContract && resolveOutcomeAmount(outcomeContract)
  const parties = [opts?.worker, outcomeContract?.buyer, outcomeContract?.seller, svc.$id]
  const terms: DisputeTerms = {
    ...(refundContract !== undefined && { refundContract }),
    ...(amount !== undefined && { amount }),
  }
  return snapshot({
    serviceRef: svc.$id,
    ...(opts?.tenantRef !== undefined && { tenantRef: opts.tenantRef }),
    parties: [...new Set(parties.filter((ref) => ref !== undefined))],
    terms,
    reviewWindow: reviewWindow(svc.oversight?.maxDwell?.ESCALATED_TO_HUMAN_REVIEW),
  })
}

// ============================================================================
// Reading a case
// ============================================================================

const followers = new Map<string, (current: DisputeCase) => void>()

/** Keep a live handle in step with the stored case until it is settled. */
export function followDispute(invocationRef: string, follow: (current: DisputeCase) => void): void {
  followers.set(invocationRef, follow)
}

const disputeId = (invocationRef: string) => `dsp:${invocationRef}`
const reviewId = (dispute: ServiceDispute, round: number) => `${dispute.$id}:review:${round}`

function deriveState(
  review: DisputeReview | undefined,
  decision: DisputeDecision | undefined,
  receipt: DisputeReceipt | undefined
): DisputeCase['state'] {
  if (decision?.remedy.kind === 'no-refund') return 'CLOSED'
  if (decision) return receipt ? 'REFUNDED' : 'ESCALATED_TO_HUMAN_REVIEW'
  return review && !hasExpired(review) ? 'ESCALATED_TO_HUMAN_REVIEW' : 'DISPUTED'
}

function hasExpired(review: DisputeReview): boolean {
  return Date.now() >= Date.parse(review.expiresAt)
}

/**
 * Read a dispute and bring any live handle in this process up to date.
 * Resolves to `undefined` when the invocation was never disputed.
 */
export async function loadDispute(invocationRef: string): Promise<DisputeCase | undefined> {
  const repo = activeRepo
  const id = disputeId(invocationRef)
  const dispute = (await repo.get(id)) as ServiceDispute | undefined
  if (!dispute) return undefined

  const reviews: DisputeReview[] = []
  for (;;) {
    const review = await repo.get(reviewId(dispute, reviews.length + 1))
    if (!review) break
    reviews.push(review as DisputeReview)
  }
  const decision = (await repo.get(`${id}:decision`)) as DisputeDecision | undefined
  const receipt = (await repo.get(`${id}:receipt`)) as DisputeReceipt | undefined

  const current: DisputeCase = {
    state: deriveState(reviews.at(-1), decision, receipt),
    dispute,
    reviews,
    ...(decision && { decision }),
    ...(receipt && { receipt }),
  }
  followers.get(invocationRef)?.(current)
  if (current.state === 'CLOSED' || current.state === 'REFUNDED') followers.delete(invocationRef)
  return current
}

async function requireDispute(invocationRef: string): Promise<DisputeCase> {
  const current = await loadDispute(invocationRef)
  if (!current) throw new DisputeError('NOT_FOUND', `no dispute for ${invocationRef}`)
  return current
}

// ============================================================================
// Opening + escalation
// ============================================================================

/** Record the buyer's dispute and request its first review. Safe to repeat. */
export async function openDispute(
  invocationRef: string,
  opening: DisputeOpening,
  reason: string
): Promise<DisputeCase> {
  await activeRepo.insert<ServiceDispute>({
    $id: disputeId(invocationRef),
    $type: 'ServiceDispute',
    invocationRef,
    ...opening,
    openedAt: new Date().toISOString(),
  })
  return escalateDispute(invocationRef, reason)
}

/**
 * Request a review when none is pending, such as after an expiry. Returns the
 * case unchanged when a review is pending or a ruling exists.
 */
export async function escalateDispute(invocationRef: string, reason: string): Promise<DisputeCase> {
  const { state, dispute, reviews } = await requireDispute(invocationRef)
  if (state === 'DISPUTED') {
    const now = Date.now()
    await activeRepo.insert<DisputeReview>({
      $id: reviewId(dispute, reviews.length + 1),
      $type: 'DisputeReview',
      disputeRef: dispute.$id,
      reason,
      requestedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + dispute.reviewWindow).toISOString(),
    })
  }
  return requireDispute(invocationRef)
}

// ============================================================================
// Decision
// ============================================================================

function requireText(value: unknown, field: string): string {
  if (typeof value === 'string' && value.trim()) return value.trim()
  throw new DisputeError('INVALID_EVIDENCE', `${field} must be a non-blank string`)
}

function parseRemedy(remedy: DisputeRemedy): DisputeRemedy {
  if (remedy?.kind === 'no-refund') return { kind: 'no-refund' }
  if (remedy?.kind === 'refund' && typeof remedy.amount?.amount === 'bigint') {
    const { amount, currency } = remedy.amount
    return { kind: 'refund', amount: { amount, currency } }
  }
  throw new DisputeError('INVALID_EVIDENCE', 'remedy must be a refund amount or no-refund')
}

function parseDecision(input: DisputeDecisionInput): DisputeDecisionInput {
  if (!Array.isArray(input.evidence) || input.evidence.length === 0) {
    throw new DisputeError('INVALID_EVIDENCE', 'a ruling must cite evidence')
  }
  const evidence = input.evidence.map((ref) => requireText(ref, 'evidence'))
  if (new Set(evidence).size !== evidence.length) {
    throw new DisputeError('INVALID_EVIDENCE', 'evidence repeats a reference')
  }
  return {
    reviewRef: requireText(input.reviewRef, 'reviewRef'),
    decidedBy: requireText(input.decidedBy, 'decidedBy'),
    evidence,
    rationale: requireText(input.rationale, 'rationale'),
    remedy: parseRemedy(input.remedy),
  }
}

function sameMoney(a: Money, b: Money): boolean {
  return a.amount === b.amount && a.currency === b.currency
}

function sameRemedy(a: DisputeRemedy, b: DisputeRemedy): boolean {
  if (a.kind === 'refund' && b.kind === 'refund') return sameMoney(a.amount, b.amount)
  return a.kind === b.kind
}

function sameDecision(a: DisputeDecisionInput, b: DisputeDecisionInput): boolean {
  return (
    a.reviewRef === b.reviewRef &&
    a.decidedBy === b.decidedBy &&
    a.rationale === b.rationale &&
    a.evidence.length === b.evidence.length &&
    a.evidence.every((ref) => b.evidence.includes(ref)) &&
    sameRemedy(a.remedy, b.remedy)
  )
}

function assertRecorded(stored: DisputeDecision, submitted: DisputeDecisionInput): void {
  if (!sameDecision(stored, submitted)) {
    throw new DisputeError('ALREADY_DECIDED', `${stored.decidedBy} already ruled`)
  }
}

function assertAgreed(remedy: DisputeRemedy, terms: DisputeTerms): void {
  if (remedy.kind === 'no-refund') return
  const { amount: refund } = remedy
  const { refundContract, amount: price } = terms
  if (refundContract === undefined) {
    throw new DisputeError('REMEDY_NOT_AGREED', 'the service has no refund contract')
  }
  if (
    refund.amount <= 0n ||
    (price && (refund.currency !== price.currency || refund.amount > price.amount))
  ) {
    throw new DisputeError('REMEDY_NOT_AGREED', 'the refund exceeds the agreed price')
  }
}

/**
 * Record a reviewer's ruling. `no-refund` closes the dispute. A refund leaves
 * it under review until {@link completeDisputeRemedy} proves payment.
 *
 * Repeating the recorded ruling returns the case, even after the deadline.
 * A rejected ruling changes nothing, so a corrected one can follow.
 */
export async function decideDispute(
  invocationRef: string,
  input: DisputeDecisionInput
): Promise<DisputeCase> {
  const decision = parseDecision(input)
  const current = await requireDispute(invocationRef)
  if (current.decision) {
    assertRecorded(current.decision, decision)
    return current
  }

  const { dispute, reviews } = current
  const review = reviews.at(-1)
  if (!review || review.$id !== decision.reviewRef) {
    throw new DisputeError('NOT_UNDER_REVIEW', `${decision.reviewRef} is not the pending review`)
  }
  const assertPending = () => {
    if (hasExpired(review)) {
      throw new DisputeError('REVIEW_EXPIRED', `${review.$id} expired at ${review.expiresAt}`)
    }
  }
  assertPending()
  if (dispute.parties.some((party) => party.trim() === decision.decidedBy)) {
    throw new DisputeError('NOT_INDEPENDENT', `${decision.decidedBy} is a party to the dispute`)
  }
  assertAgreed(decision.remedy, dispute.terms)
  const authorized = await activeAuthority.authorizeDecision(snapshot(decision), snapshot(current))
  if (authorized !== true) {
    throw new DisputeError('UNAUTHORIZED', `${decision.decidedBy} may not decide this dispute`)
  }
  // Authorization can outlast the review.
  assertPending()

  const stored = await activeRepo.insert<DisputeDecision>({
    $id: `${dispute.$id}:decision`,
    $type: 'DisputeDecision',
    disputeRef: dispute.$id,
    ...decision,
    decidedAt: new Date().toISOString(),
  })
  const settled = await requireDispute(invocationRef)
  assertRecorded(stored, decision)
  return settled
}

// ============================================================================
// Remedy
// ============================================================================

/**
 * Record proof that the ordered refund was paid, which moves the invocation to
 * `REFUNDED`. This package does not move the money.
 */
export async function completeDisputeRemedy(
  invocationRef: string,
  receiptRef: ThingRef
): Promise<DisputeCase> {
  const ref = requireText(receiptRef, 'receiptRef')
  const current = await requireDispute(invocationRef)
  const { dispute, decision } = current
  if (decision?.remedy.kind !== 'refund') {
    throw new DisputeError('NOT_UNDER_REVIEW', 'no refund was ordered')
  }
  const assertSame = (receipt: DisputeReceipt) => {
    if (receipt.receiptRef !== ref) {
      throw new DisputeError('ALREADY_DECIDED', `${receipt.receiptRef} already settled the refund`)
    }
  }
  if (current.receipt) {
    assertSame(current.receipt)
    return current
  }
  if ((await activeAuthority.confirmRemedy(ref, snapshot(current))) !== true) {
    throw new DisputeError('UNAUTHORIZED', `${ref} was not confirmed as the refund`)
  }

  const claim = await activeRepo.insert({
    $id: `dsp-receipt:${ref}`,
    $type: 'DisputeReceiptClaim' as const,
    disputeRef: dispute.$id,
  })
  if (claim.disputeRef !== dispute.$id) {
    throw new DisputeError('DUPLICATE_EVIDENCE', `${ref} settled another dispute`)
  }
  const stored = await activeRepo.insert<DisputeReceipt>({
    $id: `${dispute.$id}:receipt`,
    $type: 'DisputeReceipt',
    disputeRef: dispute.$id,
    receiptRef: ref,
    recordedAt: new Date().toISOString(),
  })
  const settled = await requireDispute(invocationRef)
  assertSame(stored)
  return settled
}
