import type { BookEvent, BookLine, BookScope } from './books.js'
import type { PurchaseReceipt } from './purchase.js'
import type { Currency } from './types.js'
import {
  charge$,
  check,
  count,
  currency,
  fields,
  journalOf,
  list,
  minorUnits,
  nullable,
  oneOf,
  parse,
  positive,
  price$,
  ref,
  same,
  scope$,
  tick,
  units,
} from './wire.js'
import type { Check, Price } from './wire.js'

/** An accepted sale and the account that must receive its charge. */
export interface SettlementSale {
  /** The buyer's order ID. */
  readonly id: string
  readonly sellerOrder: string
  readonly quote: string
  readonly seller: BookScope
  readonly account: string
  readonly collector: string
  readonly price: Price
}

/** Lets a supplier's bill be collected from sale proceeds, up to a share of each sale. */
export interface CollectionAgreement {
  readonly id: string
  readonly kind: 'collection'
  readonly seller: string
  readonly supplier: string
  readonly collector: string
  readonly currency: Currency
  readonly limitBasisPoints: number
}

/** Reduces what is owed. No money moves. */
export interface DiscountAgreement {
  readonly id: string
  readonly kind: 'discount'
  readonly seller: string
  readonly supplier: string
  readonly currency: Currency
  /** Largest discount on one bill. */
  readonly maximum: string
}

/** Recovery of principal only. A premium or interest has no representation here. */
export interface RecoveryTerms {
  /** The price charged before costs, fees and every other deduction. */
  readonly basis: 'gross-revenue'
  readonly rateBasisPoints: number
  readonly ceiling: string
  /** Eligible sales were charged during [from, until). */
  readonly from: number
  readonly until: number
}

export interface FundingAgreement {
  readonly id: string
  readonly kind: 'grant' | 'safe' | 'advance'
  readonly sponsor: string
  readonly beneficiary: string
  /** Suppliers whose bills are eligible. */
  readonly suppliers: readonly string[]
  readonly currency: Currency
  readonly limit: string
  readonly from: number
  readonly until: number
  /** Always null for a grant or SAFE. */
  readonly recovery: RecoveryTerms | null
}

export type SettlementAgreement = CollectionAgreement | DiscountAgreement | FundingAgreement

/** The seller's own permission to collect or draw. An agreement alone moves nothing. */
export interface SettlementAuthorization {
  readonly id: string
  readonly agreement: string
  readonly limit: Price
  /** Proceeds of each sale that must stay with the seller. */
  readonly reservePerSale: Price
  readonly from: number
  readonly until: number
}

/** One supplier bill. An occurrence is payable once, whatever document asks for it. */
export interface SupplierObligation {
  readonly id: string
  readonly supplier: string
  readonly order: string
  readonly occurrence: string
  /** Accepted supplier terms revision. */
  readonly terms: string
  readonly listed: Price
  readonly discount: { readonly agreement: string; readonly amount: string } | null
}

export type AllocationSource =
  | { readonly kind: 'sale'; readonly sale: string; readonly authorization: string }
  | { readonly kind: 'credit'; readonly credit: string }
  | { readonly kind: 'invoice'; readonly invoice: string }

/** Reserves money from one source for one bill. It stays pending until confirmed. */
export interface Allocation {
  readonly id: string
  readonly obligation: string
  readonly source: AllocationSource
  readonly price: Price
}

export type SettlementEvent = {
  readonly scope: BookScope
  readonly cause: string
  readonly at: number
  /** The principal authenticated by the host. */
  readonly by: string
} & (
  | { readonly kind: 'agreement'; readonly agreement: SettlementAgreement }
  | { readonly kind: 'agree'; readonly agreement: string }
  | { readonly kind: 'authorize'; readonly authorization: SettlementAuthorization }
  | { readonly kind: 'revoke'; readonly authorization: string }
  | { readonly kind: 'sale'; readonly sale: SettlementSale }
  | {
      readonly kind: 'charge'
      readonly sale: string
      readonly seller: string
      readonly account: string
      readonly evidence: string
      readonly price: Price
      /** Withheld from the settled cash. Zero never changes who the seller is. */
      readonly fee: string
    }
  | { readonly kind: 'obligation'; readonly obligation: SupplierObligation }
  | {
      readonly kind: 'assign'
      readonly credit: { readonly id: string; readonly agreement: string; readonly price: Price }
    }
  | { readonly kind: 'withdraw'; readonly credit: string; readonly price: Price }
  | { readonly kind: 'allocate'; readonly allocation: Allocation }
  | {
      readonly kind: 'draw'
      readonly draw: {
        readonly id: string
        readonly sale: string
        readonly authorization: string
        readonly price: Price
      }
    }
  /** Money moved for a pending allocation or draw. */
  | {
      readonly kind: 'confirm'
      readonly attempt: string
      readonly evidence: string
      readonly price: Price
    }
  /** The provider established that a pending attempt never moved money. */
  | { readonly kind: 'cancel'; readonly attempt: string }
  /** The supplier received money already collected or funded. */
  | {
      readonly kind: 'remit'
      readonly obligation: string
      readonly evidence: string
      readonly price: Price
    }
  | {
      readonly kind: 'reverse'
      readonly movement: string
      readonly evidence: string
      readonly price: Price
    }
)

export type MovementKind = 'charge' | 'collection' | 'funding' | 'invoice' | 'remittance' | 'draw'

/** One confirmed movement of money, or the return of an earlier one. */
export interface SettlementMovement {
  readonly evidence: string
  readonly kind: MovementKind
  readonly reverses: string | null
  readonly at: number
  readonly currency: Currency
  readonly amount: string
  readonly fee: string
  readonly sale: string | null
  readonly obligation: string | null
  readonly credit: string | null
  readonly agreement: string | null
}

export interface SaleSettlement {
  readonly sale: SettlementSale
  readonly currency: Currency
  readonly charged: string
  readonly fee: string
  readonly refunded: string
  readonly collected: string
  readonly drawn: string
  readonly pending: string
  /** What remains for the seller. Negative after refunding a sale that already paid bills. */
  readonly proceeds: string
}

export interface ObligationSettlement {
  readonly id: string
  readonly supplier: string
  readonly currency: Currency
  readonly listed: string
  readonly discount: string
  /** Returned by the supplier. */
  readonly refunded: string
  readonly due: string
  readonly sponsored: string
  readonly collected: string
  readonly invoiced: string
  readonly pending: string
  /** Due but not yet covered, including any pending amount. Negative is owed back. */
  readonly outstanding: string
  readonly remitted: string
  /** Covered but not yet received by the supplier. */
  readonly held: string
}

export interface CreditSettlement {
  readonly id: string
  readonly agreement: string
  readonly currency: Currency
  readonly assigned: string
  readonly withdrawn: string
  readonly pending: string
  readonly funded: string
  readonly available: string
}

export interface AdvanceSettlement {
  readonly agreement: string
  readonly currency: Currency
  readonly funded: string
  readonly drawn: string
  readonly pending: string
  readonly outstanding: string
}

export type DrawLimit = 'share' | 'balance' | 'proceeds' | 'authorization'

export interface DrawSettlement {
  readonly id: string
  readonly sale: string
  readonly agreement: string
  readonly currency: Currency
  readonly gross: string
  readonly share: string
  readonly balance: string
  readonly available: string
  readonly amount: string
  readonly limitedBy: DrawLimit
  readonly status: 'pending' | 'confirmed' | 'cancelled'
  readonly returned: string
}

export interface Settlement {
  readonly scope: BookScope
  readonly events: readonly SettlementEvent[]
  readonly agreements: readonly SettlementAgreement[]
  readonly sales: readonly SaleSettlement[]
  readonly obligations: readonly ObligationSettlement[]
  readonly credits: readonly CreditSettlement[]
  readonly advances: readonly AdvanceSettlement[]
  readonly draws: readonly DrawSettlement[]
  readonly movements: readonly SettlementMovement[]
}

const share$: Check = (value, path) => {
  count(value, path)
  check((value as number) <= 10000, `Invalid basis points at ${path}`)
}
const agreements: Readonly<Record<string, Check>> = {
  collection: fields({
    id: ref,
    kind: ref,
    seller: ref,
    supplier: ref,
    collector: ref,
    currency,
    limitBasisPoints: share$,
  }),
  discount: fields({
    id: ref,
    kind: ref,
    seller: ref,
    supplier: ref,
    currency,
    maximum: positive,
  }),
}
const funding$ = fields({
  id: ref,
  kind: oneOf('grant', 'safe', 'advance'),
  sponsor: ref,
  beneficiary: ref,
  suppliers: list(ref),
  currency,
  limit: positive,
  from: tick,
  until: tick,
  recovery: nullable(
    fields({
      basis: oneOf('gross-revenue'),
      rateBasisPoints: share$,
      ceiling: positive,
      from: tick,
      until: tick,
    })
  ),
})
const agreement$: Check = (value, path) => {
  const kind = String((value as { kind?: unknown } | null)?.kind)
  const inner = Object.hasOwn(agreements, kind) ? agreements[kind]! : funding$
  inner(value, path)
}
const source$: Check = (value, path) => {
  const kind = (value as { kind?: unknown } | null)?.kind
  const named =
    kind === 'sale'
      ? { sale: ref, authorization: ref }
      : kind === 'credit'
      ? { credit: ref }
      : { invoice: ref }
  fields({ kind: oneOf('sale', 'credit', 'invoice'), ...named })(value, path)
}
const sale$ = fields({
  id: ref,
  sellerOrder: ref,
  quote: ref,
  seller: scope$,
  account: ref,
  collector: ref,
  price: charge$,
})
const shapes = {
  agreement: { agreement: agreement$ },
  agree: { agreement: ref },
  authorize: {
    authorization: fields({
      id: ref,
      agreement: ref,
      limit: charge$,
      reservePerSale: price$,
      from: tick,
      until: tick,
    }),
  },
  revoke: { authorization: ref },
  sale: { sale: sale$ },
  charge: { sale: ref, seller: ref, account: ref, evidence: ref, price: charge$, fee: units },
  obligation: {
    obligation: fields({
      id: ref,
      supplier: ref,
      order: ref,
      occurrence: ref,
      terms: ref,
      listed: charge$,
      discount: nullable(fields({ agreement: ref, amount: positive })),
    }),
  },
  assign: { credit: fields({ id: ref, agreement: ref, price: charge$ }) },
  withdraw: { credit: ref, price: charge$ },
  allocate: {
    allocation: fields({ id: ref, obligation: ref, source: source$, price: charge$ }),
  },
  draw: { draw: fields({ id: ref, sale: ref, authorization: ref, price: charge$ }) },
  confirm: { attempt: ref, evidence: ref, price: charge$ },
  cancel: { attempt: ref },
  remit: { obligation: ref, evidence: ref, price: charge$ },
  reverse: { movement: ref, evidence: ref, price: charge$ },
}

/** Pin the seller, both orders and the price from the receipt instead of retyping them. */
export function saleOf(receipt: PurchaseReceipt, account: string): SettlementSale {
  const { order, sellerOrder, quote } = receipt
  check(sellerOrder !== null, 'Order not acknowledged by the seller')
  const { id, seller, collector, price } = quote
  return parse(
    { id: order, sellerOrder, quote: id, seller, account, collector, price },
    sale$,
    'sale'
  )
}

/** The share of gross revenue comes first, rounded down once. Limits apply afterwards. */
export function drawOf(terms: {
  readonly gross: bigint
  readonly rateBasisPoints: number
  /** Advanced but not yet recovered. */
  readonly balance: bigint
  readonly available: bigint
  /** Left under the authorization. */
  readonly remaining: bigint
}): { readonly share: bigint; readonly amount: bigint; readonly limitedBy: DrawLimit } {
  share$(terms.rateBasisPoints, 'rateBasisPoints')
  check(terms.gross >= 0n, 'Invalid gross revenue')
  const share = (terms.gross * BigInt(terms.rateBasisPoints)) / 10000n
  let amount = share
  let limitedBy: DrawLimit = 'share'
  const limits = [
    ['balance', terms.balance],
    ['proceeds', terms.available],
    ['authorization', terms.remaining],
  ] as const
  for (const [name, limit] of limits)
    if (limit < amount) {
      amount = limit > 0n ? limit : 0n
      limitedBy = name
    }
  return { share, amount, limitedBy }
}

type Attempt = {
  readonly id: string
  /** Who asked for it. Someone else must confirm or cancel it. */
  readonly by: string
  readonly kind: 'collection' | 'funding' | 'invoice' | 'draw'
  readonly currency: Currency
  readonly amount: bigint
  readonly sale: string | null
  readonly obligation: string | null
  readonly credit: string | null
  readonly agreement: string | null
  readonly authorization: string | null
  status: 'pending' | 'confirmed' | 'cancelled'
  /** The movement that confirmed it. */
  evidence?: string
}
const links = ['sale', 'obligation', 'credit', 'agreement'] as const
type Ref = (typeof links)[number]

/** Names a bill's posting. No movement may use it, since evidence names the others. */
const BILL = 'obligation:'

/**
 * Replay a seller's ordered, append-only settlement history. The host supplies the
 * clock and scope, authenticates `by` and names the observers whose payment evidence
 * counts. Each observer must be independent of every party whose movement it reports. The
 * replay refuses the seller, anyone confirming, cancelling or returning a movement of its
 * own, and a supplier undoing a payment of its bill. It cannot see that two names belong to
 * one owner. Nothing here moves money. Confirm the result against independent statements
 * with `settlementBookEvents` and `replayBooks`.
 */
export function replaySettlement(
  host: { readonly scope: BookScope; readonly observers: readonly string[] },
  events: readonly SettlementEvent[]
): Settlement {
  const { scope, observers } = parse(host, fields({ scope: scope$, observers: list(ref) }), 'host')
  check(!observers.includes(scope.company), 'The seller cannot observe its own payments')
  const journal = journalOf<SettlementEvent>(scope, shapes)
  const agreements = new Map<string, { terms: SettlementAgreement; accepted: Set<string> }>()
  const authorizations = new Map<string, SettlementAuthorization>()
  const revoked = new Set<string>()
  const sales = new Map<string, SettlementSale>()
  const sold = new Set<string>()
  const obligations = new Map<string, SupplierObligation>()
  const occurrences = new Set<string>()
  const credits = new Map<
    string,
    { id: string; agreement: string; price: Price; withdrawn: bigint }
  >()
  const attempts = new Map<string, Attempt>()
  const draws = new Map<string, Omit<DrawSettlement, 'status' | 'returned'>>()
  const movements = new Map<string, SettlementMovement>()
  const charges = new Map<string, SettlementMovement>()
  /** The party behind each movement, which cannot be the one to report its return. */
  const movers = new Map<string, string>()
  /** Running sums, so no event rescans the history. References contain no spaces. */
  const sums = new Map<string, bigint>()
  const sum = (...key: readonly string[]) => sums.get(key.join(' ')) ?? 0n
  const tally = (amount: bigint, ...key: readonly string[]) =>
    sums.set(key.join(' '), sum(...key) + amount)

  function find<T>(map: ReadonlyMap<string, T>, id: string, name: string): T {
    const value = map.get(id)
    check(value !== undefined, `Unknown ${name}`)
    return value
  }
  function add<T>(map: Map<string, T>, id: string, value: T, name: string) {
    check(!map.has(id), `Duplicate ${name}`)
    map.set(id, value)
  }

  /** Confirmed movements of one kind. Returns are netted unless `gross` is set. */
  const moved = (kind: MovementKind, key: Ref, id: string, gross = false) =>
    sum(gross ? 'gross' : 'net', kind, key, id)
  const returned = (evidence: string) => sum('returned', evidence)
  /** Pending attempts, which block the same money from being used twice. */
  const reserved = (key: Ref, id: string) => sum('pending', key, id)

  function move(row: SettlementMovement) {
    movements.set(row.evidence, row)
    if (row.kind === 'charge' && !row.reverses) charges.set(row.sale!, row)
    const amount = BigInt(row.amount)
    if (row.reverses) tally(amount, 'returned', row.reverses)
    for (const key of links) {
      const id = row[key]
      if (id === null) continue
      tally(row.reverses ? -amount : amount, 'net', row.kind, key, id)
      if (!row.reverses) tally(amount, 'gross', row.kind, key, id)
    }
  }
  function reserve(attempt: Attempt, amount: bigint) {
    for (const key of links) {
      const id = attempt[key]
      // Only a draw counts against its agreement. Funding counts against its credit.
      if (id !== null && (key !== 'agreement' || attempt.kind === 'draw'))
        tally(amount, 'pending', key, id)
    }
  }
  /** Pending and confirmed uses. A returned amount does not restore the authorization. */
  function use({ sale, agreement, authorization }: Attempt, amount: bigint) {
    if (authorization === null) return
    tally(amount, 'authorized', authorization)
    tally(amount, 'taken', sale!, agreement!)
  }
  function open(attempt: Attempt) {
    add(attempts, attempt.id, attempt, 'attempt')
    reserve(attempt, attempt.amount)
    use(attempt, attempt.amount)
  }

  function saleView(
    id: string
  ): Record<
    'charged' | 'fee' | 'refunded' | 'collected' | 'drawn' | 'pending' | 'proceeds',
    bigint
  > {
    const charge = charges.get(id)
    const charged = BigInt(charge?.amount ?? 0)
    const fee = BigInt(charge?.fee ?? 0)
    const refunded = charge ? returned(charge.evidence) : 0n
    const collected = moved('collection', 'sale', id)
    const drawn = moved('draw', 'sale', id)
    const pending = reserved('sale', id)
    const proceeds = charged - fee - refunded - collected - drawn
    return { charged, fee, refunded, collected, drawn, pending, proceeds }
  }
  function obligationView(id: string) {
    const { listed: price, discount: reduction } = find(obligations, id, 'obligation')
    const listed = BigInt(price.amount)
    const discount = BigInt(reduction?.amount ?? 0)
    const refunded =
      moved('remittance', 'obligation', id, true) - moved('remittance', 'obligation', id)
    const due = listed - discount - refunded
    const sponsored = moved('funding', 'obligation', id)
    const collected = moved('collection', 'obligation', id)
    const invoiced = moved('invoice', 'obligation', id)
    const pending = reserved('obligation', id)
    const covered = sponsored + collected + invoiced
    const remitted = moved('remittance', 'obligation', id)
    return {
      listed,
      discount,
      refunded,
      due,
      sponsored,
      collected,
      invoiced,
      pending,
      outstanding: due - covered,
      remitted,
      held: covered - remitted,
    }
  }
  function creditView(id: string) {
    const credit = find(credits, id, 'credit')
    const assigned = BigInt(credit.price.amount)
    const { withdrawn } = credit
    const pending = reserved('credit', id)
    // Returned funding stays used. Making it available again needs a new assignment.
    const available = assigned - withdrawn - pending - moved('funding', 'credit', id, true)
    return { assigned, withdrawn, pending, funded: moved('funding', 'credit', id), available }
  }
  function advanceView(terms: FundingAgreement) {
    const funded = moved('funding', 'agreement', terms.id)
    const drawn = moved('draw', 'agreement', terms.id)
    const pending = reserved('agreement', terms.id)
    const ceiling = BigInt(terms.recovery?.ceiling ?? 0)
    const outstanding = (funded < ceiling ? funded : ceiling) - drawn
    return { funded, drawn, pending, outstanding }
  }

  function parties(terms: SettlementAgreement): readonly [string, string] {
    if (terms.kind === 'collection' || terms.kind === 'discount')
      return [terms.supplier, terms.seller]
    return [terms.sponsor, terms.beneficiary]
  }
  function accepted(id: string): SettlementAgreement {
    const { terms, accepted } = find(agreements, id, 'agreement')
    check(
      parties(terms).every((party) => accepted.has(party)),
      'Agreement not accepted'
    )
    return terms
  }
  function funding(id: string): FundingAgreement {
    const terms = accepted(id)
    check(terms.kind !== 'collection' && terms.kind !== 'discount', 'Not a funding agreement')
    return terms
  }
  function authorized(id: string, at: number) {
    const grant = find(authorizations, id, 'authorization')
    check(!revoked.has(id), 'Authorization revoked')
    check(at >= grant.from && at < grant.until, 'Authorization inactive')
    return { grant, remaining: BigInt(grant.limit.amount) - sum('authorized', id) }
  }
  function availableFrom(sale: string, grant: SettlementAuthorization): bigint {
    const { proceeds, pending } = saleView(sale)
    return proceeds - pending - BigInt(grant.reservePerSale.amount)
  }
  const independent = (by: string, party: string | undefined) =>
    check(by !== party, 'A party cannot observe its own movement')
  /** Undoing a payment reopens the bill, so its supplier could collect twice. */
  const notSupplier = (by: string, obligation: string | null) =>
    check(
      obligation === null || by !== find(obligations, obligation, 'obligation').supplier,
      'A supplier cannot undo a payment of its own bill'
    )
  function observed(by: string, evidence: string) {
    check(observers.includes(by), 'Untrusted payment evidence')
    check(!movements.has(evidence), 'Evidence already recorded')
    check(!evidence.startsWith(BILL), 'Reserved evidence reference')
  }

  check(Array.isArray(events), 'Expected a list of events')
  for (const raw of events) {
    const event = journal.admit(raw)
    if (!event) continue
    const { at, by } = event
    const owner = () => check(by === scope.company, 'Only the seller can do this')

    switch (event.kind) {
      case 'agreement': {
        const terms = event.agreement
        const both = parties(terms)
        check(both.includes(by), 'Not a party to the agreement')
        check(both[0] !== both[1] && both[1] === scope.company, 'Seller mismatch')
        if (terms.kind === 'grant' || terms.kind === 'safe')
          check(terms.recovery === null, 'A grant or SAFE cannot be recovered from revenue')
        add(agreements, terms.id, { terms, accepted: new Set([by]) }, 'agreement')
        break
      }
      case 'agree': {
        const { terms, accepted } = find(agreements, event.agreement, 'agreement')
        check(parties(terms).includes(by), 'Not a party to the agreement')
        accepted.add(by)
        break
      }
      case 'authorize': {
        owner()
        const { authorization: grant } = event
        const terms = accepted(grant.agreement)
        check(terms.kind !== 'discount', 'A discount collects nothing')
        if (terms.kind !== 'collection') check(terms.recovery, 'Agreement permits no draw')
        minorUnits(grant.limit, terms.currency)
        minorUnits(grant.reservePerSale, terms.currency)
        add(authorizations, grant.id, grant, 'authorization')
        break
      }
      case 'revoke': {
        owner()
        revoked.add(find(authorizations, event.authorization, 'authorization').id)
        break
      }
      case 'sale': {
        owner()
        check(same(event.sale.seller, scope), 'Seller mismatch')
        add(sales, event.sale.id, event.sale, 'sale')
        for (const key of ['quote', 'sellerOrder'] as const) {
          const id = `${key} ${event.sale[key]}`
          check(!sold.has(id), 'Order already recorded under another sale')
          sold.add(id)
        }
        break
      }
      case 'charge': {
        const sale = find(sales, event.sale, 'sale')
        observed(by, event.evidence)
        check(by === sale.collector, 'Untrusted payment evidence')
        check(event.seller === sale.seller.company, 'Seller mismatch')
        check(event.account === sale.account, 'Wrong charge account')
        check(!charges.get(sale.id), 'Sale already charged')
        check(same(event.price, sale.price), 'Charge differs from the accepted price')
        check(BigInt(event.fee) < BigInt(event.price.amount), 'Fee consumes the charge')
        move({
          evidence: event.evidence,
          kind: 'charge',
          reverses: null,
          at,
          ...event.price,
          fee: event.fee,
          sale: sale.id,
          obligation: null,
          credit: null,
          agreement: null,
        })
        break
      }
      case 'obligation': {
        owner()
        const { obligation } = event
        const { supplier, occurrence, listed, discount } = obligation
        const key = JSON.stringify([supplier, occurrence])
        check(!occurrences.has(key), 'Occurrence already billed')
        if (discount) {
          const terms = accepted(discount.agreement)
          check(
            terms.kind === 'discount' && terms.supplier === supplier,
            'Not a discount agreement'
          )
          const total = minorUnits(listed, terms.currency)
          const amount = BigInt(discount.amount)
          check(amount <= BigInt(terms.maximum) && amount <= total, 'Exceeds the agreed discount')
        }
        occurrences.add(key)
        add(obligations, obligation.id, obligation, 'obligation')
        break
      }
      case 'assign': {
        const { credit } = event
        const terms = funding(credit.agreement)
        check(by === terms.sponsor, 'Only the sponsor can assign or fund')
        const amount = minorUnits(credit.price, terms.currency)
        const committed = sum('assigned', terms.id) + amount
        check(committed <= BigInt(terms.limit), 'Exceeds the agreement limit')
        add(credits, credit.id, { ...credit, withdrawn: 0n }, 'credit')
        tally(amount, 'assigned', terms.id)
        break
      }
      case 'withdraw': {
        const credit = find(credits, event.credit, 'credit')
        check(by === funding(credit.agreement).sponsor, 'Only the sponsor can withdraw')
        const amount = minorUnits(event.price, credit.price.currency)
        check(amount <= creditView(credit.id).available, 'Exceeds the unused credit')
        credit.withdrawn += amount
        tally(-amount, 'assigned', credit.agreement)
        break
      }
      case 'allocate': {
        const { id, obligation: target, source, price } = event.allocation
        const obligation = find(obligations, target, 'obligation')
        const amount = minorUnits(price, obligation.listed.currency)
        const { outstanding, pending } = obligationView(target)
        check(amount <= outstanding - pending, 'Exceeds the unpaid bill')
        const base = { id, by, currency: price.currency, amount, obligation: target }
        let attempt: Attempt
        if (source.kind === 'invoice') {
          owner()
          const none = { sale: null, credit: null, agreement: null, authorization: null }
          attempt = { ...base, ...none, kind: 'invoice', status: 'pending' }
        } else if (source.kind === 'credit') {
          const credit = find(credits, source.credit, 'credit')
          const terms = funding(credit.agreement)
          check(by === terms.sponsor, 'Only the sponsor can assign or fund')
          check(
            terms.suppliers.includes(obligation.supplier),
            'Supplier not eligible for this credit'
          )
          check(at >= terms.from && at < terms.until, 'Funding agreement inactive')
          minorUnits(price, credit.price.currency)
          check(amount <= creditView(credit.id).available, 'Exceeds the unused credit')
          const link = { sale: null, credit: credit.id, agreement: terms.id, authorization: null }
          attempt = { ...base, ...link, kind: 'funding', status: 'pending' }
        } else {
          const { grant, remaining } = authorized(source.authorization, at)
          const terms = accepted(grant.agreement)
          check(terms.kind === 'collection', 'Not a collection agreement')
          check(by === terms.collector, 'Only the agreed collector can collect')
          check(terms.supplier === obligation.supplier, 'Supplier not covered')
          const sale = find(sales, source.sale, 'sale')
          minorUnits(price, terms.currency)
          const gross = minorUnits(sale.price, terms.currency)
          check(charges.get(sale.id), 'Sale not charged')
          check(terms.collector === sale.collector, 'Proceeds are held by another collector')
          // The limit covers every bill collected from this sale under the agreement.
          const taken = sum('taken', sale.id, terms.id) + amount
          check(
            taken <= (gross * BigInt(terms.limitBasisPoints)) / 10000n,
            'Exceeds the limit per sale'
          )
          check(amount <= remaining, 'Exceeds the authorization')
          check(amount <= availableFrom(sale.id, grant), 'Exceeds the available proceeds')
          const link = { sale: sale.id, credit: null, agreement: terms.id, authorization: grant.id }
          attempt = { ...base, ...link, kind: 'collection', status: 'pending' }
        }
        open(attempt)
        break
      }
      case 'draw': {
        const { id, sale: from, authorization, price } = event.draw
        const { grant, remaining } = authorized(authorization, at)
        const terms = funding(grant.agreement)
        check(by === terms.sponsor, 'Only the sponsor can draw')
        const { recovery } = terms
        check(recovery, 'Agreement permits no draw')
        const sale = find(sales, from, 'sale')
        const charge = charges.get(from)
        check(charge, 'Sale not charged')
        check(charge.at >= recovery.from && charge.at < recovery.until, 'Sale not eligible')
        // How a refund changes the share belongs to the agreement, so hold instead of guessing.
        check(returned(charge.evidence) === 0n, 'Sale was refunded')
        check(sum('taken', from, terms.id) === 0n, 'Sale already drawn')
        const gross = minorUnits(sale.price, terms.currency)
        const { outstanding, pending } = advanceView(terms)
        const balance = outstanding - pending
        const available = availableFrom(from, grant)
        const { share, amount, limitedBy } = drawOf({
          gross,
          rateBasisPoints: recovery.rateBasisPoints,
          balance,
          available,
          remaining,
        })
        check(
          amount > 0n && minorUnits(price, terms.currency) === amount,
          'Differs from the authorized draw'
        )
        const link = { sale: from, obligation: null, credit: null, agreement: terms.id }
        const attempt = { id, by, kind: 'draw', currency: terms.currency, amount, ...link } as const
        open({ ...attempt, authorization, status: 'pending' })
        draws.set(id, {
          id,
          sale: from,
          agreement: terms.id,
          currency: terms.currency,
          gross: gross.toString(),
          share: share.toString(),
          balance: balance.toString(),
          available: available.toString(),
          amount: amount.toString(),
          limitedBy,
        })
        break
      }
      case 'confirm': {
        const attempt = find(attempts, event.attempt, 'attempt')
        observed(by, event.evidence)
        independent(by, attempt.by)
        check(attempt.status === 'pending', 'Attempt already resolved')
        const amount = minorUnits(event.price, attempt.currency)
        check(amount === attempt.amount, 'Confirmed amount differs from the attempt')
        attempt.status = 'confirmed'
        attempt.evidence = event.evidence
        movers.set(event.evidence, attempt.by)
        reserve(attempt, -attempt.amount)
        const { kind, sale, obligation, credit, agreement } = attempt
        move({
          evidence: event.evidence,
          kind,
          reverses: null,
          at,
          ...event.price,
          fee: '0',
          sale,
          obligation,
          credit,
          agreement,
        })
        break
      }
      case 'cancel': {
        check(observers.includes(by), 'Untrusted payment evidence')
        const attempt = find(attempts, event.attempt, 'attempt')
        independent(by, attempt.by)
        notSupplier(by, attempt.obligation)
        check(attempt.status === 'pending', 'Attempt already resolved')
        attempt.status = 'cancelled'
        reserve(attempt, -attempt.amount)
        use(attempt, -attempt.amount)
        break
      }
      case 'remit': {
        const obligation = find(obligations, event.obligation, 'obligation')
        observed(by, event.evidence)
        const amount = minorUnits(event.price, obligation.listed.currency)
        const { held, due, remitted } = obligationView(obligation.id)
        check(amount <= held && amount <= due - remitted, 'Exceeds the funds held for this bill')
        // The supplier may acknowledge receipt, but not report that it paid money back.
        movers.set(event.evidence, obligation.supplier)
        move({
          evidence: event.evidence,
          kind: 'remittance',
          reverses: null,
          at,
          ...event.price,
          fee: '0',
          sale: null,
          obligation: obligation.id,
          credit: null,
          agreement: null,
        })
        break
      }
      case 'reverse': {
        const original = find(movements, event.movement, 'movement')
        observed(by, event.evidence)
        check(!original.reverses, 'Cannot reverse a reversal')
        independent(by, movers.get(original.evidence))
        notSupplier(by, original.obligation)
        const amount = minorUnits(event.price, original.currency)
        // The collector's record counts for a refund as it does for the charge.
        if (original.kind === 'charge')
          check(by === sales.get(original.sale!)!.collector, 'Untrusted payment evidence')
        const total = returned(original.evidence) + amount
        check(total <= BigInt(original.amount), 'Exceeds the original movement')
        if (['collection', 'funding', 'invoice'].includes(original.kind))
          check(amount <= obligationView(original.obligation!).held, 'Funds no longer held')
        move({
          ...original,
          evidence: event.evidence,
          reverses: original.evidence,
          at,
          amount: event.price.amount,
          fee: '0',
        })
        break
      }
    }
    journal.commit(event)
  }

  const text = <K extends string>(view: Record<K, bigint>) =>
    Object.fromEntries(
      Object.entries<bigint>(view).map(([key, value]) => [key, value.toString()])
    ) as Record<K, string>
  const result: Settlement = {
    scope,
    events: journal.events(),
    agreements: [...agreements.values()].map((row) => row.terms),
    sales: [...sales.values()].map((sale) => ({
      sale,
      currency: sale.price.currency,
      ...text(saleView(sale.id)),
    })),
    obligations: [...obligations.values()].map(({ id, supplier, listed }) => ({
      id,
      supplier,
      currency: listed.currency,
      ...text(obligationView(id)),
    })),
    credits: [...credits.values()].map(({ id, agreement, price }) => ({
      id,
      agreement,
      currency: price.currency,
      ...text(creditView(id)),
    })),
    advances: [...agreements.values()].flatMap(({ terms }) =>
      terms.kind === 'advance'
        ? [{ agreement: terms.id, currency: terms.currency, ...text(advanceView(terms)) }]
        : []
    ),
    draws: [...draws.values()].map((draw) => {
      const { status, evidence } = attempts.get(draw.id)!
      return { ...draw, status, returned: (evidence ? returned(evidence) : 0n).toString() }
    }),
    movements: [...movements.values()],
  }
  return parse(result, () => {}, 'settlement')
}

/**
 * Project the seller's postings for `replayBooks`, which matches each cash leg with an
 * independent statement. Funded amounts are never the seller's cash. Accounts name the
 * instrument and leave its accounting classification to the business.
 */
export function settlementBookEvents(
  settlement: Settlement,
  /** Calendar month YYYY-MM of a host clock tick. */
  periodOf: (at: number) => string
): readonly BookEvent[] {
  const { scope } = settlement
  const posts: { at: number; event: BookEvent }[] = []
  const post = (
    cause: string,
    at: number,
    of: Currency,
    legs: readonly (readonly [string, bigint])[]
  ) => {
    const lines = legs
      .filter(([, amount]) => amount !== 0n)
      .map(
        ([account, amount]): BookLine => ({
          account,
          direction: amount > 0n ? 'debit' : 'credit',
          currency: of,
          amount: (amount > 0n ? amount : -amount).toString(),
        })
      )
    if (lines.length)
      posts.push({ at, event: { kind: 'post', scope, cause, period: periodOf(at), lines } })
  }
  const kinds = new Map(settlement.agreements.map((terms) => [terms.id, terms.kind]))

  for (const event of settlement.events) {
    if (event.kind !== 'obligation') continue
    const { id, listed, discount } = event.obligation
    const due = BigInt(listed.amount) - BigInt(discount?.amount ?? 0)
    post(BILL + id, event.at, listed.currency, [
      ['cost-of-revenue/suppliers', due],
      ['payable/suppliers', -due],
    ])
  }
  for (const row of settlement.movements) {
    const amount = BigInt(row.amount)
    const fee = BigInt(row.fee)
    const sponsor = `sponsor-funding/${kinds.get(row.agreement ?? '') ?? 'other'}`
    const legs: Record<MovementKind, readonly (readonly [string, bigint])[]> = {
      charge: [
        ['cash', amount - fee],
        ['cost-of-revenue/fees', fee],
        ['revenue', -amount],
      ],
      collection: [
        ['clearing/suppliers', amount],
        ['cash', -amount],
      ],
      invoice: [
        ['clearing/suppliers', amount],
        ['cash', -amount],
      ],
      funding: [
        ['clearing/suppliers', amount],
        [sponsor, -amount],
      ],
      // A supplier's refund lowers the cost. It does not reopen the bill.
      remittance: [
        [row.reverses ? 'cost-of-revenue/suppliers' : 'payable/suppliers', amount],
        ['clearing/suppliers', -amount],
      ],
      draw: [
        [sponsor, amount],
        ['cash', -amount],
      ],
    }
    const sign = row.reverses ? -1n : 1n
    post(
      row.evidence,
      row.at,
      row.currency,
      legs[row.kind].map(([account, value]) => [account, sign * value] as const)
    )
  }
  return Object.freeze(posts.sort((a, b) => a.at - b.at).map(({ event }) => event))
}
