/**
 * External-verifier registry for the v3 ProofPredicate evaluator.
 *
 * Per `kind: 'external'` predicates (e.g. `External({ verifier: 'github',
 * spec: { merged: true } })`), the verify-time evaluator resolves the
 * `verifier` name through this lazy registry and delegates the actual check
 * to the registered handler.
 *
 * {@link verifiers} scopes verifiers to one `$` instead: pass `$.verifiers` to
 * `service.verify()`, which then ignores this registry.
 *
 * **Lazy + global by default.** Production deployments register their
 * verifiers (`github`, `salesforce`, `stripe`, `docusign`, …) at startup —
 * typically via a side-effecting import in the host app's bootstrap. Tests
 * register verifiers in `beforeEach` and tear them down in `afterEach` via
 * {@link __resetVerifiersForTests}.
 *
 * **Default behaviour for an unregistered verifier**: the predicate
 * evaluates to FALSE with a `'no verifier registered for "<name>"'` detail
 * string. This is the safe-fail default — verify-side gates should never
 * silently pass when their substrate is missing.
 *
 * @packageDocumentation
 */

import type { DollarExtension } from '@org.ai/types'

/**
 * Result of one {@link ExternalVerifier.verify} invocation. `passed` is
 * authoritative; `detail` is an optional human-readable diagnostic that the
 * predicate evaluator surfaces back into `VerificationFailure.detail` on
 * failure.
 */
export interface ExternalVerifierResult {
  passed: boolean
  detail?: string
}

/**
 * One external-verifier handler. The `name` is matched case-sensitively
 * against `External({ verifier })`'s string. `verify(spec, ctx)` is awaited
 * by the predicate evaluator and may perform IO (HTTP calls, DB lookups,
 * etc.); the evaluator surfaces failures into the report.
 *
 * `ctx` is intentionally `unknown` — the evaluator passes through whatever
 * verify-time context the caller wired (e.g. tenant id, fixture metadata).
 */
export interface ExternalVerifier {
  name: string
  verify(spec: unknown, ctx?: unknown): Promise<ExternalVerifierResult>
}

/** Finds a verifier by name. `$.verifiers` is one. */
export interface VerifierSet {
  get(name: string): ExternalVerifier | undefined
  has(name: string): boolean
  list(): ExternalVerifier[]
}

/**
 * Give one `$` a set of verifiers, as `$.verifiers`. The process-wide registry is
 * not changed. A later verifier replaces an earlier one of that name.
 *
 * @example
 * ```ts
 * const audited = $.extend(verifiers([{ name: 'github', verify: checkPullRequest }]))
 * await service.verify({ fixtures, verifiers: audited.verifiers })
 * ```
 */
export function verifiers(
  list: Iterable<ExternalVerifier>
): DollarExtension<{ verifiers: VerifierSet }> {
  const byName = new Map(Array.from(list, (verifier) => [verifier.name, verifier]))
  const set: VerifierSet = {
    get: (name) => byName.get(name),
    has: (name) => byName.has(name),
    list: () => [...byName.values()],
  }
  return { name: 'services-as-software/verifiers', members: () => ({ verifiers: set }) }
}

const REGISTRY = new Map<string, ExternalVerifier>()

/**
 * Register an {@link ExternalVerifier}. Re-registering the same `name`
 * overwrites silently — production hosts may swap verifier implementations
 * (e.g. mock → real) at startup, and the registry should not require the
 * caller to call `__resetVerifiersForTests()` first.
 */
export function registerVerifier(verifier: ExternalVerifier): void {
  REGISTRY.set(verifier.name, verifier)
}

/**
 * Resolve a verifier by name. Returns `undefined` when no verifier with that
 * name has been registered — the predicate evaluator interprets this as
 * "predicate fails, with `detail: 'no verifier registered for ...'`".
 */
export function getVerifier(name: string): ExternalVerifier | undefined {
  return REGISTRY.get(name)
}

/**
 * Test helper — clears the registry. Production code MUST NOT call this; use
 * it only in test setup/teardown to keep test cases isolated.
 */
export function __resetVerifiersForTests(): void {
  REGISTRY.clear()
}
