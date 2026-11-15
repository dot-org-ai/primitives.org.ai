/**
 * Composition — how an autonomous-qa `Verdict` plugs into the other primitives.
 *
 * A verdict is a small, sharp, portable fact ("held-out third party graded
 * subject X at grade G under spec digest D, signed by key K"). Three other
 * primitives already have a slot shaped exactly like that:
 *
 *  1. services-as-software / business-as-code `OutcomeContract` — settlement is
 *     gated by a `ProofPredicate`, one arm of which is `External({ verifier,
 *     spec })`. An autonomous verifier IS that external verifier; a passing
 *     attested verdict IS the `ProofOfResult`.
 *
 *  2. authority (`business-as-code/finance` `AuthorityBoundary`) — an
 *     attestation is only worth its boundary. Grant-binding an attestation to
 *     an `AuthorityBoundaryRef` lets a consumer distinguish a `self-only`
 *     advisory grade from, say, a `cpa-attest`-boundary one.
 *
 *  3. hypothesis-evidence — observe/judge is literally evidence-gathering and
 *     weighing. A verdict is Evidence for the hypothesis "subject X is
 *     agent-ready", with the AX score as a confidence signal.
 */

import { External } from 'business-as-code/finance'
import type { AuthorityBoundaryRef, ProofPredicate } from 'business-as-code/finance'
import type { PinnedSpec, Verdict } from './types.js'

// ---------------------------------------------------------------------------
// 1. services-as-software / business-as-code — outcome verification
// ---------------------------------------------------------------------------

/** The verifier identity a services-as-software `External` predicate names. */
export const VERIFIER_REF = 'autonomous-qa' as const

/**
 * Express "this outcome is done when the autonomous verifier passes the subject
 * against this pinned spec" as a `ProofPredicate` for a
 * `business-as-code/finance` `OutcomeContract`.
 *
 * @example
 * ```ts
 * import { Pricing } from 'business-as-code/finance'
 * const contract = {
 *   predicate: asExternalPredicate(spec), // settle only on a passing verdict
 *   // ...pricing, expiry, etc.
 * }
 * ```
 */
export function asExternalPredicate(spec: PinnedSpec): ProofPredicate {
  return External({ verifier: VERIFIER_REF, spec })
}

/**
 * A verifier-agnostic proof-of-result derived from an attested verdict, shaped
 * to drop into `business-as-code/finance`'s `ProofOfResult`. Only an attested,
 * passing, remote verdict is admissible — a `local` (self-run) verdict is never
 * proof.
 */
export interface VerdictProofOfResult {
  $id: string
  $type: 'ProofOfResult'
  contractRef: string
  /** The held-out signing key id, or public key, that produced the attestation. */
  signedBy: string
  signedAt: string
  /** The verdict's own content digest. */
  outputRef: string
  signature: string
}

/**
 * Map a passing, attested verdict to a `ProofOfResult`. Throws if the verdict
 * is not admissible (not remote, not attested, or not passing) — the whole
 * point is that unverifiable claims cannot settle a contract.
 */
export function toProofOfResult(verdict: Verdict, contractRef: string): VerdictProofOfResult {
  if (verdict.mode !== 'remote' || !verdict.attested || !verdict.attestation) {
    throw new Error('toProofOfResult: only a remote, attested verdict is admissible as proof')
  }
  if (!verdict.pass) {
    throw new Error('toProofOfResult: verdict did not pass; cannot settle an outcome contract')
  }
  const att = verdict.attestation
  return {
    $id: `proof:${att.verdictDigest}`,
    $type: 'ProofOfResult',
    contractRef,
    signedBy: att.signerKeyId ?? att.publicKey,
    signedAt: att.issuedAt ?? verdict.verifiedAt,
    outputRef: att.verdictDigest,
    signature: att.signature,
  }
}

// ---------------------------------------------------------------------------
// 2. authority — grant-bound attestation
// ---------------------------------------------------------------------------

/**
 * An attestation viewed through the authority lens: which regulatory boundary
 * the verifier's signing key is granted to attest under. A `self-only` grant is
 * the default and means "no externally-binding claim"; a regulated boundary
 * (e.g. `cpa-attest`) means the signer holds the corresponding license.
 */
export interface AttestationGrant {
  /** The verdict this grant covers. */
  verdictDigest: string
  /** The signing key id / public key. */
  signerKeyId: string
  /** The AuthorityBoundary the key is granted to attest under. */
  boundary: AuthorityBoundaryRef
}

/**
 * Bind a verdict's attestation to an `AuthorityBoundaryRef`. Defaults to
 * `self-only` — an autonomous verifier attests to *machine-surface facts*, not
 * to any licensed professional judgment, unless a stronger boundary is
 * explicitly granted to its key.
 */
export function grantBoundAttestation(
  verdict: Verdict,
  boundary: AuthorityBoundaryRef = 'self-only'
): AttestationGrant {
  if (!verdict.attestation) {
    throw new Error('grantBoundAttestation: verdict is not attested')
  }
  const att = verdict.attestation
  return {
    verdictDigest: att.verdictDigest,
    signerKeyId: att.signerKeyId ?? att.publicKey,
    boundary,
  }
}

// ---------------------------------------------------------------------------
// 3. hypothesis-evidence — a verdict as evidence
// ---------------------------------------------------------------------------

/**
 * A verdict reframed as a single piece of `Evidence` for a hypothesis. This is
 * the bridge to the hypothesis-evidence primitive: observe() gathers evidence,
 * judge() weighs it, and the AX score is the confidence signal. The shape is
 * kept local (hypothesis-evidence is not yet its own package) but is
 * deliberately the generic evidence record: claim + support + confidence +
 * provenance.
 */
export interface VerdictEvidence {
  $type: 'Evidence'
  /** The hypothesis this evidence bears on. */
  hypothesis: string
  /** 'supports' when the subject passed; 'refutes' otherwise. */
  stance: 'supports' | 'refutes'
  /** Confidence in [0,1], from the AX score. */
  confidence: number
  /** Human/agent-readable summary. */
  summary: string
  /** Provenance: the verifier + verdict digest that produced this. */
  source: { verifier: string; verdictDigest?: string; attested: boolean }
}

/**
 * Reframe a verdict as evidence for the hypothesis "subject is agent-ready"
 * (or a caller-supplied hypothesis). Confidence = AX points / AX max.
 */
export function asEvidence(
  verdict: Verdict,
  hypothesis = `${verdict.subject} is agent-ready`
): VerdictEvidence {
  const confidence = verdict.ax.max > 0 ? verdict.ax.points / verdict.ax.max : 0
  const source: VerdictEvidence['source'] = {
    verifier: verdict.verifier,
    attested: verdict.attested,
  }
  if (verdict.attestation?.verdictDigest !== undefined) {
    source.verdictDigest = verdict.attestation.verdictDigest
  }
  return {
    $type: 'Evidence',
    hypothesis,
    stance: verdict.pass ? 'supports' : 'refutes',
    confidence,
    summary: `${verdict.verifier} graded ${verdict.subject} ${verdict.grade} (${verdict.ax.points}/${verdict.ax.max})`,
    source,
  }
}
