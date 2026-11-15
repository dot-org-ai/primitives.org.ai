/**
 * The judge on the schema `~>` path: DB(schema, { judge }) decides where the
 * gate would otherwise escalate for want of adjudication, and writes a
 * Decision record per judged resolution. Offline: stub generator, bag-of-words
 * embedder declared uncalibrated, stub judge.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import {
  DB,
  createMemoryProvider,
  setValueGenerator,
  DECISION_TYPE,
  type DecisionRecord,
  type Judge,
  type JudgeDecision,
  type JudgeRequest,
  type ValueGenerator,
} from '../src/index.js'

const SELLER: Record<string, string> = {
  'Checkout plan': 'Stripe Payments Inc',
  'Marketplace plan': 'Acme Cloud',
  'Reseller plan': 'Stripe Reseller Ltd',
}

/** Each product cascades to one offer, whose seller the generator proposes. */
const PLANS: Record<string, string[]> = {
  Checkout: ['Checkout plan'],
  Marketplace: ['Marketplace plan'],
  Reseller: ['Reseller plan'],
}

const generator: ValueGenerator = {
  async generate(req) {
    if (req.type === 'Vendor' && req.fieldName === 'name') {
      return { value: SELLER[String(req.parentData?.['name'])] ?? 'Unknown' }
    }
    if (req.type === 'Vendor' && req.fieldName === 'description') return { value: 'payments company' }
    return { value: `stub ${req.fieldName}` }
  },
  async generateItems(req) {
    if (req.type === 'Product') return (PLANS[String(req.parentData['name'])] ?? []).map((name) => ({ name }))
    return []
  },
}

const bagOfWords = {
  thresholds: null,
  async embedTexts(texts: string[]) {
    return {
      embeddings: texts.map((t) => {
        const v = new Array(64).fill(0)
        for (const w of t.toLowerCase().split(/\W+/).filter(Boolean)) {
          let h = 0
          for (const c of w) h = (h * 31 + c.charCodeAt(0)) % 64
          v[h] += 1
        }
        return v
      }),
    }
  },
}

const schema = {
  Vendor: { name: 'string', description: 'string' },
  Product: { name: 'string', offers: ['How is it sold? ->Offer'] },
  Offer: { name: 'string', seller: 'Who sells this offer? ~>Vendor' },
}

function stubJudge(answer: (r: JudgeRequest) => Partial<JudgeDecision>): Judge & { calls: JudgeRequest[] } {
  const calls: JudgeRequest[] = []
  return {
    id: 'stub',
    model: 'stub-model',
    version: '1',
    calls,
    estimateUsd: () => 0.01,
    async judge(r) {
      calls.push(r)
      return {
        verdict: 'unsure',
        probability: 0.9,
        reason: 'stub',
        fields: ['proposal.name'],
        model: 'stub-model',
        usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.01 },
        ...answer(r),
      }
    },
  }
}

async function offerOf(db: any, provider: any, product: string): Promise<Record<string, unknown>> {
  await db.Product.create({ name: product }, { cascade: true, maxDepth: 2 })
  const offers = await provider.list('Offer')
  return offers.find((o: Record<string, unknown>) => o['name'] === PLANS[product]![0])!
}

describe('DB(schema, { judge }) on the ~> path', () => {
  let provider: ReturnType<typeof createMemoryProvider>
  beforeEach(async () => {
    setValueGenerator(generator)
    provider = createMemoryProvider({ embeddingProvider: bagOfWords, embeddings: { Vendor: { fields: ['name', 'description'] } } })
    await provider.create('Vendor', 'vendor-stripe', { name: 'Stripe', description: 'payments company' })
  })

  const answers = (r: JudgeRequest): Partial<JudgeDecision> =>
    r.proposal.name === 'Stripe Payments Inc'
      ? { verdict: 'same', candidateId: 'vendor-stripe', probability: 0.93 }
      : r.proposal.name === 'Acme Cloud'
      ? { verdict: 'none', probability: 0.8 }
      : { verdict: 'unsure', probability: 0.5 }

  it('found, created and escalated by the judge, each with a decision record', async () => {
    const judge = stubJudge(answers)
    const { db, escalations } = DB(schema, { provider, judge, judging: { k: 5 } })
    const a = await offerOf(db, provider, 'Checkout')
    const b = await offerOf(db, provider, 'Marketplace')
    const c = await offerOf(db, provider, 'Reseller')

    expect(a['seller']).toBe('vendor-stripe')
    const minted = b['seller'] as string
    expect(minted).not.toBe('vendor-stripe')
    expect((await provider.get('Vendor', minted))?.['name']).toBe('Acme Cloud')
    expect(c['seller$escalated']).toBe(true)
    expect(await escalations.list()).toHaveLength(1)

    const req = judge.calls[0]!
    expect(req.proposal.context?.['proposedFor']).toBe('Offer.seller')
    expect(req.candidates[0]).toMatchObject({ id: 'vendor-stripe', name: 'Stripe', rank: 1 })

    const rows = (await provider.list(DECISION_TYPE)) as unknown as DecisionRecord[]
    expect(rows.map((r) => [r.name, r.outcome, r.mechanism]).sort()).toEqual([
      ['Acme Cloud', 'created', 'judge-none'],
      ['Stripe Payments Inc', 'found', 'judge'],
      ['Stripe Reseller Ltd', 'escalated', 'judge-unsure'],
    ])
    const found = rows.find((r) => r.outcome === 'found')!
    expect(found).toMatchObject({ targetId: 'vendor-stripe', judgeProbability: 0.93, judgeVersion: 'stub@1', targetRank: 1 })
  })

  it('a rerun does not ask the judge again about the same proposal and candidates', async () => {
    const judge = stubJudge(answers)
    const first = DB(schema, { provider, judge })
    await offerOf(first.db, provider, 'Reseller')
    expect(judge.calls).toHaveLength(1)
    const second = DB(schema, { provider, judge })
    await offerOf(second.db, provider, 'Reseller')
    expect(judge.calls).toHaveLength(1)
    expect((await provider.list(DECISION_TYPE)).length).toBe(1)
  })

  it('stops judging at maxUsd and escalates', async () => {
    const judge = stubJudge(answers)
    const { db } = DB(schema, { provider, judge, judging: { maxUsd: 0.015 } })
    await offerOf(db, provider, 'Checkout')
    const b = await offerOf(db, provider, 'Marketplace')
    expect(judge.calls).toHaveLength(1)
    expect(b['seller$escalated']).toBe(true)
    const rows = (await provider.list(DECISION_TYPE)) as unknown as DecisionRecord[]
    expect(rows.find((r) => r.name === 'Acme Cloud')).toMatchObject({ outcome: 'escalated', mechanism: 'judge-budget' })
  })

  it('without a judge, the uncalibrated embedder escalates as before', async () => {
    const { db } = DB(schema, { provider })
    const a = await offerOf(db, provider, 'Checkout')
    expect(a['seller$escalated']).toBe(true)
    expect(await provider.list(DECISION_TYPE)).toHaveLength(0)
  })
})
