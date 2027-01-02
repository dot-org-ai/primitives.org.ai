/**
 * Real ProofPredicate evaluator for `Service.verify()` per v3 §10 + cluster-1
 * (sb-v3-migration) gap-fix.
 *
 * Replaces the `evaluator-pass`-only stub in `verify.ts`. Covers all 9 leaf
 * predicate kinds plus AND/OR composition:
 *
 *   1. `schema-match`            — Standard-Schema `~standard.validate` pass
 *   2. `evaluator-pass`          — verify-time PanelVerdict matches threshold
 *   3. `human-sign`              — recorded HumanSign event covers all roles
 *   4. `external`                — registered ExternalVerifier passes
 *   5. `load-bearing-pass`       — every `itemSet` rubric item passes
 *   6. `overall-floor`           — at least `minPasses` rubric items pass
 *   7. `unmet-requirements-pass` — no blocking unmet requirements (sb-n7d)
 *   8. `and`                     — all child predicates pass; first failure short-circuits
 *   9. `or`                      — first child to pass short-circuits; all-fail aggregates
 *
 * The evaluator is **side-effect free apart from the registered external
 * verifier's `verify()` call**. Failure surfaces aggregate via the returned
 * `failures: string[]` array — the v3 substrate (`verifyService`) folds these
 * into `VerificationFailure.detail` on the report.
 *
 * @packageDocumentation
 */

import type { ProofPredicate } from 'business-as-code/finance'
import type { StandardSchemaV1 } from '@standard-schema/spec'

import { copyOutput } from '../invoke/copy-output.js'
import type { PanelVerdict } from '../evaluator-panel.js'
import { getVerifier, type VerifierSet } from './external-verifiers.js'

// ============================================================================
// Public surface
// ============================================================================

/**
 * One rubric-item breakdown read by `load-bearing-pass` + `overall-floor`.
 *
 * Two pass-shapes coexist in the wild:
 *   - sb-style: `score: 0 | 1` (numeric)
 *   - v3 fixture-style: `passed: true | false` (boolean)
 *
 * The evaluator accepts either; `score === 1` OR `passed === true` counts as
 * a pass. Overall floors require a grade for every item. Named checks
 * only require grades for the items they select. IDs must be unique.
 */
export interface RubricItemBreakdown {
  id: string
  score?: 0 | 1
  passed?: boolean
  /**
   * Whether this item is load-bearing for the current Service. Optional —
   * `load-bearing-pass` reads its own `itemSet`; this hint is informational
   * only (mirrors the sb killThreshold shape on `RuntimeUnitInput`).
   */
  loadBearing?: boolean
}

/**
 * One UnmetRequirement read by `unmet-requirements-pass` (sb-n7d).
 *
 * `severity: 'blocking'` items fail the predicate; `'warning'` items are
 * informational and never fail it. `category` is matched case-sensitively
 * against the predicate's optional `categories` filter.
 */
export interface UnmetRequirement {
  category: string
  description: string
  severity: 'blocking' | 'warning'
}

/**
 * Verify-time evaluation context aggregated by `verifyService` from a
 * fixture run. Each predicate kind reads at most one slot.
 */
export interface EvaluationContext {
  /** Cascade output, validated by `schema-match`. */
  output?: unknown
  /** Aggregate panel verdict, consumed by `evaluator-pass`. */
  panelVerdict?: PanelVerdict
  /** When bound by verifyDelivery, a named evaluator-pass must refer to this panel. */
  panelRef?: string
  /**
   * Roles whose HumanSign event was recorded during the fixture run.
   * `human-sign` requires every role in `signerRoles` to be present.
   */
  humanSignatures?: { signerRole: string }[]
  /**
   * Pre-computed external-verifier results, keyed by verifier name. When a
   * predicate's verifier is present here, the evaluator skips the registry
   * lookup and uses the cached value (useful in tests + when verify-time
   * already ran the verifier inline). The caller must bind cached evidence
   * to the relevant spec. Only a boolean or a record with a boolean
   * `passed` field can establish success.
   */
  externalResults?: Record<string, unknown>
  /**
   * Where `external` predicates find verifiers, such as `$.verifiers`. When set,
   * the process-wide registry is not consulted, so a missing verifier fails.
   */
  verifiers?: Pick<VerifierSet, 'get'>
  /** Per-item rubric breakdown read by `load-bearing-pass` + `overall-floor`. */
  rubricBreakdown?: RubricItemBreakdown[]
  /** UnmetRequirement list read by `unmet-requirements-pass`. */
  unmetRequirements?: UnmetRequirement[]
}

/**
 * Result of evaluating one predicate.
 *
 * `passed` is authoritative; `failures` is an array of human-readable
 * diagnostics (one per failed leaf when AND-composed) suitable for surfacing
 * into `VerificationFailure.detail`.
 */
export interface PredicateEvalResult {
  passed: boolean
  failures: string[]
}

// ============================================================================
// Internal helpers
// ============================================================================

/**
 * Best-effort detection of a Standard-Schema-shaped validator. We accept
 * either a real `StandardSchemaV1` (`'~standard'` field present) OR a Zod
 * schema (`safeParse` method). Anything else fails the predicate with a
 * descriptive diagnostic — the predicate carries arbitrary `unknown`, so we
 * cannot let a bad schema silently approve.
 */
function isStandardSchema(s: unknown): s is StandardSchemaV1<unknown, unknown> {
  if (s === null || typeof s !== 'object') return false
  return '~standard' in s && typeof (s as { '~standard': unknown })['~standard'] === 'object'
}

interface ZodLikeSchema {
  safeParse(value: unknown): { success: boolean; error?: { message?: string } }
}

function isZodLike(s: unknown): s is ZodLikeSchema {
  if (s === null || typeof s !== 'object') return false
  return typeof (s as { safeParse?: unknown }).safeParse === 'function'
}

// ============================================================================
// Per-kind evaluators
// ============================================================================

async function evalSchemaMatch(
  predicate: Extract<ProofPredicate, { kind: 'schema-match' }>,
  ctx: EvaluationContext
): Promise<PredicateEvalResult> {
  const fail = (reason: string): PredicateEvalResult => ({
    passed: false,
    failures: [`schema-match: ${reason}`],
  })
  if (ctx.output === undefined) return fail('no output captured during verify run')

  const schema = predicate.schema
  try {
    if (isStandardSchema(schema)) {
      const result = await schema['~standard'].validate(ctx.output)
      if (Array.isArray(result?.issues)) {
        const detail = result.issues.map((issue) => issue?.message ?? '(no message)').join('; ')
        return fail(detail || 'validation failed')
      }
      // A transform can produce undefined, but success must still include the value key.
      if (result && typeof result === 'object' && 'value' in result && result.issues === undefined)
        return { passed: true, failures: [] }
      return fail('invalid Standard Schema result')
    }
    if (isZodLike(schema)) {
      const result = schema.safeParse(ctx.output)
      if (result.success === true) return { passed: true, failures: [] }
      return fail(result.error?.message ?? 'validation failed')
    }
    return fail('predicate.schema is neither Standard-Schema nor Zod-shaped')
  } catch (error) {
    return fail(`validator threw — ${error instanceof Error ? error.message : String(error)}`)
  }
}

function evalEvaluatorPass(
  predicate: Extract<ProofPredicate, { kind: 'evaluator-pass' }>,
  ctx: EvaluationContext
): PredicateEvalResult {
  const verdict = ctx.panelVerdict
  if (!verdict) {
    return {
      passed: false,
      failures: ['evaluator-pass: no PanelVerdict captured during verify run'],
    }
  }
  if (ctx.panelRef && predicate.panelRef !== 'self' && predicate.panelRef !== ctx.panelRef) {
    return { passed: false, failures: ['evaluator-pass: wrong panel'] }
  }
  const total = verdict.approvals.length + verdict.rejections.length
  if (total === 0) {
    return { passed: false, failures: ['evaluator-pass: no panel votes recorded'] }
  }
  // A mandatory reviewer can veto a panel even when a majority approves.
  if (verdict.verdict === 'rejected') {
    return { passed: false, failures: ['evaluator-pass: panel rejected'] }
  }

  // A majority-policy panel can label its result 'all-approved' despite
  // dissent. Measure the predicate's threshold against the actual votes.
  const { minScore } = predicate
  if (minScore === 'all-approved') {
    if (verdict.verdict === 'all-approved' && verdict.rejections.length === 0) {
      return { passed: true, failures: [] }
    }
    return {
      passed: false,
      failures: [
        `evaluator-pass: required 'all-approved', got '${verdict.verdict}' ` +
          `(${verdict.rejections.length} rejection${verdict.rejections.length === 1 ? '' : 's'})`,
      ],
    }
  }
  if (minScore === 'majority') {
    if (verdict.approvals.length > total / 2) {
      return { passed: true, failures: [] }
    }
    return {
      passed: false,
      failures: [
        `evaluator-pass: required 'majority', got ${verdict.approvals.length}/${total} approvals`,
      ],
    }
  }
  // Numeric threshold — count approvals against personas.
  const ratio = verdict.approvals.length / total
  if (ratio >= minScore) return { passed: true, failures: [] }
  return {
    passed: false,
    failures: [
      `evaluator-pass: required ratio >= ${minScore}, got ${ratio.toFixed(3)} ` +
        `(${verdict.approvals.length}/${total})`,
    ],
  }
}

function evalHumanSign(
  predicate: Extract<ProofPredicate, { kind: 'human-sign' }>,
  ctx: EvaluationContext
): PredicateEvalResult {
  const sigs = ctx.humanSignatures ?? []
  if (sigs.length === 0) {
    // TODO(round 7+): drive this off the clarification-inbox HumanSign event
    // stream — until then, we fail closed when no Human is present in the
    // cascade. Tests can stub `humanSignatures` to exercise the pass path.
    return {
      passed: false,
      failures: [
        `human-sign: no HumanSign events captured (required roles: ${predicate.signerRoles.join(
          ', '
        )})`,
      ],
    }
  }
  const present = new Set(sigs.map((s) => s.signerRole))
  const missing = predicate.signerRoles.filter((r) => !present.has(r))
  if (missing.length === 0) return { passed: true, failures: [] }
  return {
    passed: false,
    failures: [`human-sign: missing signatures for role(s) [${missing.join(', ')}]`],
  }
}

async function evalExternal(
  predicate: Extract<ProofPredicate, { kind: 'external' }>,
  ctx: EvaluationContext,
  delivery: boolean
): Promise<PredicateEvalResult> {
  const name = predicate.verifier
  const fail = (reason: string): PredicateEvalResult => ({
    passed: false,
    failures: [`external[${name}]: ${reason}`],
  })
  function verdict(result: { passed: unknown }, fallback: string): PredicateEvalResult {
    if (result.passed === true) return { passed: true, failures: [] }
    return fail('detail' in result && typeof result.detail === 'string' ? result.detail : fallback)
  }

  const cached = ctx.externalResults?.[name]
  if (typeof cached === 'boolean') return verdict({ passed: cached }, 'cached result was false')
  if (cached && typeof cached === 'object' && 'passed' in cached)
    return verdict(cached, 'cached result reported failure')

  const verifier = ctx.verifiers ? ctx.verifiers.get(name) : getVerifier(name)
  if (!verifier) return fail(`no verifier registered for "${name}"`)
  try {
    // A delivery verifier gets its own input data. It cannot grant a signature,
    // edit a rubric or replace another verifier for a later leaf.
    const result = delivery
      ? await verifier.verify(
          copyOutput(predicate.spec),
          copyOutput({ ...ctx, verifiers: undefined })
        )
      : await verifier.verify(predicate.spec, ctx)
    return verdict(result, 'verifier reported failure')
  } catch (error) {
    return fail(`verifier threw — ${error instanceof Error ? error.message : String(error)}`)
  }
}

function evalRubric(
  predicate: Extract<ProofPredicate, { kind: 'load-bearing-pass' | 'overall-floor' }>,
  ctx: EvaluationContext
): PredicateEvalResult {
  const overall = predicate.kind === 'overall-floor'
  if (!overall && predicate.itemSet.length === 0) return { passed: true, failures: [] }

  // Never count one item twice or let a later grade replace an earlier one.
  const breakdown = ctx.rubricBreakdown ?? []
  const invalid = () => ({
    passed: false,
    failures: [`${predicate.kind}: invalid rubric: expected one grade per unique item ID`],
  })
  if (!Array.isArray(breakdown)) return invalid()
  const byId = new Map<string, boolean>()
  let passes = 0
  for (const item of breakdown) {
    if (typeof item?.id !== 'string' || !item.id.trim() || byId.has(item.id)) return invalid()
    if (overall && item.score !== 0 && item.score !== 1 && typeof item.passed !== 'boolean')
      return invalid()
    const passed = item.passed === true || item.score === 1
    byId.set(item.id, passed)
    if (passed) passes++
  }

  if (overall) {
    if (breakdown.length === predicate.outOfTotal && passes >= predicate.minPasses)
      return { passed: true, failures: [] }
    return {
      passed: false,
      failures: [
        `overall-floor: required ${predicate.minPasses} passes (of ${predicate.outOfTotal}), ` +
          `got ${passes} (rubricBreakdown size=${breakdown.length})`,
      ],
    }
  }

  const missing: string[] = []
  const failed: string[] = []
  for (const id of predicate.itemSet) {
    const passed = byId.get(id)
    if (passed === undefined) missing.push(id)
    else if (!passed) failed.push(id)
  }
  if (missing.length === 0 && failed.length === 0) {
    return { passed: true, failures: [] }
  }
  const failures: string[] = []
  if (missing.length > 0) {
    failures.push(`load-bearing-pass: missing rubric item(s) [${missing.join(', ')}]`)
  }
  if (failed.length > 0) {
    failures.push(`load-bearing-pass: failing rubric item(s) [${failed.join(', ')}]`)
  }
  return { passed: false, failures }
}

function evalUnmetRequirementsPass(
  predicate: Extract<ProofPredicate, { kind: 'unmet-requirements-pass' }>,
  ctx: EvaluationContext,
  delivery: boolean
): PredicateEvalResult {
  if (
    delivery &&
    (!Array.isArray(ctx.unmetRequirements) ||
      !ctx.unmetRequirements.every(
        (item) =>
          typeof item?.category === 'string' &&
          item.category.trim() &&
          typeof item.description === 'string' &&
          item.description.trim() &&
          (item.severity === 'blocking' || item.severity === 'warning')
      ))
  ) {
    return { passed: false, failures: ['unmet-requirements-pass: missing or invalid list'] }
  }
  const all = ctx.unmetRequirements ?? []
  const filtered =
    predicate.categories === undefined
      ? all
      : all.filter((u) => predicate.categories!.includes(u.category))
  const blocking = filtered.filter((u) => u.severity === 'blocking')
  if (blocking.length === 0) return { passed: true, failures: [] }
  const detail = blocking.map((u) => `${u.category}: ${u.description}`).join('; ')
  return {
    passed: false,
    failures: [`unmet-requirements-pass: ${blocking.length} blocking requirement(s) — ${detail}`],
  }
}

// ============================================================================
// Public dispatch
// ============================================================================

/**
 * Evaluate a {@link ProofPredicate} against an {@link EvaluationContext}.
 *
 * Returns a {@link PredicateEvalResult} carrying the boolean verdict and a
 * `failures: string[]` array suitable for surfacing into
 * `VerificationFailure.detail` on the report.
 *
 * AND short-circuits on the first failing child (preserves the failure
 * chain). OR short-circuits on the first passing child; when all children
 * fail, every child's failures aggregate into the result.
 */
export async function evaluatePredicate(
  predicate: ProofPredicate,
  ctx: EvaluationContext
): Promise<PredicateEvalResult> {
  return evaluate(predicate, ctx, false)
}

/** Internal delivery path. Fixture verification keeps its historical evidence defaults. */
export function evaluateDeliveryPredicate(
  predicate: ProofPredicate,
  ctx: EvaluationContext
): Promise<PredicateEvalResult> {
  return evaluate(predicate, ctx, true)
}

async function evaluate(
  predicate: ProofPredicate,
  ctx: EvaluationContext,
  delivery: boolean
): Promise<PredicateEvalResult> {
  switch (predicate.kind) {
    case 'schema-match':
      return evalSchemaMatch(predicate, delivery ? { output: copyOutput(ctx.output) } : ctx)
    case 'evaluator-pass':
      return evalEvaluatorPass(predicate, ctx)
    case 'human-sign':
      return evalHumanSign(predicate, ctx)
    case 'external':
      return evalExternal(predicate, ctx, delivery)
    case 'load-bearing-pass':
    case 'overall-floor':
      return evalRubric(predicate, ctx)
    case 'unmet-requirements-pass':
      return evalUnmetRequirementsPass(predicate, ctx, delivery)
    case 'and': {
      for (const child of predicate.predicates) {
        const r = await evaluate(child, ctx, delivery)
        if (!r.passed) return r
      }
      return { passed: true, failures: [] }
    }
    case 'or': {
      const aggregated: string[] = []
      for (const child of predicate.predicates) {
        const r = await evaluate(child, ctx, delivery)
        if (r.passed) return { passed: true, failures: [] }
        aggregated.push(...r.failures)
      }
      // All children failed — surface every failure for diagnostic clarity.
      return { passed: false, failures: aggregated }
    }
  }
}
