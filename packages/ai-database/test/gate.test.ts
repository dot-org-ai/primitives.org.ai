/**
 * The gate as the reconcile and the judge audit asked for it (offline, stub judges):
 *
 * - closed choice: choose among N options with definitions and covered
 *   wordings, no retrieval; "none" is an explicit, configurable outcome
 * - an ordered run against a pool that grows as proposals are decided, in a
 *   stable order, resumable
 * - decision records keyed by proposal identity, not prompt text; reused only
 *   while their inputs are unchanged, with the reason when not; runner-up and
 *   per-option probabilities kept
 * - an exact key compares definitions before linking; names fold case and
 *   plural; a name match can go to the judge per type
 * - review overrides outrank the judge, with an audit trail
 * - retrieval and judge text carry definition, usage context and aliases
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  createAdjudicator,
  createMemoryProvider,
  decisionId,
  runOrdered,
  subjectText,
  overridesFrom,
  DECISION_TYPE,
  type DecisionRecord,
  type Judge,
  type JudgeDecision,
  type JudgeRequest,
  type Proposal,
} from '../src/index.js'

type Provider = ReturnType<typeof createMemoryProvider>

function stubJudge(
  answer: (r: JudgeRequest) => Partial<JudgeDecision> | Error,
  version = 'v1'
): Judge & { calls: JudgeRequest[] } {
  const calls: JudgeRequest[] = []
  return {
    id: 'stub:judge',
    model: 'stub-model',
    version,
    calls,
    estimateUsd: () => 0,
    async judge(r) {
      calls.push(r)
      const a = answer(r)
      if (a instanceof Error) throw a
      return {
        verdict: 'unsure',
        probability: 0.9,
        reason: 'stub',
        fields: ['proposal.name'],
        model: 'stub-model',
        usage: { inputTokens: 10, outputTokens: 1, costUsd: 0 },
        ...a,
      }
    },
  }
}

let provider: Provider
beforeEach(() => {
  provider = createMemoryProvider({
    mockEmbeddings: false,
    embeddings: { Noun: false, Verb: false },
  })
})

// =============================================================================
// Closed choice
// =============================================================================

describe('closed choice', () => {
  const VERBS = [
    {
      id: 'get',
      definition: 'Read one record by its key',
      covers: ['fetch', 'retrieve', 'lookup'],
    },
    {
      id: 'list',
      definition: 'Read many records, optionally filtered',
      covers: 'enumerate, browse',
    },
    { id: 'create', definition: 'Make a new record', covers: ['order', 'schedule'] },
  ]
  const getBalance: Proposal = {
    noun: 'Verb',
    name: 'getBalance',
    definition: 'Returns the balance of an account',
    context: { noun: 'Account', product: 'Plaid Balance' },
    source: 'row:plaid/balance',
  }

  it('asks the judge to choose among every option, with definitions and covered wordings; no retrieval', async () => {
    const retrieve = vi.fn(async () => [])
    const judge = stubJudge(() => ({
      verdict: 'same',
      candidateId: 'get',
      probability: 0.86,
      probabilities: { get: 0.86, list: 0.06, create: 0.02, none: 0.06 },
    }))
    const adj = createAdjudicator({
      provider,
      judge,
      retrieve,
      nouns: { Verb: { mode: 'choice', choice: { options: VERBS }, minProbability: 0.8 } },
    })
    const r = await adj.resolve(getBalance)
    expect(retrieve).not.toHaveBeenCalled()
    expect(r.outcome).toBe('found')
    expect(r.targetId).toBe('get')
    expect(r.tier).toBe('choice')
    const req = judge.calls[0]!
    expect(req.question?.kind).toBe('choice')
    expect(req.candidates.map((c) => c.id)).toEqual(['get', 'list', 'create'])
    expect(req.candidates[0]!.definition).toBe('Read one record by its key')
    expect(req.candidates[0]!.context?.['covers']).toBe('fetch, retrieve, lookup')
    // Runner-up and every option's probability are kept for the review queue.
    expect(r.runnerUp).toBe('list')
    expect(r.runnerUpProbability).toBeCloseTo(0.06)
    expect(r.probabilities).toBe('get:0.86; list:0.06; none:0.06; create:0.02')
  })

  it('"none" escalates by default and creates when configured; a pick below the floor escalates', async () => {
    const none = stubJudge(() => ({ verdict: 'none', probability: 0.9 }))
    const escalating = createAdjudicator({
      provider,
      judge: none,
      nouns: { Verb: { mode: 'choice', choice: { options: VERBS } } },
    })
    const e = await escalating.resolve(getBalance)
    expect(e.outcome).toBe('escalated')
    expect(e.mechanism).toBe('choice-none')

    const creating = createAdjudicator({
      provider,
      judge: none,
      nouns: { Verb: { mode: 'choice', choice: { options: VERBS, none: 'create' } } },
    })
    const c = await creating.resolve({ ...getBalance, source: 'row:other' })
    expect(c.outcome).toBe('created')

    const weak = stubJudge(() => ({ verdict: 'same', candidateId: 'get', probability: 0.55 }))
    const floor = createAdjudicator({
      provider,
      judge: weak,
      nouns: { Verb: { mode: 'choice', choice: { options: VERBS }, minProbability: 0.8 } },
    })
    expect((await floor.resolve({ ...getBalance, source: 'row:third' })).outcome).toBe('escalated')
  })

  it('takes its options from the pool when none are given, and passes the wording and none label', async () => {
    for (const v of VERBS) await provider.create('Verb', v.id, { definition: v.definition })
    const judge = stubJudge(() => ({ verdict: 'same', candidateId: 'list', probability: 0.9 }))
    const adj = createAdjudicator({
      provider,
      judge,
      nouns: {
        Verb: {
          mode: 'choice',
          choice: {
            instructions: 'Choose the verb that covers the operation.',
            noneLabel: 'No verb covers it.',
          },
        },
      },
    })
    const r = await adj.resolve(getBalance)
    expect(r.targetId).toBe('list')
    expect(judge.calls[0]!.candidates.map((c) => c.id).sort()).toEqual(['create', 'get', 'list'])
    expect(judge.calls[0]!.question).toEqual({
      kind: 'choice',
      instructions: 'Choose the verb that covers the operation.',
      noneLabel: 'No verb covers it.',
    })
  })
})

// =============================================================================
// Stable decision records
// =============================================================================

describe('decision records keyed by the proposal, reused while inputs are unchanged', () => {
  const POOL = [
    { id: 'Payment', name: 'Payment', definition: 'Money moved from a payer to a payee' },
    { id: 'Refund', name: 'Refund', definition: 'Money returned to a payer' },
  ]
  const retrieve = async () => [
    { id: 'Payment', score: 0.8 },
    { id: 'Refund', score: 0.7 },
  ]
  const charge: Proposal = {
    noun: 'Noun',
    name: 'charge',
    definition: 'A payment taken from a card',
    context: { product: 'Stripe Payments' },
    source: 'product:stripe',
  }
  beforeEach(async () => {
    for (const { id, ...d } of POOL) await provider.create('Noun', id, d)
  })

  it('the id does not change with the context or definition', () => {
    const a = decisionId(charge)
    expect(decisionId({ ...charge, context: { product: 'Stripe Billing', verb: 'refund' } })).toBe(
      a
    )
    expect(decisionId({ ...charge, definition: 'changed' })).toBe(a)
    expect(decisionId({ ...charge, source: 'product:adyen' })).not.toBe(a)
  })

  it('reuses an unchanged decision (same time stamp), and says why it does not', async () => {
    let t = 0
    const judge = stubJudge(() => ({
      verdict: 'same',
      candidateId: 'Payment',
      probability: 0.9,
      probabilities: { Payment: 0.9, Refund: 0.04, none: 0.06 },
    }))
    const make = (j: Judge) =>
      createAdjudicator({ provider, judge: j, retrieve, now: () => `t${++t}` })
    const first = await make(judge).resolve(charge)
    expect(first.outcome).toBe('found')
    expect(first.runnerUp).toBe('none')

    const again = await make(judge).resolve(charge)
    expect(again.reused).toBe(true)
    expect(judge.calls).toHaveLength(1)
    expect(again.decidedAt).toBe(first.decidedAt)

    const changed = await make(judge).resolve({ ...charge, context: { product: 'Stripe Billing' } })
    expect(changed.reused).toBe(false)
    expect(changed.$id).toBe(first.$id)
    expect(changed.staleBecause).toBe('inputs changed')
    expect(judge.calls).toHaveLength(2)

    const newJudge = stubJudge(
      () => ({ verdict: 'same', candidateId: 'Payment', probability: 0.9 }),
      'v2'
    )
    const rejudged = await make(newJudge).resolve({
      ...charge,
      context: { product: 'Stripe Billing' },
    })
    expect(rejudged.staleBecause).toBe('judge changed')

    const record = (await provider.get(DECISION_TYPE, first.$id)) as unknown as DecisionRecord
    expect(record.judgeVersion).toBe('stub:judge@v2')
  })

  it('a created decision replays its record into a pool rebuilt in memory, without the judge', async () => {
    const judge = stubJudge(() => ({ verdict: 'none', probability: 0.95 }))
    const decisions = createMemoryProvider({ mockEmbeddings: false })
    const route = (p: Provider) => ({
      ...p,
      get: (type: string, id: string) => (type === DECISION_TYPE ? decisions : p).get(type, id),
      create: (type: string, id: string | undefined, d: Record<string, unknown>) =>
        (type === DECISION_TYPE ? decisions : p).create(type, id, d),
      update: (type: string, id: string, d: Record<string, unknown>) =>
        (type === DECISION_TYPE ? decisions : p).update(type, id, d),
      list: p.list.bind(p),
      search: p.search.bind(p),
      delete: p.delete.bind(p),
      related: p.related.bind(p),
      relate: p.relate.bind(p),
      unrelate: p.unrelate.bind(p),
    })
    const proposal = { ...charge, id: 'Charge' }
    const first = await createAdjudicator({ provider: route(provider), judge, retrieve }).resolve(
      proposal
    )
    expect(first.outcome).toBe('created')

    const freshPool = createMemoryProvider({ mockEmbeddings: false })
    for (const { id, ...d } of POOL) await freshPool.create('Noun', id, d)
    const again = await createAdjudicator({ provider: route(freshPool), judge, retrieve }).resolve(
      proposal
    )
    expect(again.reused).toBe(true)
    expect(judge.calls).toHaveLength(1)
    expect(await freshPool.get('Noun', 'Charge')).toMatchObject({ name: 'charge' })
  })
})

// =============================================================================
// Ordered runs against a growing pool
// =============================================================================

describe('an ordered run against a growing pool', () => {
  // Retrieval over whatever is in the pool right now, by shared words.
  const words = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .split(/[^a-z]+/)
        .filter((w) => w.length > 2)
    )
  const poolRetrieve = (p: Provider) => async (proposal: Proposal, k: number) => {
    const mine = words(`${proposal.name} ${proposal.definition ?? ''}`)
    const rows = await p.list('Noun')
    return rows
      .filter((r) => r['$id'] !== proposal.id)
      .map((r) => {
        const theirs = words(`${r['name']} ${r['definition'] ?? ''}`)
        return { id: String(r['$id']), score: [...mine].filter((w) => theirs.has(w)).length / 10 }
      })
      .filter((h) => h.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, k)
  }
  // The judge links to the first candidate sharing two words, else none.
  const overlapJudge = () =>
    stubJudge((r) => {
      const mine = words(`${r.proposal.name} ${r.proposal.definition ?? ''}`)
      const hit = r.candidates.find(
        (c) => [...words(`${c.name} ${c.definition ?? ''}`)].filter((w) => mine.has(w)).length >= 2
      )
      return hit
        ? { verdict: 'same', candidateId: hit.id, probability: 0.9 }
        : { verdict: 'none', probability: 0.9 }
    })

  const proposals: Array<Proposal & { uses: number }> = [
    {
      noun: 'Noun',
      id: 'Invoice',
      name: 'Invoice',
      definition: 'A bill sent to a customer',
      uses: 9,
    },
    {
      noun: 'Noun',
      id: 'CustomerBill',
      name: 'Customer bill',
      definition: 'A bill sent to a customer for payment',
      uses: 3,
    },
    { noun: 'Noun', id: 'Webhook', name: 'Webhook', definition: 'An HTTP callback', uses: 3 },
    {
      noun: 'Noun',
      id: 'Callback',
      name: 'Callback',
      definition: 'An HTTP callback on an event',
      uses: 1,
    },
  ]

  it('decides most-used first; each created proposal joins the pool the next ones meet', async () => {
    const judge = overlapJudge()
    const adj = createAdjudicator({ provider, judge, retrieve: poolRetrieve(provider) })
    // Input order is shuffled; the run's order is uses, then identity: stable.
    const run = await runOrdered(adj, [...proposals].reverse(), {
      order: (p) => -(p as { uses: number }).uses,
    })
    expect(run.results.map((r) => `${r.name}:${r.outcome}:${r.targetId ?? ''}`)).toEqual([
      'Invoice:created:Invoice',
      'Customer bill:found:Invoice',
      'Webhook:created:Webhook',
      'Callback:found:Webhook',
    ])
    expect(run.redirects.get('CustomerBill')).toBe('Invoice')
  })

  it('an escalated proposal can join the pool as not yet accepted, so a later duplicate meets it', async () => {
    const judge = stubJudge((r) =>
      r.proposal.name === 'Invoice'
        ? { verdict: 'unsure', probability: 0.5 }
        : r.candidates.some((c) => c.id === 'Invoice')
        ? { verdict: 'same', candidateId: 'Invoice', probability: 0.9 }
        : { verdict: 'none', probability: 0.9 }
    )
    // Something already in the pool for Invoice to be unsure about.
    await provider.create('Noun', 'Statement', {
      name: 'Statement',
      definition: 'A summary sent to a customer',
    })
    const adj = createAdjudicator({ provider, judge, retrieve: poolRetrieve(provider) })
    const run = await runOrdered(adj, proposals.slice(0, 2), {
      order: (p) => -(p as { uses: number }).uses,
      joinPool: 'created+escalated',
    })
    expect(run.results.map((r) => r.outcome)).toEqual(['escalated', 'found'])
    expect(await provider.get('Noun', 'Invoice')).toMatchObject({ gateStatus: 'queued' })
    // The judge was told the candidate is itself waiting for a person.
    const shown = judge.calls[1]!.candidates.find((c) => c.id === 'Invoice')!
    expect(shown.context?.['status']).toMatch(/not yet accepted/)
  })

  it('resumes: a rerun reuses every decision and asks the judge nothing', async () => {
    const judge = overlapJudge()
    const adj = () => createAdjudicator({ provider, judge, retrieve: poolRetrieve(provider) })
    await runOrdered(adj(), proposals, { order: (p) => -(p as { uses: number }).uses })
    const calls = judge.calls.length
    const again = await runOrdered(adj(), proposals, {
      order: (p) => -(p as { uses: number }).uses,
    })
    expect(judge.calls.length).toBe(calls)
    expect(again.results.every((r) => r.reused)).toBe(true)
  })
})

// =============================================================================
// Keys and names
// =============================================================================

describe('exact keys compare definitions; names fold case and plural', () => {
  beforeEach(async () => {
    await provider.create('Noun', 'Contact', {
      name: 'Contact',
      definition: 'A person a business keeps in touch with',
    })
    await provider.create('Noun', 'Payment', {
      name: 'Payment',
      definition: 'Money moved from a payer to a payee',
    })
  })
  const retrieve = async () => [{ id: 'Payment', score: 0.4 }]

  it('an exact key whose definition disagrees goes to the judge as candidate 1', async () => {
    const judge = stubJudge(() => ({ verdict: 'none', probability: 0.9 }))
    const adj = createAdjudicator({ provider, judge, retrieve })
    const r = await adj.resolve({
      noun: 'Noun',
      name: 'Contact',
      id: 'Contact',
      definition: 'A sales lead imported from a trade show badge scan',
      source: 'batch:2',
    })
    expect(judge.calls[0]!.candidates[0]!.id).toBe('Contact')
    expect(r.nameHit).toBe('key:Contact')
    expect(r.outcome).not.toBe('found')
  })

  it('an exact key whose definition agrees links without the judge; keyMatch link always links', async () => {
    const judge = stubJudge(() => ({ verdict: 'none', probability: 0.9 }))
    const agree = await createAdjudicator({ provider, judge, retrieve }).resolve({
      noun: 'Noun',
      name: 'Contact',
      id: 'Contact',
      definition: 'A person the business keeps in touch with',
      source: 'batch:3',
    })
    expect(agree.outcome).toBe('found')
    expect(agree.tier).toBe('key')
    const linked = await createAdjudicator({ provider, judge, retrieve, keyMatch: 'link' }).resolve(
      {
        noun: 'Noun',
        name: 'Contact',
        id: 'Contact',
        definition: 'Something else entirely',
        source: 'batch:4',
      }
    )
    expect(linked.outcome).toBe('found')
    expect(judge.calls).toHaveLength(0)
  })

  it('a name differing only in case or plural is a name match; per type it can go to the judge', async () => {
    const judge = stubJudge((r) => ({
      verdict: 'same',
      candidateId: r.candidates[0]!.id,
      probability: 0.9,
    }))
    const linked = await createAdjudicator({ provider, judge, retrieve }).resolve({
      noun: 'Noun',
      name: 'payments',
      source: 's1',
    })
    expect(linked).toMatchObject({ outcome: 'found', targetId: 'Payment', tier: 'name' })
    expect(judge.calls).toHaveLength(0)

    const judged = await createAdjudicator({
      provider,
      judge,
      retrieve,
      nouns: { Noun: { nameMatch: 'judge' } },
    }).resolve({ noun: 'Noun', name: 'PAYMENTS', source: 's2' })
    expect(judged).toMatchObject({
      outcome: 'found',
      targetId: 'Payment',
      tier: 'judge',
      nameHit: 'name:Payment',
    })
  })
})

// =============================================================================
// Review overrides
// =============================================================================

describe('review overrides outrank the judge', () => {
  it('a curated decision is applied without the judge and recorded with who decided and what it overrode', async () => {
    await provider.create('Noun', 'Payment', { name: 'Payment', definition: 'Money moved' })
    await provider.create('Noun', 'Refund', { name: 'Refund', definition: 'Money returned' })
    const retrieve = async () => [
      { id: 'Payment', score: 0.8 },
      { id: 'Refund', score: 0.7 },
    ]
    const judge = stubJudge(() => ({ verdict: 'same', candidateId: 'Payment', probability: 0.85 }))
    const proposal: Proposal = {
      noun: 'Noun',
      name: 'chargeback',
      definition: 'A disputed payment reversed',
      source: 'p:1',
    }
    const judged = await createAdjudicator({ provider, judge, retrieve }).resolve(proposal)
    expect(judged.targetId).toBe('Payment')

    const overrides = overridesFrom([
      {
        noun: 'Noun',
        name: 'chargeback',
        decision: 'sameAs',
        target: 'Refund',
        by: 'review:2026-11-15',
        rule: 'R2',
        reason: 'a reversal returns money',
      },
    ])
    const r = await createAdjudicator({ provider, judge, retrieve, overrides }).resolve(proposal)
    expect(judge.calls).toHaveLength(1)
    expect(r).toMatchObject({
      outcome: 'found',
      targetId: 'Refund',
      tier: 'review',
      mechanism: 'override',
      decidedBy: 'review:2026-11-15',
      overriddenOutcome: 'found',
      overriddenTarget: 'Payment',
    })
    expect(r.reason).toMatch(/R2/)

    // "new" accepts the proposal; "ownerDecision" keeps it queued.
    const more = overridesFrom([
      { noun: 'Noun', name: 'mandate', decision: 'new', by: 'review' },
      { noun: 'Noun', name: 'zone', decision: 'ownerDecision', by: 'review' },
    ])
    const adj = createAdjudicator({ provider, judge, retrieve, overrides: more })
    expect(
      (await adj.resolve({ noun: 'Noun', name: 'mandate', id: 'Mandate', source: 'p:2' })).outcome
    ).toBe('created')
    expect((await adj.resolve({ noun: 'Noun', name: 'zone', source: 'p:3' })).outcome).toBe(
      'escalated'
    )
    expect(judge.calls).toHaveLength(1)
  })
})

// =============================================================================
// Context builders
// =============================================================================

describe('retrieval and judge text carry definition, usage context and aliases', () => {
  it('subjectText puts them in one line', () => {
    expect(
      subjectText({
        name: 'Email address',
        definition: 'Where email is delivered',
        context: { usedBy: 'Hunter, ZeroBounce', aliases: 'mailbox, e-mail' },
      })
    ).toBe(
      'Email address: Where email is delivered. usedBy: Hunter, ZeroBounce. aliases: mailbox, e-mail'
    )
  })

  it('the default retrieval embeds the proposal with its context; candidates are shown with aliases and usage', async () => {
    await provider.create('Noun', 'EmailAddress', {
      name: 'Email address',
      definition: 'Where email is delivered',
      alsoRecordedAs: 'mailbox',
      usedBy: 'Hunter, ZeroBounce',
    })
    const semanticSearch = vi.fn(async () => [{ $id: 'EmailAddress', $type: 'Noun', $score: 0.7 }])
    const p = Object.assign(Object.create(provider), { semanticSearch }) as Provider
    const judge = stubJudge(() => ({
      verdict: 'same',
      candidateId: 'EmailAddress',
      probability: 0.9,
    }))
    await createAdjudicator({ provider: p, judge }).resolve({
      noun: 'Noun',
      name: 'inbox address',
      definition: 'An address that receives mail',
      context: { product: 'Hunter Verify' },
      source: 'x',
    })
    expect(semanticSearch.mock.calls[0]![1]).toBe(
      'inbox address: An address that receives mail. product: Hunter Verify'
    )
    expect(judge.calls[0]!.candidates[0]!.context).toMatchObject({
      aliases: 'mailbox',
      usedBy: 'Hunter, ZeroBounce',
    })
  })
})
