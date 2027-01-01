import { describe, expect, it } from 'vitest'
import {
  External,
  TermsError,
  drawOf,
  replayBooks,
  replayPurchases,
  replaySettlement,
  saleOf,
  settlementBookEvents,
} from '../src/finance/index.js'
import type {
  BookTransaction,
  PurchaseEvent,
  Settlement,
  SettlementEvent,
  SettlementSale,
} from '../src/finance/index.js'

// Synthetic terms only. An app sells a $10 month and separately owes Database Co $2.
const app = { tenant: 'app', startup: 'app', company: 'app-co', environment: 'live' } as const
const host = { scope: app, observers: ['processor', 'bank-co'] }
const usd = (amount: string) => ({ currency: 'USD', amount })

type Body = SettlementEvent extends infer E
  ? E extends SettlementEvent
    ? Omit<E, 'scope' | 'cause' | 'at' | 'by'>
    : never
  : never
const on = (cause: string, at: number, by: string, body: Body) =>
  ({ scope: app, cause, at, by, ...body } as SettlementEvent)
const change = (event: SettlementEvent, fields: object) =>
  ({ ...event, ...fields } as SettlementEvent)
const replay = (events: readonly SettlementEvent[]) => replaySettlement(host, events)
/** Tests list events by story. The journal needs them in time order. */
const timed = (events: readonly SettlementEvent[]) => events.map((event, at) => ({ ...event, at }))
const run = (...events: SettlementEvent[]) => replay(timed(events))

const sale = (id: string, amount = '1000'): SettlementSale => ({
  id,
  sellerOrder: 'seller-' + id,
  quote: 'quote-' + id,
  seller: app,
  account: 'acct-app',
  collector: 'processor',
  price: usd(amount),
})
const sell = (id: string, amount?: string) =>
  on('sale-' + id, 1, 'app-co', { kind: 'sale', sale: sale(id, amount) })
const charge = (id: string, amount = '1000', fee = '0') =>
  on('charge-' + id, 2, 'processor', {
    kind: 'charge',
    sale: id,
    seller: 'app-co',
    account: 'acct-app',
    evidence: 'ch-' + id,
    price: usd(amount),
    fee,
  })
const bill = (
  id = 'db',
  listed = '200',
  discount: { agreement: string; amount: string } | null = null
) =>
  on('bill-' + id, 1, 'app-co', {
    kind: 'obligation',
    obligation: {
      id,
      supplier: 'db-co',
      order: 'buy-' + id,
      occurrence: 'month-' + id,
      terms: 'db@1',
      listed: usd(listed),
      discount,
    },
  })
const accept = (id: string, by: string) =>
  on(`agree-${id}`, 1, by, { kind: 'agree', agreement: id })
const collecting = [
  on('collection', 1, 'db-co', {
    kind: 'agreement',
    agreement: {
      id: 'collect@1',
      kind: 'collection',
      seller: 'app-co',
      supplier: 'db-co',
      collector: 'processor',
      currency: 'USD',
      limitBasisPoints: 10000,
    },
  }),
  accept('collect@1', 'app-co'),
  on('authorize', 1, 'app-co', {
    kind: 'authorize',
    authorization: {
      id: 'auth',
      agreement: 'collect@1',
      limit: usd('100000'),
      reservePerSale: usd('0'),
      from: 0,
      until: 1000,
    },
  }),
]
const collect = (id: string, from: string, amount = '200', obligation = 'db') =>
  on('allocate-' + id, 3, 'processor', {
    kind: 'allocate',
    allocation: {
      id,
      obligation,
      source: { kind: 'sale', sale: from, authorization: 'auth' },
      price: usd(amount),
    },
  })
const confirm = (id: string, amount = '200') =>
  on('confirm-' + id, 4, 'bank-co', {
    kind: 'confirm',
    attempt: id,
    evidence: 'mv-' + id,
    price: usd(amount),
  })
const invoice = on('allocate-inv', 3, 'app-co', {
  kind: 'allocate',
  allocation: {
    id: 'inv',
    obligation: 'db',
    source: { kind: 'invoice', invoice: 'inv-7' },
    price: usd('200'),
  },
})
const remit = (amount = '200') =>
  on('remit', 5, 'bank-co', {
    kind: 'remit',
    obligation: 'db',
    evidence: 'po-1',
    price: usd(amount),
  })
const reverse = (id: string, movement: string, amount: string) =>
  // The collector records its own refunds. The bank sees every other return.
  on(id, 6, movement.startsWith('ch-') ? 'processor' : 'bank-co', {
    kind: 'reverse',
    movement,
    evidence: id,
    price: usd(amount),
  })

const recovery = {
  basis: 'gross-revenue',
  rateBasisPoints: 2000,
  ceiling: '10000',
  from: 0,
  until: 1000,
} as const
const fund = (
  kind: 'grant' | 'safe' | 'advance',
  terms: typeof recovery | null,
  id = kind + '@1'
) => [
  on('fund-' + id, 1, 'studio', {
    kind: 'agreement',
    agreement: {
      id,
      kind,
      sponsor: 'studio',
      beneficiary: 'app-co',
      suppliers: ['db-co'],
      currency: 'USD',
      limit: '10000',
      from: 0,
      until: 1000,
      recovery: terms,
    },
  }),
  accept(id, 'app-co'),
]
const assign = (agreement: string, amount = '10000', id = 'credit') =>
  on('assign-' + id, 1, 'studio', { kind: 'assign', credit: { id, agreement, price: usd(amount) } })
const sponsor = (id: string, amount = '200', obligation = 'db', credit = 'credit') =>
  on('allocate-' + id, 3, 'studio', {
    kind: 'allocate',
    allocation: { id, obligation, source: { kind: 'credit', credit }, price: usd(amount) },
  })
const drawing = (agreement = 'advance@1', reserve = '0') =>
  on('authorize-draw', 1, 'app-co', {
    kind: 'authorize',
    authorization: {
      id: 'draws',
      agreement,
      limit: usd('10000'),
      reservePerSale: usd(reserve),
      from: 0,
      until: 1000,
    },
  })
const draw = (id: string, from: string, amount: string) =>
  on('draw-' + id, 5, 'studio', {
    kind: 'draw',
    draw: { id, sale: from, authorization: 'draws', price: usd(amount) },
  })

const period = '2026-12'
/** The bank statement is written by hand, never derived from the settlement. */
function closeBooks(settlement: Settlement, transactions: readonly BookTransaction[]) {
  const events = settlementBookEvents(settlement, () => period)
  const statement = { id: 'bank-1', scope: app, period, transactions }
  return replayBooks(app, [
    ...events,
    { kind: 'close', scope: app, cause: 'close', period, statement },
  ])
}
const bank = (cause: string, amount: string) => ({
  id: 'bank-' + cause,
  cause,
  currency: 'USD',
  amount,
})
const balances = (settlement: Settlement, rows: readonly BookTransaction[]) =>
  Object.fromEntries(closeBooks(settlement, rows).balances.map((row) => [row.account, row.amount]))

describe('a $10 sale and one $2 supplier bill', () => {
  const story = [
    ...collecting,
    sell('s1'),
    bill(),
    charge('s1'),
    collect('c1', 's1'),
    confirm('c1'),
    remit(),
  ]

  it('collects once and reconciles with an independent bank statement', () => {
    const settled = run(...story)
    expect(settled.obligations).toEqual([
      {
        id: 'db',
        supplier: 'db-co',
        currency: 'USD',
        listed: '200',
        discount: '0',
        refunded: '0',
        due: '200',
        sponsored: '0',
        collected: '200',
        invoiced: '0',
        pending: '0',
        outstanding: '0',
        remitted: '200',
        held: '0',
      },
    ])
    expect(settled.sales[0]).toMatchObject({
      sale: sale('s1'),
      charged: '1000',
      fee: '0',
      collected: '200',
      proceeds: '800',
    })
    expect(balances(settled, [bank('ch-s1', '1000'), bank('mv-c1', '-200')])).toEqual({
      cash: '800',
      'cost-of-revenue/suppliers': '200',
      revenue: '-1000',
    })
    // The books refuse to close if the bank saw a second collection.
    expect(() =>
      closeBooks(settled, [
        bank('ch-s1', '1000'),
        bank('mv-c1', '-200'),
        { ...bank('mv-c1', '-200'), id: 'x' },
      ])
    ).toThrow(/Unmatched/)
  })

  it('replays retries and JSON copies to the same result', () => {
    const once = run(...story)
    const events = timed(story)
    const retried = events.flatMap((event) => [event, { ...event, at: event.at + 50 }])
    expect(replay(JSON.parse(JSON.stringify(retried)))).toEqual(once)
    const redelivered = { ...confirm('c1'), cause: 'webhook-2' }
    expect(() => run(...story, redelivered)).toThrow(/Evidence already recorded/)
    const secondCharge = change(charge('s1'), { cause: 'charge-again', evidence: 'ch-other' })
    expect(() => run(...story, secondCharge)).toThrow(/already charged/)
    const secondReply = change(confirm('c1'), { cause: 'late-reply', evidence: 'mv-other' })
    expect(() => run(...story, secondReply)).toThrow(/already resolved/)
  })

  it('refuses a competing invoice while a collection is pending or confirmed', () => {
    const pending = story.slice(0, -2)
    expect(run(...pending).obligations[0]).toMatchObject({ pending: '200', outstanding: '200' })
    expect(() => run(...pending, invoice)).toThrow(/Exceeds the unpaid bill/)
    expect(() => run(...story, invoice)).toThrow(/Exceeds the unpaid bill/)
    expect(() => run(...pending, sell('s2'), charge('s2'), collect('c2', 's2'))).toThrow(
      /Exceeds the unpaid bill/
    )
    // A second bill for the same month is the same debt under another name.
    const duplicate = bill('copy')
    const obligation = {
      ...(duplicate as { obligation: object }).obligation,
      occurrence: 'month-db',
    }
    expect(() => run(...story, change(duplicate, { obligation }))).toThrow(/already billed/)
    const cancel = on('cancel', 4, 'bank-co', { kind: 'cancel', attempt: 'c1' })
    expect(run(...pending, cancel, invoice, confirm('inv')).obligations[0]).toMatchObject({
      collected: '0',
      invoiced: '200',
      outstanding: '0',
    })
  })

  it('refunds the customer without erasing the supplier payment', () => {
    const refunded = run(...story, reverse('re-1', 'ch-s1', '1000'))
    expect(refunded.sales[0]).toMatchObject({
      sale: sale('s1'),
      charged: '1000',
      refunded: '1000',
      proceeds: '-200',
    })
    expect(refunded.obligations[0]).toMatchObject({ collected: '200', remitted: '200', due: '200' })
    expect(
      balances(refunded, [bank('ch-s1', '1000'), bank('mv-c1', '-200'), bank('re-1', '-1000')])
    ).toEqual({
      cash: '-200',
      'cost-of-revenue/suppliers': '200',
    })
    expect(() => run(...story, reverse('re-1', 'ch-s1', '1001'))).toThrow(/Exceeds the original/)
    expect(() =>
      run(...story, reverse('re-1', 'ch-s1', '600'), reverse('re-2', 'ch-s1', '600'))
    ).toThrow(/Exceeds the original/)
    expect(() => run(...story, reverse('mv-c1', 'ch-s1', '1'))).toThrow(/already recorded/)
  })

  it('returns an independent supplier refund exactly once', () => {
    const back = [...story, reverse('sup-re', 'po-1', '200')]
    expect(run(...back).obligations[0]).toMatchObject({ refunded: '200', due: '0', held: '200' })
    const returned = run(...back, reverse('col-re', 'mv-c1', '200'))
    expect(returned.obligations[0]).toMatchObject({ collected: '0', held: '0', outstanding: '0' })
    expect(
      balances(returned, [bank('ch-s1', '1000'), bank('mv-c1', '-200'), bank('col-re', '200')])
    ).toEqual({
      cash: '1000',
      revenue: '-1000',
    })
    // Money already passed on to the supplier cannot also be returned to the seller.
    expect(() => run(...story, reverse('col-re', 'mv-c1', '200'))).toThrow(/no longer held/)
  })

  it('keeps the same seller and charge account with or without a fee', () => {
    for (const fee of ['0', '30']) {
      const state = run(sell('s1'), charge('s1', '1000', fee), reverse('re-1', 'ch-s1', '1000'))
      expect(state.sales[0]!.sale).toEqual(sale('s1'))
      expect(state.sales[0]).toMatchObject({ charged: '1000', refunded: '1000' })
    }
    expect(() => run(sell('s1'), change(charge('s1'), { account: 'acct-platform' }))).toThrow(
      /charge account/
    )
    expect(() => run(sell('s1'), change(charge('s1'), { seller: 'builder-co' }))).toThrow(
      /Seller mismatch/
    )
    expect(() => run(sell('s1'), change(charge('s1'), { by: 'app-co' }))).toThrow(/Untrusted/)
    expect(() => run(sell('s1'), charge('s1', '1200'))).toThrow(/accepted price/)
    expect(() =>
      run(change(sell('s1'), { sale: { ...sale('s1'), seller: { ...app, company: 'x' } } }))
    ).toThrow(/Seller mismatch/)
  })

  it('settles one order under one sale only', () => {
    for (const key of ['quote', 'sellerOrder'] as const) {
      const copy = { ...sale('s2'), [key]: sale('s1')[key] }
      expect(() => run(sell('s1'), change(sell('s2'), { sale: copy }))).toThrow(/another sale/)
    }
  })

  it('takes a refund only from the collector of the charge', () => {
    const wider = { ...host, observers: ['processor', 'other-bank'] }
    const refund = change(reverse('re-1', 'ch-s1', '1000'), { by: 'other-bank' })
    expect(() => replaySettlement(wider, timed([sell('s1'), charge('s1'), refund]))).toThrow(
      /Untrusted/
    )
  })

  it('collects only from proceeds that the agreed collector holds', () => {
    const elsewhere = change(sell('s1'), { sale: { ...sale('s1'), collector: 'bank-co' } })
    const charged = change(charge('s1'), { by: 'bank-co' })
    expect(() => run(...collecting, elsewhere, bill(), charged, collect('c1', 's1'))).toThrow(
      /another collector/
    )
  })

  it('never lets a party confirm, cancel or return its own movement', () => {
    const everyone = ['processor', 'bank-co', 'studio', 'db-co']
    const attempt =
      (...events: SettlementEvent[]) =>
      () =>
        replaySettlement({ ...host, observers: everyone }, timed(events))
    const own = /its own movement/
    const cancel = (id: string, by: string) =>
      on('cancel-' + id, 4, by, { kind: 'cancel', attempt: id })
    const by = (event: SettlementEvent, name: string) => change(event, { by: name })

    const funded = [...fund('advance', recovery), assign('advance@1'), bill(), sponsor('f1')]
    expect(attempt(...funded, by(confirm('f1'), 'studio'))).toThrow(own)
    expect(attempt(...funded, cancel('f1', 'studio'))).toThrow(own)
    const paid = [...funded, confirm('f1')]
    expect(attempt(...paid, by(reverse('re', 'mv-f1', '200'), 'studio'))).toThrow(own)
    const drawn = [...paid, drawing(), sell('s1'), charge('s1'), draw('d1', 's1', '200')]
    expect(attempt(...drawn, by(confirm('d1'), 'studio'))).toThrow(own)
    expect(attempt(...drawn, confirm('d1'))).not.toThrow()

    const collected = [...collecting, sell('s1'), bill(), charge('s1'), collect('c1', 's1')]
    expect(attempt(...collected, by(confirm('c1'), 'processor'))).toThrow(own)
    const settled = [...collected, confirm('c1')]
    // A supplier may acknowledge receipt, but not that it paid the money back.
    const received = [...settled, by(remit(), 'db-co')]
    expect(attempt(...received)).not.toThrow()
    expect(attempt(...received, by(reverse('re', 'po-1', '200'), 'db-co'))).toThrow(own)
    expect(attempt(...received, reverse('re', 'po-1', '200'))).not.toThrow()

    // Nor may it undo a payment of its own bill, which would let it collect again.
    const theirs = /payment of its own bill/
    expect(attempt(...collected, cancel('c1', 'db-co'))).toThrow(theirs)
    expect(attempt(...funded, cancel('f1', 'db-co'))).toThrow(theirs)
    expect(attempt(bill(), invoice, cancel('inv', 'db-co'))).toThrow(theirs)
    expect(attempt(...settled, by(reverse('re', 'mv-c1', '200'), 'db-co'))).toThrow(theirs)
    expect(attempt(...paid, by(reverse('re', 'mv-f1', '200'), 'db-co'))).toThrow(theirs)
    expect(attempt(...drawn, cancel('d1', 'db-co'))).not.toThrow()

    const observers = ['processor', 'app-co']
    expect(() => replaySettlement({ ...host, observers }, [])).toThrow(/seller cannot observe/)
  })

  it('refuses evidence that would collide with a bill in the books', () => {
    const clash = change(charge('s1'), { evidence: 'obligation:db' })
    expect(() => run(bill(), sell('s1'), clash)).toThrow(/Reserved evidence/)
  })

  it('needs an accepted agreement and current authority within its limits', () => {
    const [proposed, agreed, authorized] = collecting as [
      SettlementEvent,
      SettlementEvent,
      SettlementEvent
    ]
    const ready = [sell('s1'), bill(), charge('s1')]
    expect(() => run(proposed, authorized)).toThrow(/not accepted/)
    expect(() => run(proposed, agreed, ...ready, collect('c1', 's1'))).toThrow(
      /Unknown authorization/
    )
    const revoke = on('revoke', 2, 'app-co', { kind: 'revoke', authorization: 'auth' })
    expect(() => run(...collecting, ...ready, revoke, collect('c1', 's1'))).toThrow(/revoked/)
    const capped = change(proposed, {
      agreement: { ...(proposed as { agreement: object }).agreement, limitBasisPoints: 1000 },
    })
    const limited = [capped, agreed, authorized, ...ready]
    expect(() => run(...limited, collect('c1', 's1'))).toThrow(/limit per sale/)
    // $1 now and $1 from the next sale. Nothing is due after that.
    const spread = [
      ...limited,
      collect('c1', 's1', '100'),
      confirm('c1', '100'),
      sell('s2'),
      charge('s2'),
      collect('c2', 's2', '100'),
      confirm('c2', '100'),
    ]
    expect(run(...spread).obligations[0]).toMatchObject({ collected: '200', outstanding: '0' })
    expect(() => run(...collecting, sell('s1'), bill(), collect('c1', 's1'))).toThrow(/not charged/)
  })

  it('rejects a different currency at every link', () => {
    const euro = { currency: 'EUR', amount: '200' }
    const ready = [...collecting, sell('s1'), bill(), charge('s1')]
    const allocation = (collect('c1', 's1') as { allocation: object }).allocation
    expect(() =>
      run(...ready, change(collect('c1', 's1'), { allocation: { ...allocation, price: euro } }))
    ).toThrow(/Currency mismatch/)
    expect(() =>
      run(...ready, collect('c1', 's1'), change(confirm('c1'), { price: euro }))
    ).toThrow(TermsError)
    expect(() => run(...ready, change(reverse('re', 'ch-s1', '1'), { price: euro }))).toThrow(
      /Currency mismatch/
    )
  })
})

describe('discounts and sponsor funding', () => {
  const discount = [
    on('discount', 1, 'db-co', {
      kind: 'agreement',
      agreement: {
        id: 'half-off@1',
        kind: 'discount',
        seller: 'app-co',
        supplier: 'db-co',
        currency: 'USD',
        maximum: '50',
      },
    }),
    accept('half-off@1', 'app-co'),
  ]

  it('distinguishes a 50-cent discount from 50 cents of funding', () => {
    const base = [...collecting, sell('s1'), charge('s1')]
    const cheaper = run(
      ...discount,
      ...base,
      bill('db', '200', { agreement: 'half-off@1', amount: '50' }),
      collect('c1', 's1', '150'),
      confirm('c1', '150'),
      remit('150')
    )
    const funded = run(
      ...fund('grant', null),
      assign('grant@1', '50'),
      ...base,
      bill(),
      sponsor('f1', '50'),
      confirm('f1', '50'),
      collect('c1', 's1', '150'),
      confirm('c1', '150'),
      remit('200')
    )
    expect(cheaper.obligations[0]).toMatchObject({
      discount: '50',
      due: '150',
      sponsored: '0',
      collected: '150',
      remitted: '150',
    })
    expect(funded.obligations[0]).toMatchObject({
      discount: '0',
      due: '200',
      sponsored: '50',
      collected: '150',
      remitted: '200',
    })
    const rows = [bank('ch-s1', '1000'), bank('mv-c1', '-150')]
    expect(balances(cheaper, rows)).toEqual({
      cash: '850',
      'cost-of-revenue/suppliers': '150',
      revenue: '-1000',
    })
    expect(balances(funded, rows)).toEqual({
      cash: '850',
      'cost-of-revenue/suppliers': '200',
      revenue: '-1000',
      'sponsor-funding/grant': '-50',
    })
    expect(() =>
      run(...discount, bill('db', '200', { agreement: 'half-off@1', amount: '51' }))
    ).toThrow(/discount/)
    expect(() => run(bill('db', '200', { agreement: 'half-off@1', amount: '50' }))).toThrow(
      /Unknown agreement/
    )
  })

  it('keeps $100 assigned, eligibility and $2 funded separate', () => {
    const assigned = [...fund('grant', null), assign('grant@1'), bill()]
    expect(run(...assigned).credits[0]).toMatchObject({
      assigned: '10000',
      available: '10000',
      pending: '0',
      funded: '0',
    })
    expect(run(...assigned).obligations[0]).toMatchObject({ sponsored: '0', outstanding: '200' })
    expect(run(...assigned, sponsor('f1')).credits[0]).toMatchObject({
      available: '9800',
      pending: '200',
      funded: '0',
    })
    expect(run(...assigned, sponsor('f1'), confirm('f1')).credits[0]).toMatchObject({
      available: '9800',
      pending: '0',
      funded: '200',
    })
    const other = bill()
    const obligation = { ...(other as { obligation: object }).obligation, supplier: 'mail-co' }
    expect(() =>
      run(...fund('grant', null), assign('grant@1'), change(other, { obligation }), sponsor('f1'))
    ).toThrow(/not eligible/)
    expect(() => run(...assigned, change(sponsor('f1'), { by: 'app-co' }))).toThrow(
      /Only the sponsor/
    )
    expect(() => run(...assigned, change(assign('grant@1', '1', 'more'), {}))).toThrow(
      /agreement limit/
    )
  })

  it('moves unused funding and preserves the funded bill', () => {
    const funded = [...fund('grant', null), assign('grant@1'), bill(), sponsor('f1'), confirm('f1')]
    const withdraw = (amount: string) =>
      on('withdraw', 5, 'studio', { kind: 'withdraw', credit: 'credit', price: usd(amount) })
    const moved = run(...funded, withdraw('9800'), assign('grant@1', '9800', 'next'))
    expect(moved.credits).toEqual([
      {
        id: 'credit',
        agreement: 'grant@1',
        currency: 'USD',
        assigned: '10000',
        withdrawn: '9800',
        pending: '0',
        funded: '200',
        available: '0',
      },
      {
        id: 'next',
        agreement: 'grant@1',
        currency: 'USD',
        assigned: '9800',
        withdrawn: '0',
        pending: '0',
        funded: '0',
        available: '9800',
      },
    ])
    expect(moved.obligations).toEqual(run(...funded).obligations)
    expect(() => run(...funded, withdraw('9801'))).toThrow(/unused/)
    expect(() => run(...funded.slice(0, -1), withdraw('9801'))).toThrow(/unused/)
    expect(() => run(...funded, withdraw('9800'), assign('grant@1', '9801', 'next'))).toThrow(
      /agreement limit/
    )
  })
})

describe('sponsor draws', () => {
  /** An advance with `funded` cents confirmed and one charged sale. */
  const advanced = (funded: string, reserve = '0') => [
    ...fund('advance', recovery),
    drawing('advance@1', reserve),
    assign('advance@1'),
    bill('infra', funded),
    sponsor('f1', funded, 'infra'),
    confirm('f1', funded),
  ]
  const costly = [
    ...collecting,
    sell('s1', '10000'),
    charge('s1', '10000'),
    bill('db', '6000'),
    collect('c1', 's1', '6000'),
    confirm('c1', '6000'),
  ]

  it('starts a 20% draw on $100 at $20 even with $60 of costs', () => {
    const events = [...advanced('10000'), ...costly]
    const state = run(...events, draw('d1', 's1', '2000'))
    expect(state.draws).toEqual([
      {
        id: 'd1',
        sale: 's1',
        agreement: 'advance@1',
        currency: 'USD',
        gross: '10000',
        share: '2000',
        balance: '10000',
        available: '4000',
        amount: '2000',
        limitedBy: 'share',
        status: 'pending',
        returned: '0',
      },
    ])
    expect(() => run(...events, draw('d1', 's1', '800'))).toThrow(/authorized draw/)
    const paid = run(...events, draw('d1', 's1', '2000'), confirm('d1', '2000'))
    expect(paid.sales[0]).toMatchObject({ drawn: '2000', proceeds: '2000' })
    expect(paid.advances[0]).toMatchObject({ funded: '10000', drawn: '2000', outstanding: '8000' })
  })

  it('applies caps after the gross share', () => {
    expect(run(...advanced('700'), ...costly, draw('d1', 's1', '700')).draws[0]).toMatchObject({
      share: '2000',
      amount: '700',
      limitedBy: 'balance',
    })
    expect(
      run(...advanced('10000', '3100'), ...costly, draw('d1', 's1', '900')).draws[0]
    ).toMatchObject({ share: '2000', available: '900', limitedBy: 'proceeds' })
    expect(
      drawOf({ gross: 99n, rateBasisPoints: 2000, balance: 100n, available: 100n, remaining: 100n })
    ).toEqual({ share: 19n, amount: 19n, limitedBy: 'share' })
    expect(
      drawOf({ gross: 100n, rateBasisPoints: 2000, balance: 100n, available: -5n, remaining: 100n })
        .amount
    ).toBe(0n)
  })

  it('recovers $1, $1 and nothing from the $2 actually funded', () => {
    const events = [
      ...advanced('200'),
      sell('s1', '500'),
      charge('s1', '500'),
      draw('d1', 's1', '100'),
      confirm('d1', '100'),
      sell('s2'),
      charge('s2'),
      draw('d2', 's2', '100'),
      confirm('d2', '100'),
    ]
    expect(run(...events).advances[0]).toMatchObject({
      funded: '200',
      drawn: '200',
      outstanding: '0',
    })
    expect(() => run(...events, sell('s3'), charge('s3'), draw('d3', 's3', '100'))).toThrow(
      /authorized draw/
    )
    expect(() => run(...events, draw('d4', 's2', '100'))).toThrow(/already drawn/)
    const settled = run(...events)
    const rows = [
      bank('ch-s1', '500'),
      bank('mv-d1', '-100'),
      bank('ch-s2', '1000'),
      bank('mv-d2', '-100'),
    ]
    // Funding and draws cancel. The supplier has not confirmed receipt, so its bill stays payable.
    expect(balances(settled, rows)).toEqual({
      cash: '1300',
      'clearing/suppliers': '200',
      'cost-of-revenue/suppliers': '200',
      revenue: '-1500',
      'payable/suppliers': '-200',
    })
  })

  it('yields no draw from a grant, a SAFE, an allowance or an unauthorized advance', () => {
    for (const kind of ['grant', 'safe'] as const) {
      expect(() => run(...fund(kind, recovery))).toThrow(/cannot be recovered/)
      expect(() => run(...fund(kind, null), drawing(kind + '@1'))).toThrow(/no draw/)
    }
    const terms = [...fund('advance', recovery), assign('advance@1'), sell('s1'), charge('s1')]
    expect(() => run(...terms, draw('d1', 's1', '200'))).toThrow(/Unknown authorization/)
    expect(() => run(...terms, drawing(), draw('d1', 's1', '200'))).toThrow(/authorized draw/)
    const stop = on('revoke', 5, 'app-co', { kind: 'revoke', authorization: 'draws' })
    expect(() =>
      run(...advanced('200'), sell('s1'), charge('s1'), stop, draw('d1', 's1', '200'))
    ).toThrow(/revoked/)
  })

  it('holds a draw on a refunded sale and links an agreed return', () => {
    const base = [...advanced('10000'), sell('s1'), charge('s1')]
    expect(() => run(...base, reverse('re-1', 'ch-s1', '1'), draw('d1', 's1', '200'))).toThrow(
      /refunded/
    )
    const drawn = [
      ...base,
      draw('d1', 's1', '200'),
      confirm('d1'),
      reverse('re-1', 'ch-s1', '1000'),
    ]
    // The refund alone does not move the sponsor's money back.
    expect(run(...drawn).advances[0]).toMatchObject({ drawn: '200' })
    const state = run(...drawn, reverse('dr-re', 'mv-d1', '200'))
    expect(state.advances[0]).toMatchObject({ drawn: '0', outstanding: '10000' })
    expect(state.draws[0]).toMatchObject({ status: 'confirmed', returned: '200' })
    // An earlier cancelled attempt moved nothing, so nothing of it came back.
    const cancel = on('cancel-d0', 5, 'bank-co', { kind: 'cancel', attempt: 'd0' })
    const retried = [...base, draw('d0', 's1', '200'), cancel, ...drawn.slice(base.length)]
    expect(run(...retried, reverse('dr-re', 'mv-d1', '200')).draws).toMatchObject([
      { id: 'd0', status: 'cancelled', returned: '0' },
      { id: 'd1', status: 'confirmed', returned: '200' },
    ])
  })
})

describe('links to a purchase receipt', () => {
  it('takes the seller, orders and price from the accepted receipt', () => {
    const quote = {
      id: 'quote-s1',
      offer: 'app@1',
      business: 'ann',
      seller: app,
      provider: 'app-co',
      definition: 'app-month@1',
      input: 'december',
      price: usd('1000'),
      collector: 'processor',
      resale: null,
      pricing: null,
      until: 100,
      delivery: {
        predicate: External({ verifier: 'served', spec: null }),
        origins: { served: 'qa' },
      },
    }
    const delegation = {
      id: 'm',
      principal: 'ann',
      delegate: 'ann',
      business: 'ann',
      seller: app,
      operation: 'purchase',
      definition: quote.definition,
      input: quote.input,
      limit: usd('1000'),
      from: 0,
      until: 100,
    }
    const at = (cause: string, by: string, body: object) =>
      ({ scope: app, cause, at: 1, by, ...body } as PurchaseEvent)
    const events = [
      at('grant', 'ann', { kind: 'delegate', delegation }),
      at('quote', 'app-co', { kind: 'quote', quote }),
      at('accept', 'ann', { kind: 'accept', order: 's1', mandate: 'm', quote }),
    ]
    expect(() => saleOf(replayPurchases(app, events).receipts[0]!, 'acct-app')).toThrow(
      /not acknowledged/
    )
    const ack = at('ack', 'app-co', { kind: 'acknowledge', order: 's1', sellerOrder: 'seller-s1' })
    const linked = saleOf(replayPurchases(app, [...events, ack]).receipts[0]!, 'acct-app')
    expect(linked).toEqual(sale('s1'))
  })
})
