/**
 * Calibration: record what a later review said about each decision, bin by
 * stated probability per judge and type, and read the floor that keeps the
 * error rate under a target.
 */

import { describe, it, expect } from 'vitest'
import { createMemoryProvider } from '../src/memory-provider.js'
import {
  createAdjudicator,
  DECISION_TYPE,
  type DecisionRecord,
  type Judge,
} from '../src/adjudicate.js'
import {
  recordReview,
  reliabilityTable,
  floorFor,
  agreesWithReview,
} from '../src/gate-calibration.js'

const judge: Judge = {
  id: 'stub',
  model: 'stub',
  version: 'v1',
  async judge(r) {
    return {
      verdict: 'same',
      candidateId: r.candidates[0]!.id,
      probability: 0.85,
      reason: '',
      fields: [],
      model: 'stub',
    }
  },
}

describe('calibration', () => {
  it('records a review on the decision record', async () => {
    const provider = createMemoryProvider({ mockEmbeddings: false })
    await provider.create('Noun', 'Payment', { name: 'Payment' })
    const adj = createAdjudicator({
      provider,
      judge,
      retrieve: async () => [{ id: 'Payment', score: 0.7 }],
    })
    const d = await adj.resolve({ noun: 'Noun', name: 'chargeback', source: 's' })
    const reviewed = await recordReview(provider, {
      decisionId: d.$id,
      correctTarget: 'Refund',
      by: 'audit',
      at: '2026-11-15',
    })
    expect(reviewed).toMatchObject({
      reviewOutcome: 'disagree',
      reviewTarget: 'Refund',
      reviewedBy: 'audit',
    })
    expect(await provider.get(DECISION_TYPE, d.$id)).toMatchObject({ reviewOutcome: 'disagree' })
    expect(agreesWithReview({ outcome: 'created', targetId: 'X' }, 'new')).toBe(true)
    expect(agreesWithReview({ outcome: 'escalated' }, 'none')).toBe(true)
  })

  it('bins reviewed decisions by stated probability and reads the floor', () => {
    const rec = (p: number, wrong: boolean, noun = 'Noun'): DecisionRecord =>
      ({
        $id: `d${Math.random()}`,
        noun,
        name: 'x',
        outcome: 'found',
        targetId: 'T',
        mechanism: 'judge',
        tier: 'judge',
        candidates: '',
        candidateSet: '',
        confidence: p,
        judgeProbability: p,
        judgeVersion: 'gemini-decisions@v1',
        reviewOutcome: wrong ? 'disagree' : 'agree',
        stepVersion: 'resolve-2',
        status: 'decided',
        decidedAt: '',
      } as DecisionRecord)
    // As the audit found: 0.5-0.6 wrong 4 in 10, 0.8-0.9 1 in 11, 0.9+ 1 in 20.
    const records = [
      ...Array.from({ length: 10 }, (_, i) => rec(0.55, i < 4)),
      ...Array.from({ length: 11 }, (_, i) => rec(0.85, i < 1)),
      ...Array.from({ length: 20 }, (_, i) => rec(0.95, i < 1)),
      rec(1, false),
    ]
    const table = reliabilityTable(records)
    expect(table.map((r) => [r.lower, r.decisions, r.wrong])).toEqual([
      [0.5, 10, 4],
      [0.8, 11, 1],
      [0.9, 21, 1],
    ])
    expect(table[0]!.errorRate).toBeCloseTo(0.4)
    expect(floorFor(table, { judge: 'gemini-decisions@v1', noun: 'Noun', maxErrorRate: 0.1 })).toBe(
      0.8
    )
    expect(
      floorFor(table, { judge: 'gemini-decisions@v1', noun: 'Noun', maxErrorRate: 0.05 })
    ).toBe(0.9)
    expect(
      floorFor(table, { judge: 'gemini-decisions@v1', noun: 'Verb', maxErrorRate: 0.1 })
    ).toBeNull()
  })

  it('the adjudicator exposes the floor in force per type', () => {
    const adj = createAdjudicator({
      provider: createMemoryProvider({ mockEmbeddings: false }),
      minProbability: 0.5,
      nouns: { Noun: { minProbability: 0.8 } },
    })
    expect(adj.settings('Noun').minProbability).toBe(0.8)
    expect(adj.settings('Verb').minProbability).toBe(0.5)
  })
})
