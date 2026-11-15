/**
 * autonomous-qa Entity Types (Nouns)
 *
 * The external-verification vocabulary as `ai-database` Nouns: Verifier,
 * Verdict, Attestation, MachineSurface, PinnedSpec. Each follows the Noun
 * pattern (properties, relationships, actions, events).
 *
 * @packageDocumentation
 */

import type { Noun } from 'ai-database'

/** The held-out grader of agent-first machine surfaces. */
export const Verifier: Noun = {
  singular: 'verifier',
  plural: 'verifiers',
  description: 'A held-out external grader of a subject’s published machine surfaces',
  properties: {
    name: { type: 'string', description: 'Verifier identity, e.g. api.qa' },
    version: { type: 'string', description: 'Verifier version' },
    mode: {
      type: 'string',
      description: 'remote = held-out third party (attestable); local = advisory',
      examples: ['remote', 'local'],
    },
    publicKey: {
      type: 'string',
      optional: true,
      description: 'base64 held-out signing public key',
    },
    axMax: { type: 'number', description: 'Maximum agent-experience score (default 10)' },
  },
  relationships: {
    verdicts: { type: 'Verdict[]', description: 'Verdicts this verifier has issued' },
  },
  actions: ['observe', 'judge', 'attest', 'verify', 'verifyPinned', 'self'],
  events: ['observed', 'judged', 'attested', 'verified'],
}

/** The graded, replayable, attestable verification artifact. */
export const Verdict: Noun = {
  singular: 'verdict',
  plural: 'verdicts',
  description: 'A graded verification of a subject, re-derivable from its own embedded evidence',
  properties: {
    subject: { type: 'string', description: 'Target origin that was graded' },
    grade: { type: 'string', description: 'Letter grade', examples: ['A+', 'A', 'B', 'C', 'D', 'F'] },
    axPoints: { type: 'number', description: 'Agent-experience score (0..axMax)' },
    verifiedAt: { type: 'string', description: 'ISO-8601 verification time' },
    seed: { type: 'number', description: 'Seed recorded so replays reproduce' },
    pass: { type: 'boolean', description: 'Did the subject clear the required bar / pinned spec' },
    gradeCaps: {
      type: 'string',
      array: true,
      optional: true,
      description: 'Honesty caps applied to the grade',
    },
    pinnedSpecDigest: {
      type: 'string',
      optional: true,
      description: 'Digest of the pinned spec this run was gated against',
    },
    attested: { type: 'boolean', description: 'Whether a held-out key signed this verdict' },
  },
  relationships: {
    verifier: { type: 'Verifier', description: 'The verifier that issued this verdict' },
    surfaces: { type: 'MachineSurface[]', description: 'Observed machine surfaces' },
    attestation: { type: 'Attestation', description: 'Signature over the verdict body' },
  },
  actions: ['issue', 'replay', 'attest', 'publish'],
  events: ['issued', 'replayed', 'attested', 'published'],
}

/** The cryptographic signature over a canonicalised verdict body. */
export const Attestation: Noun = {
  singular: 'attestation',
  plural: 'attestations',
  description: 'A held-out-key signature over a canonicalised verdict body',
  properties: {
    alg: { type: 'string', description: 'Signature algorithm', examples: ['Ed25519'] },
    publicKey: { type: 'string', description: 'base64 raw public key of the held-out key' },
    signature: { type: 'string', description: 'base64 signature over the verdict digest' },
    verdictDigest: { type: 'string', description: 'sha256 hex of the canonicalised verdict body' },
    signerKeyId: { type: 'string', optional: true, description: 'Stable id of the signing key' },
    issuedAt: { type: 'string', optional: true, description: 'ISO-8601 issue time' },
    authority: {
      type: 'string',
      optional: true,
      description: 'AuthorityBoundary the attestation is granted under',
    },
  },
  relationships: {
    verdict: { type: 'Verdict', description: 'The verdict this attestation signs' },
  },
  actions: ['sign', 'verify', 'revoke'],
  events: ['signed', 'verified', 'revoked'],
}

/** One machine-readable surface a subject publishes about itself. */
export const MachineSurface: Noun = {
  singular: 'machine-surface',
  plural: 'machine-surfaces',
  description: 'A machine-readable surface a subject publishes for agents to read',
  properties: {
    kind: {
      type: 'string',
      description: 'Surface kind',
      examples: ['llms.txt', 'agents.json', 'icp.json', 'openapi', 'mcp', 'offers-402'],
    },
    present: { type: 'boolean', description: 'Whether the surface responded' },
    valid: { type: 'boolean', optional: true, description: 'Whether the surface parsed' },
    status: { type: 'number', optional: true, description: 'HTTP status observed' },
  },
  actions: ['observe', 'validate'],
  events: ['observed', 'validated'],
}

/** The exact contract a pinned (consent-mode) run must satisfy. */
export const PinnedSpec: Noun = {
  singular: 'pinned-spec',
  plural: 'pinned-specs',
  description: 'A digest-gated contract the verifier must satisfy; the anti-Goodhart bar',
  properties: {
    name: { type: 'string', description: 'Spec name' },
    version: { type: 'string', description: 'Spec version' },
    expectedDigest: {
      type: 'string',
      optional: true,
      description: 'sha256 of the spec; the verifier refuses if the supplied spec differs',
    },
  },
  relationships: {
    requirements: { type: 'PinnedRequirement[]', description: 'Surface/endpoint/ax-floor requirements' },
  },
  actions: ['pin', 'gate', 'evaluate'],
  events: ['pinned', 'gated', 'evaluated'],
}

/** All autonomous-qa entity definitions. */
export const VerificationEntities = {
  Verifier,
  Verdict,
  Attestation,
  MachineSurface,
  PinnedSpec,
} as const
