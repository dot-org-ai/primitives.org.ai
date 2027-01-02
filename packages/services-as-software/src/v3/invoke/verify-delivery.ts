import { SchemaMatch, type ProofPredicate } from 'business-as-code/finance'
import { resolveVerdict, type EvaluatorPanel, type PanelVerdict } from '../evaluator-panel.js'
import type { ServiceInstance } from '../service.js'
import { evaluateDeliveryPredicate, type EvaluationContext } from '../service/predicate-eval.js'
import { snapshot } from '../service/reverify-policy.js'
import { copyOutput } from './copy-output.js'
import type { InvocationHandle } from './handle.js'
import { hasSkippedReview } from './sign-off.js'

/** Host-issued references. Change the assignment on transfer and the revision on resubmission. */
export interface DeliveryAssignment {
  assignmentRef: string
  assignee: string
  termsRef: string
  revision: string
}

/** The same work may run more than once, even at the same revision. */
export interface DeliverySubject extends DeliveryAssignment {
  serviceRef: string
  invocationRef: string
}

export interface DeliveryCheck {
  /** Read independently from the buyer's current assignment, not from a submission. */
  current: DeliverySubject
  /** Additional buyer requirement. The service's outcome predicate also has to pass. */
  predicate: ProofPredicate
  verifiers?: EvaluationContext['verifiers']
  evidence?: Pick<EvaluationContext, 'rubricBreakdown' | 'unmetRequirements'> & {
    panelVerdict?: PanelVerdict & { panelRef: string }
    subject: DeliverySubject
  }
  /** Authorize a signer for this role. Omit to grant no human signature. */
  review?: { reviewer: string; signerRole: string; independent: boolean }
  /** A recorded decision, e.g. the resolution of a human-in-the-loop approval request. */
  decision?: { subject: DeliverySubject; resolvedBy: string; verb: string; signerRole: string }
}

export type DeliveryVerification<T> =
  | { passed: true; subject: DeliverySubject; output: T }
  | { passed: false; failures: string[] }

interface Delivery {
  subject: DeliverySubject
  schema: ProofPredicate
  predicate: ProofPredicate | undefined
  panel: Pick<EvaluatorPanel, '$id' | 'personas' | 'signOffPolicy'> | undefined
  skippedReview: boolean
  output: unknown
}

// Keep one unexposed copy for the lifetime of an opted-in handle. A different
// handle with the same id (or an edited handle.result) cannot supply the output.
const deliveries = new WeakMap<InvocationHandle<unknown>, Delivery>()

export function prepareDelivery<TIn, TOut>(
  service: ServiceInstance<TIn, TOut>,
  handle: InvocationHandle<TOut>,
  assignment: DeliveryAssignment
) {
  const { assignmentRef, assignee, termsRef, revision } = assignment
  const subject = {
    assignmentRef,
    assignee,
    termsRef,
    revision,
    serviceRef: service.$id,
    invocationRef: handle.id,
  }
  if (!Object.values(subject).every(validRef)) throw new TypeError('Invalid delivery reference')
  const contract = service.outcomeContract
  if (contract && (contract.$id !== termsRef || contract.serviceRef !== service.$id)) {
    throw new TypeError('Delivery terms do not match the service outcome contract')
  }
  const schema = SchemaMatch(snapshot(service.schema.output))
  const predicate = snapshot(contract?.predicate)
  const panel =
    service.evaluators &&
    snapshot({
      $id: service.evaluators.$id,
      personas: service.evaluators.personas,
      signOffPolicy: service.evaluators.signOffPolicy,
    })
  const skippedReview = service.binding.cascade.some(hasSkippedReview)
  return (payload: TOut) => {
    const output = copyOutput(payload)
    deliveries.set(handle, {
      subject,
      schema,
      predicate,
      panel,
      skippedReview,
      output,
    })
    return copyOutput(output)
  }
}

function validRef(ref: string): boolean {
  return typeof ref === 'string' && ref.length > 0 && ref.trim() === ref
}

function matches(subject: DeliverySubject, other: DeliverySubject): boolean {
  return Object.entries(subject).every(
    ([key, value]) => other?.[key as keyof DeliverySubject] === value
  )
}

/**
 * Verify an actual delivery without re-running the method or changing its state.
 * The host authenticates the evidence and principals, and must compare the
 * returned subject to current work atomically before acting on a pass.
 */
export async function verifyDelivery<T>(
  handle: InvocationHandle<T>,
  check: DeliveryCheck
): Promise<DeliveryVerification<T>> {
  const fail = (reason: string) => ({ passed: false as const, failures: [reason] })
  const delivery = deliveries.get(handle)
  if (!delivery || handle.state !== 'DELIVERED') return fail('No verifiable delivery')
  const { subject, panel, skippedReview, output } = delivery
  const { current, predicate, evidence, review, decision, verifiers } = snapshot(check)
  if (!matches(subject, current)) return fail('Delivery is not current')
  if (evidence && !matches(subject, evidence.subject))
    return fail('Evidence is for another delivery')
  if (skippedReview) return fail('An agent sign-off was skipped')
  const verdict = evidence?.panelVerdict
  if (panel || verdict) {
    if (
      !panel ||
      !verdict ||
      !validRef(panel.$id) ||
      verdict.panelRef !== panel.$id ||
      verdict.verdict !== 'all-approved' ||
      !Array.isArray(verdict.approvals) ||
      !Array.isArray(verdict.rejections)
    ) {
      return fail('Missing panel approval')
    }
    const votes = [...verdict.approvals, ...verdict.rejections]
    const names = new Set(votes.map((vote) => vote?.reviewer))
    if (
      !votes.length ||
      names.size !== votes.length ||
      votes.length !== panel.personas.length ||
      !panel.personas.every(({ name }) => names.delete(name)) ||
      resolveVerdict(panel.personas, verdict.approvals, verdict.rejections, panel.signOffPolicy) !==
        'all-approved'
    ) {
      return fail('Invalid panel approval')
    }
  }

  const context: EvaluationContext = {
    ...(verifiers && { verifiers }),
    ...(verdict && { panelRef: verdict.panelRef, panelVerdict: verdict }),
    ...(evidence?.rubricBreakdown && { rubricBreakdown: evidence.rubricBreakdown }),
    ...(evidence?.unmetRequirements && { unmetRequirements: evidence.unmetRequirements }),
  }
  if (review || decision) {
    if (!review || !decision || decision.verb !== 'approve')
      return fail('Missing authorized approval')
    if (!matches(subject, decision.subject)) return fail('Approval is for another delivery')
    if (
      !validRef(review.reviewer) ||
      !validRef(review.signerRole) ||
      decision.resolvedBy !== review.reviewer ||
      decision.signerRole !== review.signerRole
    ) {
      return fail('Unauthorized reviewer')
    }
    if (review.independent !== false && decision.resolvedBy === subject.assignee) {
      return fail('Independent reviewer required')
    }
    context.humanSignatures = [{ signerRole: review.signerRole }]
  }

  if (!predicate) return fail('Missing buyer predicate')
  for (const rule of [delivery.schema, delivery.predicate, predicate]) {
    if (!rule) continue
    const result = await evaluateDeliveryPredicate(rule, { ...context, output })
    if (!result.passed) return { passed: false, failures: result.failures }
  }
  if (handle.state !== 'DELIVERED') return fail('Delivery changed during verification')
  return { passed: true, subject: { ...subject }, output: copyOutput(output) as T }
}
