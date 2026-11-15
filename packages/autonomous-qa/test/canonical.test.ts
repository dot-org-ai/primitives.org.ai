import { describe, it, expect } from 'vitest'
import { canonicalJson, sha256Hex, digestPinnedSpec } from '../src/canonical.js'
import type { PinnedSpec } from '../src/types.js'

describe('canonicalJson', () => {
  it('sorts object keys deterministically', () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}')
    expect(canonicalJson({ a: 2, b: 1 })).toBe('{"a":2,"b":1}')
  })

  it('drops undefined fields (exactOptionalPropertyTypes-safe)', () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}')
  })

  it('preserves array order and nesting', () => {
    expect(canonicalJson({ x: [3, 1, 2], y: { z: true } })).toBe('{"x":[3,1,2],"y":{"z":true}}')
  })

  it('is stable across key insertion order', () => {
    const a = canonicalJson({ one: { c: 1, a: 2, b: 3 }, two: [{ y: 1, x: 2 }] })
    const b = canonicalJson({ two: [{ x: 2, y: 1 }], one: { b: 3, a: 2, c: 1 } })
    expect(a).toBe(b)
  })
})

describe('sha256Hex', () => {
  it('is deterministic', async () => {
    const a = await sha256Hex('hello')
    const b = await sha256Hex('hello')
    expect(a).toBe(b)
    expect(a).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('digestPinnedSpec', () => {
  it('ignores the expectedDigest field (self-referential gate)', async () => {
    const base: PinnedSpec = {
      $type: 'PinnedSpec',
      name: 'x',
      version: '1',
      requirements: [{ id: 'r1', kind: 'ax-floor', minScore: 5 }],
    }
    const withDigest: PinnedSpec = { ...base, expectedDigest: 'anything' }
    expect(await digestPinnedSpec(base)).toBe(await digestPinnedSpec(withDigest))
  })
})
