/**
 * The Meter binding: construction-time coverage guard, the Pricing-union settle
 * walk, observational usage(), Basis-identity dedup, ClickHouse compile DDL,
 * function-subject compile rejection, and the feed ≡ batch equivalence.
 */

import { describe, it, expect } from 'vitest'
import { Pricing } from '../../src/finance/pricing.js'
import { Meter, requiredBasisNames } from '../../src/meter/meter.js'
import { basis, basisIdentity } from '../../src/meter/basis.js'
import { compilePlan } from '../../src/meter/compile.js'
import { Reduce, field } from '../../src/meter/reduce.js'
import { mk, MemoryEvents } from './_fixtures.js'

const JULY = { from: new Date('2026-07-01T00:00:00Z'), to: new Date('2026-08-01T00:00:00Z') }

describe('construction-time coverage guard', () => {
  it('THROWS when a priced basis has no derivation (drift is unrepresentable)', () => {
    expect(() =>
      Meter({
        pricing: Pricing.percentOf({ basis: 'collected', rateBasisPoints: 200 }),
        derive: {}, // 'collected' unpriced-through — missing
      }),
    ).toThrow(/collected/)
  })

  it('THROWS naming EVERY missing basis for per-invocation tiers', () => {
    expect(() =>
      Meter({
        pricing: Pricing.perInvocation({ tiers: [{ id: 'std', amount: 1n }, { id: 'pro', amount: 2n }] }),
        derive: { std: basis({ select: { ns: 'acme' }, subject: 'who', reduce: Reduce.count() }) },
      }),
    ).toThrow(/pro/)
  })

  it('does NOT throw when every priced basis is derived', () => {
    expect(() =>
      Meter({
        pricing: Pricing.percentOf({ basis: 'collected', rateBasisPoints: 200 }),
        derive: {
          collected: basis({
            select: { ns: 'acme', verb: 'collect' },
            subject: 'entity',
            reduce: Reduce.money(field<{ amount: bigint }>('amount')),
          }),
        },
      }),
    ).not.toThrow()
  })

  it('allows EXTRA observational derivations beyond what pricing prices', () => {
    expect(() =>
      Meter({
        pricing: Pricing.percentOf({ basis: 'collected', rateBasisPoints: 200 }),
        derive: {
          collected: basis({ select: { ns: 'acme', verb: 'collect' }, subject: 'entity', reduce: Reduce.money(field<{ amount: bigint }>('amount')) }),
          observed: basis({ select: { ns: 'acme', verb: 'view' }, subject: 'who', reduce: Reduce.count() }),
        },
      }),
    ).not.toThrow()
  })

  it('requiredBasisNames covers each Pricing kind', () => {
    expect(requiredBasisNames(Pricing.percentOf({ basis: 'x', rateBasisPoints: 1 }))).toEqual(['x'])
    expect(requiredBasisNames(Pricing.perInvocation({ tiers: [{ id: 'a', amount: 1n }] }))).toEqual(['a'])
    expect(requiredBasisNames(Pricing.outcome({ tiers: [{ id: 's', amount: 1n }] }))).toEqual([])
  })
})

describe('settle — percent-of', () => {
  const meter = Meter({
    pricing: Pricing.percentOf({ basis: 'collected', rateBasisPoints: 200, cap: { amount: 5000n, currency: 'USD' } }),
    derive: {
      collected: basis({
        select: { ns: 'acme', verb: 'collect' },
        subject: 'entity',
        reduce: Reduce.money(field<{ amount: bigint }>('amount')),
      }),
    },
    source: new MemoryEvents([
      mk({ verb: 'collect', subject: 'acct:1', data: { amount: 60000 } }),
      mk({ verb: 'collect', subject: 'acct:1', data: { amount: 40000 } }),
      mk({ verb: 'collect', subject: 'acct:2', data: { amount: 99999 } }), // different subject
    ]),
  })

  it('charges rateBasisPoints of the collected basis for the settled subject', async () => {
    const m = await meter.settle({ subject: 'acct:1', window: JULY })
    expect(m).toEqual({ amount: 2000n, currency: 'USD' }) // 2% of 100000
  })

  it('usage() reads the raw quantity without a price applied', async () => {
    const u = await meter.usage('collected', { subject: 'acct:1', window: JULY })
    expect(u.quantity).toBe(100000n)
    expect(u.state).toBeInstanceOf(Map)
  })

  it('applies the cap', async () => {
    const capped = Meter({
      pricing: Pricing.percentOf({ basis: 'collected', rateBasisPoints: 5000, cap: { amount: 5000n, currency: 'USD' } }),
      derive: { collected: basis({ select: { ns: 'acme', verb: 'collect' }, subject: 'entity', reduce: Reduce.money(field<{ amount: bigint }>('amount')) }) },
      source: new MemoryEvents([mk({ verb: 'collect', subject: 'acct:1', data: { amount: 100000 } })]),
    })
    const m = await capped.settle({ subject: 'acct:1', window: JULY })
    expect(m.amount).toBe(5000n) // 50% of 100000 = 50000, capped to 5000
  })
})

describe('settle — per-invocation ladder', () => {
  const meter = Meter({
    pricing: Pricing.perInvocation({ tiers: [{ id: 'std', amount: 100n, includedPerMonth: 2, overage: 10n }] }),
    derive: { std: basis({ select: { ns: 'acme', verb: 'invoke' }, subject: 'who', reduce: Reduce.count() }) },
    source: new MemoryEvents([
      mk({ verb: 'invoke', who: 'key:1' }),
      mk({ verb: 'invoke', who: 'key:1' }),
      mk({ verb: 'invoke', who: 'key:1' }),
      mk({ verb: 'invoke', who: 'key:1' }),
      mk({ verb: 'invoke', who: 'key:1' }),
    ]),
  })

  it('first N included free, then overage each', async () => {
    const m = await meter.settle({ subject: 'key:1', window: JULY })
    expect(m).toEqual({ amount: 30n, currency: 'USD' }) // (5 - 2) * 10
  })

  it('lines() itemizes', async () => {
    const lines = await meter.lines({ subject: 'key:1', window: JULY })
    expect(lines).toHaveLength(1)
    expect(lines[0]).toEqual({ accountRef: 'key:1', amount: { amount: 30n, currency: 'USD' } })
  })
})

describe('settle — subscription with metered token spend', () => {
  const meter = Meter({
    pricing: Pricing.subscription({
      plan: { id: 'p', amount: 1000n, currency: 'USD', interval: 'month' },
      metered: [{ event: 'tokens.out', amount: 3n }],
    }),
    derive: {
      'tokens.out': basis({
        select: { ns: 'acme', verb: 'complete' },
        subject: 'who',
        reduce: Reduce.sum(field<{ outputTokens: bigint }>('outputTokens')),
      }),
    },
    source: new MemoryEvents([
      mk({ verb: 'complete', who: 'w:1', data: { outputTokens: 10 } }),
      mk({ verb: 'complete', who: 'w:1', data: { outputTokens: 20 } }),
    ]),
  })

  it('plan + metered = base recurring plus per-unit', async () => {
    const m = await meter.settle({ subject: 'w:1', window: JULY })
    expect(m.amount).toBe(1090n) // 1000 plan + 30 tokens * 3
    const lines = await meter.lines({ subject: 'w:1', window: JULY })
    expect(lines.map((l) => l.amount.amount)).toEqual([1000n, 90n])
  })
})

describe('feed ≡ batch equivalence', () => {
  it('summed feed deltas equal the batch usage quantity, per subject', async () => {
    const meter = Meter({
      pricing: Pricing.perInvocation({ tiers: [{ id: 'std', amount: 1n, includedPerMonth: 0, overage: 1n }] }),
      derive: { std: basis({ select: { ns: 'acme', verb: 'invoke' }, subject: 'who', reduce: Reduce.count() }) },
      source: new MemoryEvents([
        mk({ verb: 'invoke', who: 'k:1' }),
        mk({ verb: 'invoke', who: 'k:2' }),
        mk({ verb: 'invoke', who: 'k:1' }),
        mk({ verb: 'invoke', who: 'k:1' }),
      ]),
    })
    const perSubject = new Map<string, bigint>()
    for await (const ev of meter.feed({ flush: { on: 'each' } })) {
      expect(ev.event).toBe('std')
      perSubject.set(ev.subscriptionRef, (perSubject.get(ev.subscriptionRef) ?? 0n) + ev.quantity)
    }
    expect(perSubject.get('k:1')).toBe(3n)
    expect(perSubject.get('k:2')).toBe(1n)
    // must equal the batch usage() over the same window
    const u1 = await meter.usage('std', { subject: 'k:1', window: JULY })
    expect(u1.quantity).toBe(perSubject.get('k:1'))
  })
})

describe('Basis-identity dedup', () => {
  const b1 = basis({ select: { ns: 'acme', verb: 'invoke' }, subject: 'who', reduce: Reduce.count() })
  const b2 = basis({ select: { ns: 'acme', verb: 'invoke' }, subject: 'who', reduce: Reduce.count() })
  const b3 = basis({ select: { ns: 'acme', verb: 'complete' }, subject: 'who', reduce: Reduce.count() })

  it('structurally-identical bases hash equal; different bases differ', () => {
    expect(basisIdentity(b1)).toBe(basisIdentity(b2))
    expect(basisIdentity(b1)).not.toBe(basisIdentity(b3))
  })

  it('compilePlan collapses shared derivations into ONE rollup', () => {
    const plan = compilePlan({ a: b1, b: b2, c: b3 })
    expect(plan.bases).toHaveLength(2)
    const shared = plan.bases.find((r) => r.basisNames.length === 2)
    expect(shared?.basisNames.sort()).toEqual(['a', 'b'])
  })
})

describe('compile() DDL — the api.qa / DDL gate feed', () => {
  const meter = Meter({
    pricing: Pricing.perInvocation({ tiers: [{ id: 'std', amount: 1n }] }),
    derive: { std: basis({ select: { ns: 'acme', verb: 'invoke', type: 'api.request' }, subject: 'who', reduce: Reduce.count() }) },
  })

  it('emits a valid AggregatingMergeTree target + MV off events', () => {
    const plan = meter.compile()
    expect(plan.bases).toHaveLength(1)
    const r = plan.bases[0]!
    expect(r.targetDDL).toContain('ENGINE = AggregatingMergeTree')
    expect(r.targetDDL).toContain('ORDER BY (ns, subject, window_bucket)')
    expect(r.targetDDL).toContain('AggregateFunction(uniqExact, String)')
    expect(r.mvDDL).toContain('CREATE MATERIALIZED VIEW')
    expect(r.mvDDL).toContain(`TO ${r.rollupTable}`)
    expect(r.mvDDL).toContain('uniqExactState(id)')
    expect(r.mvDDL).toContain('toStartOfHour(event_time) AS window_bucket')
    expect(r.mvDDL).toContain('GROUP BY ns, subject, window_bucket')
    expect(r.mvDDL).toContain("verb = 'invoke'")
    expect(r.mvDDL).toContain('who_id AS subject')
  })

  it('struct compiles to MANY state columns in one MV', () => {
    const m = Meter({
      pricing: Pricing.percentOf({ basis: 'platform', rateBasisPoints: 200 }),
      derive: {
        platform: basis({
          select: { ns: 'acme' },
          subject: 'ns',
          reduce: Reduce.struct({
            calls: Reduce.count(),
            peak: Reduce.max(field<{ concurrency: bigint }>('concurrency')),
            collected: Reduce.money(field<{ amount: bigint }>('amount')),
          }),
        }),
      },
    })
    const r = m.compile().bases[0]!
    expect(r.targetDDL).toContain('agg_calls AggregateFunction(uniqExact, String)')
    expect(r.targetDDL).toContain('agg_peak AggregateFunction(max, Int64)')
    expect(r.targetDDL).toContain('agg_collected AggregateFunction(sum, Int64)')
    expect(r.mvDDL).toContain('sumState(JSONExtractInt(data, \'amount\'))')
    expect(r.mvDDL).toContain('where_ns AS subject')
  })

  it('rejects a function subject at compile (not expressible as SQL)', () => {
    const m = Meter({
      pricing: Pricing.percentOf({ basis: 'fnbasis', rateBasisPoints: 1 }),
      derive: { fnbasis: basis({ select: { ns: 'acme' }, subject: (e) => e.who.id, reduce: Reduce.count() }) },
    })
    expect(() => m.compile()).toThrow(/function subject/)
  })
})

describe('typed field access — no stringly JSONExtract', () => {
  it('field() carries the typed key to the fold', () => {
    const f = field<{ outputTokens: bigint }>('outputTokens')
    expect(String(f)).toBe('outputTokens')
    // @ts-expect-error 'nope' is not a key of the payload shape — a compile error, not a runtime undefined
    field<{ outputTokens: bigint }>('nope')
  })
})
