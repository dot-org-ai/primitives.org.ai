/**
 * Verify every fixture against the service's outcome contract and any
 * additional fixture expectation. Only supplied panel evidence can prove
 * evaluator-pass. The invocation runtime's synthetic approvals remain
 * observable in the event stream but supply no proof.
 *
 * @packageDocumentation
 */

import { createInvocationHandle } from '../invoke/runtime.js'
import type {
  ClarificationRequest,
  ClarificationResponse,
  InvocationEvent,
} from '../invoke/invocation-event.js'
import { LoadBearingPass, OverallFloor, type ProofPredicate } from 'business-as-code/finance'

import type { ServiceInstance } from '../service.js'
import type { VersionVector } from '../lineage.js'
import { emitAction } from './emit-action.js'
import { beginVerification } from './lifecycle.js'
import { getMarketplaceRepo } from '../marketplace/persistence.js'
import { evaluatePredicate, type EvaluationContext } from './predicate-eval.js'

// ============================================================================
// Public option + report types
// ============================================================================

/**
 * Options accepted by `service.verify()` per v3 §10.
 *
 * `fixtures` lets the caller pin specific input/expectation pairs; when
 * absent, `verifyService` synthesises a single empty input cast to `TIn`
 * (round 5/6 will replace this with LLM-driven synthesis from the input
 * schema).
 */
export interface VerifyOpts {
  /** Optional explicit fixtures; auto-synthesised when omitted. */
  fixtures?: VerifyFixture[]
  /**
   * Verifiers for `external` predicates, such as `$.verifiers`. Without it they
   * come from the process-wide registry. A fixture's own `context` takes priority.
   */
  verifiers?: EvaluationContext['verifiers']
  /**
   * Answers a human step or a sign-off, for each fixture. Ask a person here: it
   * can take as long as it needs. Without it, or if it throws, a fixture with
   * such a step fails.
   */
  onClarification?: (
    request: ClarificationRequest
  ) => Omit<ClarificationResponse, 'requestId'> | Promise<Omit<ClarificationResponse, 'requestId'>>
  /**
   * When `true`, verify-time {@link InvocationEvent}s emitted by the cascade
   * walker fan out to the canonical SVO Action log tagged with
   * `cascadeEventTags` (per v3 §10). Emission goes through the configured
   * `MarketplaceRepo` if it exposes a `db.actions.create` surface (the
   * `ai-database`-backed adapter does; the in-memory default does not — the
   * report's `emittedEvents` array stays empty in that case). Emission
   * failures are swallowed with a `console.warn` so verify never breaks on
   * observability errors.
   *
   * The log gets no output that a person has not approved: a question is there
   * without its `output`, and a preview has its `payload` only if the
   * invocation delivered.
   */
  emitToCascadeEventLog?: boolean
  /** Tags applied to verify-time events for downstream filtering. */
  cascadeEventTags?: string[]
}

/**
 * Additional fixture expectations can strengthen the outcome contract.
 * Supply evidence for both predicates via `context`. An `evaluator-pass`
 * predicate requires a `panelVerdict`, including when used on its own.
 */
export interface VerifyFixture {
  input: unknown
  expect?: {
    predicate?: ProofPredicate
    floors?: {
      /** Finite fraction from 0 to 1. Positive rates require a nonempty, scored rubric. */
      overallPassRate?: number
      /** IDs of rubric items that must pass regardless of the overall rate. */
      loadBearing?: string[]
    }
  }
  /**
   * Verify-time context fed into the predicate evaluator. The runtime
   * auto-populates `output` from the fixture's terminal `delivered` event
   * when this field omits it; everything else is caller-supplied (sb's
   * Stage-35 gate wires `rubricBreakdown` + `unmetRequirements` from the
   * RuntimeUnitInput).
   */
  context?: Partial<EvaluationContext>
}

/** One reason a fixture failed verification. */
export interface VerificationFailure {
  reason: string
  detail?: string
}

/** One persona approval recorded during a verify run. */
export interface VerificationEvaluatorPass {
  reviewer: string
  rationale: string
}

/**
 * Result of `service.verify()`. The lifecycle stores a separate snapshot
 * of the behavioral fields with a successful report for the publish gate.
 */
export interface VerificationReport {
  readonly $id: string
  readonly $type: 'VerificationReport'
  readonly serviceRef: string
  readonly passed: boolean
  readonly failures: VerificationFailure[]
  readonly evaluatorPasses: VerificationEvaluatorPass[]
  /** Report-scoped references to the fixtures that passed, by zero-based input index. */
  readonly passingFixtures?: string[]
  readonly versionVector: VersionVector
  readonly verifiedAt: string
  /**
   * Cascade-event Action refs emitted when `emitToCascadeEventLog: true`.
   * Empty when the configured `MarketplaceRepo` has no `db.actions.create`
   * surface (in-memory default), or when every emission failed silently.
   */
  readonly emittedEvents?: string[]
}

// ============================================================================
// Helpers
// ============================================================================

/** Mint a stable id for a VerificationReport — `vrep:<base36-time>-<rand>`. */
function mintReportId(): string {
  const t = Date.now().toString(36)
  const r = Math.floor(Math.random() * 0xffffff).toString(36)
  return `vrep:${t}-${r}`
}

/**
 * Best-effort version snapshot at verify time. The lineage value (when
 * present) is the source of truth; otherwise we stamp a `verify-fallback`
 * tag so the publish-side diff can still match.
 *
 * Round 5+: replace with a real version vector pulled from the running
 * cascade engine + ontology snapshot.
 */
function snapshotVersionVector(svc: ServiceInstance<unknown, unknown>): VersionVector {
  if (svc.lineage?.versionVector) return { ...svc.lineage.versionVector }
  return {
    ontology: 'verify-fallback',
    engine: 'verify-fallback',
    generation: 'verify-fallback',
    fh: 'verify-fallback',
  }
}

/** The events of one invocation as they go to the action log, without an unapproved output */
function forLog<TOut>(events: InvocationEvent<TOut>[]): Array<{ kind: string; payload: object }> {
  const delivered = events.some(({ kind }) => kind === 'delivered')
  return events.map((event) => {
    const { kind, ...payload } = event
    if (event.kind === 'clarification-needed') {
      const { output: _output, ...request } = event.request
      return { kind, payload: { request } }
    }
    if (event.kind === 'preview-available' && !delivered) {
      return { kind, payload: { slot: event.slot } }
    }
    return { kind, payload }
  })
}

/**
 * Run one fixture, retaining the events only when requested for logging.
 */
async function runFixture<TIn, TOut>(
  svc: ServiceInstance<TIn, TOut>,
  fixture: VerifyFixture,
  { verifiers, onClarification }: Pick<VerifyOpts, 'verifiers' | 'onClarification'>,
  events?: InvocationEvent<TOut>[]
): Promise<{
  passes: VerificationEvaluatorPass[]
  failure?: VerificationFailure
}> {
  const handle = createInvocationHandle<TIn, TOut>(svc, fixture.input as TIn, {
    tenantRef: '__verify__',
    clarificationTimeout: Infinity,
  })

  // The terminal failure is handled below via the event stream. Observe
  // the same rejection on the one-shot result to avoid an unhandled error.
  void handle.result.catch(() => {})
  const passes = fixture.context?.panelVerdict?.approvals ?? []
  let failure: VerificationFailure | undefined
  let deliveredOutput: unknown

  for await (const ev of handle.events) {
    events?.push(ev)
    if (ev.kind === 'clarification-needed') {
      try {
        if (!onClarification) {
          throw new Error(
            `the service asks a person: "${ev.request.question}". Pass onClarification to verify()`
          )
        }
        await handle.clarify({ ...(await onClarification(ev.request)), requestId: ev.request.id })
      } catch (error) {
        await handle.cancel(error instanceof Error ? error.message : String(error))
      }
    } else if (ev.kind === 'evaluator-signoff' && ev.verdict === 'reject') {
      failure = {
        reason: 'evaluator-rejected',
        detail: `${ev.reviewer}: ${ev.rationale}`,
      }
    } else if (ev.kind === 'failed') {
      failure = { reason: ev.reason, detail: ev.detail }
    } else if (ev.kind === 'delivered') {
      deliveredOutput = ev.payload
      break
    }
  }

  if (failure) return { passes, failure }

  const context: EvaluationContext = {
    output: deliveredOutput,
    ...(verifiers && { verifiers }),
    ...fixture.context,
  }
  const reject = (detail: string) => ({ passes, failure: { reason: 'predicate-failed', detail } })
  // An explicit fixture can repeat the contract. Run a shared predicate
  // only once, especially when it calls an external verifier.
  const predicates = new Set([svc.outcomeContract?.predicate, fixture.expect?.predicate])
  const { overallPassRate: rate = 0, loadBearing = [] } = fixture.expect?.floors ?? {}
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
    return reject('overall-floor: overallPassRate must be a finite fraction from 0 to 1')
  }
  if (!Array.isArray(loadBearing)) return reject('load-bearing-pass: expected rubric item IDs')
  if (loadBearing.length) predicates.add(LoadBearingPass(loadBearing))
  if (rate > 0) {
    const outOfTotal = context.rubricBreakdown?.length
    if (!outOfTotal) return reject('overall-floor: missing rubric breakdown')
    // Compare fractions to avoid rounding exact cutoffs up (0.28 * 25 > 7).
    const base = Math.floor(rate * outOfTotal)
    const minPasses = base / outOfTotal < rate ? base + 1 : base
    predicates.add(OverallFloor({ minPasses, outOfTotal }))
  }
  for (const predicate of predicates) {
    if (!predicate) continue
    const result = await evaluatePredicate(predicate, context)
    if (!result.passed) return reject(result.failures.join('; ') || 'predicate failed')
  }
  return { passes }
}

// ============================================================================
// Public API
// ============================================================================

/**
 * Run the supplied fixtures or one synthetic empty input. A new attempt
 * invalidates the prior verification even if it fails or throws.
 */
export async function verifyService<TIn, TOut>(
  service: ServiceInstance<TIn, TOut>,
  options?: VerifyOpts
): Promise<VerificationReport> {
  const { service: svc, options: opts, finishVerification } = beginVerification(service, options)
  const fixtures = opts?.fixtures?.length ? opts.fixtures : [{ input: {} }]

  const reportId = mintReportId()
  const passingFixtures: string[] = []
  const evaluatorPasses: VerificationEvaluatorPass[] = []
  const failures: VerificationFailure[] = []
  const log: ReturnType<typeof forLog> | undefined =
    opts?.emitToCascadeEventLog === true ? [] : undefined

  for (const [index, fixture] of fixtures.entries()) {
    const events: InvocationEvent<TOut>[] | undefined = log && []
    const { passes, failure } = await runFixture(svc, fixture, opts ?? {}, events)
    if (events) log?.push(...forLog(events))
    evaluatorPasses.push(...passes)
    if (failure) failures.push(failure)
    else passingFixtures.push(`${reportId}#fixture-${index}`)
  }

  const passed = failures.length === 0

  let emittedEvents: string[] | undefined
  if (log) {
    const repo = getMarketplaceRepo()
    const tags = opts?.cascadeEventTags ?? []
    emittedEvents = []
    for (const { kind, payload } of log) {
      const ref = await emitAction(repo, {
        actor: 'role:verifier',
        action: 'verify-step',
        object: svc.$id,
        objectData: { event: kind, payload },
        meta: { tags },
      })
      if (ref !== undefined) emittedEvents.push(ref)
    }
  }

  // Build the report. The optional `emittedEvents` field is included only
  // when the caller asked for cascade-event-log emission.
  const report: VerificationReport = {
    $id: reportId,
    $type: 'VerificationReport',
    serviceRef: svc.$id,
    passed,
    failures,
    evaluatorPasses,
    passingFixtures,
    versionVector: snapshotVersionVector(svc as ServiceInstance<unknown, unknown>),
    verifiedAt: new Date().toISOString(),
    ...(emittedEvents !== undefined && { emittedEvents }),
  }

  if (passed) finishVerification(report)

  return report
}
