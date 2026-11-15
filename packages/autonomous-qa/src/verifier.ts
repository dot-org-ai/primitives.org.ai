/**
 * Reference verifier — the pure judge + a thin observe over an injected
 * `Fetcher`. This is the executable definition of the observe -> judge ->
 * attest pipeline; a managed instance (api.qa) ships a richer check catalog and
 * a held-out Ed25519 attestor but honours the same contract and verdict shape.
 */

import { digestEvidence, digestPinnedSpec, digestVerdict } from './canonical.js'
import type {
  AXItem,
  AXScore,
  CheckCatalog,
  CheckResult,
  EvidenceBundle,
  Fetcher,
  Grade,
  MachineSurfaceKind,
  ObserveOptions,
  Observation,
  PinnedRequirement,
  PinnedRequirementResult,
  PinnedSpec,
  SurfacePresence,
  Verdict,
  Verifier,
  VerifierConfig,
} from './types.js'

/** Error thrown when a pinned spec fails the anti-Goodhart digest gate. */
export class PinnedSpecMismatchError extends Error {
  override readonly name = 'PinnedSpecMismatchError'
  constructor(
    readonly expected: string,
    readonly actual: string
  ) {
    super(
      `pinned spec digest mismatch: refusing to run. expected ${expected}, computed ${actual}. ` +
        `the spec you agreed to is not the spec supplied.`
    )
  }
}

const DEFAULT_VERIFIER = 'autonomous-qa/reference'
const DEFAULT_VERSION = '0.1.0'
const DEFAULT_BYTE_CAP = 64 * 1024

/** Canonical AX surfaces the reference observer fetches, with their probe URL. */
const CANONICAL_SURFACES: Array<{ kind: MachineSurfaceKind; path: string; accept?: string }> = [
  { kind: 'root', path: '/' },
  { kind: 'llms.txt', path: '/llms.txt' },
  { kind: 'agents.json', path: '/.well-known/agents.json', accept: 'application/json' },
  { kind: 'icp.json', path: '/.well-known/icp.json', accept: 'application/json' },
  { kind: 'openapi', path: '/openapi.json', accept: 'application/json' },
  { kind: 'mcp', path: '/.well-known/mcp.json', accept: 'application/json' },
  { kind: 'offers-402', path: '/.well-known/offers.json', accept: 'application/json' },
  { kind: 'attestation', path: '/.well-known/attestation.json', accept: 'application/json' },
]

// ---------------------------------------------------------------------------
// Judge — the default AX check catalog (pure)
// ---------------------------------------------------------------------------

/** Presence/validity of a surface, read purely from the evidence bundle. */
function surfaceOf(evidence: EvidenceBundle, kind: MachineSurfaceKind): SurfacePresence {
  const obs = evidence.observations.find((o) => o.role === `surface:${kind}`)
  if (!obs || obs.status === null || obs.status >= 400) {
    return { kind, present: false, status: obs ? obs.status : null }
  }
  const valid = isValidSurface(kind, obs)
  return { kind, present: true, status: obs.status, valid }
}

/** Cheap structural validity: JSON surfaces must parse; text surfaces non-empty. */
function isValidSurface(kind: MachineSurfaceKind, obs: Observation): boolean {
  if (obs.body === null || obs.body.trim() === '') return false
  const jsonSurface =
    kind === 'agents.json' ||
    kind === 'icp.json' ||
    kind === 'openapi' ||
    kind === 'mcp' ||
    kind === 'offers-402'
  if (jsonSurface) {
    try {
      JSON.parse(obs.body)
      return true
    } catch {
      return false
    }
  }
  return true
}

/** The 10-point default AX catalog. Pure over the evidence bundle. */
export const defaultChecks: CheckCatalog = (evidence) => {
  const s = (k: MachineSurfaceKind) => surfaceOf(evidence, k)
  const surfaces = {
    root: s('root'),
    llms: s('llms.txt'),
    agents: s('agents.json'),
    icp: s('icp.json'),
    openapi: s('openapi'),
    mcp: s('mcp'),
    offers: s('offers-402'),
  }

  const present = (p: SurfacePresence) => p.present
  const valid = (p: SurfacePresence) => p.present && p.valid

  const checks: CheckResult[] = []
  const add = (
    id: string,
    title: string,
    axItem: number,
    ok: boolean,
    detail: string,
    ev: string[]
  ) => checks.push({ id, title, outcome: ok ? 'pass' : 'fail', axItem, detail, evidence: ev })

  add('llms-txt', 'publishes llms.txt', 1, present(surfaces.llms),
    present(surfaces.llms) ? 'llms.txt is served' : 'no llms.txt at /llms.txt',
    ['surface:llms.txt'])
  add('agents-json', 'publishes a valid agents.json', 2, valid(surfaces.agents),
    valid(surfaces.agents) ? 'agents.json parses' : 'agents.json missing or invalid JSON',
    ['surface:agents.json'])
  add('icp-json', 'publishes a valid icp.json', 3, valid(surfaces.icp),
    valid(surfaces.icp) ? 'icp.json parses' : 'icp.json missing or invalid JSON',
    ['surface:icp.json'])
  add('openapi', 'publishes a valid OpenAPI document', 4, valid(surfaces.openapi),
    valid(surfaces.openapi) ? 'OpenAPI document parses' : 'OpenAPI missing or invalid',
    ['surface:openapi'])
  add('mcp', 'declares an MCP server', 5, present(surfaces.mcp),
    present(surfaces.mcp) ? 'MCP declaration present' : 'no MCP declaration',
    ['surface:mcp'])
  add('offers-402', 'declares HTTP 402 offers', 6, present(surfaces.offers),
    present(surfaces.offers) ? '402 offers declared' : 'no 402 offer surface',
    ['surface:offers-402'])
  add('discoverable', 'root is agent-discoverable', 7, present(surfaces.root),
    present(surfaces.root) ? 'root responds' : 'root did not respond',
    ['surface:root'])

  // linkset: llms.txt should reference sibling surfaces (islands are penalised).
  const llmsBody = evidence.observations.find((o) => o.role === 'surface:llms.txt')?.body ?? ''
  const references = ['agents.json', 'icp.json', 'openapi', 'mcp'].filter((n) =>
    llmsBody.includes(n)
  ).length
  add('linkset', 'surfaces cross-reference each other', 8, references >= 2,
    references >= 2
      ? `llms.txt references ${references} sibling surfaces`
      : 'llms.txt references fewer than 2 sibling surfaces (surfaces are islands)',
    ['surface:llms.txt'])

  // honesty: a JSON surface that is present but does not parse is dishonest.
  const dishonest = [surfaces.agents, surfaces.icp, surfaces.openapi, surfaces.offers].filter(
    (p) => p.present && !(p.present && p.valid)
  ).length
  add('content-honesty', 'declared machine surfaces are actually machine-readable', 9,
    dishonest === 0,
    dishonest === 0
      ? 'every present JSON surface parses'
      : `${dishonest} present surface(s) claim JSON but do not parse`,
    ['surface:agents.json', 'surface:icp.json', 'surface:openapi', 'surface:offers-402'])

  // self-description: a prior attestation surface makes the grade auditable.
  const attestation = s('attestation')
  add('attestation-surface', 'self-publishes a prior attestation', 10, present(attestation),
    present(attestation) ? 'attestation surface present' : 'no self-published attestation',
    ['surface:attestation'])

  return checks
}

// ---------------------------------------------------------------------------
// Judge — scoring + grading (pure)
// ---------------------------------------------------------------------------

const GRADE_ORDER: Grade[] = ['F', 'D', 'C', 'B', 'A', 'A+']

function minGrade(a: Grade, b: Grade): Grade {
  return GRADE_ORDER.indexOf(a) <= GRADE_ORDER.indexOf(b) ? a : b
}

export function axScoreOf(checks: CheckResult[], max = 10): AXScore {
  const items: AXItem[] = checks
    .filter((c): c is CheckResult & { axItem: number } => typeof c.axItem === 'number')
    .map((c) => ({ item: c.axItem, id: c.id, title: c.title, outcome: c.outcome }))
    .sort((a, b) => a.item - b.item)
  const points = items.filter((i) => i.outcome === 'pass').length
  return { points, max, items }
}

export function gradeOf(ax: AXScore): { grade: Grade; caps: string[] } {
  const p = ax.points
  let grade: Grade
  if (p >= 10) grade = 'A+'
  else if (p >= 9) grade = 'A'
  else if (p >= 7) grade = 'B'
  else if (p >= 5) grade = 'C'
  else if (p >= 3) grade = 'D'
  else grade = 'F'
  return { grade, caps: [] }
}

/**
 * Pure judge. Same evidence -> same verdict, every time. When a `spec` is
 * supplied, requirements are evaluated and `pass` reflects them; otherwise
 * `pass` is "grade is not F". This function performs NO IO — the caller has
 * already attached `evidence.digest`.
 */
export function judge(
  evidence: EvidenceBundle,
  opts: {
    verifier?: string
    verifierVersion?: string
    mode?: Verdict['mode']
    checks?: CheckCatalog
    spec?: PinnedSpec
  } = {}
): Verdict {
  const catalog = opts.checks ?? defaultChecks
  const checks = catalog(evidence)
  const ax = axScoreOf(checks)
  const { grade, caps } = gradeOf(ax)

  // honesty cap: any present-but-invalid surface caps the grade at C.
  const capped = checks.some((c) => c.id === 'content-honesty' && c.outcome === 'fail')
  const finalGrade = capped ? minGrade(grade, 'C') : grade
  const gradeCaps = capped
    ? [...caps, 'claims-vs-behavior mismatch: a present surface is not machine-readable (cap C)']
    : caps

  let pass = finalGrade !== 'F'
  let pinnedSpecDigest: string | undefined
  const requirementResults: PinnedRequirementResult[] = []
  if (opts.spec) {
    pinnedSpecDigest = opts.spec.expectedDigest
    for (const req of opts.spec.requirements) {
      requirementResults.push(evalRequirement(req, evidence, ax))
    }
    pass = requirementResults.every((r) => r.outcome !== 'fail')
    for (const r of requirementResults) {
      checks.push({
        id: `pinned:${r.id}`,
        title: `pinned requirement ${r.id}`,
        outcome: r.outcome,
        detail: r.detail,
        evidence: [],
      })
    }
  }

  const verdict: Verdict = {
    $type: 'Verdict',
    verifier: opts.verifier ?? DEFAULT_VERIFIER,
    verifierVersion: opts.verifierVersion ?? DEFAULT_VERSION,
    mode: opts.mode ?? 'local',
    subject: evidence.subject,
    verifiedAt: evidence.observedAt,
    seed: evidence.seed,
    surfaces: CANONICAL_SURFACES.map((c) => surfaceOf(evidence, c.kind)),
    checks,
    ax,
    grade: finalGrade,
    gradeCaps,
    evidence,
    pass,
    attested: false,
  }
  if (pinnedSpecDigest !== undefined) verdict.pinnedSpecDigest = pinnedSpecDigest
  return verdict
}

function evalRequirement(
  req: PinnedRequirement,
  evidence: EvidenceBundle,
  ax: AXScore
): PinnedRequirementResult {
  if (req.kind === 'surface') {
    const p = surfaceOf(evidence, req.surface)
    const ok = req.must === 'present' ? p.present : p.present && p.valid
    return {
      id: req.id,
      kind: 'surface',
      outcome: ok ? 'pass' : 'fail',
      detail: `surface ${req.surface} must be ${req.must}: ${ok ? 'met' : 'unmet'}`,
    }
  }
  if (req.kind === 'ax-floor') {
    const ok = ax.points >= req.minScore
    return {
      id: req.id,
      kind: 'ax-floor',
      outcome: ok ? 'pass' : 'fail',
      detail: `AX score ${ax.points}/${ax.max} must be >= ${req.minScore}: ${ok ? 'met' : 'unmet'}`,
    }
  }
  // endpoint behavioral probes are a managed-instance capability; the reference
  // judge records them as skipped rather than silently passing.
  return {
    id: req.id,
    kind: 'endpoint',
    outcome: 'skip',
    detail: `endpoint probe ${req.method} ${req.path} requires a managed instance; skipped in reference judge`,
  }
}

// ---------------------------------------------------------------------------
// Observe — the impure half, over an injected Fetcher
// ---------------------------------------------------------------------------

function origin(subject: string): string {
  const withScheme = /^https?:\/\//.test(subject) ? subject : `https://${subject}`
  return withScheme.replace(/\/+$/, '')
}

async function observeSurfaces(
  subject: string,
  fetcher: Fetcher,
  opts: ObserveOptions
): Promise<EvidenceBundle> {
  const base = origin(subject)
  const seed = opts.seed ?? 0
  const byteCap = opts.byteCap ?? DEFAULT_BYTE_CAP
  const wanted = opts.surfaces
  const list = wanted
    ? CANONICAL_SURFACES.filter((s) => wanted.includes(s.kind))
    : CANONICAL_SURFACES

  const observations: Observation[] = []
  for (const surface of list) {
    const url = `${base}${surface.path}`
    const started = Date.now()
    let res
    try {
      const req = surface.accept
        ? { url, method: 'GET', accept: surface.accept }
        : { url, method: 'GET' }
      res = await fetcher(req)
    } catch (err) {
      res = {
        status: null,
        contentType: null,
        headers: {},
        body: null,
        error: err instanceof Error ? err.message : String(err),
      }
    }
    const body = res.body === null ? null : res.body.slice(0, byteCap)
    const obs: Observation = {
      role: `surface:${surface.kind}`,
      url,
      method: 'GET',
      status: res.status,
      contentType: res.contentType,
      headers: res.headers ?? {},
      body,
      elapsedMs: Date.now() - started,
    }
    if (surface.accept !== undefined) obs.accept = surface.accept
    if (res.error !== undefined) obs.error = res.error
    observations.push(obs)
  }

  const bundle: EvidenceBundle = {
    subject: base,
    observedAt: new Date(0).toISOString(),
    seed,
    observations,
  }
  bundle.digest = await digestEvidence(bundle)
  return bundle
}

// ---------------------------------------------------------------------------
// The reference Verifier factory
// ---------------------------------------------------------------------------

/**
 * Build a reference verifier bound to an injected `Fetcher`. With a loopback
 * fetcher the entire observe -> judge -> attest pipeline runs with zero network,
 * which is how a verifier self-grades and how tests pin behavior.
 *
 * @example
 * ```ts
 * const qa = defineVerifier({ fetcher: loopback })
 * const verdict = await qa.verify('example.com')
 * // verdict.grade, verdict.ax.points, verdict.checks — all re-derivable
 * ```
 */
export function defineVerifier(config: VerifierConfig = {}): Verifier {
  const fetcher = config.fetcher
  const verifier = config.verifier ?? DEFAULT_VERIFIER
  const verifierVersion = config.version ?? DEFAULT_VERSION
  const checks = config.checks ?? defaultChecks
  const attestor = config.attestor

  function requireFetcher(): Fetcher {
    if (!fetcher) throw new Error('defineVerifier: a Fetcher is required to observe')
    return fetcher
  }

  async function observe(subject: string, opts?: ObserveOptions): Promise<EvidenceBundle> {
    return observeSurfaces(subject, requireFetcher(), {
      seed: config.seed ?? 0,
      ...(config.byteCap !== undefined ? { byteCap: config.byteCap } : {}),
      ...(opts ?? {}),
    })
  }

  function judgeBundle(evidence: EvidenceBundle, spec?: PinnedSpec): Verdict {
    return judge(evidence, {
      verifier,
      verifierVersion,
      mode: attestor ? 'remote' : 'local',
      checks,
      ...(spec ? { spec } : {}),
    })
  }

  async function attest(verdict: Verdict) {
    if (!attestor) throw new Error('defineVerifier: no attestor configured; run is local/advisory')
    return attestor.attest(verdict)
  }

  async function finalize(verdict: Verdict): Promise<Verdict> {
    if (!attestor) return verdict
    const attestation = await attestor.attest(verdict)
    return { ...verdict, mode: 'remote', attested: true, attestation }
  }

  async function verify(subject: string, opts?: ObserveOptions): Promise<Verdict> {
    const evidence = await observe(subject, opts)
    return finalize(judgeBundle(evidence))
  }

  async function verifyPinned(
    subject: string,
    spec: PinnedSpec,
    opts?: ObserveOptions
  ): Promise<Verdict> {
    // Anti-Goodhart gate: refuse BEFORE observing if the spec was tampered with.
    if (spec.expectedDigest !== undefined) {
      const actual = await digestPinnedSpec(spec)
      if (actual !== spec.expectedDigest) {
        throw new PinnedSpecMismatchError(spec.expectedDigest, actual)
      }
    }
    const evidence = await observe(subject, opts)
    return finalize(judgeBundle(evidence, spec))
  }

  async function self(): Promise<Verdict> {
    const subject = config.selfOrigin ?? 'https://autonomous-qa.self'
    return verify(subject)
  }

  return { observe, judge: judgeBundle, verify, verifyPinned, self, attest }
}

export { digestVerdict }
