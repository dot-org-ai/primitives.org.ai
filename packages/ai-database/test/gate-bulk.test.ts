/**
 * What the cascades needed from the gate and worked around: a closed choice
 * among a proposal's own options (given, or its nearest k), a directed
 * choice, retrieval limited per proposal, vectors held outside the provider,
 * and a bulk run over a closed pool. Offline (stub judges), on real local
 * stores: memory, SQLite (node:sqlite), Postgres (PGlite) and TSV files.
 */

import { describe, it, expect } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMemoryProvider } from '../src/memory-provider.js'
import { createTsvProvider } from '../src/tsv-provider.js'
import { createSqliteProvider, createSyncSqliteExecutor } from '../src/sqlite-store.js'
import { PostgresProvider, bootstrapSchema } from '../src/pg-adapter.js'
import {
  createAdjudicator,
  decisionId,
  directedOptions,
  vectorRetriever,
  DECISION_TYPE,
  type DirectedRelation,
  type Judge,
  type JudgeDecision,
  type JudgeRequest,
  type Proposal,
} from '../src/adjudicate.js'
import type { DBProvider } from '../src/schema/provider.js'
import { nodeSqliteDatabase } from './helpers/local-stores.js'
import { createPglite, pgliteExecutor } from './helpers/rows-read.js'

const STORES: Array<[string, () => Promise<DBProvider>]> = [
  ['memory', async () => createMemoryProvider({ mockEmbeddings: false })],
  [
    'SQLite',
    async () =>
      createSqliteProvider({ executor: createSyncSqliteExecutor(await nodeSqliteDatabase()) }),
  ],
  [
    'Postgres',
    async () => {
      const executor = pgliteExecutor(await createPglite())
      await bootstrapSchema(executor, { withVector: false })
      return new PostgresProvider({ executor })
    },
  ],
  [
    'TSV files',
    async () =>
      createTsvProvider({ dir: mkdtempSync(join(tmpdir(), 'aidb-bulk-')), timestamps: false }),
  ],
]

const NOUNS = [
  { id: 'Contract', name: 'Contract', definition: 'An agreement two parties are bound by' },
  { id: 'Invoice', name: 'Invoice', definition: 'A bill sent to a customer' },
  { id: 'Payment', name: 'Payment', definition: 'Money moved from a payer to a payee' },
  { id: 'Customer', name: 'Customer', definition: 'A party that buys', alsoRecordedAs: 'client' },
  { id: 'Shipment', name: 'Shipment', definition: 'Goods in transit to a recipient' },
]
/** Vectors held outside the provider: one axis per noun, so the nearest is plain to read. */
const AXES: Record<string, number[]> = {
  Contract: [1, 0, 0, 0, 0],
  Invoice: [0, 1, 0, 0, 0],
  Payment: [0, 0.6, 0.8, 0, 0],
  Customer: [0, 0, 0, 1, 0],
  Shipment: [0, 0, 0, 0, 1],
}

async function seed(p: DBProvider) {
  for (const { id, ...data } of NOUNS) await p.create('Noun', id, data)
}

function judgeOf(
  answer: (r: JudgeRequest) => Partial<JudgeDecision> | Error | Promise<Partial<JudgeDecision>>,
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
      const a = await answer(r)
      if (a instanceof Error) throw a
      return {
        verdict: 'unsure',
        probability: 0.9,
        reason: 'stub',
        fields: [],
        model: 'stub-model',
        usage: { inputTokens: 10, outputTokens: 1, costUsd: estimateUsd },
        ...a,
      }
    },
  }
}
const pick = (id: string) => () => ({ verdict: 'same' as const, candidateId: id })
const now = () => '2026-11-16'

const RELATIONS: DirectedRelation[] = [
  { id: 'hasPart', means: (a, b) => `${a} is made up of ${b}` },
  { id: 'belongsTo', means: (a, b) => `each ${a} is held under one ${b}` },
  { id: 'relatedTo', means: (a, b) => `${a} and ${b} are related`, symmetric: true },
]

for (const [store, make] of STORES) {
  describe(`on ${store}`, () => {
    it('a proposal chooses among its own options, with its own question, in a type that is otherwise matched', async () => {
      const provider = await make()
      await seed(provider)
      const judge = judgeOf(pick('Invoice'))
      const adj = createAdjudicator({ provider, judge, now, minProbability: 0.8 })
      const p: Proposal = {
        noun: 'Noun',
        name: 'sales bills',
        definition: 'Bills raised for goods sold',
        source: 'task:1',
        closedPool: true,
        choice: {
          options: [
            { id: 'Invoice', name: 'Invoice', definition: 'A bill', score: 0.91 },
            { id: 'Payment', name: 'Payment', context: { alsoRecordedAs: 'remittance' } },
          ],
          instructions: 'Which noun covers the proposal, even when the proposal is narrower?',
          noneLabel: 'None of these covers it',
        },
      }
      const r = await adj.resolve(p)
      expect(r).toMatchObject({
        outcome: 'found',
        targetId: 'Invoice',
        mode: 'choice',
        mechanism: 'choice',
        retrievedBy: 'proposal',
        candidates: 'Invoice@0.9100; Payment@0.0000',
        targetRank: 1,
        targetScore: 0.91,
      })
      expect(judge.calls[0]!.question).toEqual({
        kind: 'choice',
        instructions: 'Which noun covers the proposal, even when the proposal is narrower?',
        noneLabel: 'None of these covers it',
      })
      expect(judge.calls[0]!.candidates).toEqual([
        { id: 'Invoice', name: 'Invoice', definition: 'A bill', rank: 1, score: 0.91 },
        {
          id: 'Payment',
          name: 'Payment',
          context: { alsoRecordedAs: 'remittance' },
          rank: 2,
          score: 0,
        },
      ])
      // the record is in the store, and a rerun reuses it without the judge
      const stored = await provider.get(DECISION_TYPE, decisionId(p))
      expect(stored).toMatchObject({
        outcome: 'found',
        targetId: 'Invoice',
        retrievedBy: 'proposal',
      })
      const again = await createAdjudicator({ provider, judge, now, minProbability: 0.8 }).resolve(
        p
      )
      expect(again.reused).toBe(true)
      expect(judge.calls).toHaveLength(1)
      // a found option taken off the proposal's list no longer stands
      const narrowed = await adj.resolve({
        ...p,
        choice: { options: [{ id: 'Payment' }, { id: 'Customer' }] },
      })
      expect(narrowed).toMatchObject({ reused: false, staleBecause: 'target missing' })
    })

    it("options: 'retrieved' asks a closed-choice question about the proposal's nearest k, a name match first", async () => {
      const provider = await make()
      await seed(provider)
      const judge = judgeOf(pick('Payment'))
      const adj = createAdjudicator({
        provider,
        judge,
        now,
        retrieve: vectorRetriever({
          pool: Object.entries(AXES),
          query: () => [0, 0.7, 0.7, 0.1, 0],
        }),
        nouns: {
          Noun: {
            mode: 'choice',
            k: 3,
            choice: { options: 'retrieved', instructions: 'Which noun covers it?' },
          },
        },
      })
      const r = await adj.resolve({ noun: 'Noun', name: 'card charge', closedPool: true })
      expect(judge.calls[0]!.candidates.map((c) => c.id)).toEqual([
        'Payment',
        'Invoice',
        'Customer',
      ])
      expect(judge.calls[0]!.candidates[0]).toMatchObject({
        name: 'Payment',
        definition: 'Money moved from a payer to a payee',
        rank: 1,
      })
      expect(judge.calls[0]!.candidates[2]!.context).toEqual({ aliases: 'client' })
      expect(judge.calls[0]!.question).toMatchObject({
        kind: 'choice',
        instructions: 'Which noun covers it?',
      })
      expect(r).toMatchObject({
        outcome: 'found',
        targetId: 'Payment',
        retrievedBy: 'custom',
        targetRank: 1,
      })
      expect(r.candidates).toMatch(/^Payment@0\.\d{4}; Invoice@0\.\d{4}; Customer@0\.\d{4}$/)

      // a name match is option 1 at score 1, whatever retrieval says
      await adj.resolve({ noun: 'Noun', name: 'Shipments', source: 'x', closedPool: true })
      expect(judge.calls[1]!.candidates[0]).toMatchObject({ id: 'Shipment', rank: 1, score: 1 })
      expect(judge.calls[1]!.candidates).toHaveLength(3)
    })

    it('allow limits what a proposal may meet before the nearest k are taken, on every path', async () => {
      const provider = await make()
      await seed(provider)
      const judge = judgeOf(() => ({ verdict: 'none' }))
      const seen: string[][] = []
      const adj = createAdjudicator({
        provider,
        judge,
        now,
        k: 2,
        nameMatch: 'judge',
        // a proposal from the finance desk may only meet finance nouns
        allow: (p, id) => p.context?.['desk'] !== 'finance' || ['Invoice', 'Payment'].includes(id),
        retrieve: async (p, k, filter) => {
          const hits = await vectorRetriever({
            pool: Object.entries(AXES),
            query: () => [1, 0.5, 0.4, 0.9, 0.8],
          })(p, k, filter)
          seen.push(hits.map((h) => h.id))
          return hits
        },
      })
      const free = await adj.resolve({ noun: 'Noun', name: 'thing', closedPool: true })
      const fin = await adj.resolve({
        noun: 'Noun',
        name: 'thing',
        source: 'finance',
        context: { desk: 'finance' },
        closedPool: true,
      })
      // unfiltered: the two nearest of five; filtered: the two nearest it may meet, not "two of the top two"
      expect(seen[0]).toEqual(['Contract', 'Customer'])
      expect(seen[1]).toEqual(['Payment', 'Invoice'])
      expect(free.candidates).toMatch(/^Contract@.*; Customer@/)
      expect(fin.candidates).toMatch(/^Payment@.*; Invoice@/)
      // a name match it may not meet is not a match
      const named = await adj.resolve({
        noun: 'Noun',
        name: 'Customer',
        source: 'finance',
        context: { desk: 'finance' },
        closedPool: true,
      })
      expect(named.nameHit).toBeUndefined()
      expect(named.candidates).not.toContain('Customer')
      // and a closed choice over the whole pool offers only what it may meet
      const choice = createAdjudicator({
        provider,
        judge,
        now,
        allow: (_p, id) => id !== 'Shipment',
        nouns: { Noun: { mode: 'choice' } },
      })
      await choice.resolve({ noun: 'Noun', name: 'anything', source: 'choice' })
      expect(
        judge.calls
          .at(-1)!
          .candidates.map((c) => c.id)
          .sort()
      ).toEqual(['Contract', 'Customer', 'Invoice', 'Payment'])
      // nothing it may meet: the judge is not asked
      const calls = judge.calls.length
      const none = await createAdjudicator({
        provider,
        judge,
        now,
        allow: () => false,
        nouns: { Noun: { mode: 'choice' } },
      }).resolve({ noun: 'Noun', name: 'anything', source: 'nothing' })
      expect(none).toMatchObject({ outcome: 'escalated', mechanism: 'choice-no-options' })
      expect(judge.calls).toHaveLength(calls)
    })

    it('a directed choice records the relation and its direction; its options are not pool records', async () => {
      const provider = await make()
      const judge = judgeOf((r) =>
        r.proposal.name.includes('Invoice')
          ? { verdict: 'same', candidateId: 'B_belongsTo_A', probability: 0.93 }
          : { verdict: 'same', candidateId: 'A_relatedTo_B', probability: 0.88 }
      )
      const adj = createAdjudicator({
        provider,
        judge,
        now,
        minProbability: 0.8,
        nouns: {
          Relation: { mode: 'choice', choice: { relations: RELATIONS, noneLabel: 'None' } },
        },
      })
      const p: Proposal = {
        noun: 'Relation',
        name: 'A = Customer, B = Invoice',
        source: 'rel:1',
        closedPool: true,
      }
      const r = await adj.resolve(p)
      expect(judge.calls[0]!.candidates.map((c) => c.id)).toEqual([
        'A_hasPart_B',
        'B_hasPart_A',
        'A_belongsTo_B',
        'B_belongsTo_A',
        'A_relatedTo_B',
      ])
      expect(judge.calls[0]!.candidates[3]!.definition).toBe('each B is held under one A')
      expect(r).toMatchObject({
        outcome: 'found',
        targetId: 'B_belongsTo_A',
        relation: 'belongsTo',
        direction: 'reverse',
        retrievedBy: 'relations',
      })
      expect(await provider.get(DECISION_TYPE, decisionId(p))).toMatchObject({
        relation: 'belongsTo',
        direction: 'reverse',
      })
      // no Relation record exists, and the decision still stands on a rerun
      expect(await provider.list('Relation')).toEqual([])
      expect((await adj.resolve(p)).reused).toBe(true)
      expect(judge.calls).toHaveLength(1)
      const sym = await adj.resolve({ ...p, name: 'A = Contract, B = Customer', source: 'rel:2' })
      expect(sym).toMatchObject({ relation: 'relatedTo', direction: 'forward' })
      // the same options, labelled with the proposal's own names
      expect(directedOptions(RELATIONS.slice(0, 1), 'Order', 'Line').map((o) => o.id)).toEqual([
        'Order_hasPart_Line',
        'Line_hasPart_Order',
      ])
    })

    it('resolveMany decides a list side by side: bounded, one decision per identity, one failure does not stop the rest', async () => {
      const provider = await make()
      await seed(provider)
      let inFlight = 0
      let most = 0
      const judge = judgeOf(async (r) => {
        inFlight++
        most = Math.max(most, inFlight)
        await new Promise((done) => setTimeout(done, 5))
        inFlight--
        if (r.proposal.name === 'broken') throw new Error('upstream 500')
        return { verdict: 'same', candidateId: r.candidates[0]!.id }
      })
      const adj = createAdjudicator({
        provider,
        judge,
        now,
        k: 2,
        retrieve: vectorRetriever({
          pool: Object.entries(AXES),
          query: (p) => AXES[p.context?.['near'] ?? ''],
        }),
      })
      const near = ['Contract', 'Invoice', 'Payment', 'Customer', 'Shipment']
      const proposals: Proposal[] = Array.from({ length: 20 }, (_, i) => ({
        noun: 'Noun',
        name: `term ${i}`,
        source: `row:${i}`,
        context: { near: near[i % 5]! },
      }))
      proposals.push({ ...proposals[3]! }) // the same proposal twice
      proposals.push({
        noun: 'Noun',
        name: 'broken',
        source: 'row:b',
        context: { near: 'Invoice' },
      })
      const seen: number[] = []
      const run = await adj.resolveMany(proposals, {
        concurrency: 4,
        onDecision: (_r, i, total) => {
          seen.push(total)
          expect(i).toBeLessThan(total)
        },
      })
      expect(run).toMatchObject({ decided: 21, duplicates: 1, failed: 0 })
      expect(most).toBeGreaterThan(1)
      expect(most).toBeLessThanOrEqual(4)
      expect(seen).toHaveLength(21)
      expect(run.results).toHaveLength(22)
      expect(run.results.slice(0, 20).map((r) => r.targetId)).toEqual(
        Array.from({ length: 20 }, (_, i) => near[i % 5])
      )
      expect(run.results[20]).toMatchObject({
        targetId: 'Customer',
        reused: true,
        judgeCalled: false,
      })
      // a judge that throws is an open escalation, recorded, and the others are decided
      expect(run.results[21]).toMatchObject({ outcome: 'escalated', judgeVerdict: 'failed-error' })
      expect(judge.calls).toHaveLength(21)
      // every decision is in the store; the pool did not grow
      expect((await provider.list(DECISION_TYPE, { limit: 100 })).length).toBe(21)
      expect((await provider.list('Noun', { limit: 100 })).length).toBe(5)
      // a rerun is answered from the records
      const again = await adj.resolveMany(proposals.slice(0, 21), { concurrency: 4 })
      expect(again.results.every((r) => r.reused)).toBe(true)
      expect(judge.calls).toHaveLength(21)
    })
  })
}

describe('resolveMany, whatever the store', () => {
  it('never mints: a "none" in a bulk run escalates even when the proposal did not say closedPool', async () => {
    const provider = createMemoryProvider({ mockEmbeddings: false })
    await seed(provider)
    const adj = createAdjudicator({
      provider,
      judge: judgeOf(() => ({ verdict: 'none', probability: 0.95 })),
      now,
      retrieve: async () => [{ id: 'Invoice', score: 0.5 }],
    })
    const run = await adj.resolveMany([{ noun: 'Noun', name: 'parking space' }])
    expect(run.results[0]).toMatchObject({ outcome: 'escalated' })
    expect((await provider.list('Noun', { limit: 100 })).length).toBe(5)
  })

  it('a proposal whose store call throws is returned as not decided, and nothing is recorded for it', async () => {
    const inner = createMemoryProvider({ mockEmbeddings: false })
    await seed(inner)
    const provider = new Proxy(inner, {
      get(target, prop, receiver) {
        if (prop === 'create')
          return (type: string, id: string | undefined, data: Record<string, unknown>) => {
            if (type === DECISION_TYPE && data['name'] === 'cursed')
              throw new TypeError('disk full')
            return target.create(type, id, data)
          }
        return Reflect.get(target, prop, receiver)
      },
    })
    const adj = createAdjudicator({
      provider,
      judge: judgeOf(pick('Invoice')),
      now,
      retrieve: async () => [{ id: 'Invoice', score: 0.5 }],
    })
    const run = await adj.resolveMany([
      { noun: 'Noun', name: 'bill' },
      { noun: 'Noun', name: 'cursed' },
      { noun: 'Noun', name: 'receipt' },
    ])
    expect(run).toMatchObject({ decided: 2, failed: 1 })
    expect(run.results[1]).toMatchObject({
      outcome: 'escalated',
      status: 'open',
      mechanism: 'not-decided',
      error: 'TypeError',
      reason: 'disk full',
    })
    expect(run.results[0]!.targetId).toBe('Invoice')
    expect(run.results[2]!.targetId).toBe('Invoice')
  })

  it('judge calls side by side cannot pass the budget together', async () => {
    const provider = createMemoryProvider({ mockEmbeddings: false })
    await seed(provider)
    const judge = judgeOf(async () => {
      await new Promise((done) => setTimeout(done, 5))
      return { verdict: 'same', candidateId: 'Invoice' }
    }, 0.4)
    const adj = createAdjudicator({
      provider,
      judge,
      now,
      maxUsd: 1,
      retrieve: async () => [{ id: 'Invoice', score: 0.5 }],
    })
    const run = await adj.resolveMany(
      Array.from({ length: 6 }, (_, i) => ({ noun: 'Noun', name: `bill ${i}` })),
      { concurrency: 6 }
    )
    // two calls of $0.40 fit under $1; a third in flight with them would not
    expect(judge.calls).toHaveLength(2)
    expect(adj.stats()).toMatchObject({ judgeCalls: 2, budgetRefusals: 4 })
    expect(adj.stats().judgeCostUsd).toBeLessThanOrEqual(1)
    expect(run.results.filter((r) => r.mechanism === 'judge-budget')).toHaveLength(4)
  })

  it('two resolve calls in flight for one proposal share one decision', async () => {
    const provider = createMemoryProvider({ mockEmbeddings: false })
    await seed(provider)
    const judge = judgeOf(async () => {
      await new Promise((done) => setTimeout(done, 5))
      return { verdict: 'same', candidateId: 'Invoice' }
    })
    const adj = createAdjudicator({
      provider,
      judge,
      now,
      retrieve: async () => [{ id: 'Invoice', score: 0.5 }],
    })
    const p: Proposal = { noun: 'Noun', name: 'bill', source: 'product:x' }
    const [a, b] = await Promise.all([adj.resolve(p), adj.resolve(p)])
    expect(judge.calls).toHaveLength(1)
    expect(a).toMatchObject({ targetId: 'Invoice', reused: false })
    expect(b).toMatchObject({ targetId: 'Invoice', reused: true })
  })
})

describe('vectorRetriever', () => {
  const proposal: Proposal = { noun: 'Noun', name: 'x' }
  it("ranks by cosine whatever the vectors' lengths, keeps pool order on ties, and filters before the top k", async () => {
    const retrieve = vectorRetriever({
      pool: [
        ['a', [10, 0]],
        ['b', [0.1, 0]],
        ['c', [0, 3]],
        ['d', [1, 1]],
      ],
      query: () => [2, 0],
    })
    expect((await retrieve(proposal, 3)).map((h) => h.id)).toEqual(['a', 'b', 'd'])
    expect((await retrieve(proposal, 3))[0]!.score).toBeCloseTo(1, 6)
    expect(
      (await retrieve(proposal, 2, { allow: (id) => id !== 'a' && id !== 'b' })).map((h) => h.id)
    ).toEqual(['d', 'c'])
  })
  it('puts forced candidates first at score 1, and retrieves nothing for a proposal with no vector', async () => {
    const retrieve = vectorRetriever({
      pool: [
        ['a', [1, 0]],
        ['b', [0, 1]],
      ],
      query: (p) => (p.name === 'x' ? [1, 0] : undefined),
      force: () => ['z', 'b'],
    })
    expect(await retrieve(proposal, 3)).toEqual([
      { id: 'z', score: 1 },
      { id: 'b', score: 1 },
      { id: 'a', score: 1 },
    ])
    expect(await retrieve({ noun: 'Noun', name: 'y' }, 3, { allow: (id) => id !== 'z' })).toEqual([
      { id: 'b', score: 1 },
    ])
  })
})
