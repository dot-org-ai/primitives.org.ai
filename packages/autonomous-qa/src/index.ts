/**
 * autonomous-qa — the primitive definition of external, agent-first
 * verification and attestation.
 *
 * An autonomous verifier grades a subject *only* from the machine surfaces the
 * subject publishes, re-derives the grade from observed evidence, and signs the
 * derivation with a held-out key. The pipeline is observe -> judge -> attest;
 * the deliverable is a self-contained, replayable `Verdict`.
 *
 * This package is the interface/definition primitive: the concepts (Verifier,
 * Verdict, Attestation, PinnedSpec, MachineSurface), the observe/judge/attest
 * ports, a reference pure judge, a reference client, and the composition
 * helpers that wire a verdict into outcome contracts (services-as-software),
 * authority boundaries, and hypothesis-evidence. `api.qa` is its managed
 * instance.
 *
 * @packageDocumentation
 */

// ---- Reference verifier (observe -> judge -> attest) ----------------------
export {
  defineVerifier,
  judge,
  defaultChecks,
  axScoreOf,
  gradeOf,
  digestVerdict,
  PinnedSpecMismatchError,
} from './verifier.js'

// ---- Reference client to a managed instance (api.qa) ----------------------
export { Client } from './client.js'

// ---- Canonicalisation + digest substrate ----------------------------------
export {
  canonicalJson,
  sha256Hex,
  digestEvidence,
  digestPinnedSpec,
} from './canonical.js'

// ---- Composition with the other primitives --------------------------------
export {
  VERIFIER_REF,
  asExternalPredicate,
  toProofOfResult,
  grantBoundAttestation,
  asEvidence,
} from './compose.js'
export type {
  VerdictProofOfResult,
  AttestationGrant,
  VerdictEvidence,
} from './compose.js'

// ---- Entity definitions (Nouns) -------------------------------------------
export {
  Verifier as VerifierNoun,
  Verdict as VerdictNoun,
  Attestation as AttestationNoun,
  MachineSurface as MachineSurfaceNoun,
  PinnedSpec as PinnedSpecNoun,
  VerificationEntities,
} from './entities/index.js'

// ---- Core types (the concepts) --------------------------------------------
export type {
  // machine surfaces
  MachineSurfaceKind,
  SurfacePresence,
  // observe
  Observation,
  EvidenceBundle,
  // judge
  CheckOutcome,
  CheckResult,
  AXItem,
  AXScore,
  Grade,
  VerificationMode,
  // attest
  Attestation,
  // the verdict
  Verdict,
  // pinned mode
  MiniSchema,
  PinnedRequirement,
  PinnedRequirementResult,
  PinnedSpec,
  // ports
  FetchRequest,
  FetchResponse,
  Fetcher,
  Observer,
  ObserveOptions,
  Judge,
  Attestor,
  Verifier,
  VerifierConfig,
  CheckCatalog,
  // client
  ClientConfig,
  VerifierClient,
} from './types.js'
