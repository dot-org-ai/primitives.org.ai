/**
 * Verify every fixture against the service's outcome contract and any
 * additional fixture expectation. Only supplied panel evidence can prove
 * evaluator-pass. The invocation runtime's synthetic approvals remain
 * observable in the event stream but supply no proof.
 *
 * @packageDocumentation
 */

import { createInvocationHandle } from '../invoke/runtime.js'
import type { InvocationEvent } from '../invoke/invocation-event.js'
import type { ProofPredicate } from 'business-as-code/finance'

import type { ServiceInstance } from '../service.js'
import type { VersionVector } from '../lineage.js'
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
   * When `true`, verify-time {@link InvocationEvent}s emitted by the cascade
   * walker fan out to the canonical SVO Action log tagged with
   * `cascadeEventTags` (per v3 §10). Emission goes through the configured
   * `MarketplaceRepo` if it exposes a `db.actions.create` surface (the
   * `ai-database`-backed adapter does; the in-memory default does not — the
   * report's `emittedEvents` array stays empty in that case). Emission
   * failures are swallowed with a `console.warn` so verify never breaks on
   * observability errors.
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
      overallPassRate?: number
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

/**
 * Run one fixture, retaining the events only when requested for logging.
 */
async function runFixture<TIn, TOut>(
  svc: ServiceInstance<TIn, TOut>,
  fixture: VerifyFixture,
  collectEvents: boolean
): Promise<{
  passes: VerificationEvaluatorPass[]
  failure?: VerificationFailure
  events: InvocationEvent<TOut>[]
}> {
  const handle = createInvocationHandle<TIn, TOut>(svc, fixture.input as TIn, {
    tenantRef: '__verify__',
  })

  // The terminal failure is handled below via the event stream. Observe
  // the same rejection on the one-shot result to avoid an unhandled error.
  void handle.result.catch(() => {})
  const passes = fixture.context?.panelVerdict?.approvals ?? []
  const events: InvocationEvent<TOut>[] = []
  let failure: VerificationFailure | undefined
  let deliveredOutput: unknown

  for await (const ev of handle.events) {
    if (collectEvents) events.push(ev)
    if (ev.kind === 'evaluator-signoff' && ev.verdict === 'reject') {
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

  if (failure) return { passes, failure, events }

  const context: EvaluationContext = { output: deliveredOutput, ...fixture.context }
  // An explicit fixture can repeat the contract. Run a shared predicate
  // only once, especially when it calls an external verifier.
  for (const predicate of new Set([svc.outcomeContract?.predicate, fixture.expect?.predicate])) {
    if (!predicate) continue
    const result = await evaluatePredicate(predicate, context)
    if (!result.passed) {
      failure = {
        reason: 'predicate-failed',
        detail: result.failures.join('; ') || 'predicate failed',
      }
      return { passes, failure, events }
    }
  }
  return { passes, events }
}

// ============================================================================
// SVO Action emission for verify-time events
// ============================================================================

/**
 * Default actor identity stamped on cascade-event-log emissions. Mirrors
 * the `role:`-prefixed convention used by `Service.publish` (publish.ts).
 */
const DEFAULT_VERIFY_ACTOR = 'role:verifier'

/**
 * Best-effort SVO Action emission for a single verify-time
 * {@link InvocationEvent}.
 *
 * Mirrors the `emitPublishAction` pattern in `service/publish.ts`: duck-types
 * the configured `MarketplaceRepo` for a `db.actions.create` surface (the
 * `ai-database`-backed adapter exposes one; the in-memory default does not).
 * Returns the minted Action `$id` on success, `undefined` when the repo has
 * no Action sink or the create call rejects (failure must NOT break verify
 * — emission is observability, not source of truth).
 */
async function emitVerifyEventAction(
  svc: ServiceInstance<unknown, unknown>,
  event: InvocationEvent<unknown>,
  tags: string[]
): Promise<string | undefined> {
  const repo = getMarketplaceRepo()
  // Duck-type check: ai-database adapter exposes a `db` field with an
  // `actions.create` API. The in-memory adapter does not — skip silently.
  const dbHolder = repo as unknown as {
    db?: { actions?: { create(opts: unknown): Promise<{ $id?: string; id?: string } | unknown> } }
  }
  const create = dbHolder.db?.actions?.create
  if (typeof create !== 'function') return undefined

  try {
    const { kind, ...payload } = event as { kind: string } & Record<string, unknown>
    const result = await create.call(dbHolder.db!.actions, {
      actor: DEFAULT_VERIFY_ACTOR,
      action: 'verify-step',
      object: svc.$id,
      objectData: { event: kind, payload },
      meta: { tags },
    })
    // Action providers vary in id field shape; accept either `$id` or `id`.
    const ref = result as { $id?: string; id?: string } | undefined
    return ref?.$id ?? ref?.id
  } catch (err) {
    console.warn(`[Service.verify] cascade-event-log emission failed for ${svc.$id}:`, err)
    return undefined
  }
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
  const collectedEvents: InvocationEvent<unknown>[] = []

  const collectEvents = opts?.emitToCascadeEventLog === true
  for (const [index, fixture] of fixtures.entries()) {
    const { passes, failure, events } = await runFixture(svc, fixture, collectEvents)
    evaluatorPasses.push(...passes)
    if (failure) failures.push(failure)
    else passingFixtures.push(`${reportId}#fixture-${index}`)
    if (collectEvents) collectedEvents.push(...(events as InvocationEvent<unknown>[]))
  }

  const passed = failures.length === 0

  // When the caller asked for cascade-event-log emission AND the configured
  // MarketplaceRepo exposes a `db.actions.create` surface (ai-database
  // adapter), fan each collected InvocationEvent out to the SVO Action log
  // tagged with `opts.cascadeEventTags`. The minted Action `$id`s are
  // captured into `report.emittedEvents`. When no DB-backed repo is wired
  // (in-memory default), this resolves to an empty array — same surface,
  // no real emission. Emission failures are swallowed (observability, not
  // source of truth).
  let emittedEvents: string[] | undefined
  if (collectEvents) {
    emittedEvents = []
    const tags = opts?.cascadeEventTags ?? []
    for (const event of collectedEvents) {
      const ref = await emitVerifyEventAction(svc as ServiceInstance<unknown, unknown>, event, tags)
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
