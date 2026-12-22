import type { BookScope } from './books.js'
import type { CatalogChange, CatalogEntries } from './offer-catalog.js'
import { pricing$, pricingBook, pricingShapes } from './offer-pricing.js'
import type {
  PricingEvent,
  PurchaseExposure,
  QuotePricing,
  RecordedDecision,
} from './offer-pricing.js'
import type { ProofPredicate } from './proof-predicate.js'
import {
  bool,
  charge$,
  check,
  count,
  dictionary,
  fields,
  journalOf,
  list,
  minorUnits,
  nullable,
  oneOf,
  parse,
  price$,
  ref,
  same,
  scope$,
  snapshot,
  tick,
} from './wire.js'
import type { Check, Price } from './wire.js'

/** Each operation needs its own grant. Verifying never implies selling, reading or deploying. */
export type DelegatedOperation = 'purchase' | 'sell' | 'resell' | 'verify' | 'inspect' | 'deploy'

/** One concrete act. Every reference names an immutable revision, never a pattern. */
export interface DelegatedAct {
  readonly delegate: string
  /** The buying business. */
  readonly business: string
  /** The selling business and environment. */
  readonly seller: BookScope
  readonly operation: DelegatedOperation
  readonly definition: string
  readonly input: string
  readonly price: Price
}

/**
 * Authority for exactly one combination during [from, until), up to a cumulative limit.
 * Accepting commits a purchase limit. Quoting commits a sell or resell limit, because the
 * delegate takes no further act before a buyer can accept. An unaccepted quote keeps its
 * share of the limit even after it expires. Revoking stops new acts but withdraws no quote.
 */
export interface Delegation extends Omit<DelegatedAct, 'price'> {
  readonly id: string
  /** Who grants it. The buyer grants a purchase. The seller grants everything else. */
  readonly principal: string
  readonly limit: Price
  readonly from: number
  readonly until: number
}

export interface DeliveryTerms {
  /** Only `external`, `and` and `or`. Each external verifier names the result it consumes. */
  readonly predicate: ProofPredicate
  /** The principal whose authenticated statement counts for each named result. */
  readonly origins: Readonly<Record<string, string>>
}

export interface PurchaseQuote {
  readonly id: string
  /** Offer revision. */
  readonly offer: string
  readonly business: string
  readonly seller: BookScope
  /** Who performs the work. Fixed for the order, even when the operator changes. */
  readonly provider: string
  readonly definition: string
  readonly input: string
  readonly price: Price
  /** Whose payment record counts. */
  readonly collector: string
  readonly delivery: DeliveryTerms
  /** The supplier offer being resold. Using a supplier's work internally needs no entry. */
  readonly resale: { readonly seller: BookScope; readonly offer: string } | null
  /** Pins a policy-based price. Null for terms the seller set directly. */
  readonly pricing: QuotePricing | null
  readonly until: number
}

export interface DeliveryResult {
  readonly id: string
  readonly order: string
  readonly name: string
  readonly definition: string
  readonly input: string
  readonly provider: string
  readonly passed: boolean
}

export interface AttestedResult extends DeliveryResult {
  readonly origin: string
  /** Place among all results the journal accepted for this order, from 1. */
  readonly position: number
}

/** One order's complete results, in order, from a source other than the receipt's presenter. */
export interface ResultRecord {
  /** Whose statements these are. Null for a trusted host's journal with every origin. */
  readonly origin: string | null
  readonly results: readonly (DeliveryResult & {
    readonly origin?: string
    readonly position?: number
  })[]
}

export type PurchaseEvent = {
  readonly scope: BookScope
  /** Stable source event ID. */
  readonly cause: string
  /** Host clock. */
  readonly at: number
  /** The principal authenticated by the host. */
  readonly by: string
} & (
  | { readonly kind: 'delegate'; readonly delegation: Delegation }
  | { readonly kind: 'revoke'; readonly delegation: string }
  | { readonly kind: 'quote'; readonly quote: PurchaseQuote }
  /** Carries the complete quote as the accepting interface presented it. */
  | {
      readonly kind: 'accept'
      readonly order: string
      readonly mandate: string
      readonly quote: PurchaseQuote
    }
  | { readonly kind: 'acknowledge'; readonly order: string; readonly sellerOrder: string }
  | {
      readonly kind: 'pay'
      readonly order: string
      readonly reference: string
      readonly price: Price
    }
  | { readonly kind: 'result'; readonly result: DeliveryResult }
  | { readonly kind: 'transfer'; readonly operator: string }
  | PricingEvent
)

export type DeliveryStatus = 'open' | 'met' | 'failed'

/** One record of what was authorized, agreed, paid and delivered. */
export interface PurchaseReceipt {
  /** The buyer's order ID. */
  readonly order: string
  /** Null until the seller's acknowledgment arrives. */
  readonly sellerOrder: string | null
  readonly acceptedAt: number
  readonly mandate: Delegation
  readonly quote: PurchaseQuote
  /** The terms the buyer saw. A later price or catalog change never alters it. */
  readonly exposure: PurchaseExposure | null
  /** Who currently answers for the order on the seller's side. */
  readonly operator: string
  readonly payment: {
    readonly reference: string
    readonly price: Price
    readonly origin: string
  } | null
  /** Independent of payment. */
  readonly delivery: DeliveryStatus
  /** Every accepted result in journal order, including failed and superseded ones. */
  readonly results: readonly AttestedResult[]
  readonly resultCount: number
}

/** The seller's view. Give a buyer its receipt only, since decisions disclose costs. */
export interface Purchases {
  readonly scope: BookScope
  readonly operator: string
  readonly events: readonly PurchaseEvent[]
  readonly receipts: readonly PurchaseReceipt[]
  readonly catalog: CatalogEntries
  /** From the most recent selection. */
  readonly changes: readonly CatalogChange[]
  readonly decisions: readonly RecordedDecision[]
  /** The decision on sale for each offer. */
  readonly released: Readonly<Record<string, string>>
}

const act = {
  delegate: ref,
  business: ref,
  seller: scope$,
  operation: oneOf('purchase', 'sell', 'resell', 'verify', 'inspect', 'deploy'),
  definition: ref,
  input: ref,
}
const act$ = fields({ ...act, price: price$ })
const delegation$ = fields({
  ...act,
  id: ref,
  principal: ref,
  limit: price$,
  from: tick,
  until: tick,
})

const predicate$: Check = (value, path) => {
  const kind = (value as { kind?: unknown } | null)?.kind
  if (kind === 'external') {
    fields({ kind: ref, verifier: ref, spec: () => {} })(value, path)
  } else {
    // The other leaves need a runtime this portable check does not have.
    check(kind === 'and' || kind === 'or', `Unsupported predicate at ${path}`)
    fields({ kind: ref, predicates: list(predicate$) })(value, path)
    check((value as { predicates: unknown[] }).predicates.length, `Empty predicate at ${path}`)
  }
}

const quote$ = fields({
  id: ref,
  offer: ref,
  business: ref,
  seller: scope$,
  provider: ref,
  definition: ref,
  input: ref,
  price: charge$,
  collector: ref,
  delivery: fields({ predicate: predicate$, origins: dictionary(ref) }),
  resale: nullable(fields({ seller: scope$, offer: ref })),
  pricing: nullable(pricing$),
  until: tick,
})
const resultShape = {
  id: ref,
  order: ref,
  name: ref,
  definition: ref,
  input: ref,
  provider: ref,
  passed: bool,
}
const shapes = {
  delegate: { delegation: delegation$ },
  revoke: { delegation: ref },
  quote: { quote: quote$ },
  accept: { order: ref, mandate: ref, quote: quote$ },
  acknowledge: { order: ref, sellerOrder: ref },
  pay: { order: ref, reference: ref, price: charge$ },
  result: { result: fields(resultShape) },
  transfer: { operator: ref },
  ...pricingShapes,
}

type ExternalPredicate = Extract<ProofPredicate, { kind: 'external' }>
function verifiersOf(predicate: ProofPredicate): readonly ExternalPredicate[] {
  if (predicate.kind === 'external') return [predicate]
  return 'predicates' in predicate ? predicate.predicates.flatMap(verifiersOf) : []
}

/** One result may never stand in for two different requirements. */
function checkDeliveryTerms({ predicate, origins }: DeliveryTerms): void {
  const named = new Map<string, ExternalPredicate>()
  for (const leaf of verifiersOf(predicate)) {
    const known = named.get(leaf.verifier)
    check(!known || same(known, leaf), 'One result name has two requirements')
    named.set(leaf.verifier, leaf)
  }
  const names = [...named.keys()].sort()
  check(same(names, Object.keys(origins).sort()), 'Every result needs exactly one origin')
}

const boundFields = ['delegate', 'business', 'operation', 'definition', 'input'] as const

/**
 * Check one act against one delegation at a host clock tick. `spent` is what the same
 * delegation already committed. Revocation is a fact of the journal, checked there.
 */
export function authorizeAct(
  delegation: Delegation,
  requested: DelegatedAct,
  at: number,
  spent = 0n
): void {
  const grant = parse(delegation, delegation$, 'delegation')
  const wanted = parse(requested, act$, 'act')
  tick(at, 'at')
  for (const key of boundFields) check(grant[key] === wanted[key], `Outside delegation: ${key}`)
  check(same(grant.seller, wanted.seller), 'Outside delegation: seller')
  check(at >= grant.from && at < grant.until, 'Delegation inactive')
  const { currency } = grant.limit
  const total = spent + minorUnits(wanted.price, currency)
  check(total <= BigInt(grant.limit.amount), 'Outside delegation: amount')
}

/**
 * Consume named results whose origin was already authenticated. A missing result
 * leaves delivery open. Payment is never an input.
 */
export function evaluateDelivery(
  predicate: ProofPredicate,
  results: Readonly<Record<string, boolean>>
): DeliveryStatus {
  if (predicate.kind === 'external') {
    if (!Object.hasOwn(results, predicate.verifier)) return 'open'
    return results[predicate.verifier] === true ? 'met' : 'failed'
  }
  check(predicate.kind === 'and' || predicate.kind === 'or', 'Unsupported predicate')
  const states = predicate.predicates.map((child) => evaluateDelivery(child, results))
  const [decisive, otherwise] =
    predicate.kind === 'and' ? (['failed', 'met'] as const) : (['met', 'failed'] as const)
  if (states.includes(decisive)) return decisive
  return states.includes('open') ? 'open' : otherwise
}

/** Refuse evidence about another input, definition or provider, or from another origin. */
function checkResult(
  order: string,
  quote: PurchaseQuote,
  result: Omit<AttestedResult, 'position'>
): void {
  check(result.order === order, 'Evidence for another order')
  for (const key of ['definition', 'input', 'provider'] as const)
    check(result[key] === quote[key], `Evidence for another ${key}`)
  const { origins } = quote.delivery
  check(Object.hasOwn(origins, result.name), 'Unknown result name')
  check(origins[result.name] === result.origin, 'Untrusted evidence origin')
}

function deliveryOf(quote: PurchaseQuote, results: readonly AttestedResult[]): DeliveryStatus {
  // A later statement from the same origin supersedes its earlier one.
  const named = Object.fromEntries(results.map(({ name, passed }) => [name, passed]))
  return evaluateDelivery(quote.delivery.predicate, named)
}

function purchaseOf(quote: PurchaseQuote, delegate: string): DelegatedAct {
  const { business, seller, definition, input, price } = quote
  return { delegate, business, seller, definition, input, price, operation: 'purchase' }
}

const attestedShape = { ...resultShape, origin: ref, position: count }
const tally$: Check = (value, path) => {
  if (value !== 0) count(value, path)
}
const seen$ = fields({ id: ref, quote: ref, price: charge$, unit: ref, at: tick })
const receipt$ = fields({
  order: ref,
  sellerOrder: nullable(ref),
  acceptedAt: tick,
  mandate: delegation$,
  quote: quote$,
  exposure: nullable(seen$),
  operator: ref,
  payment: nullable(fields({ reference: ref, price: charge$, origin: ref })),
  delivery: oneOf('open', 'met', 'failed'),
  results: list(fields(attestedShape)),
  resultCount: tally$,
})
const record$ = fields({
  origin: nullable(ref),
  results: list((value, path) => {
    const given = Object.keys((value ?? {}) as object)
    const optional = ['origin', 'position'] as const
    const extra = optional.filter((key) => given.includes(key))
    fields({
      ...resultShape,
      ...Object.fromEntries(extra.map((key) => [key, attestedShape[key]])),
    })(value, path)
  }),
})

/** The first place where a receipt departs from a separately kept record. */
function checkRecord(quote: PurchaseQuote, record: ResultRecord, receipt: PurchaseReceipt): void {
  const { origin } = record
  check(origin === null || Object.values(quote.delivery.origins).includes(origin), 'Unknown origin')
  const shown = receipt.results.filter((row) => origin === null || row.origin === origin)
  const length = Math.max(shown.length, record.results.length)
  for (let i = 0; i < length; i++) {
    const [kept, seen] = [record.results[i], shown[i]]
    const equal =
      kept &&
      seen &&
      // A record may leave out the origin or position, but what it states must match.
      Object.entries(kept).every(([key, value]) => value === seen[key as keyof AttestedResult])
    check(equal, `Results differ at entry ${i + 1}`)
  }
}

/**
 * Compare a receipt from any interface with the independently kept approval. Returns
 * each difference, so an empty list means the receipt binds the approved purchase.
 *
 * A receipt carries no signature. Its positions and count show whether someone dropped or
 * moved a result after it was written, but its author can renumber them. Whether the seller
 * hid, reordered or invented a result shows only against `records` the seller did not
 * supply: a trusted host's journal, or an origin's own complete statements on the order.
 */
export function compareReceipt(
  approved: {
    readonly mandate: Delegation
    readonly quote: PurchaseQuote
    readonly records?: readonly ResultRecord[]
  },
  presented: PurchaseReceipt
): readonly string[] {
  const mandate = parse(approved.mandate, delegation$, 'mandate')
  const quote = parse(approved.quote, quote$, 'quote')
  const receipt = parse(presented, receipt$, 'receipt')
  const records = parse(approved.records ?? [], list(record$), 'records')
  const found: string[] = []
  const compare = (name: string, expected: object, actual: object) => {
    for (const [key, value] of Object.entries(expected))
      if (!same(value, (actual as Record<string, unknown>)[key])) found.push(`${name}.${key}`)
  }
  const attempt = (name: string, run: () => void) => {
    try {
      run()
    } catch (error) {
      found.push(`${name}: ${(error as Error).message}`)
    }
  }
  compare('mandate', mandate, receipt.mandate)
  compare('quote', quote, receipt.quote)
  attempt('authority', () =>
    authorizeAct(mandate, purchaseOf(quote, mandate.delegate), receipt.acceptedAt)
  )
  if (receipt.acceptedAt >= quote.until) found.push('quote: Quote expired')
  attempt('quote', () => checkDeliveryTerms(quote.delivery))
  const { exposure } = receipt
  if (quote.pricing && !exposure) found.push('exposure')
  if (exposure) {
    if (exposure.quote !== quote.id) found.push('exposure.quote')
    if (!same(exposure.price, quote.price)) found.push('exposure.price')
    if (quote.pricing && exposure.unit !== quote.pricing.unit) found.push('exposure.unit')
    if (exposure.at > receipt.acceptedAt) found.push('exposure.at')
  }
  if (receipt.payment) {
    if (!same(receipt.payment.price, quote.price)) found.push('payment.price')
    if (receipt.payment.origin !== quote.collector) found.push('payment.origin')
  }
  const evidence = new Set([receipt.payment?.reference])
  for (const result of receipt.results)
    attempt(`results.${result.id}`, () => {
      checkResult(receipt.order, quote, result)
      check(!evidence.has(result.id), 'Evidence already recorded')
      evidence.add(result.id)
    })
  if (receipt.results.some((row, i) => row.position !== i + 1)) found.push('results.position')
  if (receipt.resultCount !== receipt.results.length) found.push('resultCount')
  if (deliveryOf(quote, receipt.results) !== receipt.delivery) found.push('delivery')
  for (const record of records)
    attempt(`records.${record.origin ?? 'journal'}`, () => checkRecord(quote, record, receipt))
  return Object.freeze(found)
}

type OpenReceipt = { -readonly [K in keyof PurchaseReceipt]: PurchaseReceipt[K] }

/**
 * Replay a seller's ordered, append-only purchase history from a trusted host. The host
 * supplies the scope and clock and authenticates `by`. Persist only accepted events.
 */
export function replayPurchases(
  trustedScope: BookScope,
  events: readonly PurchaseEvent[]
): Purchases {
  const scope = parse(trustedScope, scope$, 'scope')
  const journal = journalOf<PurchaseEvent>(scope, shapes)
  const delegations = new Map<string, Delegation>()
  /** Delegations by the exact act they permit, so a check never scans the others. */
  const grants = new Map<string, Delegation[]>()
  const revoked = new Set<string>()
  const spent = new Map<string, bigint>()
  const quotes = new Map<string, PurchaseQuote>()
  const receipts = new Map<string, OpenReceipt>()
  const used = { quote: new Set<string>(), order: new Set<string>(), evidence: new Set<string>() }
  const pricing = pricingBook(scope)
  let operator = scope.company

  const once = (kind: keyof typeof used, id: string, reason: string) => {
    check(!used[kind].has(id), reason)
    used[kind].add(id)
  }
  const receiptFor = (order: string) => {
    const receipt = receipts.get(order)
    check(receipt, 'Unknown order')
    return receipt
  }
  const actKey = (act: Omit<DelegatedAct, 'price'>) =>
    JSON.stringify([...boundFields.map((key) => act[key]), snapshot(act.seller)])
  const commit = (grant: Delegation, price: Price) =>
    spent.set(grant.id, (spent.get(grant.id) ?? 0n) + BigInt(price.amount))
  /** Some unrevoked grant must cover the whole act and everything it already committed. */
  const requireGrant = (requested: DelegatedAct, at: number) => {
    const granted = grants.get(actKey(requested))?.find((delegation) => {
      if (revoked.has(delegation.id)) return false
      try {
        authorizeAct(delegation, requested, at, spent.get(delegation.id))
        return true
      } catch {
        return false
      }
    })
    check(granted, `Missing authority: ${requested.operation}`)
    commit(granted, requested.price)
  }

  check(Array.isArray(events), 'Expected a list of events')
  for (const raw of events) {
    const event = journal.admit(raw)
    if (!event) continue
    const { at, by } = event
    switch (event.kind) {
      case 'delegate': {
        const { delegation } = event
        const { id, principal, business, seller, operation } = delegation
        check(!delegations.has(id), 'Delegation already recorded')
        check(delegation.from < delegation.until, 'Empty delegation window')
        check(by === principal, 'Only the principal can delegate')
        const owner = operation === 'purchase' ? business : seller.company
        check(principal === owner, 'Principal lacks this authority')
        // A resale grant comes from the supplier. Every other act is with this seller.
        if (operation === 'resell')
          check(seller.environment === scope.environment, 'Environment mismatch')
        else check(same(seller, scope), 'Seller mismatch')
        delegations.set(id, delegation)
        const key = actKey(delegation)
        const alike = grants.get(key)
        if (alike) alike.push(delegation)
        else grants.set(key, [delegation])
        break
      }
      case 'revoke': {
        const delegation = delegations.get(event.delegation)
        check(delegation, 'Unknown delegation')
        check(by === delegation.principal, 'Only the principal can revoke')
        revoked.add(delegation.id)
        break
      }
      case 'quote': {
        const { quote } = event
        check(!quotes.has(quote.id), 'Quote already recorded')
        check(same(quote.seller, scope), 'Seller mismatch')
        check(at < quote.until, 'Quote expired')
        checkDeliveryTerms(quote.delivery)
        const sale = purchaseOf(quote, by)
        if (by !== operator) requireGrant({ ...sale, operation: 'sell' }, at)
        if (quote.resale) {
          const { seller, offer } = quote.resale
          const resale = { ...sale, delegate: scope.company, seller, input: offer }
          requireGrant({ ...resale, operation: 'resell' }, at)
        }
        pricing.checkQuote(quote, at)
        quotes.set(quote.id, quote)
        break
      }
      case 'accept': {
        const { order, quote } = event
        const issued = quotes.get(quote.id)
        check(issued, 'Unknown quote')
        check(same(issued, quote), 'Presented terms differ from the quote')
        check(at < quote.until, 'Quote expired')
        const mandate = delegations.get(event.mandate)
        check(mandate, 'Unknown delegation')
        check(!revoked.has(mandate.id), 'Delegation revoked')
        authorizeAct(mandate, purchaseOf(quote, by), at, spent.get(mandate.id))
        check(!receipts.has(order), 'Order already recorded')
        const exposure = pricing.checkAcceptance(quote, at)
        once('quote', quote.id, 'Quote already accepted')
        commit(mandate, quote.price)
        receipts.set(order, {
          order,
          sellerOrder: null,
          acceptedAt: at,
          mandate,
          quote,
          exposure,
          operator,
          payment: null,
          delivery: 'open',
          results: [],
          resultCount: 0,
        })
        break
      }
      case 'acknowledge': {
        const receipt = receiptFor(event.order)
        check(by === operator, 'Only the current operator can acknowledge')
        check(receipt.sellerOrder === null, 'Order already acknowledged')
        once('order', event.sellerOrder, 'Seller order already used')
        receipt.sellerOrder = event.sellerOrder
        break
      }
      case 'pay': {
        const receipt = receiptFor(event.order)
        check(by === receipt.quote.collector, 'Untrusted payment origin')
        check(!receipt.payment, 'Order already paid')
        check(same(event.price, receipt.quote.price), 'Payment differs from the accepted price')
        once('evidence', event.reference, 'Evidence already recorded')
        receipt.payment = { reference: event.reference, price: event.price, origin: by }
        break
      }
      case 'result': {
        const receipt = receiptFor(event.result.order)
        const { quote } = receipt
        const position = receipt.resultCount + 1
        const result = { ...event.result, origin: by, position }
        // First the origin and binding. Only then may the predicate read the result.
        checkResult(receipt.order, quote, result)
        const free = { currency: quote.price.currency, amount: '0' }
        requireGrant({ ...purchaseOf(quote, by), operation: 'verify', price: free }, at)
        once('evidence', result.id, 'Evidence already recorded')
        receipt.results = [...receipt.results, result]
        receipt.resultCount = position
        receipt.delivery = deliveryOf(quote, receipt.results)
        break
      }
      case 'transfer': {
        check(by === scope.company, 'Only the seller can transfer operation')
        check(event.operator !== operator, 'Operator unchanged')
        operator = event.operator
        for (const receipt of receipts.values()) receipt.operator = operator
        break
      }
      default:
        if (event.kind === 'expose') check(quotes.has(event.exposure.quote), 'Unknown quote')
        pricing.apply(event, operator)
    }
    journal.commit(event)
  }

  return parse(
    {
      scope,
      operator,
      events: journal.events(),
      receipts: [...receipts.values()],
      ...pricing.view(),
    },
    () => {},
    'purchases'
  )
}

/** Seller only. Recover the decision, cost basis and margin behind an accepted order. */
export function explainPrice(purchases: Purchases, order: string): RecordedDecision | null {
  const receipt = purchases.receipts.find((row) => row.order === order)
  check(receipt, 'Unknown order')
  const id = receipt.quote.pricing?.decision
  return purchases.decisions.find((row) => row.pricing.decision === id) ?? null
}
