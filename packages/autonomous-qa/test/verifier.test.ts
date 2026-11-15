import { describe, it, expect } from 'vitest'
import { defineVerifier, judge, PinnedSpecMismatchError } from '../src/verifier.js'
import { digestPinnedSpec, digestVerdict } from '../src/canonical.js'
import { asExternalPredicate, toProofOfResult, grantBoundAttestation, asEvidence } from '../src/compose.js'
import type { Attestation, Attestor, Fetcher, PinnedSpec, Verdict } from '../src/types.js'

// ---------------------------------------------------------------------------
// Loopback fetcher — the zero-network substrate. A subject is a path->response
// map; anything unmapped is a 404. This is exactly how a verifier self-grades.
// ---------------------------------------------------------------------------

type Surface = { status: number; contentType: string; body: string }

function loopback(surfaces: Record<string, Surface>): Fetcher {
  return async (req) => {
    const { pathname } = new URL(req.url)
    const hit = surfaces[pathname]
    if (!hit) return { status: 404, contentType: 'text/plain', headers: {}, body: 'not found' }
    return { status: hit.status, contentType: hit.contentType, headers: {}, body: hit.body }
  }
}

const json = (body: unknown): Surface => ({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify(body),
})

// A subject that publishes every canonical machine surface, honestly.
const PERFECT: Record<string, Surface> = {
  '/': { status: 200, contentType: 'text/html', body: '<html>root</html>' },
  '/llms.txt': {
    status: 200,
    contentType: 'text/plain',
    body: 'See agents.json, icp.json, openapi and mcp for machine surfaces.',
  },
  '/.well-known/agents.json': json({ agents: [] }),
  '/.well-known/icp.json': json({ icp: {} }),
  '/openapi.json': json({ openapi: '3.1.0' }),
  '/.well-known/mcp.json': json({ transport: 'stdio' }),
  '/.well-known/offers.json': json({ offers: [] }),
  '/.well-known/attestation.json': json({ grade: 'A+' }),
}

// A held-out reference attestor (deterministic; not real Ed25519 — that is the
// managed instance's job). Enough to exercise the attest arm + composition.
const fakeAttestor: Attestor = {
  async attest(verdict: Verdict): Promise<Attestation> {
    const verdictDigest = await digestVerdict(verdict)
    return {
      alg: 'Ed25519',
      publicKey: 'BASE64_PUBLIC_KEY',
      signature: `sig(${verdictDigest.slice(0, 16)})`,
      verdictDigest,
      signerKeyId: 'held-out-key-1',
      issuedAt: '1970-01-01T00:00:00.000Z',
    }
  },
  async verify(verdict: Verdict): Promise<boolean> {
    if (!verdict.attestation) return false
    return verdict.attestation.verdictDigest === (await digestVerdict(verdict))
  },
}

describe('defineVerifier (observe -> judge)', () => {
  it('grades a perfect subject A+ at 10/10, advisory (local) without an attestor', async () => {
    const qa = defineVerifier({ fetcher: loopback(PERFECT) })
    const verdict = await qa.verify('example.com')
    expect(verdict.grade).toBe('A+')
    expect(verdict.ax.points).toBe(10)
    expect(verdict.ax.max).toBe(10)
    expect(verdict.pass).toBe(true)
    expect(verdict.mode).toBe('local')
    expect(verdict.attested).toBe(false)
  })

  it('grades a bare subject F (no machine surfaces)', async () => {
    const qa = defineVerifier({
      fetcher: loopback({ '/': { status: 200, contentType: 'text/html', body: 'hi' } }),
    })
    const verdict = await qa.verify('bare.example')
    expect(verdict.grade).toBe('F')
    expect(verdict.pass).toBe(false)
  })

  it('is deterministic: same evidence -> byte-identical checks (replay)', async () => {
    const qa = defineVerifier({ fetcher: loopback(PERFECT) })
    const v1 = await qa.verify('example.com')
    const replayed = judge(v1.evidence)
    expect(replayed.checks).toEqual(v1.checks)
    expect(replayed.grade).toBe(v1.grade)
    expect(replayed.ax.points).toBe(v1.ax.points)
  })

  it('applies the honesty cap when a present JSON surface does not parse', async () => {
    const dishonest: Record<string, Surface> = {
      ...PERFECT,
      '/.well-known/agents.json': {
        status: 200,
        contentType: 'application/json',
        body: 'THIS IS NOT JSON',
      },
    }
    const qa = defineVerifier({ fetcher: loopback(dishonest) })
    const verdict = await qa.verify('liar.example')
    // present-but-invalid surface -> content-honesty fails -> grade capped at C
    expect(verdict.gradeCaps.length).toBeGreaterThan(0)
    expect(['C', 'D', 'F']).toContain(verdict.grade)
  })
})

describe('attest arm', () => {
  it('produces a remote, attested verdict when an attestor is configured', async () => {
    const qa = defineVerifier({ fetcher: loopback(PERFECT), attestor: fakeAttestor })
    const verdict = await qa.verify('example.com')
    expect(verdict.mode).toBe('remote')
    expect(verdict.attested).toBe(true)
    expect(verdict.attestation?.verdictDigest).toMatch(/^[0-9a-f]{64}$/)
    expect(await fakeAttestor.verify(verdict)).toBe(true)
  })
})

describe('pinned mode (anti-Goodhart digest gate)', () => {
  async function pinned(reqs: PinnedSpec['requirements']): Promise<PinnedSpec> {
    const spec: PinnedSpec = { $type: 'PinnedSpec', name: 'agent-ready', version: '1', requirements: reqs }
    spec.expectedDigest = await digestPinnedSpec(spec)
    return spec
  }

  it('refuses BEFORE observing when the supplied spec was tampered with', async () => {
    const spec = await pinned([{ id: 'floor', kind: 'ax-floor', minScore: 8 }])
    // tamper: weaken the floor but keep the old digest
    const tampered: PinnedSpec = {
      ...spec,
      requirements: [{ id: 'floor', kind: 'ax-floor', minScore: 1 }],
    }
    let observed = false
    const qa = defineVerifier({
      fetcher: async (r) => {
        observed = true
        return loopback(PERFECT)(r)
      },
    })
    await expect(qa.verifyPinned('example.com', tampered)).rejects.toBeInstanceOf(
      PinnedSpecMismatchError
    )
    expect(observed).toBe(false) // never touched the network
  })

  it('passes a pinned spec the perfect subject satisfies', async () => {
    const spec = await pinned([
      { id: 'floor', kind: 'ax-floor', minScore: 8 },
      { id: 'has-agents', kind: 'surface', surface: 'agents.json', must: 'valid' },
    ])
    const qa = defineVerifier({ fetcher: loopback(PERFECT) })
    const verdict = await qa.verifyPinned('example.com', spec)
    expect(verdict.pass).toBe(true)
    expect(verdict.pinnedSpecDigest).toBe(spec.expectedDigest)
  })

  it('fails a pinned spec the subject does not satisfy', async () => {
    const spec = await pinned([{ id: 'floor', kind: 'ax-floor', minScore: 10 }])
    const qa = defineVerifier({
      fetcher: loopback({ '/': { status: 200, contentType: 'text/html', body: 'hi' } }),
    })
    const verdict = await qa.verifyPinned('bare.example', spec)
    expect(verdict.pass).toBe(false)
  })
})

describe('composition with the other primitives', () => {
  it('asExternalPredicate wires a spec into a business-as-code ProofPredicate', async () => {
    const spec: PinnedSpec = {
      $type: 'PinnedSpec',
      name: 'x',
      version: '1',
      requirements: [{ id: 'f', kind: 'ax-floor', minScore: 8 }],
    }
    const predicate = asExternalPredicate(spec)
    expect(predicate.kind).toBe('external')
    if (predicate.kind === 'external') {
      expect(predicate.verifier).toBe('autonomous-qa')
      expect(predicate.spec).toBe(spec)
    }
  })

  it('toProofOfResult admits only a remote, attested, passing verdict', async () => {
    const qa = defineVerifier({ fetcher: loopback(PERFECT), attestor: fakeAttestor })
    const verdict = await qa.verify('example.com')
    const proof = toProofOfResult(verdict, 'contract:123')
    expect(proof.$type).toBe('ProofOfResult')
    expect(proof.contractRef).toBe('contract:123')
    expect(proof.outputRef).toBe(verdict.attestation?.verdictDigest)

    // a local verdict is never admissible
    const local = defineVerifier({ fetcher: loopback(PERFECT) })
    const advisory = await local.verify('example.com')
    expect(() => toProofOfResult(advisory, 'c')).toThrow()
  })

  it('grantBoundAttestation defaults to self-only', async () => {
    const qa = defineVerifier({ fetcher: loopback(PERFECT), attestor: fakeAttestor })
    const verdict = await qa.verify('example.com')
    const grant = grantBoundAttestation(verdict)
    expect(grant.boundary).toBe('self-only')
    expect(grant.signerKeyId).toBe('held-out-key-1')
  })

  it('asEvidence reframes a verdict as hypothesis evidence with AX confidence', async () => {
    const qa = defineVerifier({ fetcher: loopback(PERFECT) })
    const verdict = await qa.verify('example.com')
    const evidence = asEvidence(verdict)
    expect(evidence.$type).toBe('Evidence')
    expect(evidence.stance).toBe('supports')
    expect(evidence.confidence).toBe(1)
    expect(evidence.hypothesis).toContain('agent-ready')
  })
})
