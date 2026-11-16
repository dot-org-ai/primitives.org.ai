/**
 * Adjudicated find-or-create, offline: stub judges and a stub retriever.
 * Every outcome path, the guardrails, decision records, and reruns.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createAdjudicator,
  createMemoryProvider,
  createTsvProvider,
  decisionId,
  DECISION_TYPE,
  type DecisionRecord,
  type Judge,
  type JudgeDecision,
  type JudgeRequest,
  type Proposal,
} from '../src/index.js'

type Provider = ReturnType<typeof createMemoryProvider>

const POOL = [
  { id: 'Payment', name: 'Payment', definition: 'Money moved from a payer to a payee' },
  { id: 'Invoice', name: 'Invoice', definition: 'A bill sent to a customer' },
  { id: 'Refund', name: 'Refund', definition: 'Money returned to a payer' },
  {
    id: 'EmailAddress',
    name: 'Email address',
    definition: 'Where email is delivered',
    alsoRecordedAs: 'mailbox, e-mail',
  },
]

async function seed(provider: Provider) {
  for (const { id, ...data } of POOL) await provider.create('Noun', id, data)
}

/** A retriever that ranks the whole pool by a fixed score table. */
const SCORES: Record<string, number> = {
  Payment: 0.74,
  Invoice: 0.71,
  Refund: 0.69,
  EmailAddress: 0.4,
}
const retrieve = async (_p: Proposal, k: number) =>
  Object.entries(SCORES)
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k)

function judgeOf(
  answer: (r: JudgeRequest) => Partial<JudgeDecision> | Error,
  estimateUsd = 0
): Judge & { calls: JudgeRequest[] } {
  const calls: JudgeRequest[] = []
  return {
    id: 'stub:judge',
    model: 'stub-model',
    version: 'v1',
    calls,
    estimateUsd: () => estimateUsd,
    async judge(r) {
      calls.push(r)
      const a = answer(r)
      if (a instanceof Error) throw a
      return {
        verdict: 'unsure',
        probability: 0.9,
        reason: 'stub reason',
        fields: ['proposal.definition', 'candidate.definition'],
        model: 'stub-model',
        usage: { inputTokens: 100, outputTokens: 10, costUsd: estimateUsd },
        latencyMs: 5,
        ...a,
      }
    },
  }
}

const charge: Proposal = {
  noun: 'Noun',
  name: 'charge',
  definition: 'A payment taken from a card',
  context: { product: 'Stripe Payments', verb: 'create' },
  source: 'product:stripe-payments',
}

describe('createAdjudicator', () => {
  let provider: Provider
  beforeEach(async () => {
    provider = createMemoryProvider({ mockEmbeddings: false })
    await seed(provider)
  })

  it('found by exact key, without retrieval or judge', async () => {
    const judge = judgeOf(() => ({ verdict: 'none' }))
    const adj = createAdjudicator({ provider, judge, retrieve })
    const r = await adj.resolve({ noun: 'Noun', name: 'Invoice record', id: 'Invoice' })
    expect(r).toMatchObject({
      outcome: 'found',
      targetId: 'Invoice',
      tier: 'key',
      mechanism: 'exact',
    })
    expect(judge.calls).toHaveLength(0)
  })

  it('found by normalised name and by alias', async () => {
    const adj = createAdjudicator({
      provider,
      judge: judgeOf(() => ({ verdict: 'none' })),
      retrieve,
    })
    expect(await adj.resolve({ noun: 'Noun', name: 'email-address' })).toMatchObject({
      outcome: 'found',
      targetId: 'EmailAddress',
      tier: 'name',
    })
    expect(await adj.resolve({ noun: 'Noun', name: 'E-mail' })).toMatchObject({
      outcome: 'found',
      targetId: 'EmailAddress',
      tier: 'alias',
    })
  })

  it('found by the judge among the candidates, shown with context, ranks and scores', async () => {
    const judge = judgeOf(() => ({ verdict: 'same', candidateId: 'Payment', probability: 0.88 }))
    const adj = createAdjudicator({ provider, judge, retrieve, k: 3 })
    const r = await adj.resolve(charge)
    expect(r).toMatchObject({
      outcome: 'found',
      targetId: 'Payment',
      tier: 'judge',
      mechanism: 'judge',
      targetRank: 1,
      targetScore: 0.74,
      judgeVerdict: 'same',
      judgeCandidate: 'Payment',
      judgeProbability: 0.88,
      judgeModel: 'stub-model',
      judgeVersion: 'stub:judge@v1',
      status: 'decided',
    })
    const req = judge.calls[0]!
    expect(req.proposal).toEqual({
      name: 'charge',
      definition: 'A payment taken from a card',
      context: charge.context,
    })
    expect(req.candidates.map((c) => [c.id, c.rank, c.score])).toEqual([
      ['Payment', 1, 0.74],
      ['Invoice', 2, 0.71],
      ['Refund', 3, 0.69],
    ])
    expect(req.candidates[0]!.definition).toBe('Money moved from a payer to a payee')
  })

  it('created when the judge says none of these; the new record is persisted', async () => {
    const adj = createAdjudicator({
      provider,
      judge: judgeOf(() => ({ verdict: 'none', probability: 0.8 })),
      retrieve,
    })
    const r = await adj.resolve({
      ...charge,
      name: 'Payout',
      id: 'Payout',
      definition: 'Money sent to a seller',
    })
    expect(r).toMatchObject({
      outcome: 'created',
      targetId: 'Payout',
      mechanism: 'judge-none',
      tier: 'judge',
    })
    expect(await provider.get('Noun', 'Payout')).toMatchObject({
      name: 'Payout',
      definition: 'Money sent to a seller',
    })
  })

  it('escalated, never minted, when the judge is unsure', async () => {
    const adj = createAdjudicator({
      provider,
      judge: judgeOf(() => ({ verdict: 'unsure', probability: 0.4 })),
      retrieve,
    })
    const r = await adj.resolve({ ...charge, id: 'Charge' })
    expect(r).toMatchObject({ outcome: 'escalated', mechanism: 'judge-unsure', status: 'open' })
    expect(r.targetId).toBeUndefined()
    expect(await provider.get('Noun', 'Charge')).toBeNull()
  })

  it('a candidate id the judge was not shown escalates', async () => {
    const adj = createAdjudicator({
      provider,
      judge: judgeOf(() => ({ verdict: 'same', candidateId: 'Chargeback' })),
      retrieve,
    })
    expect(await adj.resolve(charge)).toMatchObject({
      outcome: 'escalated',
      mechanism: 'judge-invalid-candidate',
    })
  })

  it('a same below the score floor or the probability floor escalates', async () => {
    const pick = judgeOf(() => ({ verdict: 'same', candidateId: 'Refund', probability: 0.6 }))
    expect(
      await createAdjudicator({ provider, judge: pick, retrieve, sameFloor: 0.7 }).resolve(charge)
    ).toMatchObject({ outcome: 'escalated', mechanism: 'judge-score-guard' })
    expect(
      await createAdjudicator({ provider, judge: pick, retrieve, minProbability: 0.75 }).resolve({
        ...charge,
        name: 'charge2',
      })
    ).toMatchObject({ outcome: 'escalated', mechanism: 'judge-low-probability' })
  })

  it('a judge error escalates; no judge escalates', async () => {
    const failing = judgeOf(() => new Error('upstream 503'))
    expect(
      await createAdjudicator({ provider, judge: failing, retrieve }).resolve(charge)
    ).toMatchObject({
      outcome: 'escalated',
      mechanism: 'judge-error',
      judgeVerdict: 'failed-error',
    })
    expect(
      await createAdjudicator({ provider, retrieve }).resolve({ ...charge, name: 'other' })
    ).toMatchObject({
      outcome: 'escalated',
      mechanism: 'judge-unavailable',
    })
  })

  it('stops judging at the budget and escalates the rest', async () => {
    const judge = judgeOf(() => ({ verdict: 'same', candidateId: 'Payment' }), 0.1)
    const adj = createAdjudicator({ provider, judge, retrieve, maxUsd: 0.25 })
    const outcomes = []
    for (const name of ['a1', 'a2', 'a3', 'a4'])
      outcomes.push((await adj.resolve({ ...charge, name })).mechanism)
    expect(outcomes).toEqual(['judge', 'judge', 'judge-budget', 'judge-budget'])
    expect(judge.calls).toHaveLength(2)
    expect(adj.stats()).toMatchObject({ judgeCalls: 2, budgetRefusals: 2 })
    expect(adj.stats().judgeCostUsd).toBeCloseTo(0.2)
  })

  it('nothing retrieved: created as greenfield without a judge call', async () => {
    const judge = judgeOf(() => ({ verdict: 'same', candidateId: 'Payment' }))
    const adj = createAdjudicator({ provider, judge, retrieve: async () => [] })
    expect(await adj.resolve({ noun: 'Noun', name: 'Webhook', id: 'Webhook' })).toMatchObject({
      outcome: 'created',
      mechanism: 'greenfield',
    })
    expect(judge.calls).toHaveLength(0)
  })

  it('writes a decision record for every outcome through the provider', async () => {
    const answers: Record<string, Partial<JudgeDecision>> = {
      charge: { verdict: 'same', candidateId: 'Payment' },
      payout: { verdict: 'none' },
      dispute: { verdict: 'unsure' },
    }
    const adj = createAdjudicator({
      provider,
      judge: judgeOf((r) => answers[r.proposal.name]!),
      retrieve,
      now: () => 'T',
    })
    await adj.resolve({ noun: 'Noun', name: 'charge' })
    await adj.resolve({ noun: 'Noun', name: 'payout', id: 'Payout' })
    await adj.resolve({ noun: 'Noun', name: 'dispute' })
    await adj.resolve({ noun: 'Noun', name: 'Invoice' })
    const rows = (await provider.list(DECISION_TYPE)) as unknown as DecisionRecord[]
    expect(rows.map((r) => [r.name, r.outcome, r.mechanism]).sort()).toEqual([
      ['Invoice', 'found', 'exact'],
      ['charge', 'found', 'judge'],
      ['dispute', 'escalated', 'judge-unsure'],
      ['payout', 'created', 'judge-none'],
    ])
    const charged = rows.find((r) => r.name === 'charge')!
    expect(charged.candidates).toBe(
      'Payment@0.7400; Invoice@0.7100; Refund@0.6900; EmailAddress@0.4000'
    )
    expect(charged.judgeFields).toBe('proposal.definition, candidate.definition')
    expect(charged.decidedAt).toBe('T')
  })

  describe('reruns are idempotent', () => {
    it('a found decision is reused: the judge is not called again', async () => {
      const judge = judgeOf(() => ({ verdict: 'same', candidateId: 'Payment' }))
      const first = await createAdjudicator({ provider, judge, retrieve }).resolve(charge)
      const again = await createAdjudicator({ provider, judge, retrieve }).resolve(charge)
      expect(judge.calls).toHaveLength(1)
      expect(again).toMatchObject({
        outcome: 'found',
        targetId: 'Payment',
        reused: true,
        judgeCalled: false,
      })
      expect(again.$id).toBe(first.$id)
      expect((await provider.list(DECISION_TYPE)).length).toBe(1)
    })

    it('a created decision is reused: nothing is minted twice', async () => {
      const judge = judgeOf(() => ({ verdict: 'none' }))
      const p = { ...charge, name: 'Payout', id: 'Payout' }
      await createAdjudicator({ provider, judge, retrieve }).resolve(p)
      const again = await createAdjudicator({ provider, judge, retrieve }).resolve(p)
      expect(again).toMatchObject({ outcome: 'created', targetId: 'Payout', reused: true })
      expect(judge.calls).toHaveLength(1)
      expect((await provider.list('Noun')).filter((n) => n['name'] === 'Payout')).toHaveLength(1)
    })

    it('an escalation with the same candidate set is not judged again; a changed set is', async () => {
      const judge = judgeOf(() => ({ verdict: 'unsure' }))
      await createAdjudicator({ provider, judge, retrieve }).resolve(charge)
      const again = await createAdjudicator({ provider, judge, retrieve }).resolve(charge)
      expect(judge.calls).toHaveLength(1)
      expect(again).toMatchObject({
        outcome: 'escalated',
        mechanism: 'judge-unsure',
        reused: true,
        judgeCalled: false,
      })

      const fewer = async (p: Proposal, k: number) => (await retrieve(p, k)).slice(0, 2)
      await createAdjudicator({ provider, judge, retrieve: fewer }).resolve(charge)
      expect(judge.calls).toHaveLength(2)
    })

    it('an escalation a person has decided is left alone', async () => {
      const judge = judgeOf(() => ({ verdict: 'unsure' }))
      await createAdjudicator({ provider, judge, retrieve }).resolve(charge)
      await provider.update(DECISION_TYPE, decisionId(charge), {
        status: 'decided',
        targetId: 'Payment',
      })
      const again = await createAdjudicator({
        provider,
        judge: judgeOf(() => ({ verdict: 'none' })),
        retrieve,
      }).resolve(charge)
      expect(again).toMatchObject({ status: 'decided', targetId: 'Payment', reused: true })
    })
  })

  it('with the TSV store, decisions land in Decision.tsv', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'aidb-adjudicate-'))
    const tsv = createTsvProvider({ dir, timestamps: false })
    for (const { id, ...data } of POOL) await tsv.create('Noun', id, data)
    const adj = createAdjudicator({
      provider: tsv,
      judge: judgeOf(() => ({ verdict: 'same', candidateId: 'Payment', probability: 0.9 })),
      retrieve,
      now: () => '2026-11-15T00:00:00.000Z',
    })
    await adj.resolve(charge)
    const text = await readFile(join(dir, 'Decision.tsv'), 'utf8')
    const [header, row] = text.trimEnd().split('\n')
    const cols = header!.split('\t')
    const cells = Object.fromEntries(cols.map((c, i) => [c, row!.split('\t')[i]]))
    expect(cells).toMatchObject({
      id: decisionId(charge),
      outcome: 'found',
      targetId: 'Payment',
      judgeVerdict: 'same',
      judgeReason: 'stub reason',
      stepVersion: 'resolve-2',
    })
    // The outcome columns come first, and numbers read back as numbers.
    expect(cols.slice(0, 5)).toEqual(['id', 'status', 'noun', 'name', 'outcome'])
    const back = await tsv.get(DECISION_TYPE, decisionId(charge))
    expect(back?.['judgeProbability']).toBe(0.9)
    expect(back?.['targetRank']).toBe(1)
  })
})

describe('nameMatch: judge', () => {
  it('a name hit goes to the judge as candidate 1 instead of linking', async () => {
    const provider = createMemoryProvider({ mockEmbeddings: false })
    await seed(provider)
    const judge = judgeOf(() => ({ verdict: 'none', probability: 0.8 }))
    const adj = createAdjudicator({ provider, judge, retrieve, nameMatch: 'judge', dryRun: true })
    const r = await adj.resolve({
      noun: 'Noun',
      name: 'Invoice',
      context: { product: 'a parking API' },
    })
    expect(judge.calls[0]!.candidates[0]).toMatchObject({ id: 'Invoice', rank: 1, score: 1 })
    expect(r).toMatchObject({ outcome: 'created', nameHit: 'name:Invoice', tier: 'judge' })
    // an exact key still links without the judge
    const k = await adj.resolve({ noun: 'Noun', name: 'whatever', id: 'Refund' })
    expect(k).toMatchObject({ outcome: 'found', tier: 'key' })
    expect(judge.calls).toHaveLength(1)
  })
})
