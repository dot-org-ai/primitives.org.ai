import { describe, expect, it } from 'vitest'
import { BookError, replayBooks } from '../src/finance/index.js'
import type { BookEvent, BookTransaction } from '../src/finance/index.js'

const scope = { tenant: 'studio', startup: 'store', company: 'co', environment: 'live' } as const
const period = '2026-12'
const next = '2027-01'
const debit = { account: 'cash', direction: 'debit', currency: 'USD', amount: '99' } as const
const credit = { ...debit, account: 'revenue', direction: 'credit' } as const
const sale = { scope, period, kind: 'post', cause: 'sale-1', lines: [debit, credit] } as const
const receipt = { id: 'bank-1', cause: sale.cause, amount: '99', currency: 'USD' }
const refund = {
  scope,
  period: next,
  kind: 'reverse',
  cause: 'refund-1',
  original: sale.cause,
} as const
const withdrawal = { ...receipt, id: 'bank-2', amount: '-99', cause: refund.cause }
function close(transactions: readonly BookTransaction[], month = period) {
  return {
    scope,
    period: month,
    cause: 'close-' + month,
    kind: 'close',
    statement: { scope, period: month, id: 'bank-' + month, transactions },
  } as const
}
const closed = close([receipt])

describe('replayBooks', () => {
  it('projects frozen JSON snapshots and reconstructs exactly from the accepted journal', () => {
    const input = JSON.parse(JSON.stringify([sale, closed]))
    const result = replayBooks(input[0].scope, input)
    input[0].scope.startup = 'other'
    input[0].lines[0].amount = '1'
    input[1].statement.transactions[0].cause = 'other'
    expect(result).toEqual({
      scope,
      events: [sale, closed],
      balances: [
        { account: 'cash', currency: 'USD', amount: '99' },
        { account: 'revenue', currency: 'USD', amount: '-99' },
      ],
      closedThrough: period,
    })
    function expectFrozen(value: unknown) {
      if (!value || typeof value !== 'object') return
      expect(Object.isFrozen(value)).toBe(true)
      for (const nested of Object.values(value)) expectFrozen(nested)
    }
    expectFrozen(result)
    const restored = JSON.parse(JSON.stringify(result))
    restored.balances.length = 0
    restored.closedThrough = null
    expect(replayBooks(scope, restored.events)).toEqual(result)
  })

  it('keeps independent books per scope, even when business events share an ID', () => {
    for (const change of [
      { tenant: 'x' },
      { startup: 'x' },
      { company: 'x' },
      { environment: 'test' },
    ] as const) {
      const foreign = { ...scope, ...change }
      expect(() => replayBooks(foreign, [sale])).toThrow(/scope mismatch/)
      expect(() => replayBooks(scope, [sale, { ...sale, scope: foreign }])).toThrow(
        /scope mismatch/
      )
      const spoofed = { ...closed, statement: { ...closed.statement, scope: foreign } }
      expect(() => replayBooks(scope, [sale, spoofed])).toThrow(/scope mismatch/)
      expect(replayBooks(foreign, [{ ...sale, scope: foreign }]).scope).toEqual(foreign)
    }
  })

  it('handles split entries above the safe integer limit and compares each currency exactly', () => {
    const fee = { ...debit, account: 'cost-of-revenue/fees', amount: '1' }
    const cash = { ...debit, amount: '9007199254740992' }
    const gross = { ...credit, amount: '9007199254740993' }
    const euro = sale.lines.map((line) => ({ ...line, currency: 'EUR' }))
    const post = { ...sale, lines: [fee, cash, gross, ...euro] }
    expect(replayBooks(scope, [post]).balances).toEqual([
      { account: 'cash', currency: 'EUR', amount: '99' },
      { account: 'cash', currency: 'USD', amount: '9007199254740992' },
      { account: 'cost-of-revenue/fees', currency: 'USD', amount: '1' },
      { account: 'revenue', currency: 'EUR', amount: '-99' },
      { account: 'revenue', currency: 'USD', amount: '-9007199254740993' },
    ])
    expect(() => replayBooks(scope, [{ ...sale, lines: [cash, gross] }])).toThrow(/Unbalanced/)
    expect(() =>
      replayBooks(scope, [{ ...sale, lines: [debit, { ...credit, currency: 'EUR' }] }])
    ).toThrow(/Unbalanced/)
  })

  it('rejects malformed records, amounts and lists without invoking accessors', () => {
    for (const amount of [99, 99n, '0', '-99', '+99', '099', '9.9', '1e2', ' 99', '99\n', null]) {
      const lines = sale.lines.map((line) => ({ ...line, amount }))
      expect(() => replayBooks(scope, [{ ...sale, lines } as BookEvent])).toThrow(/minor units/)
    }
    const getter = {
      ...sale,
      get cause() {
        throw new Error('should not be called')
      },
    }
    const hole: unknown[] = [debit]
    hole[2] = credit
    for (const invalid of [
      null,
      getter,
      { ...sale, extra: undefined },
      { ...sale, kind: 'unknown' },
      { ...sale, cause: ' ' },
      { ...sale, scope: { ...scope, environment: 'local' } },
      { ...sale, period: '2026-13' },
      { ...sale, period: '2026-1' },
      { ...sale, lines: hole },
      { ...sale, lines: [] },
      { ...sale, lines: [debit] },
      ...[{ account: 'cash/' }, { currency: 'usd' }, { direction: 'in' }, { extra: true }].map(
        (change) => ({ ...sale, lines: [{ ...debit, ...change }, credit] })
      ),
    ])
      expect(() => replayBooks(scope, [invalid as BookEvent])).toThrow(BookError)
  })

  it('accepts only identical retries before or after closing, independent of field order', () => {
    const { amount, ...fields } = debit
    const reordered = { ...sale, lines: [{ amount, ...fields }, credit] }
    const result = replayBooks(scope, [sale, closed])
    expect(replayBooks(scope, [sale, reordered, closed, closed, sale])).toEqual(result)
    for (const retry of [
      { ...sale, period: next },
      { ...sale, lines: [...sale.lines].reverse() },
      { ...sale, lines: sale.lines.map((line) => ({ ...line, amount: '100' })) },
      { ...refund, cause: sale.cause },
      close([{ ...receipt, id: 'different' }]),
    ])
      expect(() => replayBooks(scope, [sale, closed, retry])).toThrow(/Changed retry/)
  })

  it('preserves closed history and posts corrections in an open month', () => {
    const adjustment = {
      ...sale,
      period: next,
      cause: 'corrected',
      lines: sale.lines.map((line) => ({ ...line, amount: '87' })),
    }
    const corrected = { ...receipt, cause: adjustment.cause, amount: '87', id: 'bank-3' }
    const events = [sale, closed, refund, adjustment, close([corrected, withdrawal], next)]
    const books = replayBooks(scope, [...events, refund])
    expect(books.events).toEqual(events)
    expect(books.closedThrough).toBe(next)
    expect(books.balances.map((row) => row.amount)).toEqual(['87', '-87'])
    expect(() => replayBooks(scope, [sale, closed, { ...adjustment, period }])).toThrow(/closed/)
    expect(() => replayBooks(scope, [sale, closed, { ...refund, period }])).toThrow(/closed/)
    expect(() => replayBooks(scope, [sale, closed, close([], '2026-11')])).toThrow(/closed/)
    expect(() => replayBooks(scope, [sale, close([], next)])).toThrow(/Earlier period/)
    expect(() => replayBooks(scope, [refund])).toThrow(/original/)
    expect(() => replayBooks(scope, [sale, { ...refund, period: '2026-11' }])).toThrow(/original/)
    expect(() => replayBooks(scope, [sale, refund, { ...refund, cause: 'again' }])).toThrow(
      /already reversed/
    )
    expect(() => replayBooks(scope, [sale, closed, { ...refund, original: closed.cause }])).toThrow(
      /original/
    )
  })

  it('requires exact evidence even for offsetting cash flows or months with no cash', () => {
    const sameMonthRefund = { ...refund, period }
    const history = [sale, sameMonthRefund]
    expect(replayBooks(scope, [...history, close([withdrawal, receipt])]).balances).toEqual([])
    expect(replayBooks(scope, [close([])]).closedThrough).toBe(period)
    const accrual = { ...sale, lines: [{ ...debit, account: 'receivable' }, credit] }
    expect(replayBooks(scope, [accrual, close([])]).closedThrough).toBe(period)
    for (const invalid of [
      { ...closed, statement: null },
      { ...closed, statement: { ...closed.statement, period: next } },
      { ...closed, statement: { ...closed.statement, transactions: undefined } },
      close([]),
      closed,
      close([receipt, receipt, withdrawal]),
      close([{ ...receipt, id: '' }, withdrawal]),
      close([
        { ...receipt, amount: '98' },
        { ...withdrawal, amount: '-98' },
      ]),
      close([{ ...receipt, currency: 'EUR' }, withdrawal]),
      close([
        { ...receipt, cause: refund.cause },
        { ...withdrawal, cause: sale.cause },
      ]),
    ])
      expect(() => replayBooks(scope, [...history, invalid as BookEvent])).toThrow(BookError)
  })

  it('matches repeated amounts by multiplicity and cash subaccount, never reusing external evidence', () => {
    const leg = { ...debit, account: 'cash/operating' }
    const split = { ...sale, lines: [leg, leg, { ...credit, amount: '198' }] }
    const entry = { ...receipt, account: leg.account }
    const second = { ...entry, id: 'bank-2' }
    expect(replayBooks(scope, [split, close([entry, second])]).closedThrough).toBe(period)
    expect(() => replayBooks(scope, [split, close([entry])])).toThrow(/Missing settlement/)
    expect(() => replayBooks(scope, [split, close([receipt, second])])).toThrow(/Unmatched/)
    expect(() => replayBooks(scope, [split, close([entry, entry])])).toThrow(/Duplicate settlement/)
    const reused = close([{ ...withdrawal, id: receipt.id }], next)
    expect(() => replayBooks(scope, [sale, closed, refund, reused])).toThrow(/Duplicate settlement/)
    const later = close([], next)
    const duplicate = { ...later, statement: { ...later.statement, id: closed.statement.id } }
    expect(() => replayBooks(scope, [sale, closed, duplicate])).toThrow(/Duplicate statement/)
  })

  it('reconciles each startup independently for an internal transfer and its retried refund', () => {
    const recipient = { ...scope, startup: 'supplier', company: 'supplier-co' }
    const sent = {
      ...sale,
      cause: 'transfer',
      lines: [
        { ...debit, account: 'receivable/supplier' },
        { ...credit, account: 'cash' },
      ],
    }
    const received = {
      ...sale,
      cause: 'transfer',
      scope: recipient,
      lines: [debit, { ...credit, account: 'payable/store' }],
    }
    const outgoing = close([
      { id: 'sender-debit', cause: 'transfer', currency: 'USD', amount: '-99' },
    ])
    const incoming = close([
      { id: 'recipient-credit', cause: 'transfer', currency: 'USD', amount: '99' },
    ])
    const sender = replayBooks(scope, [sent, outgoing])
    const supplier = replayBooks(recipient, [
      received,
      {
        ...incoming,
        scope: recipient,
        statement: { ...incoming.statement, scope: recipient },
      },
    ])
    expect(sender.balances.map((row) => row.amount)).toEqual(['-99', '99'])
    expect(supplier.balances.map((row) => row.amount)).toEqual(['99', '-99'])
    expect(() => replayBooks(scope, [sent, incoming])).toThrow(/Unmatched/)
    expect(() => replayBooks(scope, [sent, received])).toThrow(/scope mismatch/)
    for (const [book, amount] of [
      [sender, '99'],
      [supplier, '-99'],
    ] as const) {
      const returned = { ...refund, scope: book.scope, original: 'transfer' }
      const end = close([{ ...withdrawal, amount }], next)
      const reconciled = {
        ...end,
        scope: book.scope,
        statement: { ...end.statement, scope: book.scope },
      }
      const history = [...book.events, returned, returned]
      expect(() =>
        replayBooks(book.scope, [...history, { ...returned, cause: 'another' }])
      ).toThrow(/already reversed/)
      const result = replayBooks(book.scope, [...history, reconciled])
      expect(result.events).toHaveLength(4)
      expect(result.balances).toEqual([])
      expect(result.closedThrough).toBe(next)
    }
  })
})
