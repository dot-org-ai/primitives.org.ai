/**
 * Canonicalisation + digest — the substrate under attestation and the
 * anti-Goodhart pinned-spec gate.
 *
 * Determinism is the whole point: `canonicalJson` must serialise the same
 * value to the same bytes on every machine, so `sha256Hex(canonicalJson(x))`
 * is a stable content address. Object keys are sorted; `undefined` object
 * fields are dropped (so `exactOptionalPropertyTypes` omissions don't perturb
 * the digest); arrays keep order.
 */

import type { EvidenceBundle, PinnedSpec, Verdict } from './types.js'

/**
 * Deterministic JSON: object keys sorted lexicographically, `undefined` fields
 * omitted, no incidental whitespace. Arrays are order-preserving.
 */
export function canonicalJson(value: unknown): string {
  return serialize(value)
}

function serialize(value: unknown): string {
  if (value === null) return 'null'
  const t = typeof value
  if (t === 'number') return Number.isFinite(value as number) ? String(value) : 'null'
  if (t === 'boolean') return (value as boolean) ? 'true' : 'false'
  if (t === 'string') return JSON.stringify(value)
  if (t === 'bigint') return JSON.stringify((value as bigint).toString())
  if (Array.isArray(value)) {
    return '[' + value.map((v) => serialize(v === undefined ? null : v)).join(',') + ']'
  }
  if (t === 'object') {
    const obj = value as Record<string, unknown>
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort()
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + serialize(obj[k])).join(',') + '}'
  }
  // functions / symbols / undefined -> not representable
  return 'null'
}

/**
 * sha256 hex over a UTF-8 string, via Web Crypto (Node 18+ / Workers / browser).
 * Async because SubtleCrypto is async; there is no sync path we are willing to
 * ship a second hash implementation for.
 */
export async function sha256Hex(text: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) {
    throw new Error('WebCrypto SubtleCrypto is unavailable; a Fetcher-injected host must provide it')
  }
  const data = new TextEncoder().encode(text)
  const digest = await subtle.digest('SHA-256', data)
  return toHex(new Uint8Array(digest))
}

function toHex(bytes: Uint8Array): string {
  let out = ''
  for (const b of bytes) out += b.toString(16).padStart(2, '0')
  return out
}

/**
 * Digest of an evidence bundle, excluding non-deterministic fields
 * (`elapsedMs`) and the digest field itself. This is what replay pins on.
 */
export async function digestEvidence(bundle: EvidenceBundle): Promise<string> {
  const stripped = {
    subject: bundle.subject,
    observedAt: bundle.observedAt,
    seed: bundle.seed,
    observations: bundle.observations.map((o) => {
      const { elapsedMs: _drop, ...rest } = o
      return rest
    }),
  }
  return sha256Hex(canonicalJson(stripped))
}

/**
 * Digest of a pinned spec, excluding its own `expectedDigest`. Equality of this
 * value with `spec.expectedDigest` is the anti-Goodhart gate.
 */
export async function digestPinnedSpec(spec: PinnedSpec): Promise<string> {
  const { expectedDigest: _drop, ...rest } = spec
  return sha256Hex(canonicalJson(rest))
}

/** Digest of a verdict body, excluding the attestation it will carry. */
export async function digestVerdict(verdict: Verdict): Promise<string> {
  const { attestation: _a, attested: _b, ...body } = verdict
  return sha256Hex(canonicalJson(body))
}
