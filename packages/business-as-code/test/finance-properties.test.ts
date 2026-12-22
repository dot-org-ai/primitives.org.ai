import { describe, expect, it } from 'vitest'
import {
  External,
  TermsError,
  compareReceipt,
  decidePrice,
  replayBooks,
  replayPurchases,
  replaySettlement,
  settlementBookEvents,
} from '../src/finance/index.js'
import type {
  Delegation,
  PurchaseEvent,
  PurchaseQuote,
  SettlementEvent,
} from '../src/finance/index.js'

// Generated histories. Every seed is fixed, so a failure names a history to replay.
const scope = { tenant: 'app', startup: 'app', company: 'app-co', environment: 'live' } as const
const host = { scope, observers: ['processor', 'bank'] }
const usd = (amount: number | bigint) => ({ currency: 'USD', amount: String(amount) })

/** Mulberry32. Deterministic across platforms. */
function random(seed: number) {
  let state = seed
  const next = () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const below = (limit: number) => Math.floor(next() * limit)
  return { below, pick: <T>(items: readonly T[]) => items[below(items.length)]! }
}
type Random = ReturnType<typeof random>
type Draft = { by: string; kind: string } & Record<string, unknown>

/** Keep what the replay accepts, as a host would. Any other error is a defect. */
function grow<E>(
  length: number,
  draft: (i: number, accepted: readonly E[]) => Draft,
  replay: (events: E[]) => unknown
) {
  const events: E[] = []
  let refused = 0
  for (let i = 0; i < length; i++) {
    const event = { scope, cause: `e${i}`, at: i, ...draft(i, events) } as E
    try {
      replay([...events, event])
      events.push(event)
    } catch (error) {
      if (!(error instanceof TermsError)) throw error
      refused++
    }
  }
  return { events, refused }
}

/** Redeliver accepted events later, at random positions and with reordered fields. */
function redeliver<E extends { at: number }>(events: readonly E[], { below, pick }: Random) {
  return events.flatMap((event, i) => {
    const copies = Array.from({ length: below(3) }, () => {
      const { at, ...rest } = pick(events.slice(0, i + 1))
      return { at: at + below(100), ...JSON.parse(JSON.stringify(rest)) } as E
    })
    return [event, ...copies]
  })
}

const recovery = {
  basis: 'gross-revenue',
  rateBasisPoints: 777,
  ceiling: '900',
  from: 0,
  until: 9999,
}
const agreement = (by: string, terms: object): Draft[] => [
  { by, kind: 'agreement', agreement: terms },
  { by: 'app-co', kind: 'agree', agreement: (terms as { id: string }).id },
]
const authorize = (id: string, of: string, limit: number): Draft => ({
  by: 'app-co',
  kind: 'authorize',
  authorization: {
    id,
    agreement: of,
    limit: usd(limit),
    reservePerSale: usd(7),
    from: 0,
    until: 9999,
  },
})
const parties = { sponsor: 'studio', beneficiary: 'app-co', suppliers: ['db-co'] }
const window = { currency: 'USD', limit: '1500', from: 0, until: 9999 }
const opening: Draft[] = [
  ...agreement('db-co', {
    id: 'collect',
    kind: 'collection',
    seller: 'app-co',
    supplier: 'db-co',
    collector: 'processor',
    currency: 'USD',
    limitBasisPoints: 6111,
  }),
  ...agreement('db-co', {
    id: 'discount',
    kind: 'discount',
    seller: 'app-co',
    supplier: 'db-co',
    currency: 'USD',
    maximum: '40',
  }),
  ...agreement('studio', { id: 'grant', kind: 'grant', ...parties, ...window, recovery: null }),
  ...agreement('studio', { id: 'advance', kind: 'advance', ...parties, ...window, recovery }),
  authorize('collecting', 'collect', 1800),
  authorize('drawing', 'advance', 700),
]

function settle(seed: number, length: number) {
  const r = random(seed)
  const { below, pick } = r
  const id = (prefix: string) => prefix + below(5)
  const some = () => usd(1 + below(pick([20, 150])))
  const saleOf = (sale: string) => 100 + 83 * Number(sale.slice(1))
  const replay = (events: SettlementEvent[]) => replaySettlement(host, events)
  const draft = (i: number, accepted: readonly SettlementEvent[]): Draft => {
    if (i < opening.length) return opening[i]!
    const sale = id('s')
    const moves = accepted.flatMap((event) => ('evidence' in event ? [event.evidence] : []))
    const movement = pick([...moves, 'none'])
    const kindOf = (evidence: string) =>
      accepted.find((event) => 'evidence' in event && event.evidence === evidence)?.kind
    const attempts = accepted.flatMap((event) =>
      event.kind === 'allocate' ? [event.allocation] : event.kind === 'draw' ? [event.draw] : []
    )
    const { id: attempt, price: expected } = pick([
      ...attempts.slice(-6),
      { id: 'none', price: some() },
    ])
    const evidence = pick(['m' + i, 'm' + i, 'm' + i, 'm' + (i - 5)])
    const app = { by: 'app-co' }
    const bank = { by: pick([...Array(7).fill('bank'), 'app-co']) }
    const allocate = (by: string, source: object): Draft => {
      const allocation = { id: 'a' + i, obligation: id('o'), source, price: some() }
      return { by, kind: 'allocate', allocation }
    }
    return pick<() => Draft>([
      () => ({
        ...app,
        kind: 'sale',
        sale: {
          id: sale,
          sellerOrder: 'x' + sale,
          quote: 'q' + sale,
          seller: scope,
          account: 'acct',
          collector: 'processor',
          price: usd(saleOf(sale)),
        },
      }),
      () => ({
        by: pick(['processor', 'processor', 'processor', 'bank']),
        kind: 'charge',
        sale,
        seller: 'app-co',
        account: 'acct',
        evidence,
        price: usd(saleOf(sale)),
        fee: String(below(30)),
      }),
      () => ({
        ...app,
        kind: 'obligation',
        obligation: {
          id: id('o'),
          supplier: 'db-co',
          order: 'buy',
          occurrence: id('month'),
          terms: 'db@1',
          listed: usd(50 + below(400)),
          discount: pick([null, { agreement: 'discount', amount: String(1 + below(50)) }]),
        },
      }),
      () => ({
        by: 'studio',
        kind: 'assign',
        credit: { id: id('c'), agreement: pick(['grant', 'advance']), price: usd(1 + below(900)) },
      }),
      () => ({ by: 'studio', kind: 'withdraw', credit: id('c'), price: some() }),
      () => allocate('studio', { kind: 'credit', credit: id('c') }),
      () => allocate('app-co', { kind: 'invoice', invoice: 'i' + i }),
      () => allocate('processor', { kind: 'sale', sale, authorization: 'collecting' }),
      () => {
        // Usually the exact share, sometimes a wrong amount.
        const price = usd(Math.floor((saleOf(sale) * 777) / 10000) + pick([0, 0, 0, 1]))
        return {
          by: 'studio',
          kind: 'draw',
          draw: { id: 'd' + i, sale, authorization: 'drawing', price },
        }
      },
      () => ({
        ...bank,
        kind: 'confirm',
        attempt,
        evidence,
        price: pick([expected, expected, some()]),
      }),
      () => ({
        ...bank,
        kind: 'confirm',
        attempt,
        evidence,
        price: pick([expected, expected, some()]),
      }),
      () => ({ ...bank, kind: 'cancel', attempt }),
      () => ({ ...bank, kind: 'remit', obligation: id('o'), evidence, price: some() }),
      () => ({
        by: movement !== 'none' && kindOf(movement) === 'charge' ? 'processor' : bank.by,
        kind: 'reverse',
        movement,
        evidence,
        price: some(),
      }),
    ])()
  }
  return { ...grow(length, draft, replay), r }
}

/** Independent totals, taken from the accepted events and never from the views. */
function totals(events: readonly SettlementEvent[]) {
  const kinds = new Map<string, string>()
  const net: Record<string, bigint> = {}
  const add = (key: string, amount: bigint) => (net[key] = (net[key] ?? 0n) + amount)
  const legs: { cause: string; amount: bigint }[] = []
  const sign: Record<string, bigint> = { charge: 1n, sale: -1n, invoice: -1n, draw: -1n }
  const move = (kind: string, evidence: string, amount: bigint, fee = 0n) => {
    kinds.set(evidence, kind)
    add(kind, amount)
    if (sign[kind]) legs.push({ cause: evidence, amount: sign[kind]! * amount - fee })
  }
  for (const event of events) {
    if (event.kind === 'allocate') kinds.set(event.allocation.id, event.allocation.source.kind)
    if (event.kind === 'draw') kinds.set(event.draw.id, 'draw')
    if (event.kind === 'obligation') {
      const { listed, discount } = event.obligation
      add('billed', BigInt(listed.amount) - BigInt(discount?.amount ?? 0))
    }
    if (event.kind === 'charge') {
      add('fee', BigInt(event.fee))
      move('charge', event.evidence, BigInt(event.price.amount), BigInt(event.fee))
    }
    if (event.kind === 'confirm')
      move(kinds.get(event.attempt)!, event.evidence, BigInt(event.price.amount))
    if (event.kind === 'remit') move('remit', event.evidence, BigInt(event.price.amount))
    if (event.kind === 'reverse') {
      const kind = kinds.get(event.movement)!
      if (kind === 'remit') add('billed', -BigInt(event.price.amount))
      move(kind, event.evidence, -BigInt(event.price.amount))
    }
  }
  return { of: (key: string) => net[key] ?? 0n, legs }
}

describe('generated settlements', () => {
  it('conserve money, respect every limit and reconcile with the books', () => {
    const seen = new Set<string>()
    let refused = 0
    for (let seed = 1; seed <= 10; seed++) {
      const run = settle(seed, 200)
      refused += run.refused
      for (const event of run.events) seen.add(event.kind)
      const state = replaySettlement(host, run.events)
      const { of, legs } = totals(run.events)
      const add = <T>(rows: readonly T[], read: (row: T) => string) =>
        rows.reduce((total, row) => total + BigInt(read(row)), 0n)
      const { sales, obligations, credits, advances, draws } = state

      // Each view adds up to the same events.
      expect(add(sales, (row) => row.charged) - add(sales, (row) => row.refunded)).toBe(
        of('charge')
      )
      expect(add(sales, (row) => row.collected)).toBe(of('sale'))
      expect(add(obligations, (row) => row.collected)).toBe(of('sale'))
      expect(add(obligations, (row) => row.sponsored)).toBe(of('credit'))
      expect(add(credits, (row) => row.funded)).toBe(of('credit'))
      expect(add(obligations, (row) => row.invoiced)).toBe(of('invoice'))
      expect(add(sales, (row) => row.drawn)).toBe(of('draw'))
      expect(add(advances, (row) => row.drawn)).toBe(of('draw'))
      expect(add(obligations, (row) => row.remitted)).toBe(of('remit'))
      expect(add(obligations, (row) => row.due)).toBe(of('billed'))
      const confirmed = draws.filter((row) => row.status === 'confirmed')
      expect(add(confirmed, (row) => row.amount) - add(draws, (row) => row.returned)).toBe(
        of('draw')
      )

      // No limit is ever exceeded.
      for (const row of obligations) {
        expect(BigInt(row.held)).toBeGreaterThanOrEqual(0n)
        expect(BigInt(row.remitted)).toBeLessThanOrEqual(BigInt(row.due))
        if (row.refunded === '0')
          expect(BigInt(row.outstanding)).toBeGreaterThanOrEqual(BigInt(row.pending))
      }
      for (const row of credits) expect(BigInt(row.available)).toBeGreaterThanOrEqual(0n)
      for (const row of sales)
        if (row.refunded === '0') expect(BigInt(row.proceeds)).toBeGreaterThanOrEqual(0n)
      const live = draws.filter((row) => row.status !== 'cancelled')
      expect(new Set(live.map((row) => row.sale)).size).toBe(live.length)
      expect(add(live, (row) => row.amount)).toBeLessThanOrEqual(700n)

      // The bank statement comes from the events. The projected postings must match it.
      const posts = settlementBookEvents(state, () => '2026-12')
      const transactions = legs.map(({ cause, amount }) => ({
        id: 'b-' + cause,
        cause,
        ...usd(amount),
      }))
      const close = {
        kind: 'close',
        scope,
        cause: 'close',
        period: '2026-12',
        statement: { id: 'bank', scope, period: '2026-12', transactions },
      } as const
      const books = replayBooks(scope, [...posts, close])
      const balance = (prefix: string) =>
        add(
          books.balances.filter((row) => row.account.startsWith(prefix)),
          (row) => row.amount
        )
      const proceeds = add(sales, (row) => row.proceeds)
      expect(balance('cash')).toBe(proceeds - of('invoice'))
      expect(balance('revenue')).toBe(-of('charge'))
      expect(balance('cost-of-revenue/fees')).toBe(of('fee'))
      expect(balance('cost-of-revenue/suppliers')).toBe(of('billed'))
      expect(balance('payable/suppliers')).toBe(of('remit') - of('billed'))
      expect(balance('clearing/suppliers')).toBe(add(obligations, (row) => row.held))
      expect(balance('sponsor-funding')).toBe(of('draw') - of('credit'))

      // Redelivery changes nothing.
      expect(replaySettlement(host, redeliver(run.events, run.r))).toEqual(state)
    }
    expect(refused).toBeGreaterThan(200)
    expect([...seen].sort()).toEqual(
      'agree agreement allocate assign authorize cancel charge confirm draw obligation remit reverse sale withdraw'.split(
        ' '
      )
    )
  })
})

const buyers = ['ann', 'bob']
function quoteOf(id: string, business: string, input: string, amount: number): PurchaseQuote {
  return {
    id,
    offer: 'lookup@1',
    business,
    seller: scope,
    provider: 'app-co',
    definition: 'lookup@1',
    input,
    price: usd(amount),
    collector: 'bank',
    delivery: { predicate: External({ verifier: 'found', spec: null }), origins: { found: 'qa' } },
    resale: null,
    pricing: null,
    until: 9999,
  }
}
function grantOf(
  id: string,
  operation: Delegation['operation'],
  business: string,
  input: string,
  limit: number
): Delegation {
  const buying = operation === 'purchase'
  return {
    id,
    principal: buying ? business : 'app-co',
    delegate: buying ? business + '-agent' : operation === 'sell' ? 'clerk' : 'qa',
    business,
    seller: scope,
    operation,
    definition: 'lookup@1',
    input,
    limit: usd(limit),
    from: 0,
    until: 9999,
  }
}

describe('generated purchases', () => {
  it('never exceed a grant, reuse a quote or change on redelivery', () => {
    const replay = (events: PurchaseEvent[]) => replayPurchases(scope, events)
    let accepted = 0
    for (let seed = 1; seed <= 10; seed++) {
      const r = random(seed)
      const { below, pick } = r
      const quotes: PurchaseQuote[] = []
      const mandates: Delegation[] = []
      /** Usually a grant for the same act, possibly refused, revoked or used up. */
      const mandateFor = ({ business, input }: PurchaseQuote) => {
        const fit = mandates.filter((row) => row.business === business && row.input === input)
        return below(5) && fit.length ? pick(fit).id : 'g' + below(12)
      }
      const { events } = grow(
        160,
        (i, history): Draft => {
          const business = pick(buyers)
          const input = pick(['q1', 'q2'])
          const orders = history.flatMap((event) => (event.kind === 'accept' ? [event] : []))
          const bought = orders.length ? pick(orders) : null
          const order = bought?.order ?? 'none'
          const quote = quotes.length ? pick(quotes) : quoteOf('none', business, input, 1)
          return pick<() => Draft>([
            () => {
              const operation = pick(['purchase', 'purchase', 'sell', 'verify'] as const)
              const delegation = grantOf('g' + below(12), operation, business, input, below(300))
              if (operation === 'purchase') mandates.push(delegation)
              return { by: delegation.principal, kind: 'delegate', delegation }
            },
            () => {
              const next = quoteOf('q' + i, business, input, 1 + below(120))
              quotes.push(next)
              return { by: pick(['app-co', 'clerk']), kind: 'quote', quote: next }
            },
            () => ({
              by: quote.business + '-agent',
              kind: 'accept',
              order: 'b' + below(12),
              mandate: mandateFor(quote),
              quote,
            }),
            () => ({
              by: quote.business + '-agent',
              kind: 'accept',
              order: 'b' + below(12),
              mandate: mandateFor(quote),
              quote,
            }),
            () => ({ by: 'app-co', kind: 'acknowledge', order, sellerOrder: 'x' + below(12) }),
            () => ({
              by: 'bank',
              kind: 'pay',
              order,
              reference: 'p' + below(20),
              price: (bought?.quote ?? quote).price,
            }),
            () => ({
              by: 'qa',
              kind: 'result',
              result: {
                id: 'r' + below(20),
                order,
                name: 'found',
                definition: 'lookup@1',
                input: bought?.quote.input ?? input,
                provider: 'app-co',
                passed: below(2) === 0,
              },
            }),
            () => ({
              by: pick(['app-co', ...buyers]),
              kind: 'revoke',
              delegation: below(4) ? 'none' : 'g' + below(12),
            }),
          ])()
        },
        replay
      )
      const state = replay(events)
      const { receipts } = state
      accepted += receipts.length
      expect(new Set(receipts.map((row) => row.quote.id)).size).toBe(receipts.length)
      const used = new Map<string, bigint>()
      const sold = new Map<string, bigint>()
      const allowed = new Map<string, bigint>()
      const add = (map: Map<string, bigint>, key: string, amount: string) =>
        map.set(key, (map.get(key) ?? 0n) + BigInt(amount))
      for (const { mandate, quote } of receipts) {
        add(used, mandate.id, quote.price.amount)
        expect(used.get(mandate.id)! <= BigInt(mandate.limit.amount)).toBe(true)
        expect([mandate.business, mandate.input]).toEqual([quote.business, quote.input])
      }
      for (const event of events) {
        if (event.kind === 'delegate' && event.delegation.operation === 'sell')
          add(
            allowed,
            event.delegation.business + event.delegation.input,
            event.delegation.limit.amount
          )
        if (event.kind === 'quote' && event.by === 'clerk')
          add(sold, event.quote.business + event.quote.input, event.quote.price.amount)
      }
      for (const [act, amount] of sold) expect(amount <= allowed.get(act)!).toBe(true)
      for (const receipt of receipts) {
        const { mandate, quote } = receipt
        const records = [
          { origin: null, results: receipt.results },
          { origin: 'qa', results: receipt.results },
        ]
        expect(compareReceipt({ mandate, quote, records }, receipt)).toEqual([])
        // Hide any one result and renumber the rest. Only a separate record shows it.
        for (const hidden of receipt.results) {
          const results = receipt.results
            .filter((row) => row !== hidden)
            .map((row, i) => ({ ...row, position: i + 1 }))
          const passed = results.at(-1)?.passed
          const delivery = passed === undefined ? 'open' : passed ? 'met' : 'failed'
          const forged = { ...receipt, results, resultCount: results.length, delivery } as const
          expect(compareReceipt({ mandate, quote }, forged)).toEqual([])
          expect(compareReceipt({ mandate, quote, records }, forged)).toHaveLength(2)
        }
        expect(receipt.payment?.price ?? quote.price).toEqual(quote.price)
      }
      expect(replay(redeliver(events, r))).toEqual(state)
    }
    expect(accepted).toBeGreaterThan(20)
  })
})

describe('generated prices', () => {
  it('charge the least increment that meets the target margin', () => {
    const { below, pick } = random(7)
    for (let i = 0; i < 2000; i++) {
      const targetBasisPoints = below(10000)
      const step = 1n + BigInt(below(9))
      const total = BigInt(below(1e9)) * pick([0n, 1n, 10n ** 20n])
      const count = 1n + BigInt(below(1000))
      const minimum = 1n + BigInt(below(20))
      const decision = decidePrice(
        {
          policy: {
            id: 'p',
            currency: 'USD',
            unit: 'u',
            targetBasisPoints,
            floorBasisPoints: below(targetBasisPoints + 1),
            minimum: String(minimum),
            maximum: null,
            increment: String(step),
            rounding: 'up',
            quote: { ttl: 1, onReprice: 'honor' },
          },
          basis: {
            id: 'b',
            currency: 'USD',
            unit: 'u',
            total: String(total),
            units: String(count),
            from: 0,
            until: 1,
          },
          fixed: null,
        },
        0
      )
      const enough = (price: bigint) =>
        price >= minimum &&
        (price * count - total) * 10000n >= price * count * BigInt(targetBasisPoints)
      const amount = BigInt(decision.amount!)
      expect(decision.status).toBe('quotable')
      expect(amount % step).toBe(0n)
      expect(enough(amount)).toBe(true)
      expect(amount === step || !enough(amount - step)).toBe(true)
    }
  })
})

// A replay that rescans its history takes minutes at this size instead of about a second.
describe('long histories', () => {
  it('replays 3,000 orders, each with its own grants', () => {
    const events = Array.from({ length: 3000 }, (_, i) => {
      const quote = quoteOf('q' + i, 'ann', 'i' + i, 1)
      const result = { id: 'r' + i, order: 'b' + i, name: 'found', definition: 'lookup@1' }
      const bodies: Draft[] = [
        {
          by: 'ann',
          kind: 'delegate',
          delegation: grantOf('g' + i, 'purchase', 'ann', 'i' + i, 1),
        },
        {
          by: 'app-co',
          kind: 'delegate',
          delegation: grantOf('v' + i, 'verify', 'ann', 'i' + i, 0),
        },
        { by: 'app-co', kind: 'quote', quote },
        { by: 'ann-agent', kind: 'accept', order: 'b' + i, mandate: 'g' + i, quote },
        {
          by: 'qa',
          kind: 'result',
          result: { ...result, input: 'i' + i, provider: 'app-co', passed: true },
        },
      ]
      return bodies.map((body, j) => ({ scope, cause: `e${i}-${j}`, at: i, ...body }))
    }).flat() as PurchaseEvent[]
    const { receipts } = replayPurchases(scope, events)
    expect(receipts.filter((row) => row.delivery === 'met')).toHaveLength(3000)
  })

  it('settles 5,000 sales and bills', () => {
    const setup = opening.map((body) => ({
      ...body,
      ...(body.kind === 'authorize'
        ? { authorization: { ...(body['authorization'] as object), limit: usd(1_000_000) } }
        : {}),
    }))
    const bodies: Draft[] = Array.from({ length: 5000 }, (_, i): Draft[] => [
      {
        by: 'app-co',
        kind: 'sale',
        sale: {
          id: 's' + i,
          sellerOrder: 'x' + i,
          quote: 'q' + i,
          seller: scope,
          account: 'acct',
          collector: 'processor',
          price: usd(100),
        },
      },
      {
        by: 'processor',
        kind: 'charge',
        sale: 's' + i,
        seller: 'app-co',
        account: 'acct',
        evidence: 'c' + i,
        price: usd(100),
        fee: '0',
      },
      {
        by: 'app-co',
        kind: 'obligation',
        obligation: {
          id: 'o' + i,
          supplier: 'db-co',
          order: 'b' + i,
          occurrence: 'm' + i,
          terms: 'db@1',
          listed: usd(20),
          discount: null,
        },
      },
      {
        by: 'processor',
        kind: 'allocate',
        allocation: {
          id: 'a' + i,
          obligation: 'o' + i,
          source: { kind: 'sale', sale: 's' + i, authorization: 'collecting' },
          price: usd(20),
        },
      },
      { by: 'bank', kind: 'confirm', attempt: 'a' + i, evidence: 'm' + i, price: usd(20) },
      { by: 'bank', kind: 'remit', obligation: 'o' + i, evidence: 'r' + i, price: usd(20) },
    ]).flat()
    const events = [...setup, ...bodies].map(
      (body, i) => ({ scope, cause: 'e' + i, at: 1, ...body } as SettlementEvent)
    )
    const state = replaySettlement(host, events)
    expect(state.sales.every((row) => row.proceeds === '80')).toBe(true)
    expect(state.obligations.every((row) => row.remitted === '20')).toBe(true)
  })
})
