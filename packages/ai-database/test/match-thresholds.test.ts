/**
 * Find thresholds and the judge-floor band: configurable per type and
 * globally, with the embedder's calibrated defaults beneath both.
 */

import { describe, it, expect } from 'vitest'
import { parseSchema } from '../src/schema/parse.js'
import { matchBand, DEFAULT_FIND_THRESHOLD } from '../src/schema/fuzzy-gate.js'
import { calibrateThreshold, scorePairs } from '../src/embedding.js'
import type { MatchingConfig } from '../src/embedding.js'
import type { ParsedSchema } from '../src/types.js'

function parsed(
  def: Record<string, Record<string, unknown>>,
  matching?: MatchingConfig
): ParsedSchema {
  const schema = parseSchema(def as never)
  if (matching) (schema as ParsedSchema & { matching?: MatchingConfig }).matching = matching
  return schema
}

const NOUN = { name: 'string' }

describe('matchBand precedence', () => {
  it('defaults to 0.75 with a collapsed band', () => {
    expect(DEFAULT_FIND_THRESHOLD).toBe(0.75)
    expect(matchBand(parsed({ Noun: NOUN }), ['Noun'])).toEqual({
      autoLink: 0.75,
      judgeFloor: 0.75,
    })
  })

  it("uses the embedder's calibrated thresholds when nothing else is set", () => {
    const status = { source: 'provider' as const, thresholds: { find: 0.86, judgeFloor: 0.78 } }
    expect(matchBand(parsed({ Noun: NOUN }), ['Noun'], undefined, status)).toEqual({
      autoLink: 0.86,
      judgeFloor: 0.78,
    })
  })

  it('global matching config wins over the embedder', () => {
    const status = { source: 'provider' as const, thresholds: { find: 0.86, judgeFloor: 0.78 } }
    const schema = parsed({ Noun: NOUN }, { find: 0.9, judgeFloor: 0.8 })
    expect(matchBand(schema, ['Noun'], undefined, status)).toEqual({
      autoLink: 0.9,
      judgeFloor: 0.8,
    })
  })

  it('per-type matching config wins over global', () => {
    const schema = parsed(
      { Noun: NOUN, Verb: NOUN },
      { find: 0.9, judgeFloor: 0.8, types: { Verb: { find: 0.95, judgeFloor: 0.85 } } }
    )
    expect(matchBand(schema, ['Verb'])).toEqual({ autoLink: 0.95, judgeFloor: 0.85 })
    expect(matchBand(schema, ['Noun'])).toEqual({ autoLink: 0.9, judgeFloor: 0.8 })
  })

  it("the type's own $fuzzyThreshold and $judgeFloor win over config", () => {
    const schema = parsed(
      { Noun: { ...NOUN, $fuzzyThreshold: 0.7, $judgeFloor: 0.6 } },
      { find: 0.9, judgeFloor: 0.8 }
    )
    expect(matchBand(schema, ['Noun'])).toEqual({ autoLink: 0.7, judgeFloor: 0.6 })
  })

  it('a field-level threshold wins over everything', () => {
    const schema = parsed({ Noun: { ...NOUN, $fuzzyThreshold: 0.7 } }, { find: 0.9 })
    expect(matchBand(schema, ['Noun'], 0.95).autoLink).toBe(0.95)
  })

  it('an embedder that declares itself uncalibrated gives no band (escalate)', () => {
    const status = { source: 'provider' as const, thresholds: null }
    expect(matchBand(parsed({ Noun: NOUN }), ['Noun'], undefined, status)).toBeNull()
    // Configured thresholds still apply.
    const schema = parsed({ Noun: NOUN }, { find: 0.9, judgeFloor: 0.8 })
    expect(matchBand(schema, ['Noun'], undefined, status)).toEqual({
      autoLink: 0.9,
      judgeFloor: 0.8,
    })
  })

  it('the judge floor never exceeds the find threshold', () => {
    const schema = parsed({ Noun: NOUN }, { find: 0.7, judgeFloor: 0.9 })
    expect(matchBand(schema, ['Noun'])).toEqual({ autoLink: 0.7, judgeFloor: 0.7 })
  })
})

describe('calibrateThreshold', () => {
  it('finds the cut that separates cleanly separable pairs', () => {
    const pairs = [
      ...[0.91, 0.88, 0.95, 0.9].map((score) => ({ score, same: true })),
      ...[0.5, 0.62, 0.7, 0.55, 0.6].map((score) => ({ score, same: false })),
    ]
    const c = calibrateThreshold(pairs)
    expect(c.threshold).toBeGreaterThan(0.7)
    expect(c.threshold).toBeLessThan(0.88)
    expect(c.balancedAccuracy).toBe(1)
    expect(c.band.find).toBeLessThanOrEqual(0.88)
    expect(c.band.judgeFloor).toBeLessThanOrEqual(c.band.find)
    expect(c.same.n).toBe(4)
    expect(c.different.n).toBe(5)
    expect(c.same.min).toBe(0.88)
  })

  it('widens overlapping distributions into an escalation band', () => {
    const pairs = [
      ...[0.95, 0.9, 0.85, 0.8, 0.72].map((score) => ({ score, same: true })),
      ...[0.4, 0.5, 0.6, 0.78, 0.82].map((score) => ({ score, same: false })),
    ]
    const c = calibrateThreshold(pairs, { maxFalseLink: 0, maxMissedSame: 0 })
    // Nothing different auto-links; nothing same falls below the floor.
    expect(c.band.find).toBeGreaterThan(0.82)
    expect(c.band.judgeFloor).toBeLessThan(0.72)
    expect(c.balancedAccuracy).toBeLessThan(1)
  })

  it('needs both classes', () => {
    expect(() => calibrateThreshold([{ score: 0.9, same: true }])).toThrow()
  })

  it('scorePairs embeds each distinct text once', async () => {
    const seen: string[][] = []
    const scores = await scorePairs(
      {
        async embedTexts(texts) {
          seen.push(texts)
          return { embeddings: texts.map((t) => (t.startsWith('a') ? [1, 0] : [0, 1])) }
        },
      },
      [
        { a: 'apple', b: 'apricot', same: true },
        { a: 'apple', b: 'banana', same: false },
      ]
    )
    expect(seen).toEqual([['apple', 'apricot', 'banana']])
    expect(scores).toEqual([
      { score: 1, same: true },
      { score: 0, same: false },
    ])
  })
})
