import { describe, expect, it } from 'vitest'
import {
  External,
  TermsError,
  compareReceipt,
  decidePrice,
  explainPrice,
  replayPurchases,
  selectCatalog,
} from '../src/finance/index.js'
import type {
  CatalogRule,
  CatalogSnapshot,
  CostBasis,
  Delegation,
  PricePolicy,
  PurchaseEvent,
  PurchaseQuote,
  Purchases,
} from '../src/finance/index.js'

// A brand sells data lookups. Costs are totals over successful units, so $4.00 across
// 1,000 successes is exactly 0.4 cents each without a fractional minor unit.
const brand = { tenant: 'b', startup: 'brand', company: 'brand-co', environment: 'live' } as const
const usd = (amount: string) => ({ currency: 'USD', amount })
const policy: PricePolicy = {
  id: 'margin@1',
  currency: 'USD',
  unit: 'successful-lookup',
  targetBasisPoints: 8000,
  floorBasisPoints: 6000,
  minimum: '1',
  maximum: null,
  increment: '1',
  rounding: 'up',
  quote: { ttl: 50, onReprice: 'refuse' },
}
const basis: CostBasis = {
  id: 'cost-a',
  currency: 'USD',
  unit: 'successful-lookup',
  total: '400',
  units: '1000',
  from: 0,
  until: 1000,
}
const risen: CostBasis = { ...basis, id: 'cost-b', total: '410' }

const lookup = (capability: string, extra: object = {}) => ({
  capability,
  definition: capability + '@1',
  fields: { category: 'data', operation: 'lookup' },
  qualified: 'check-' + capability,
  ...extra,
})
const rule: CatalogRule = {
  id: 'lookups@1',
  source: 'shared-definitions',
  where: { category: 'data', operation: 'lookup' },
  exceptions: { company: { kind: 'price', amount: '3' } },
}
const first: CatalogSnapshot = {
  id: 'snap-1',
  source: 'shared-definitions',
  complete: true,
  items: [lookup('company'), lookup('patent')],
  revoked: [],
}
const filing = lookup('filing', { fields: { category: 'data', operation: 'file' } })
const second = { ...first, id: 'snap-2', items: [...first.items, lookup('trademark'), filing] }

describe('selectCatalog', () => {
  const base = selectCatalog({}, rule, first).entries

  it('adds one eligible match once and preserves the local price', () => {
    const { entries, changes } = selectCatalog(base, rule, {
      ...second,
      items: [...second.items, lookup('trademark')],
    })
    expect(changes).toEqual([
      { capability: 'company', decision: 'keep', reason: 'unchanged' },
      { capability: 'patent', decision: 'keep', reason: 'unchanged' },
      { capability: 'trademark', decision: 'add', reason: 'eligible' },
    ])
    expect(Object.keys(entries)).toEqual(['company', 'patent', 'trademark'])
    expect(entries['company']!.price).toBe('3')
    expect(entries['trademark']).toMatchObject({ price: null, qualified: 'check-trademark' })
  })

  it('distinguishes a partial read, a withdrawal and a revoked right', () => {
    const only = { ...first, id: 'snap-3', items: [lookup('company')] }
    const partial = selectCatalog(base, rule, {
      ...only,
      complete: false,
      items: [...only.items, lookup('trademark')],
    })
    expect(partial.changes).toEqual([
      { capability: 'company', decision: 'keep', reason: 'unchanged' },
      { capability: 'patent', decision: 'keep', reason: 'partial-read' },
      { capability: 'trademark', decision: 'hold', reason: 'partial-read' },
    ])
    expect(partial.entries).toEqual(base)
    const complete = selectCatalog(base, rule, only)
    expect(complete.changes[1]).toEqual({
      capability: 'patent',
      decision: 'remove',
      reason: 'withdrawn',
    })
    // A confirmed revocation is effective even when the rest of the read failed.
    const revoked = selectCatalog(base, rule, { ...only, complete: false, revoked: ['patent'] })
    expect(revoked.changes[1]).toEqual({
      capability: 'patent',
      decision: 'remove',
      reason: 'revoked',
    })
  })

  it('holds unqualified matches, applies exclusions and refuses ambiguous input', () => {
    const unchecked = lookup('trademark', { qualified: null })
    const held = selectCatalog(base, rule, { ...first, items: [...first.items, unchecked] })
    expect(held.changes[2]).toEqual({
      capability: 'trademark',
      decision: 'hold',
      reason: 'unqualified',
    })
    const upgraded = lookup('patent', { definition: 'patent@2', qualified: null })
    const kept = selectCatalog(base, rule, { ...first, items: [lookup('company'), upgraded] })
    expect(kept.entries['patent']!.definition).toBe('patent@1')
    const exclude: CatalogRule = { ...rule, exceptions: { patent: { kind: 'exclude' } } }
    expect(Object.keys(selectCatalog(base, exclude, first).entries)).toEqual(['company'])
    const conflicting = [...first.items, lookup('patent', { definition: 'patent@2' })]
    expect(() => selectCatalog(base, rule, { ...first, items: conflicting })).toThrow(/Conflicting/)
    expect(() => selectCatalog(base, rule, { ...first, source: 'other' })).toThrow(/source/)
    expect(() => selectCatalog(base, { ...rule, where: {} }, first)).toThrow(/Empty/)
    const reserved = { ...first, items: [lookup('__proto__')] }
    expect(() => selectCatalog(base, rule, reserved)).toThrow(
      'Reserved name __proto__ at snapshot.items.0.capability'
    )
    const exceptions = JSON.parse('{"__proto__":{"kind":"exclude"}}')
    expect(() => selectCatalog(base, { ...rule, exceptions }, first)).toThrow(
      'Reserved name __proto__ at rule.exceptions'
    )
  })
})

describe('decidePrice', () => {
  const amount = (total: string, change: Partial<PricePolicy> = {}) =>
    decidePrice({ policy: { ...policy, ...change }, basis: { ...basis, total }, fixed: null }, 10)

  it('rounds the exact quotient up once', () => {
    expect(amount('0').amount).toBe('1')
    expect(amount('400').amount).toBe('2')
    expect(amount('410').amount).toBe('3')
    expect(amount('410', { increment: '5' }).amount).toBe('5')
    expect(
      amount('9007199254740993000', { targetBasisPoints: 0, floorBasisPoints: 0 }).amount
    ).toBe('9007199254740993')
  })

  it('holds without a usable cost basis, never treating it as zero', () => {
    const decide = (value: CostBasis | null, at = 10) =>
      decidePrice({ policy, basis: value, fixed: null }, at)
    expect(decide(null)).toMatchObject({ status: 'held', reason: 'missing-basis', amount: null })
    expect(decide(basis, 1000)).toMatchObject({ status: 'held', reason: 'stale-basis' })
    expect(() => decide({ ...basis, currency: 'EUR' })).toThrow(/Currency mismatch/)
    expect(() => decide({ ...basis, unit: 'attempt' })).toThrow(/Unit mismatch/)
    expect(() => decide({ ...basis, units: '0' })).toThrow(TermsError)
  })

  it('stops at a 59% margin under a 60% floor', () => {
    const fixed = { source: 'candidate', amount: '1' } as const
    expect(decidePrice({ policy, basis, fixed }, 10)).toMatchObject({
      status: 'quotable',
      amount: '1',
      marginBasisPoints: 6000,
    })
    expect(decidePrice({ policy, basis: risen, fixed }, 10)).toMatchObject({
      status: 'held',
      reason: 'margin-floor',
      marginBasisPoints: 5900,
    })
    expect(amount('410', { maximum: '2' })).toMatchObject({ status: 'held', reason: 'maximum' })
    for (const change of [
      { targetBasisPoints: 10000 },
      { floorBasisPoints: 9000 },
      { targetBasisPoints: 1.5 },
      { minimum: '0' },
    ])
      expect(() => amount('400', change)).toThrow(TermsError)
  })
})

type Body = PurchaseEvent extends infer E
  ? E extends PurchaseEvent
    ? Omit<E, 'scope' | 'cause' | 'at' | 'by'>
    : never
  : never
const on = (cause: string, at: number, by: string, body: Body) =>
  ({ scope: brand, cause, at, by, ...body } as PurchaseEvent)
const replay = (events: readonly PurchaseEvent[]) => replayPurchases(brand, events)

const mandate = (buyer: string): Delegation => ({
  id: 'mandate-' + buyer,
  principal: buyer,
  delegate: buyer + '-agent',
  business: buyer,
  seller: brand,
  operation: 'purchase',
  definition: 'patent@1',
  input: 'query-1',
  limit: usd('100'),
  from: 0,
  until: 1000,
})
const offer = 'patent-lookup'
const price = (id: string, at: number, cost: CostBasis | null, candidate: string | null = null) =>
  on(id, at, 'brand-co', {
    kind: 'price',
    decision: id,
    offer,
    capability: 'patent',
    policy,
    basis: cost,
    candidate,
  })
const release = (decision: string, at: number, replaces: string | null) =>
  on(`release-${decision}-${at}`, at, 'brand-co', { kind: 'release', offer, decision, replaces })

/** Build a quote from public references only, as the seller's interface would. */
function quoteFor(state: Purchases, buyer: string, decision: string, id: string, at: number) {
  const record = state.decisions.find((row) => row.pricing.decision === decision)!
  const quote: PurchaseQuote = {
    id,
    offer,
    business: buyer,
    seller: brand,
    provider: 'brand-co',
    definition: 'patent@1',
    input: 'query-1',
    price: usd(record.amount ?? '1'),
    collector: 'processor',
    delivery: { predicate: External({ verifier: 'found', spec: null }), origins: { found: 'qa' } },
    resale: null,
    pricing: record.pricing,
    until: at + 50,
  }
  return quote
}
const quoted = (quote: PurchaseQuote, at: number) =>
  on('q-' + quote.id, at, 'brand-co', { kind: 'quote', quote })
const shown = (quote: PurchaseQuote, at: number, amount = quote.price.amount) =>
  on('x-' + quote.id, at, 'brand-co', {
    kind: 'expose',
    exposure: { id: 'seen-' + quote.id, quote: quote.id, price: usd(amount), unit: policy.unit },
  })
const accepted = (quote: PurchaseQuote, at: number) =>
  on('a-' + quote.id, at, quote.business + '-agent', {
    kind: 'accept',
    order: 'order-' + quote.id,
    mandate: 'mandate-' + quote.business,
    quote,
  })

const setup = [
  on('grant-ann', 1, 'ann', { kind: 'delegate', delegation: mandate('ann') }),
  on('grant-bob', 1, 'bob', { kind: 'delegate', delegation: mandate('bob') }),
  on('select', 2, 'brand-co', { kind: 'select', rule, snapshot: first }),
  price('two', 3, basis),
  release('two', 4, null),
]
const q1 = quoteFor(replay(setup), 'ann', 'two', 'q1', 5)
const sold = [...setup, quoted(q1, 5), shown(q1, 6), accepted(q1, 7)]

describe('pinned pricing on a receipt', () => {
  it('keeps a 2-cent order through a proposed and then released 3-cent price', () => {
    const before = replay(sold).receipts[0]!
    expect(before.quote.price).toEqual(usd('2'))
    expect(before.quote.pricing).toEqual({
      decision: 'two',
      capability: 'patent',
      rule: 'lookups@1',
      snapshot: 'snap-1',
      eligibility: 'check-patent',
      policy: 'margin@1',
      basis: 'cost-a',
      unit: 'successful-lookup',
      increment: '1',
      rounding: 'up',
      onReprice: 'refuse',
    })
    expect(before.exposure).toEqual({
      id: 'seen-q1',
      quote: 'q1',
      price: usd('2'),
      unit: 'successful-lookup',
      at: 6,
    })
    const proposed = replay([...sold, price('three', 8, risen)])
    expect(proposed.decisions.at(-1)).toMatchObject({ amount: '3', status: 'quotable' })
    expect(proposed.released).toEqual({ [offer]: 'two' })
    expect(proposed.receipts[0]).toEqual(before)
    const after = replay([...sold, price('three', 8, risen), release('three', 9, 'two')])
    expect(after.released).toEqual({ [offer]: 'three' })
    expect(after.receipts[0]).toEqual(before)
    expect(compareReceipt({ mandate: mandate('ann'), quote: q1 }, after.receipts[0]!)).toEqual([])
  })

  it('follows the pinned quote policy for a quote that was never accepted', () => {
    const repriced = [price('three', 8, risen), release('three', 9, 'two')]
    const pending = [...setup, quoted(q1, 5), shown(q1, 6), ...repriced]
    expect(() => replay([...pending, accepted(q1, 10)])).toThrow(/no longer offered/)
    // A proposal alone changes nothing.
    expect(
      replay([...setup, quoted(q1, 5), shown(q1, 6), repriced[0]!, accepted(q1, 10)]).receipts
    ).toHaveLength(1)
    const honor = { ...policy, id: 'margin@2', quote: { ttl: 50, onReprice: 'honor' } } as const
    const events = setup.map((event) =>
      event.kind === 'price' ? { ...event, policy: honor } : event
    )
    const q = quoteFor(replay(events), 'ann', 'two', 'q1', 5)
    expect(
      replay([...events, quoted(q, 5), shown(q, 6), ...repriced, accepted(q, 10)]).receipts
    ).toHaveLength(1)
  })

  it('refuses a price, reference or validity that the decision did not set', () => {
    for (const altered of [
      { price: usd('1') },
      { pricing: { ...q1.pricing!, basis: 'cost-b' } },
      { pricing: { ...q1.pricing!, decision: 'unknown' } },
      { pricing: null },
      { until: 56 },
      { definition: 'patent@2' },
    ])
      expect(() => replay([...setup, quoted({ ...q1, ...altered }, 5)])).toThrow(TermsError)
    // The buyer must have seen exactly the quoted terms.
    expect(() => replay([...setup, quoted(q1, 5), accepted(q1, 7)])).toThrow(/never shown/)
    expect(() => replay([...setup, quoted(q1, 5), shown(q1, 6, '1'), accepted(q1, 7)])).toThrow(
      /Shown terms differ/
    )
  })

  it('names a reserved offer reference when refusing it', () => {
    const reserved = { ...price('odd', 5, basis), offer: '__proto__' } as PurchaseEvent
    expect(() => replay([...setup, reserved])).toThrow('Reserved name __proto__ at price.offer')
  })

  it('blocks quoting on a missing cost basis', () => {
    const unknown = [...setup, price('unknown', 5, null)]
    expect(replay(unknown).decisions.at(-1)).toMatchObject({ reason: 'missing-basis' })
    expect(() => replay([...unknown, quoted(q1, 5)])).toThrow(/cost basis/)
    expect(() => replay([...unknown, release('unknown', 6, 'two')])).toThrow(/held/)
  })

  it('stops a withdrawn capability but not after a partial read', () => {
    const gone = { ...first, id: 'snap-3', items: [lookup('company')] }
    const select = (snapshot: CatalogSnapshot) =>
      on('select-2', 5, 'brand-co', { kind: 'select', rule, snapshot })
    expect(() => replay([...setup, select(gone), quoted(q1, 5)])).toThrow(/withdrawn/)
    expect(
      replay([...setup, select({ ...gone, complete: false }), quoted(q1, 5)]).events
    ).toHaveLength(7)
    // A price for one revision cannot sell the next one.
    const upgraded = [lookup('company'), lookup('patent', { definition: 'patent@2' })]
    const upgrade = select({ ...first, id: 'snap-4', items: upgraded })
    for (const definition of ['patent@1', 'patent@2'])
      expect(() => replay([...setup, upgrade, quoted({ ...q1, definition }, 5)])).toThrow(
        TermsError
      )
    const later = { ...select(gone), at: 8 }
    expect(replay([...sold, later]).receipts[0]!.quote).toEqual(q1)
  })

  it('keeps the released margin floor when a proposal carries a lower one', () => {
    const lax = { ...policy, id: 'margin@0', targetBasisPoints: 0, floorBasisPoints: 0 }
    const dear = { ...basis, id: 'cost-c', total: '900' }
    const lower = { ...price('lower', 6, dear, '2'), policy: lax } as PurchaseEvent
    // A 2-cent price now earns 55%, under the 60% floor the seller put on sale.
    expect(() => replay([...setup, lower, quoted(q1, 6)])).toThrow(/margin floor/)
    // Only the seller's release puts the lower floor into effect.
    const events = [...setup, lower, release('lower', 7, 'two')]
    const q = quoteFor(replay(events), 'ann', 'lower', 'q1', 8)
    expect(replay([...events, quoted(q, 8)]).released).toEqual({ [offer]: 'lower' })
  })

  it('stops an earlier price once the brand sets a local one', () => {
    const local: CatalogRule = {
      ...rule,
      id: 'lookups@2',
      exceptions: { ...rule.exceptions, patent: { kind: 'price', amount: '4' } },
    }
    const events = [
      ...setup,
      price('one', 5, basis, '1'),
      on('select-2', 6, 'brand-co', { kind: 'select', rule: local, snapshot: first }),
    ]
    const start = on('trial', 7, 'brand-co', {
      kind: 'trial',
      trial: 't1',
      offer,
      arms: ['two', 'one'],
    })
    for (const event of [start, release('one', 7, 'two'), quoted({ ...q1, until: 50 }, 7)])
      expect(() => replay([...events, event])).toThrow(/local price/)
    const set = [...events, price('four', 7, basis), release('four', 8, 'two')]
    const q = quoteFor(replay(set), 'ann', 'four', 'q1', 9)
    expect(replay([...set, quoted(q, 9)]).released).toEqual({ [offer]: 'four' })
  })

  it('refuses a snapshot or exposure reference with changed content', () => {
    const select = on('select-2', 5, 'brand-co', {
      kind: 'select',
      rule,
      snapshot: { ...first, items: [...first.items, lookup('trademark')] },
    })
    expect(() => replay([...setup, select])).toThrow(/Changed snapshot/)
    const q2 = { ...q1, id: 'q2' }
    const seen = shown(q2, 7) as Extract<PurchaseEvent, { kind: 'expose' }>
    const reused = { ...seen, exposure: { ...seen.exposure, id: 'seen-q1' } }
    const events = [...setup, quoted(q1, 5), quoted(q2, 5), shown(q1, 6)]
    expect(() => replay([...events, reused])).toThrow(/Changed exposure/)
  })

  it('preserves an explicit local price and keeps it outside experiments', () => {
    const company = { ...price('local', 5, basis), capability: 'company', offer: 'company-lookup' }
    expect(replay([...setup, company]).decisions.at(-1)).toMatchObject({
      amount: '3',
      source: 'exception',
    })
    expect(() => replay([...setup, { ...company, candidate: '1' }])).toThrow(/explicit price/)
  })
})

describe('price trial', () => {
  const trial = [
    ...setup,
    price('one', 5, basis, '1'),
    on('trial', 6, 'brand-co', { kind: 'trial', trial: 't1', offer, arms: ['two', 'one'] }),
    on('assign-ann', 7, 'brand-co', {
      kind: 'assign',
      trial: 't1',
      business: 'ann',
      decision: 'two',
    }),
    on('assign-bob', 7, 'brand-co', {
      kind: 'assign',
      trial: 't1',
      business: 'bob',
      decision: 'one',
    }),
  ]
  const cheap = quoteFor(replay(trial), 'bob', 'one', 'q2', 8)
  const reassign = on('assign-ann-again', 8, 'brand-co', {
    kind: 'assign',
    trial: 't1',
    business: 'ann',
    decision: 'one',
  })

  it('rejects reassignment to the 1-cent price', () => {
    expect(() => replay([...trial, reassign])).toThrow(/already assigned/)
    expect(() => replay([...trial, { ...reassign, cause: 'assign-ann' }])).toThrow(/Changed retry/)
    const switched = { ...cheap, business: 'ann' }
    expect(() => replay([...trial, quoted(switched, 8)])).toThrow(/no longer offered/)
    expect(replay([...trial, quoted(cheap, 8)]).events).toHaveLength(trial.length + 1)
  })

  it('stops the 1-cent price below the floor and recovers the earlier terms', () => {
    const bought = [...trial, quoted(cheap, 8), shown(cheap, 9), accepted(cheap, 10)]
    const original = replay(bought).receipts[0]!
    const breached = [...bought, price('three', 11, risen)]
    const again = { ...cheap, id: 'q3', until: 60 }
    expect(() => replay([...breached, quoted(again, 12)])).toThrow(/margin floor/)
    // A link opened before the breach stops too.
    const link = [...trial, quoted(cheap, 8), shown(cheap, 9), price('three', 11, risen)]
    const refusal = /^Price no longer offered$/
    expect(() => replay([...link, accepted(cheap, 12)])).toThrow(refusal)
    // The buyer reads this refusal, so it says nothing about costs or margins.
    const uncosted = [...link.slice(0, -1), price('unknown', 11, null)]
    expect(() => replay([...uncosted, accepted(cheap, 12)])).toThrow(refusal)
    expect(replay(breached).receipts[0]).toEqual(original)

    const stop = on('stop', 12, 'brand-co', { kind: 'stop', trial: 't1' })
    const restored = quoteFor(replay(breached), 'bob', 'two', 'q4', 13)
    const state = replay([
      ...breached,
      stop,
      quoted(restored, 13),
      shown(restored, 14),
      accepted(restored, 15),
    ])
    expect(state.receipts.map((row) => row.quote.price.amount)).toEqual(['1', '2'])
  })

  it('keeps costs, margins and assignments out of the buyer receipt', () => {
    const state = replay([...trial, quoted(cheap, 8), shown(cheap, 9), accepted(cheap, 10)])
    const text = JSON.stringify(state.receipts[0])
    for (const secret of ['400', 'total', 'BasisPoints', 'candidate', 't1', 'arms'])
      expect(text).not.toContain(secret)
    expect(explainPrice(state, 'order-q2')).toMatchObject({
      source: 'candidate',
      marginBasisPoints: 6000,
      basis: { total: '400' },
    })
  })

  it('needs a quotable price for each arm and the owner to start, stop or release', () => {
    const bad = [...setup, price('one', 5, risen, '1')]
    const start = on('trial', 6, 'brand-co', {
      kind: 'trial',
      trial: 't1',
      offer,
      arms: ['two', 'one'],
    })
    expect(() => replay([...bad, start])).toThrow(/held/)
    const transfer = on('move', 5, 'brand-co', { kind: 'transfer', operator: 'ops' })
    const byOps = { ...release('one', 7, 'two'), by: 'ops' }
    expect(() =>
      replay([...setup, transfer, { ...price('one', 6, basis, '1'), by: 'ops' }, byOps])
    ).toThrow(/Only the seller/)
    expect(() => replay([...setup, release('two', 6, null)])).toThrow(/Stale release/)
  })
})
