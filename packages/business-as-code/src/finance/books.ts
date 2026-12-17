import type { Currency, Money } from './types.js'

/** Owned by the business across releases, assignments and changes of provider. */
export interface BookScope {
  readonly tenant: string
  readonly startup: string
  readonly company: string
  readonly environment: 'test' | 'live'
}

/** Money on the wire uses canonical decimal strings of minor units. */
interface BookAmount {
  readonly currency: Currency
  readonly amount: string
}

export interface BookLine extends BookAmount {
  /** Lowercase account class, optionally qualified by a path, e.g. cash/operating. */
  readonly account: string
  readonly direction: 'debit' | 'credit'
}

/** One independent settlement record per cash leg. Inflows positive, outflows negative. */
export interface BookTransaction extends BookAmount {
  /** Unique external transaction reference across statements in this scope. */
  readonly id: string
  readonly cause: string
  /** Defaults to cash. A subaccount must be explicit. */
  readonly account?: string
}

export interface BookStatement {
  /** Unique in this scope. Provide an explicit empty statement for a month without cash legs. */
  readonly id: string
  readonly scope: BookScope
  readonly period: string
  readonly transactions: readonly BookTransaction[]
}

export type BookEvent = {
  readonly scope: BookScope
  /** Stable source event ID, independent of which agent handled it. */
  readonly cause: string
  /** Calendar month YYYY-MM. */
  readonly period: string
} & (
  | { readonly kind: 'post'; readonly lines: readonly BookLine[] }
  | { readonly kind: 'reverse'; readonly original: string }
  | { readonly kind: 'close'; readonly statement: BookStatement }
)

export interface Books {
  readonly scope: BookScope
  readonly events: readonly BookEvent[]
  /** Nonzero account balances in minor units. Debits positive, credits negative. */
  readonly balances: readonly (BookAmount & { readonly account: string })[]
  readonly closedThrough: string | null
}

export class BookError extends Error {}

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new BookError(reason)
}

// Accept only closed JSON records. Reading an accessor or dropping an unknown field
// could make a changed retry look identical to the original event.
function record(value: unknown, ...fields: string[]) {
  check(
    value &&
      typeof value === 'object' &&
      [null, Object.prototype].includes(Object.getPrototypeOf(value)) &&
      Reflect.ownKeys(value).length === fields.length,
    'Invalid book record'
  )
  for (const key of fields) {
    const field = Object.getOwnPropertyDescriptor(value, key)
    check(field?.enumerable && 'value' in field, `Invalid book field ${key}`)
  }
}

function list<T>(items: readonly T[]): readonly T[] {
  check(
    Array.isArray(items) &&
      Object.getPrototypeOf(items) === Array.prototype &&
      Reflect.ownKeys(items).length === items.length + 1,
    'Invalid book list'
  )
  for (let i = 0; i < items.length; i++) {
    const field = Object.getOwnPropertyDescriptor(items, i)
    check(field?.enumerable && 'value' in field, 'Invalid book list item')
  }
  return items
}

function reference(id: string) {
  check(typeof id === 'string' && /^\S+$/.test(id), 'Invalid book reference')
  return id
}

function scopeOf(scope: BookScope, expected?: BookScope): BookScope {
  record(scope, 'tenant', 'startup', 'company', 'environment')
  const { tenant, startup, company, environment } = scope
  check(environment === 'test' || environment === 'live', 'Invalid book environment')
  const copy = {
    tenant: reference(tenant),
    startup: reference(startup),
    company: reference(company),
    environment,
  }
  if (expected) {
    check(JSON.stringify(copy) === JSON.stringify(expected), 'Book scope mismatch')
    return expected
  }
  return Object.freeze(copy)
}

function amountOf(value: BookAmount, signed: boolean) {
  const { currency, amount } = value
  check(typeof currency === 'string' && /^[A-Z]{3}[A-Za-z0-9]*$/.test(currency), 'Invalid currency')
  check(
    typeof amount === 'string' && (signed ? /^-?[1-9]\d*$/ : /^[1-9]\d*$/).test(amount),
    'Invalid minor units'
  )
  return { currency, amount }
}

function accountOf(account: string) {
  check(
    typeof account === 'string' && /^[a-z][a-z0-9-]*(\/[a-zA-Z0-9][\w.~-]*)*$/.test(account),
    'Invalid account'
  )
  return account
}

function isCash(account: string) {
  return account === 'cash' || account.startsWith('cash/')
}

function lineOf(line: BookLine): BookLine {
  record(line, 'account', 'direction', 'currency', 'amount')
  const { direction } = line
  check(direction === 'debit' || direction === 'credit', 'Invalid direction')
  return Object.freeze({ account: accountOf(line.account), direction, ...amountOf(line, false) })
}

function transactionOf(row: BookTransaction): BookTransaction {
  const named = Object.hasOwn(row ?? {}, 'account')
  record(row, 'id', 'cause', 'currency', 'amount', ...(named ? ['account'] : []))
  const account = named ? accountOf(row.account!) : 'cash'
  check(isCash(account), 'Expected cash settlement')
  return Object.freeze({
    id: reference(row.id),
    cause: reference(row.cause),
    ...(named ? { account } : {}),
    ...amountOf(row, true),
  })
}

// Normalize field order before comparing retries. Array order remains significant.
function eventOf(event: BookEvent, scope: BookScope): BookEvent {
  const kind = Object.getOwnPropertyDescriptor(event ?? {}, 'kind')?.value
  const payload = kind === 'post' ? 'lines' : kind === 'reverse' ? 'original' : 'statement'
  record(event, 'scope', 'cause', 'period', 'kind', payload)
  const { period } = event
  check(typeof period === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(period), 'Invalid period')
  const base = { scope: scopeOf(event.scope, scope), cause: reference(event.cause), period }
  switch (event.kind) {
    case 'post':
      return Object.freeze({
        ...base,
        kind: event.kind,
        lines: Object.freeze(list(event.lines).map(lineOf)),
      })
    case 'reverse':
      return Object.freeze({ ...base, kind: event.kind, original: reference(event.original) })
    case 'close': {
      const statement = event.statement
      record(statement, 'scope', 'period', 'id', 'transactions')
      check(statement.period === period, 'Statement period mismatch')
      return Object.freeze({
        ...base,
        kind: event.kind,
        statement: Object.freeze({
          scope: scopeOf(statement.scope, scope),
          period,
          id: reference(statement.id),
          transactions: Object.freeze(list(statement.transactions).map(transactionOf)),
        }),
      })
    }
    default:
      throw new BookError('Invalid book event')
  }
}

// Compare multisets, so split payments, offsetting errors and repeated amounts
// cannot disappear into a single net cash total.
type CashLegs = Map<string, number>

function reconcile(statement: BookStatement, legs: CashLegs, settled: Set<string>) {
  for (const row of statement.transactions) {
    check(!settled.has(row.id), 'Duplicate settlement reference')
    settled.add(row.id)
    const key = JSON.stringify([row.cause, row.account ?? 'cash', row.currency, row.amount])
    const count = legs.get(key)
    check(count, 'Unmatched settlement')
    if (count === 1) legs.delete(key)
    else legs.set(key, count - 1)
  }
  check(legs.size === 0, 'Missing settlement')
}

/**
 * Replay an ordered, append-only history from a trusted host. The host supplies
 * the scope and authenticates the source events and independent statements.
 * Persist only the accepted journal. Exact retries are safe even after close.
 * Close the earliest month with open postings first. Each close locks all
 * months through its period, including intervening months without postings.
 * Correct a closed posting by reversing it and posting anew in an open month.
 */
export function replayBooks(trustedScope: BookScope, events: readonly BookEvent[]): Books {
  const scope = scopeOf(trustedScope)
  const journal = new Map<string, BookEvent>()
  const balances = new Map<string, Money & { account: string }>()
  const reversed = new Set<string>()
  const statements = new Set<string>()
  const settled = new Set<string>()
  const open = new Map<string, CashLegs>()
  let closedThrough: string | null = null

  for (const raw of list(events)) {
    const event = eventOf(raw, scope)
    const { cause, period } = event
    const prior = journal.get(cause)
    if (prior) {
      check(JSON.stringify(event) === JSON.stringify(prior), 'Changed retry for book cause')
      continue
    }
    check(!closedThrough || period > closedThrough, 'Period already closed')
    const legs = open.get(period) ?? new Map<string, number>()
    if (event.kind === 'close') {
      for (const month of open.keys()) check(month >= period, 'Earlier period still open')
      check(!statements.has(event.statement.id), 'Duplicate statement')
      statements.add(event.statement.id)
      reconcile(event.statement, legs, settled)
      open.delete(period)
      closedThrough = period
    } else {
      let lines: readonly BookLine[]
      if (event.kind === 'reverse') {
        const original = journal.get(event.original)
        check(original?.kind === 'post' && original.period <= period, 'Invalid original posting')
        check(!reversed.has(event.original), 'Posting already reversed')
        reversed.add(event.original)
        lines = original.lines
      } else {
        lines = event.lines
      }
      check(lines.length >= 2, 'Expected a double entry')
      const totals = new Map<Currency, bigint>()
      for (const { account, currency, amount, direction } of lines) {
        const debit = event.kind === 'reverse' ? direction === 'credit' : direction === 'debit'
        const delta = debit ? BigInt(amount) : -BigInt(amount)
        totals.set(currency, (totals.get(currency) ?? 0n) + delta)
        const key = JSON.stringify([account, currency])
        balances.set(key, { account, currency, amount: (balances.get(key)?.amount ?? 0n) + delta })
        if (isCash(account)) {
          const leg = JSON.stringify([cause, account, currency, delta.toString()])
          legs.set(leg, (legs.get(leg) ?? 0) + 1)
        }
      }
      for (const value of totals.values()) check(value === 0n, 'Unbalanced posting')
      open.set(period, legs)
    }
    journal.set(cause, event)
  }

  const ordered = [...balances.keys()].sort().map((key) => balances.get(key)!)
  return Object.freeze({
    scope,
    events: Object.freeze([...journal.values()]),
    balances: Object.freeze(
      ordered
        .filter((row) => row.amount !== 0n)
        .map((row) => Object.freeze({ ...row, amount: row.amount.toString() }))
    ),
    closedThrough,
  })
}
