import { BookError, replayBooks } from './src/finance/books.ts'

const scope = { tenant: 'owner', startup: 'shop', company: 'company', environment: 'live' }
const dec = '2026-12'
const jan = '2027-01'

function post(cause, period, debit, credit = debit, currency = 'USD') {
  return {
    kind: 'post',
    cause,
    period,
    scope,
    lines: [
      { account: 'cash', direction: 'debit', currency: 'USD', amount: debit },
      { account: 'revenue', direction: 'credit', currency, amount: credit },
    ],
  }
}
function close(period, transactions) {
  return {
    kind: 'close',
    cause: 'close-' + period,
    period,
    scope,
    statement: { id: 'bank-' + period, period, scope, transactions },
  }
}
function observe(events, project) {
  try {
    return project(replayBooks(scope, events))
  } catch (error) {
    if (error instanceof BookError) return 'refused'
    throw error
  }
}

const sale = post('sale', dec, '99')
const refund = { kind: 'reverse', cause: 'refund', original: 'sale', period: jan, scope }
const receipt = { id: 'bank-1', cause: 'sale', currency: 'USD', amount: '99' }
const withdrawal = { id: 'bank-2', cause: 'refund', currency: 'USD', amount: '-99' }
const lock = close(dec, [receipt])
const settle = close(jan, [withdrawal])
const amounts = ['1', '9007199254740992', '9007199254740993', '0', '-1', '01', '1e2', 1]

export default [
  {
    id: 'books-exact-balance',
    given: 'a sale debits cash and credits revenue',
    when: 'the two amounts and the credit currency vary independently across the safe integer boundary',
    then: 'only equal positive canonical minor units in the same currency produce exact opposing balances',
    domains: { debit: amounts, credit: amounts, currency: ['USD', 'EUR'] },
    model({ debit, credit, currency }) {
      const valid = ['1', '9007199254740992', '9007199254740993']
      if (!valid.includes(debit) || debit !== credit || currency !== 'USD') return 'refused'
      return [
        { account: 'cash', currency: 'USD', amount: debit },
        { account: 'revenue', currency: 'USD', amount: '-' + credit },
      ]
    },
    observe({ debit, credit, currency }) {
      return observe([post('sale', dec, debit, credit, currency)], (books) => books.balances)
    },
  },
  {
    id: 'books-journal-continuity',
    given:
      'one sale, its month close, the next month reversal and its settlement form four journal prefixes',
    when: 'an agent retries, changes, corrects or closes a posting directly or after JSON recovery',
    then: 'exact retries preserve history, prior months stay locked and a reversal offsets its original exactly once',
    domains: {
      phase: ['sold', 'closed', 'refunded', 'settled'],
      action: ['retry', 'change', 'late', 'close', 'reverse', 'second', 'correct', 'settle'],
      restore: [false, true],
    },
    model({ phase, action }) {
      const [length, cash, through] = {
        sold: [1, 99, null],
        closed: [2, 99, dec],
        refunded: [3, 0, dec],
        settled: [4, 0, jan],
      }[phase]
      const reversed = phase === 'refunded' || phase === 'settled'
      const unchanged = [length, String(cash), through]
      return {
        retry: unchanged,
        change: 'refused',
        late: phase === 'sold' ? [2, '100', null] : 'refused',
        close: phase === 'sold' ? [2, '99', dec] : unchanged,
        reverse: reversed ? unchanged : [length + 1, '0', through],
        second: reversed ? 'refused' : [length + 1, '0', through],
        correct: phase === 'settled' ? 'refused' : [length + 1, String(cash + 87), through],
        settle: reversed ? [4, '0', jan] : 'refused',
      }[action]
    },
    observe({ phase, action, restore }) {
      const history = {
        sold: [sale],
        closed: [sale, lock],
        refunded: [sale, lock, refund],
        settled: [sale, lock, refund, settle],
      }[phase]
      const input = {
        retry: sale,
        change: post('sale', dec, '100'),
        late: post('late', dec, '1'),
        close: lock,
        reverse: refund,
        second: { ...refund, cause: 'other' },
        correct: post('corrected', jan, '87'),
        settle,
      }[action]
      const prior = restore
        ? JSON.parse(JSON.stringify(replayBooks(scope, history))).events
        : history
      return observe([...prior, input], (books) => [
        books.events.length,
        books.balances.find((row) => row.account === 'cash')?.amount ?? '0',
        books.closedThrough,
      ])
    },
  },
  {
    id: 'books-settlement-evidence',
    given: 'cash received and returned in a single month sums to zero',
    when: 'the posting, close or statement belongs to another business or individual settlement records differ',
    then: 'close requires independent matching evidence for both legs in the trusted scope even at zero net cash',
    domains: {
      target: ['posting', 'close', 'statement'],
      field: ['same', 'tenant', 'startup', 'company', 'environment'],
      evidence: [
        'exact',
        'none',
        'missing',
        'extra',
        'duplicate',
        'offset',
        'currency',
        'account',
        'cause',
      ],
    },
    model({ field, evidence }) {
      return field === 'same' && evidence === 'exact' ? dec : 'refused'
    },
    observe({ target, field, evidence }) {
      const other =
        field === 'same' ? scope : { ...scope, [field]: field === 'environment' ? 'test' : 'other' }
      const rows = {
        exact: [withdrawal, receipt],
        none: [],
        missing: [withdrawal],
        extra: [receipt, withdrawal, { ...receipt, id: 'bank-3' }],
        duplicate: [receipt, { ...withdrawal, id: receipt.id }],
        offset: [
          { ...receipt, amount: '100' },
          { ...withdrawal, amount: '-100' },
        ],
        currency: [{ ...receipt, currency: 'EUR' }, withdrawal],
        account: [{ ...receipt, account: 'cash/other' }, withdrawal],
        cause: [{ ...receipt, cause: 'other' }, withdrawal],
      }[evidence]
      const end = close(dec, rows)
      if (target === 'statement') end.statement.scope = other
      if (target === 'close') end.scope = other
      return observe(
        [{ ...sale, scope: target === 'posting' ? other : scope }, { ...refund, period: dec }, end],
        (books) => books.closedThrough
      )
    },
  },
]
