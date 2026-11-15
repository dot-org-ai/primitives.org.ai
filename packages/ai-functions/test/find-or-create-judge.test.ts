/**
 * The judge in the gate core: a typed decision over the top-k candidates, and
 * the guardrails that turn a doubtful one into an escalation.
 */

import { describe, it, expect, vi } from 'vitest'
import {
  decide,
  collect,
  rankCandidates,
  DEFAULT_JUDGE_POLICY,
  type Evidence,
  type FindPorts,
  type GateCandidate,
  type Judgment,
} from '../src/find-or-create.js'

const candidates: GateCandidate[] = [
  { id: 'Invoice', score: 0.71, exact: false },
  { id: 'Payment', score: 0.74, exact: false },
  { id: 'Receipt', score: 0.69, exact: false },
]

function evidence(judgment: Judgment | null, extra: Partial<Evidence> = {}): Evidence {
  return { mode: 'asymmetric-match', candidates, band: null, ratification: null, judgment, ...extra }
}

const same = (candidateId: string, probability = 0.9): Judgment => ({
  kind: 'same',
  candidateId,
  probability,
  reason: 'same definition',
  fields: ['definition'],
})

describe('decide with a judgment', () => {
  it('links to the candidate the judge picked', () => {
    expect(decide(evidence(same('Invoice')))).toEqual({
      kind: 'link',
      canonical: 'Invoice',
      mechanism: 'judge',
      confidence: 0.9,
    })
  })

  it('mints when the judge says none of these', () => {
    const v = decide(evidence({ kind: 'none', probability: 0.8, reason: 'no match', fields: [] }))
    expect(v).toMatchObject({ kind: 'mint', mechanism: 'judge-none' })
  })

  it('a none into a closed pool escalates', () => {
    const v = decide(
      evidence({ kind: 'none', probability: 0.8, reason: 'no match', fields: [] }, { closedPool: true })
    )
    expect(v).toMatchObject({ kind: 'quarantine', mechanism: 'closed-pool' })
  })

  it('escalates when the judge is unsure, and never mints', () => {
    const v = decide(evidence({ kind: 'unsure', probability: 0.4, reason: 'two fit', fields: [] }))
    expect(v).toMatchObject({ kind: 'quarantine', mechanism: 'judge-unsure' })
  })

  it('an id the judge was not shown is unsure (escalates)', () => {
    const v = decide(evidence(same('Refund')))
    expect(v).toMatchObject({ kind: 'quarantine', mechanism: 'judge-invalid-candidate' })
  })

  it('a pick ranked below k is unsure', () => {
    const v = decide(evidence(same('Receipt'), { judgePolicy: { ...DEFAULT_JUDGE_POLICY, k: 2 } }))
    expect(v).toMatchObject({ kind: 'quarantine', mechanism: 'judge-rank-guard' })
  })

  it('a pick scored below the floor is unsure', () => {
    const v = decide(
      evidence(same('Receipt'), { judgePolicy: { ...DEFAULT_JUDGE_POLICY, sameFloor: 0.7 } })
    )
    expect(v).toMatchObject({ kind: 'quarantine', mechanism: 'judge-score-guard' })
  })

  it('a verdict below the probability floor is unsure, for same and for none', () => {
    const policy = { ...DEFAULT_JUDGE_POLICY, minProbability: 0.7 }
    expect(decide(evidence(same('Invoice', 0.6), { judgePolicy: policy }))).toMatchObject({
      kind: 'quarantine',
      mechanism: 'judge-low-probability',
    })
    expect(
      decide(
        evidence({ kind: 'none', probability: 0.6, reason: '', fields: [] }, { judgePolicy: policy })
      )
    ).toMatchObject({ kind: 'quarantine', mechanism: 'judge-low-probability' })
  })

  it('a failed judgment escalates with its cause', () => {
    for (const cause of ['error', 'budget', 'unavailable'] as const) {
      const v = decide(evidence({ kind: 'failed', cause, reason: 'x' }))
      expect(v).toMatchObject({ kind: 'quarantine', mechanism: `judge-${cause}` })
    }
  })

  it('an exact match still wins over any judgment', () => {
    const v = decide({
      ...evidence({ kind: 'none', probability: 1, reason: '', fields: [] }),
      candidates: [{ id: 'Invoice', score: 1, exact: true }],
    })
    expect(v).toMatchObject({ kind: 'link', mechanism: 'exact' })
  })

  it('ranks best first with ties broken by id', () => {
    expect(
      rankCandidates([
        { id: 'b', score: 0.5, exact: false },
        { id: 'a', score: 0.5, exact: false },
        { id: 'c', score: 0.9, exact: false },
      ]).map((c) => c.id)
    ).toEqual(['c', 'a', 'b'])
  })
})

function ports(over: Partial<FindPorts> = {}): FindPorts {
  return {
    exact: async () => null,
    lexical: async () => [],
    vector: async () =>
      Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, score: 0.5 + i / 100, exact: false })),
    thresholds: () => null,
    ...over,
  }
}

describe('collect with a judge port', () => {
  const input = { text: 'bill', noun: 'Noun', mode: 'asymmetric-match' as const }

  it('shows the judge the top k, best first, when the band is uncalibrated', async () => {
    const judge = vi.fn(async (): Promise<Judgment> => same('c11'))
    const ev = await collect(input, ports({ judge, judgePolicy: () => ({ ...DEFAULT_JUDGE_POLICY, k: 3 }) }))
    expect(judge).toHaveBeenCalledOnce()
    const shown = judge.mock.calls[0]![1] as GateCandidate[]
    expect(shown.map((c) => c.id)).toEqual(['c11', 'c10', 'c9'])
    expect(decide(ev)).toMatchObject({ kind: 'link', canonical: 'c11', mechanism: 'judge' })
  })

  it('does not call the judge on an exact hit', async () => {
    const judge = vi.fn(async (): Promise<Judgment> => same('c1'))
    const ev = await collect(input, ports({ judge, exact: async () => ({ id: 'x', score: 1, exact: true }) }))
    expect(judge).not.toHaveBeenCalled()
    expect(decide(ev)).toMatchObject({ kind: 'link', canonical: 'x', mechanism: 'exact' })
  })

  it('does not call the judge when nothing was retrieved (greenfield mint)', async () => {
    const judge = vi.fn(async (): Promise<Judgment> => same('c1'))
    const ev = await collect(input, ports({ judge, vector: async () => [] }))
    expect(judge).not.toHaveBeenCalled()
    expect(decide(ev)).toMatchObject({ kind: 'mint', mechanism: 'greenfield' })
  })

  it('with a calibrated band, judges only the judge band', async () => {
    const judge = vi.fn(async (): Promise<Judgment> => same('c11'))
    const auto = await collect(input, ports({ judge, thresholds: () => ({ autoLink: 0.6, judgeFloor: 0.5 }) }))
    expect(judge).not.toHaveBeenCalled()
    expect(decide(auto)).toMatchObject({ kind: 'link', mechanism: 'auto-link' })
    const banded = await collect(input, ports({ judge, thresholds: () => ({ autoLink: 0.9, judgeFloor: 0.5 }) }))
    expect(judge).toHaveBeenCalledOnce()
    expect(decide(banded)).toMatchObject({ kind: 'link', mechanism: 'judge' })
  })

  it('a judge that throws counts as failed and escalates', async () => {
    const ev = await collect(
      input,
      ports({
        judge: async () => {
          throw new Error('503 from upstream')
        },
      })
    )
    expect(decide(ev)).toMatchObject({ kind: 'quarantine', mechanism: 'judge-error' })
  })

  it('the judge takes precedence over the single-candidate ratifier', async () => {
    const ratify = vi.fn(async () => ({ accept: true, confidence: 1 }))
    const judge = vi.fn(async (): Promise<Judgment> => ({ kind: 'none', probability: 0.9, reason: '', fields: [] }))
    const ev = await collect(input, ports({ judge, ratify }))
    expect(ratify).not.toHaveBeenCalled()
    expect(decide(ev)).toMatchObject({ kind: 'mint', mechanism: 'judge-none' })
  })
})
