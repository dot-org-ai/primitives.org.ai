/**
 * autonomous-qa core types.
 *
 * The primitive definition of **external, agent-first verification**. An
 * autonomous verifier grades a subject *only* from the machine surfaces the
 * subject itself publishes (llms.txt, agents.json, icp.json, OpenAPI, an MCP
 * declaration, HTTP 402 offers). It never trusts a self-report of "we're
 * green" — it re-derives the grade from observed evidence and signs the
 * derivation.
 *
 * The load-bearing split is the same one that makes a verdict Goodhart-
 * resistant: **observe** (impure, network, produces an `EvidenceBundle`) vs
 * **judge** (pure functions over the bundle). Same evidence -> same verdict,
 * always. Replay = re-judge a stored bundle. A fleet whose reward is
 * "verifier-green" cannot argue with a verdict, because the evidence is in the
 * verdict, digested and (in remote mode) signed by a held-out key.
 *
 * This package is the **interface/definition** primitive (concepts + ports +
 * a reference client + a reference pure judge). `api.qa` is its canonical
 * *managed instance*.
 *
 * @packageDocumentation
 */

// ---------------------------------------------------------------------------
// Machine surfaces — what an agent-first subject publishes about itself
// ---------------------------------------------------------------------------

/**
 * The machine-readable surfaces a verifier reads. Open string union: a subject
 * may publish more, but these are the canonical agent-experience (AX) surfaces.
 */
export type MachineSurfaceKind =
  | 'llms.txt' // plain-text capability manifest for agents
  | 'agents.json' // structured agent/endpoint declaration
  | 'icp.json' // ideal-customer-profile / who-this-is-for manifest
  | 'openapi' // OpenAPI/Swagger document
  | 'mcp' // Model Context Protocol server declaration
  | 'offers-402' // HTTP 402 structured payment offers
  | 'root' // the origin root (Link headers, discoverability)
  | 'attestation' // a self-published prior attestation surface
  | (string & { __brand?: 'MachineSurfaceKind' })

/** Presence + parse status of a single machine surface. */
export type SurfacePresence =
  | { kind: MachineSurfaceKind; present: false; status: number | null; note?: string }
  | { kind: MachineSurfaceKind; present: true; status: number; valid: boolean; note?: string }

// ---------------------------------------------------------------------------
// Observe — the evidence a verifier gathered (impure output)
// ---------------------------------------------------------------------------

/**
 * One observed HTTP exchange. Everything a check may read lives here — a check
 * never re-fetches. `elapsedMs` is wall-clock and is *excluded* from the
 * evidence digest (it is non-deterministic).
 */
export interface Observation {
  /** Why this fetch happened, e.g. 'surface:llms.txt', 'probe:keyless'. */
  role: string
  url: string
  method: string
  /** Request Accept header (content-negotiation probes vary it). */
  accept?: string
  /** null when the fetch itself failed (network error / timeout). */
  status: number | null
  contentType: string | null
  /** Small allowlisted header subset (link, retry-after, www-authenticate…). */
  headers: Record<string, string>
  /** Body text, truncated to the politeness byte cap. null on error. */
  body: string | null
  error?: string
  /** Wall-clock ms; NOT part of the evidence digest. */
  elapsedMs?: number
}

/**
 * The full set of observations for one verification run. This is the unit of
 * **evidence** (see the hypothesis-evidence composition note in the README):
 * each `Observation` is a piece of evidence; the bundle is what the judge
 * weighs. Digesting the bundle (minus non-deterministic fields) yields the
 * `digest` that anchors replay and pinned-spec gating.
 */
export interface EvidenceBundle {
  /** Target origin, e.g. 'https://example.com'. */
  subject: string
  observedAt: string
  /** Seed used for any sampled probes; recorded so replays reproduce. */
  seed: number
  observations: Observation[]
  /** sha256 hex of the canonicalised bundle (sans elapsedMs). Set by observe. */
  digest?: string
}

// ---------------------------------------------------------------------------
// Judge — checks + the graded verdict (pure output)
// ---------------------------------------------------------------------------

/** Outcome of a single check against the evidence. */
export type CheckOutcome = 'pass' | 'fail' | 'skip'

export interface CheckResult {
  id: string
  title: string
  outcome: CheckOutcome
  /** Which AX-score item this check scores (1..max), if any. */
  axItem?: number
  /** Agent/human-readable reason; always references evidence. */
  detail: string
  /** roles of the Observations this outcome was judged from. */
  evidence: string[]
}

/** One line of the agent-experience score. */
export interface AXItem {
  item: number
  id: string
  title: string
  outcome: CheckOutcome
}

/** The N-point agent-experience score (default max 10). */
export interface AXScore {
  points: number
  max: number
  items: AXItem[]
}

/** Letter grade derived from the AX score, subject to honesty caps. */
export type Grade = 'A+' | 'A' | 'B' | 'C' | 'D' | 'F'

/**
 * A verifier attests only remote, held-out runs. A `local` run is advisory:
 * the subject (or its fleet) ran the judge on itself and MUST NOT present it as
 * third-party proof — it is never signed.
 */
export type VerificationMode = 'remote' | 'local'

// ---------------------------------------------------------------------------
// Attest — the signature over a canonicalised verdict
// ---------------------------------------------------------------------------

/**
 * Cryptographic attestation over the canonicalised `Verdict` body (sans the
 * attestation itself). The signing key is held out from the subject: it is the
 * verifier's, never the subject's. `authority` optionally binds the signature
 * to a regulatory boundary (grant-bound attestation — see the `authority`
 * composition in the README), so a consumer can tell an unlicensed advisory
 * grade from, e.g., a `cpa-attest`-boundary one.
 */
export interface Attestation {
  alg: 'Ed25519' | (string & { __brand?: 'AttestationAlg' })
  /** base64 raw public key of the held-out signing key. */
  publicKey: string
  /** base64 signature over `verdictDigest`. */
  signature: string
  /** sha256 hex of the canonicalised verdict body (sans attestation). */
  verdictDigest: string
  /** Stable id of the signing key (rotation-friendly). */
  signerKeyId?: string
  /** ISO-8601 time the attestation was issued. */
  issuedAt?: string
  /**
   * AuthorityBoundary this attestation is granted under. Type is the string
   * ref from `business-as-code/finance` (`AuthorityBoundaryRef`) kept loose
   * here to avoid a hard type coupling; see `compose.ts`.
   */
  authority?: string
}

// ---------------------------------------------------------------------------
// The Verdict — the product artifact (graded, replayable, attestable)
// ---------------------------------------------------------------------------

/**
 * The verdict is the whole deliverable: the grade, the AX score, every check,
 * the evidence it was judged from, and (remote mode) the signature. It is
 * self-contained and replayable — hand a consumer a `Verdict` and they can
 * re-run `judge(verdict.evidence)` and get byte-identical checks.
 */
export interface Verdict {
  $type: 'Verdict'
  $id?: string
  /** Identifier of the verifier that produced this (e.g. 'api.qa'). */
  verifier: string
  verifierVersion: string
  mode: VerificationMode
  subject: string
  verifiedAt: string
  seed: number
  /** Per-surface presence/validity, straight from observation. */
  surfaces: SurfacePresence[]
  checks: CheckResult[]
  ax: AXScore
  grade: Grade
  /** Honesty caps applied to the grade (e.g. claims-vs-behavior mismatch). */
  gradeCaps: string[]
  evidence: EvidenceBundle
  /** Digest of the pinned spec this run was gated against, if any. */
  pinnedSpecDigest?: string
  /**
   * Did the subject clear the required bar? For an unpinned run this mirrors
   * "grade is not F"; for a pinned run it means every pinned requirement
   * passed. This is the boolean an outcome contract settles on.
   */
  pass: boolean
  attested: boolean
  attestation?: Attestation
}

// ---------------------------------------------------------------------------
// Pinned-spec mode — the anti-Goodhart digest gate
// ---------------------------------------------------------------------------

/** Minimal structural schema for pinned endpoint assertions. */
export interface MiniSchema {
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null'
  properties?: Record<string, MiniSchema>
  required?: string[]
  items?: MiniSchema
  enum?: unknown[]
  const?: unknown
}

/**
 * A single pinned requirement. `surface` and `ax-floor` are structural;
 * `endpoint` is behavioral (probed by a managed instance). The `gte/lte/…`
 * comparators express FLOORS/CEILINGS that live in the pinned contract, not in
 * the subject — the Goodhart-correct home for a ratchet threshold: the subject
 * reports the number, the pinned spec owns the bar it must clear.
 */
export type PinnedRequirement =
  | {
      id: string
      kind: 'surface'
      surface: MachineSurfaceKind
      must: 'present' | 'valid'
    }
  | {
      id: string
      kind: 'endpoint'
      method: string
      path: string
      body?: unknown
      expect: {
        status?: number | number[]
        contentTypeIncludes?: string
        schema?: MiniSchema
        paths?: Array<{
          path: string
          equals?: unknown
          exists?: boolean
          gte?: number
          lte?: number
          gt?: number
          lt?: number
        }>
      }
    }
  | { id: string; kind: 'ax-floor'; minScore: number }

/**
 * A pinned specification: the exact contract a verification run must satisfy.
 *
 * `expectedDigest` is the anti-Goodhart gate. When set, a verifier canonicalises
 * the spec (minus `expectedDigest`) and REFUSES to run if the digest does not
 * match — i.e. a fleet cannot quietly swap in a weaker spec at probe time. The
 * spec you agreed to is the spec that runs, or nothing runs.
 */
export interface PinnedSpec {
  $type: 'PinnedSpec'
  name: string
  version: string
  /** sha256 hex of canonicalJson(spec without this field). */
  expectedDigest?: string
  requirements: PinnedRequirement[]
}

/** Per-requirement result of a pinned run. */
export interface PinnedRequirementResult {
  id: string
  kind: PinnedRequirement['kind']
  outcome: CheckOutcome
  detail: string
}

// ---------------------------------------------------------------------------
// Ports — the observe -> judge -> attest interface
// ---------------------------------------------------------------------------

/** A single fetch request the verifier wants to make. */
export interface FetchRequest {
  url: string
  method?: string
  accept?: string
  headers?: Record<string, string>
  body?: string
}

/** The observed response. `null` status models a network-level failure. */
export interface FetchResponse {
  status: number | null
  contentType: string | null
  headers: Record<string, string>
  body: string | null
  error?: string
}

/**
 * The injectable transport. This is the whole determinism/testability story:
 * inject a loopback fetcher and the entire pipeline runs with zero network,
 * which is exactly how a verifier self-grades and how tests pin behavior.
 */
export type Fetcher = (req: FetchRequest) => Promise<FetchResponse>

/** observe: subject -> evidence. Impure (network via the injected Fetcher). */
export interface Observer {
  observe(subject: string, opts?: ObserveOptions): Promise<EvidenceBundle>
}

export interface ObserveOptions {
  seed?: number
  /** Politeness byte cap per body. */
  byteCap?: number
  /** Restrict to a subset of surfaces (default: all canonical surfaces). */
  surfaces?: MachineSurfaceKind[]
}

/** judge: evidence (+ optional pinned spec) -> verdict. MUST be pure. */
export interface Judge {
  judge(evidence: EvidenceBundle, spec?: PinnedSpec): Verdict
}

/** attest: sign a verdict / verify a signed verdict with a held-out key. */
export interface Attestor {
  attest(verdict: Verdict): Promise<Attestation>
  verify(verdict: Verdict): Promise<boolean>
}

/**
 * The Verifier — the full external-verification port. Composes observe, judge
 * and attest, plus the pinned (consent) mode and self-verification.
 */
export interface Verifier extends Observer, Judge {
  /** Run the whole pipeline: observe -> judge -> (remote) attest. */
  verify(subject: string, opts?: ObserveOptions): Promise<Verdict>
  /**
   * Pinned/consent mode. Refuses (throws `PinnedSpecMismatchError`) before
   * observing if `spec.expectedDigest` is set and does not match the spec.
   */
  verifyPinned(subject: string, spec: PinnedSpec, opts?: ObserveOptions): Promise<Verdict>
  /** Grade the verifier against itself (loopback). Advisory unless attested. */
  self(): Promise<Verdict>
  /** Sign a verdict with the configured held-out attestor. */
  attest(verdict: Verdict): Promise<Attestation>
}

/** Configuration for a reference verifier. */
export interface VerifierConfig {
  /** Verifier identity recorded in every verdict. */
  verifier?: string
  version?: string
  /** Injectable transport. Required for local/reference runs and tests. */
  fetcher?: Fetcher
  /** Override the default AX check catalog. */
  checks?: CheckCatalog
  /** Held-out signing port. When absent, runs are `local` (never attested). */
  attestor?: Attestor
  seed?: number
  byteCap?: number
  /** The origin this verifier serves itself from (for `self()`). */
  selfOrigin?: string
}

/**
 * A check catalog: a pure function from evidence to check results. The default
 * catalog scores the canonical AX surfaces; a managed instance may ship a
 * richer catalog (behavioral probes, linkset, honesty caps).
 */
export type CheckCatalog = (evidence: EvidenceBundle) => CheckResult[]

// ---------------------------------------------------------------------------
// Managed-instance client
// ---------------------------------------------------------------------------

/** Config for a reference client to a managed verifier (e.g. api.qa). */
export interface ClientConfig {
  /** Base URL of the managed verifier. Defaults to the api.qa instance. */
  baseUrl?: string
  /** Injectable transport (defaults to global fetch). Enables zero-network tests. */
  fetcher?: Fetcher
  /** Optional bearer token for authenticated/pinned runs. */
  token?: string
  /** Request timeout (ms). */
  timeout?: number
}

/** A read-only client bound to a managed verifier instance. */
export interface VerifierClient {
  /** GET the current published verdict for a subject domain. */
  verify(subject: string): Promise<Verdict>
  /** The verifier's own self-grade (its `/self` surface). */
  self(): Promise<Verdict>
  /** POST a pinned spec for a consent-mode run. */
  verifyPinned(subject: string, spec: PinnedSpec): Promise<Verdict>
}
