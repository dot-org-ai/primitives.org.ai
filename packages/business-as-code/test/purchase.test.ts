import { describe, expect, it } from 'vitest'
import {
  AND,
  External,
  HumanSign,
  OR,
  TermsError,
  authorizeAct,
  compareReceipt,
  evaluateDelivery,
  moneyOf,
  offersUsing,
  priceOf,
  replayPurchases,
} from '../src/finance/index.js'
import type {
  Delegation,
  DeliveryResult,
  OfferGraph,
  PurchaseEvent,
  PurchaseQuote,
} from '../src/finance/index.js'

// Desk sells one $5 review of document D1 to Guide. Maya performs it.
const desk = { tenant: 'desk', startup: 'desk', company: 'desk-co', environment: 'live' } as const
const supplier = { ...desk, tenant: 'sup', startup: 'sup', company: 'sup-co' } as const
const usd = (amount: string) => ({ currency: 'USD', amount })

const mandate: Delegation = {
  id: 'mandate-1',
  principal: 'guide-co',
  delegate: 'buyer-agent',
  business: 'guide-co',
  seller: desk,
  operation: 'purchase',
  definition: 'review@1',
  input: 'D1@1',
  limit: usd('500'),
  from: 10,
  until: 100,
}
const verifyGrant: Delegation = {
  ...mandate,
  id: 'verify-1',
  principal: 'desk-co',
  delegate: 'auditor',
  operation: 'verify',
  limit: usd('0'),
}
const quote: PurchaseQuote = {
  id: 'quote-1',
  offer: 'desk-review@3',
  business: 'guide-co',
  seller: desk,
  provider: 'maya',
  definition: 'review@1',
  input: 'D1@1',
  price: usd('500'),
  collector: 'processor',
  delivery: {
    predicate: AND(
      External({ verifier: 'citation', spec: 'cited' }),
      External({ verifier: 'whole', spec: 'complete' })
    ),
    origins: { citation: 'auditor', whole: 'auditor' },
  },
  resale: null,
  pricing: null,
  until: 60,
}
const result: DeliveryResult = {
  id: 'evidence-1',
  order: 'buy-1',
  name: 'citation',
  definition: 'review@1',
  input: 'D1@1',
  provider: 'maya',
  passed: true,
}

type Body = PurchaseEvent extends infer E
  ? E extends PurchaseEvent
    ? Omit<E, 'scope' | 'cause' | 'at' | 'by'>
    : never
  : never
const on = (cause: string, at: number, by: string, body: Body) =>
  ({ scope: desk, cause, at, by, ...body } as PurchaseEvent)

const granted = on('grant', 10, 'guide-co', { kind: 'delegate', delegation: mandate })
const verifying = on('grant-v', 10, 'desk-co', { kind: 'delegate', delegation: verifyGrant })
const quoted = on('quote', 11, 'desk-co', { kind: 'quote', quote })
const accepted = on('accept', 12, 'buyer-agent', {
  kind: 'accept',
  order: 'buy-1',
  mandate: 'mandate-1',
  quote,
})
const acknowledged = on('ack', 13, 'desk-co', {
  kind: 'acknowledge',
  order: 'buy-1',
  sellerOrder: 'sell-9',
})
const paid = on('pay', 14, 'processor', {
  kind: 'pay',
  order: 'buy-1',
  reference: 'charge-1',
  price: usd('500'),
})
const cited = on('cited', 20, 'auditor', { kind: 'result', result })
const whole = on('whole', 21, 'auditor', {
  kind: 'result',
  result: { ...result, id: 'evidence-2', name: 'whole' },
})
const open = [granted, verifying, quoted, accepted]
const replay = (...events: PurchaseEvent[]) => replayPurchases(desk, events)
const change = (event: PurchaseEvent, fields: object) => ({ ...event, ...fields } as PurchaseEvent)

describe('delegated authority', () => {
  const requested = {
    delegate: 'buyer-agent',
    business: 'guide-co',
    seller: desk,
    operation: 'purchase',
    definition: 'review@1',
    input: 'D1@1',
    price: usd('500'),
  } as const

  it('covers exactly one act, window and amount', () => {
    expect(() => authorizeAct(mandate, requested, 10)).not.toThrow()
    expect(() => authorizeAct(mandate, requested, 99)).not.toThrow()
    for (const [altered, reason] of [
      [{ delegate: 'other' }, /delegate/],
      [{ business: 'other' }, /business/],
      [{ seller: { ...desk, company: 'other' } }, /seller/],
      [{ seller: { ...desk, environment: 'test' } }, /seller/],
      [{ operation: 'sell' }, /operation/],
      [{ definition: 'review@2' }, /definition/],
      [{ input: 'D2@1' }, /input/],
      [{ price: usd('501') }, /amount/],
      [{ price: { currency: 'EUR', amount: '500' } }, /Currency mismatch/],
    ] as const)
      expect(() => authorizeAct(mandate, { ...requested, ...altered }, 10)).toThrow(reason)
    for (const at of [9, 100])
      expect(() => authorizeAct(mandate, requested, at)).toThrow(/inactive/)
    expect(() => authorizeAct(mandate, requested, 10, 1n)).toThrow(/amount/)
  })

  it('compares amounts beyond the safe integer range exactly', () => {
    const limit = priceOf({ currency: 'USD', amount: 9007199254740992n })
    const wide = { ...mandate, limit }
    expect(() => authorizeAct(wide, { ...requested, price: limit }, 10)).not.toThrow()
    const price = usd('9007199254740993')
    expect(moneyOf(price).amount).toBe(9007199254740993n)
    expect(() => authorizeAct(wide, { ...requested, price }, 10)).toThrow(/amount/)
    for (const amount of ['1.5', '01', '-1', '1e2', 5])
      expect(() =>
        authorizeAct(mandate, { ...requested, price: { currency: 'USD', amount } as never }, 10)
      ).toThrow(TermsError)
  })

  it('stops at revocation and shares one cumulative limit across orders', () => {
    const revoke = on('revoke', 12, 'guide-co', { kind: 'revoke', delegation: 'mandate-1' })
    expect(() => replay(granted, quoted, revoke, accepted)).toThrow(/revoked/)
    expect(() => replay(granted, change(revoke, { by: 'buyer-agent' }))).toThrow(/principal/)
    // An accepted order survives a later revocation.
    const kept = replay(granted, quoted, accepted, change(revoke, { at: 13 }))
    expect(kept.receipts).toHaveLength(1)

    const second = { ...quote, id: 'quote-2' }
    const another = change(accepted, { cause: 'accept-2', order: 'buy-2', quote: second })
    const quoteTwo = change(quoted, { cause: 'quote-2', quote: second })
    expect(() => replay(granted, quoted, quoteTwo, accepted, another)).toThrow(/amount/)
  })

  it('shares one cumulative sell or resell limit across quotes', () => {
    const second = { ...quote, id: 'quote-2' }
    const sell: Delegation = {
      ...mandate,
      id: 'sell-1',
      principal: 'desk-co',
      delegate: 'clerk',
      operation: 'sell',
    }
    const selling = on('grant-s', 10, 'desk-co', { kind: 'delegate', delegation: sell })
    const byClerk = change(quoted, { by: 'clerk' })
    const again = change(byClerk, { cause: 'quote-2', quote: second })
    expect(replay(selling, byClerk, { ...byClerk, at: 20 }).events).toHaveLength(2)
    expect(() => replay(selling, byClerk, again)).toThrow(/Missing authority: sell/)
    // Deliberately, an expired quote still counts and revoking withdraws no issued quote.
    const late = { ...second, until: 90 }
    const expired = change(byClerk, { cause: 'quote-2', at: 70, quote: late })
    expect(() => replay(selling, byClerk, expired)).toThrow(/Missing authority: sell/)
    const revoke = on('stop', 12, 'desk-co', { kind: 'revoke', delegation: 'sell-1' })
    expect(replay(granted, selling, byClerk, revoke, accepted).receipts).toHaveLength(1)
    // Another grant for the same act covers the second quote.
    const extra = change(selling, { cause: 'grant-s2', delegation: { ...sell, id: 'sell-2' } })
    expect(replay(selling, extra, byClerk, again).events).toHaveLength(4)

    const resale = { seller: supplier, offer: 'sup-review@1' }
    const resell: Delegation = {
      ...sell,
      id: 'resale-1',
      principal: 'sup-co',
      delegate: 'desk-co',
      seller: supplier,
      operation: 'resell',
      input: 'sup-review@1',
    }
    const allow = on('resale', 10, 'sup-co', { kind: 'delegate', delegation: resell })
    const resold = change(quoted, { quote: { ...quote, resale } })
    const twice = change(quoted, { cause: 'quote-2', quote: { ...second, resale } })
    expect(() => replay(allow, resold, twice)).toThrow(/Missing authority: resell/)
  })

  it('lets only the owner of an authority grant it', () => {
    const forged = { ...mandate, principal: 'buyer-agent' }
    expect(() => replay(change(granted, { by: 'buyer-agent', delegation: forged }))).toThrow(
      /lacks this authority/
    )
    expect(() => replay(change(granted, { by: 'someone' }))).toThrow(/Only the principal/)
    const elsewhere = { ...mandate, seller: supplier }
    expect(() => replay(change(granted, { delegation: elsewhere }))).toThrow(/Seller mismatch/)
  })
})

describe('one receipt', () => {
  it('binds authority, terms, payment and evidence after a JSON round trip', () => {
    const events = [...open, acknowledged, paid, cited, whole]
    const { receipts } = replayPurchases(desk, JSON.parse(JSON.stringify(events)))
    expect(receipts).toEqual([
      {
        order: 'buy-1',
        sellerOrder: 'sell-9',
        acceptedAt: 12,
        mandate,
        quote,
        exposure: null,
        operator: 'desk-co',
        payment: { reference: 'charge-1', price: usd('500'), origin: 'processor' },
        delivery: 'met',
        results: [
          { ...result, origin: 'auditor', position: 1 },
          { ...result, id: 'evidence-2', name: 'whole', origin: 'auditor', position: 2 },
        ],
        resultCount: 2,
      },
    ])
    expect(Object.isFrozen(receipts[0]!.quote.price)).toBe(true)
    expect(compareReceipt({ mandate, quote }, JSON.parse(JSON.stringify(receipts[0])))).toEqual([])
  })

  it('accepts the same terms from any interface and no others', () => {
    const { price, id, ...rest } = quote
    const reordered = JSON.parse(JSON.stringify({ price, ...rest, id }))
    expect(
      replay(granted, quoted, change(accepted, { quote: reordered })).receipts[0]!.quote
    ).toEqual(quote)
    for (const altered of [
      { price: usd('499') },
      { price: { currency: 'EUR', amount: '500' } },
      { provider: 'alex' },
      { input: 'D2@1' },
      { until: 61 },
      {
        delivery: {
          ...quote.delivery,
          predicate: External({ verifier: 'citation', spec: 'cited' }),
        },
      },
    ])
      expect(() =>
        replay(granted, quoted, change(accepted, { quote: { ...quote, ...altered } }))
      ).toThrow(/differ from the quote/)
    expect(() => replay(granted, quoted, change(accepted, { at: 60 }))).toThrow(/expired/)
  })

  it('reports each substitution in a presented receipt', () => {
    const receipt = replay(...open, acknowledged, paid, cited, whole).receipts[0]!
    const compare = (altered: object) =>
      compareReceipt({ mandate, quote }, { ...receipt, ...altered })
    expect(compare({ quote: { ...quote, price: usd('600') } })).toEqual(['quote.price'])
    expect(compare({ mandate: { ...mandate, limit: usd('900') } })).toEqual(['mandate.limit'])
    expect(compare({ mandate: { ...mandate, input: 'D2@1' } })).toEqual(['mandate.input'])
    expect(compare({ payment: { ...receipt.payment!, price: usd('600') } })).toEqual([
      'payment.price',
    ])
    expect(compare({ payment: { ...receipt.payment!, origin: 'desk-co' } })).toEqual([
      'payment.origin',
    ])
    expect(compare({ results: [] })).toEqual(['resultCount', 'delivery'])
    const [first, second] = receipt.results
    expect(compare({ results: [{ ...first!, input: 'D2@1' }, second!] })).toEqual([
      'results.evidence-1: Evidence for another input',
    ])
    expect(compare({ results: [{ ...first!, origin: 'maya' }, second!] })).toEqual([
      'results.evidence-1: Untrusted evidence origin',
    ])
    expect(compare({ acceptedAt: 100 })).toEqual([
      'authority: Delegation inactive',
      'quote: Quote expired',
    ])
    expect(() => compare({ extra: true })).toThrow(/Unknown field/)
  })

  it('recovers both order IDs after a lost reply and a transfer of operator', () => {
    const late = change(accepted, { at: 30 })
    const lost = replay(...open, late)
    expect(lost.receipts).toHaveLength(1)
    expect(lost.receipts[0]).toMatchObject({ order: 'buy-1', sellerOrder: null, acceptedAt: 12 })

    const transfer = on('move', 15, 'desk-co', { kind: 'transfer', operator: 'new-ops' })
    const moved = replay(
      ...open,
      acknowledged,
      transfer,
      cited,
      whole,
      change(acknowledged, { at: 40 }),
      late
    )
    expect(moved.receipts).toHaveLength(1)
    expect(moved.receipts[0]).toMatchObject({
      order: 'buy-1',
      sellerOrder: 'sell-9',
      operator: 'new-ops',
      quote,
      delivery: 'met',
    })
    // The former operator can no longer write, and neither ID can be replaced.
    expect(() => replay(...open, change(transfer, { at: 12 }), acknowledged)).toThrow(
      /current operator/
    )
    expect(() =>
      replay(...open, acknowledged, change(acknowledged, { sellerOrder: 'sell-10' }))
    ).toThrow(/Changed retry/)
    expect(() =>
      replay(
        ...open,
        acknowledged,
        change(acknowledged, { cause: 'ack-2', sellerOrder: 'sell-10' })
      )
    ).toThrow(/already acknowledged/)
    expect(() => replay(...open, change(accepted, { cause: 'again', order: 'buy-2' }))).toThrow(
      TermsError
    )
  })
})

describe('delivery evidence', () => {
  it('never treats payment as delivery or delivery as payment', () => {
    expect(replay(...open, paid).receipts[0]).toMatchObject({ delivery: 'open' })
    expect(replay(...open, cited, whole).receipts[0]).toMatchObject({
      payment: null,
      delivery: 'met',
    })
    expect(() => replay(...open, change(paid, { price: usd('499') }))).toThrow(/accepted price/)
    expect(() => replay(...open, change(paid, { by: 'desk-co' }))).toThrow(/payment origin/)
  })

  it('authenticates the origin before the predicate reads the named result', () => {
    // A failed result from the right origin is a valid observation with a failed outcome.
    const failed = change(cited, { result: { ...result, passed: false } })
    expect(replay(...open, failed).receipts[0]!.delivery).toBe('failed')
    // A passing result from the wrong origin is no observation at all.
    expect(() => replay(...open, change(cited, { by: 'maya' }))).toThrow(
      /Untrusted evidence origin/
    )
    expect(evaluateDelivery(quote.delivery.predicate, { citation: true, whole: true })).toBe('met')
    expect(() => replay(...open, change(cited, { result: { ...result, name: 'fee' } }))).toThrow(
      /Unknown result/
    )
  })

  it('rejects D2 evidence, a changed provider and a broken composite', () => {
    for (const [altered, reason] of [
      [{ input: 'D2@1' }, /another input/],
      [{ definition: 'review@2' }, /another definition/],
      [{ provider: 'alex' }, /another provider/],
      [{ order: 'buy-2' }, /Unknown order/],
    ] as const)
      expect(() => replay(...open, change(cited, { result: { ...result, ...altered } }))).toThrow(
        reason
      )
    expect(replay(...open, cited).receipts[0]!.delivery).toBe('open')
    const broken = { ...result, id: 'evidence-2', name: 'whole', passed: false }
    expect(replay(...open, cited, change(whole, { result: broken })).receipts[0]!.delivery).toBe(
      'failed'
    )
    expect(() => replay(...open, cited, change(cited, { cause: 'copy' }))).toThrow(
      /already recorded/
    )
  })

  it('never lets one result satisfy two different requirements', () => {
    const cite = (spec: string) => External({ verifier: 'citation', spec })
    const origins = { citation: 'auditor' }
    const twice = { ...quote, delivery: { predicate: AND(cite('cited'), cite('dated')), origins } }
    expect(() => replay(change(quoted, { quote: twice }))).toThrow(/two requirements/)
    const copied = { ...quote, delivery: { predicate: AND(cite('cited'), cite('cited')), origins } }
    const events = [granted, verifying, change(quoted, { quote: copied })]
    const receipt = replay(...events, change(accepted, { quote: copied }), cited).receipts[0]!
    expect(receipt.delivery).toBe('met')
    expect(compareReceipt({ mandate, quote: twice }, { ...receipt, quote: twice })).toEqual([
      'quote: One result name has two requirements',
    ])
  })

  it('reports a hidden or reordered result, within what the reader can know', () => {
    const failed = change(whole, { result: { ...result, passed: false, id: 'evidence-3' } })
    const receipt = replay(...open, cited, whole, { ...failed, cause: 'retest', at: 22 })
      .receipts[0]!
    expect(receipt).toMatchObject({ delivery: 'failed', resultCount: 3 })
    const approved = { mandate, quote }
    const [first, second, third] = receipt.results
    // Someone who drops or moves a result without renumbering is always caught.
    const cut = { ...receipt, results: [first!, second!], delivery: 'met' } as const
    expect(compareReceipt(approved, cut)).toEqual(['resultCount'])
    const moved = { ...receipt, results: [third!, second!, first!], delivery: 'met' } as const
    expect(compareReceipt(approved, moved)).toEqual(['results.position'])

    // The seller can renumber, so this needs a record from somewhere else.
    const hidden = { ...cut, resultCount: 2 }
    expect(compareReceipt(approved, hidden)).toEqual([])
    const swapped = [third!, second!, first!].map((row, i) => ({ ...row, position: i + 1 }))
    const reordered = { ...receipt, results: swapped, delivery: 'met' } as const
    expect(compareReceipt(approved, reordered)).toEqual([])
    const journal = { origin: null, results: receipt.results }
    const statements = receipt.results.map(({ position: _, ...stated }) => stated)
    const auditor = { origin: 'auditor', results: statements }
    expect(compareReceipt({ ...approved, records: [journal, auditor] }, receipt)).toEqual([])
    for (const [record, name] of [
      [journal, 'journal'],
      [auditor, 'auditor'],
    ] as const) {
      const check = (presented: typeof receipt) =>
        compareReceipt({ ...approved, records: [record] }, presented)
      expect(check(hidden)).toEqual([`records.${name}: Results differ at entry 3`])
      expect(check(reordered)).toEqual([`records.${name}: Results differ at entry 1`])
    }
    // A record from someone whose statements never counted proves nothing.
    const stranger = { origin: 'friend', results: [] }
    expect(compareReceipt({ ...approved, records: [stranger] }, receipt)).toEqual([
      'records.friend: Unknown origin',
    ])
  })

  it('reports evidence that a presented receipt uses twice', () => {
    const receipt = replay(...open, paid, cited, whole).receipts[0]!
    const [first, second] = receipt.results
    const compare = (altered: object) =>
      compareReceipt({ mandate, quote }, { ...receipt, ...altered })
    expect(compare({ results: [first!, { ...second!, id: first!.id }] })).toEqual([
      'results.evidence-1: Evidence already recorded',
    ])
    expect(compare({ results: [first!, { ...second!, id: 'charge-1' }] })).toEqual([
      'results.charge-1: Evidence already recorded',
    ])
  })

  it('verifies with a grant that permits nothing else', () => {
    expect(() => replay(granted, quoted, accepted, cited)).toThrow(/Missing authority: verify/)
    for (const operation of ['sell', 'inspect', 'deploy', 'purchase'] as const)
      expect(() =>
        authorizeAct(
          verifyGrant,
          {
            delegate: 'auditor',
            business: 'guide-co',
            seller: desk,
            operation,
            definition: 'review@1',
            input: 'D1@1',
            price: usd('0'),
          },
          20
        )
      ).toThrow(/operation/)
    expect(() => replay(verifying, change(quoted, { by: 'auditor' }))).toThrow(
      /Missing authority: sell/
    )
    const revoke = on('stop', 19, 'desk-co', { kind: 'revoke', delegation: 'verify-1' })
    expect(() => replay(...open, revoke, cited)).toThrow(/Missing authority: verify/)
  })

  it('evaluates three states and refuses predicates it cannot check', () => {
    const a = External({ verifier: 'a', spec: null })
    const b = External({ verifier: 'b', spec: null })
    expect(evaluateDelivery(OR(a, b), { a: true })).toBe('met')
    expect(evaluateDelivery(OR(a, b), { a: false })).toBe('open')
    expect(evaluateDelivery(OR(a, b), { a: false, b: false })).toBe('failed')
    expect(evaluateDelivery(AND(a, b), { a: false })).toBe('failed')
    const human = { predicate: HumanSign({ signerRoles: ['owner'] }), origins: {} }
    expect(() => replay(change(quoted, { quote: { ...quote, delivery: human } }))).toThrow(
      /Unsupported/
    )
    const missing = { ...quote.delivery, origins: { citation: 'auditor' } }
    expect(() => replay(change(quoted, { quote: { ...quote, delivery: missing } }))).toThrow(
      /one origin/
    )
  })
})

describe('shared definitions', () => {
  const graph: OfferGraph = {
    definitions: {
      'review@1': { uses: [] },
      'article@1': { uses: [{ definition: 'review@1', when: 'disputed' }] },
    },
    offers: {
      'desk-review': { seller: 'desk-co', delivers: 'review@1', resells: null },
      'guide-review': { seller: 'guide-co', delivers: 'review@1', resells: null },
      'guide-article': { seller: 'guide-co', delivers: 'article@1', resells: null },
    },
  }

  it('finds two direct offers and one conditional dependency', () => {
    const direct = { steps: [], when: [], resells: null }
    expect(offersUsing(graph, 'review@1')).toEqual([
      { offer: 'desk-review', seller: 'desk-co', ...direct },
      {
        offer: 'guide-article',
        seller: 'guide-co',
        steps: ['review@1'],
        when: ['disputed'],
        resells: null,
      },
      { offer: 'guide-review', seller: 'guide-co', ...direct },
    ])
    const cyclic = {
      ...graph.definitions,
      'review@1': { uses: [{ definition: 'article@1', when: null }] },
    }
    expect(() => offersUsing({ ...graph, definitions: cyclic }, 'review@1')).toThrow(/cycle/)
    expect(() => offersUsing(graph, 'review@2')).toThrow(/Unknown definition/)
  })

  it('skips shared dependencies that never lead to the definition', () => {
    // Two routes at each of 30 levels make a billion paths, none of them relevant.
    const levels = Array.from({ length: 30 }, (_, i) => {
      const next = { definition: `part-${i + 1}`, when: null }
      return [`part-${i}`, { uses: [next, { ...next, when: 'retry' }] }] as const
    })
    const definitions = {
      'review@1': { uses: [] },
      ...Object.fromEntries(levels),
      'part-30': { uses: [] },
    }
    const offers = { deep: { seller: 'desk-co', delivers: 'part-0', resells: null } }
    expect(offersUsing({ definitions, offers }, 'review@1')).toEqual([])
    const looped = { ...definitions, 'part-30': { uses: [{ definition: 'part-3', when: null }] } }
    expect(() => offersUsing({ definitions: looped, offers }, 'review@1')).toThrow(/cycle/)
    const broken = { ...definitions, 'part-30': { uses: [{ definition: 'gone', when: null }] } }
    expect(() => offersUsing({ definitions: broken, offers }, 'review@1')).toThrow(/Unknown/)
  })

  it('refuses offers that resell each other', () => {
    const offer = (resells: string | null) => ({
      seller: 'desk-co',
      delivers: 'review@1',
      resells,
    })
    const paths = (offers: OfferGraph['offers']) => () =>
      offersUsing({ ...graph, offers }, 'review@1')
    expect(paths({ a: offer('b'), b: offer('c'), c: offer(null) })).not.toThrow()
    expect(paths({ a: offer('a') })).toThrow(/Circular resale/)
    expect(paths({ a: offer('b'), b: offer('a') })).toThrow(/Circular resale/)
    expect(paths({ a: offer('b'), b: offer('c'), c: offer('b') })).toThrow(/Circular resale/)
  })

  it('requires a supplier grant to resell but none to depend', () => {
    const resold = { ...quote, resale: { seller: supplier, offer: 'sup-review@1' } }
    const offer = change(quoted, { quote: resold })
    expect(replay(quoted).events).toHaveLength(1)
    expect(() => replay(offer)).toThrow(/Missing authority: resell/)
    const grant: Delegation = {
      ...mandate,
      id: 'resale-1',
      principal: 'sup-co',
      delegate: 'desk-co',
      seller: supplier,
      operation: 'resell',
      input: 'sup-review@1',
    }
    const allow = on('resale', 10, 'sup-co', { kind: 'delegate', delegation: grant })
    expect(replay(allow, offer).events).toHaveLength(2)
    const other = { ...resold, resale: { seller: supplier, offer: 'sup-review@2' } }
    expect(() => replay(allow, change(quoted, { quote: other }))).toThrow(
      /Missing authority: resell/
    )
  })
})

describe('purchase journal', () => {
  it('refuses a list with a hole', () => {
    const predicates = [External({ verifier: 'citation', spec: null })]
    predicates.length = 2
    Object.assign(predicates, { note: 'hides the hole from a key count' })
    const delivery = { predicate: { kind: 'and', predicates }, origins: { citation: 'auditor' } }
    expect(() => replay(change(quoted, { quote: { ...quote, delivery } }))).toThrow(
      /Invalid field event.quote.delivery.predicate.predicates.1/
    )
  })

  it('treats names of built-in properties as ordinary references', () => {
    const name = 'constructor'
    const delivery = {
      predicate: External({ verifier: name, spec: null }),
      origins: { [name]: 'auditor' },
    }
    const terms = { ...quote, id: 'toString', delivery }
    const events = [granted, verifying, change(quoted, { quote: terms })]
    const bought = change(accepted, { order: '__proto__', quote: terms })
    const seen = change(cited, { result: { ...result, order: '__proto__', name } })
    expect(replay(...events, bought).receipts[0]!.delivery).toBe('open')
    expect(replay(...events, bought, seen).receipts[0]!.delivery).toBe('met')
    const absent = { predicate: External({ verifier: name, spec: null }), origins: {} }
    expect(() => replay(change(quoted, { quote: { ...quote, delivery: absent } }))).toThrow(
      /one origin/
    )
  })

  it('refuses foreign scopes, disorder and values JSON cannot carry', () => {
    const foreign = { ...desk, environment: 'test' } as const
    expect(() => replayPurchases(foreign, [granted])).toThrow(/Scope mismatch/)
    expect(() => replay(quoted, granted)).toThrow(/out of order/)
    const accessor = Object.defineProperty({ ...granted }, 'by', {
      enumerable: true,
      get: () => 'guide-co',
    })
    for (const bad of [accessor, { ...granted, extra: 1 }, { ...granted, kind: 'other' }, null])
      expect(() => replay(bad as PurchaseEvent)).toThrow(TermsError)
    expect(() =>
      replay(granted, change(granted, { delegation: { ...mandate, limit: usd('900') } }))
    ).toThrow(/Changed retry/)
  })
})
