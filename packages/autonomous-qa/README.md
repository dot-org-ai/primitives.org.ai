# autonomous-qa

![Stability: Experimental](https://img.shields.io/badge/stability-experimental-red)

The primitive definition of **external, agent-first verification and attestation**.

An autonomous verifier grades a subject *only* from the machine surfaces the subject itself publishes — `llms.txt`, `agents.json`, `icp.json`, OpenAPI, an MCP declaration, HTTP 402 offers — re-derives the grade from observed evidence, and signs the derivation with a **held-out key**. It never trusts a self-report of "we're green."

The design premise is Goodhart-resistance: *a fleet whose reward is "verifier-green" will attack the verifier before it fixes the product.* So the verifier is a pure pipeline whose output carries its own evidence, and the anti-cheat surface is structural, not a heuristic:

- **observe → judge → attest.** `observe` is the only impure step (network, via an injectable `Fetcher`). `judge` is pure: same evidence → same verdict, always. `attest` signs the canonicalised verdict with a key the subject does not hold.
- **replay.** A `Verdict` embeds the `EvidenceBundle` it was judged from. Re-run `judge(verdict.evidence)` and you get byte-identical checks. A fleet cannot argue with a verdict; the evidence is *in* the verdict.
- **pinned specs.** A `PinnedSpec` carries an `expectedDigest`. If the spec supplied at probe time does not hash to that digest, the verifier **refuses before observing** — a fleet cannot quietly swap in a weaker bar.
- **honesty caps.** A surface that is *present but does not parse* caps the grade — claims-vs-behavior mismatch is punished, not ignored.

This package is the **interface/definition** primitive: the concepts, the ports, a reference pure judge, and a reference client. [`api.qa`](https://api.qa) is its **managed instance** — same contract and verdict shape, plus the held-out Ed25519 key, richer behavioral probes, and politeness/cooldown machinery.

## Installation

```bash
pnpm add autonomous-qa
```

## Quick Start

### Read a managed verdict (api.qa)

```typescript
import { Client } from 'autonomous-qa'

const qa = Client() // defaults to https://api.qa
const verdict = await qa.verify('stripe.com')

if (verdict.attested && verdict.pass) {
  console.log(verdict.grade, verdict.ax.points, '/', verdict.ax.max)
}
```

The client only *reads* verdicts a managed instance publishes — it never judges. A consumer can therefore never confuse "I graded you" with "the held-out third party graded you."

### Run the reference verifier (zero-network via an injected Fetcher)

```typescript
import { defineVerifier } from 'autonomous-qa'

const qa = defineVerifier({ fetcher: myFetcher })
const verdict = await qa.verify('example.com')
// verdict.grade, verdict.ax, verdict.checks, verdict.evidence — all re-derivable
```

### Pinned (consent) mode — the anti-Goodhart gate

```typescript
import { defineVerifier, digestPinnedSpec, PinnedSpecMismatchError } from 'autonomous-qa'

const spec = {
  $type: 'PinnedSpec' as const,
  name: 'agent-ready',
  version: '1',
  requirements: [
    { id: 'floor', kind: 'ax-floor' as const, minScore: 8 },
    { id: 'agents', kind: 'surface' as const, surface: 'agents.json', must: 'valid' as const },
  ],
}
spec.expectedDigest = await digestPinnedSpec(spec)

try {
  const verdict = await qa.verifyPinned('example.com', spec)
} catch (e) {
  if (e instanceof PinnedSpecMismatchError) {
    // the spec supplied is not the spec agreed to — nothing ran
  }
}
```

## Core Concepts

| Concept | What it is |
|---|---|
| **`Verifier`** | The observe → judge → attest port. `defineVerifier(config)` builds a reference one. |
| **`Verdict`** | The deliverable: grade + AX score + every check + the evidence + (remote) signature. Self-contained and replayable. |
| **`Attestation`** | A held-out-key signature over the canonicalised verdict body. `mode: 'remote'` verdicts are attestable; `mode: 'local'` (self-run) verdicts are advisory and never signed. |
| **`PinnedSpec`** | A digest-gated contract the run must satisfy. `expectedDigest` is the refuse-if-tampered gate. |
| **`MachineSurface`** | One machine-readable surface the subject publishes (`llms.txt`, `agents.json`, …). |
| **`EvidenceBundle` / `Observation`** | What the verifier observed. The unit of evidence the pure judge weighs. |

### The pipeline (ports)

```
observe(subject)  ->  EvidenceBundle   (impure — injected Fetcher)
judge(evidence)   ->  Verdict          (PURE — same in, same out)
attest(verdict)   ->  Attestation      (held-out key; remote runs only)
```

`Verifier` also offers `verify()` (the whole pipeline), `verifyPinned()` (consent mode), and `self()` (grade the verifier against its own surfaces, via loopback).

## Composition with the other primitives

A verdict is a small, portable fact — *"held-out third party graded subject X at grade G under spec digest D, signed by key K."* Three other primitives already have a slot shaped exactly like that.

### 1. services-as-software / business-as-code — outcome verification

`business-as-code/finance`'s `OutcomeContract` settles on a `ProofPredicate`, one arm of which is `External({ verifier, spec })`. An autonomous verifier **is** that external verifier; a passing, attested verdict **is** the `ProofOfResult`.

```typescript
import { asExternalPredicate, toProofOfResult } from 'autonomous-qa'

// settle the contract only when the verifier passes the subject against `spec`
const predicate = asExternalPredicate(spec) // -> External({ verifier: 'autonomous-qa', spec })

// later, turn a passing attested verdict into settlement proof
const proof = toProofOfResult(verdict, 'contract:123') // throws unless remote + attested + pass
```

`toProofOfResult` admits **only** a `remote`, `attested`, passing verdict — an unverifiable claim (or a `local` self-run) can never settle a contract.

### 2. authority — grant-bound attestation

An attestation is only worth its **boundary**. `grantBoundAttestation` binds a verdict's signing key to an `AuthorityBoundaryRef` from `business-as-code/finance`. The default is `self-only`: an autonomous verifier attests to *machine-surface facts*, not to any licensed professional judgment — unless a stronger boundary (e.g. `cpa-attest`) is explicitly granted to its key.

```typescript
import { grantBoundAttestation } from 'autonomous-qa'

const grant = grantBoundAttestation(verdict)                 // boundary: 'self-only'
const licensed = grantBoundAttestation(verdict, 'cpa-attest') // when the signer holds the license
```

### 3. hypothesis-evidence — a verdict as evidence

`observe`/`judge` is literally evidence-gathering and weighing. `asEvidence` reframes a verdict as a single piece of `Evidence` for the hypothesis *"subject X is agent-ready"*, with the AX score as the confidence signal (`points / max`).

```typescript
import { asEvidence } from 'autonomous-qa'

const evidence = asEvidence(verdict)
// { $type: 'Evidence', hypothesis, stance: 'supports' | 'refutes', confidence, source }
```

## Public API

**Reference verifier:** `defineVerifier`, `judge`, `defaultChecks`, `axScoreOf`, `gradeOf`, `digestVerdict`, `PinnedSpecMismatchError`
**Managed-instance client:** `Client`
**Canonicalisation substrate:** `canonicalJson`, `sha256Hex`, `digestEvidence`, `digestPinnedSpec`
**Composition:** `VERIFIER_REF`, `asExternalPredicate`, `toProofOfResult`, `grantBoundAttestation`, `asEvidence`
**Entities (Nouns):** `VerifierNoun`, `VerdictNoun`, `AttestationNoun`, `MachineSurfaceNoun`, `PinnedSpecNoun`, `VerificationEntities`
**Types:** `Verifier`, `Verdict`, `Attestation`, `PinnedSpec`, `MachineSurfaceKind`, `SurfacePresence`, `Observation`, `EvidenceBundle`, `CheckResult`, `AXScore`, `Grade`, `Fetcher`, `Observer`, `Judge`, `Attestor`, `VerifierConfig`, `CheckCatalog`, `ClientConfig`, `VerifierClient`, …

## Managed instance: api.qa

`api.qa` implements this contract:

- `GET api.qa/{domain}` → the published `Verdict` for a subject
- `GET api.qa/self` → the verifier's own self-grade
- `POST api.qa/verify` → a pinned/consent-mode run

It adds what a definition primitive deliberately leaves out: the held-out Ed25519 signing key, full behavioral endpoint probing, and per-domain politeness/cooldown. The reference judge here records `endpoint` pinned requirements as `skip` — they are a managed-instance capability.

## Architecture

```
Machine surfaces  →  observe()  →  EvidenceBundle  →  judge()  →  Verdict  →  attest()  →  Attestation
 (subject's own)     (impure)       (digested)         (pure)     (graded)     (held-out key)   (signed)
                                        │                                                          │
                                        └──────────────  replay: judge(evidence)  ────────────────┘
```

## License

MIT
