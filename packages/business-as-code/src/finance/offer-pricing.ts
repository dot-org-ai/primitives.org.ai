import type { BookScope } from './books.js'
import { rule$, selectCatalog, snapshot$ } from './offer-catalog.js'
import type {
  CatalogChange,
  CatalogEntries,
  CatalogEntry,
  CatalogRule,
  CatalogSnapshot,
} from './offer-catalog.js'
import { basis$, decidePrice, meetsFloor, policy$ } from './price-decision.js'
import type { CostBasis, PriceDecision, PricePolicy } from './price-decision.js'
import type { PurchaseQuote } from './purchase.js'
import { charge$, check, fields, list, name, nullable, oneOf, positive, ref, same } from './wire.js'
import type { Price } from './wire.js'

/** What a quote discloses about its price. References only, never a cost or a margin. */
export interface QuotePricing {
  readonly decision: string
  readonly capability: string
  /** Rule revision, including the brand's exceptions. */
  readonly rule: string
  /** The snapshot that established eligibility. */
  readonly snapshot: string
  readonly eligibility: string
  readonly policy: string
  readonly basis: string
  readonly unit: string
  readonly increment: string
  readonly rounding: 'up'
  readonly onReprice: 'honor' | 'refuse'
}

/** What a buyer actually saw, recorded separately from the quote and the decision. */
export interface Exposure {
  readonly id: string
  readonly quote: string
  readonly price: Price
  readonly unit: string
}

export interface RecordedDecision extends PriceDecision {
  readonly offer: string
  /** The definition revision that was priced. */
  readonly definition: string
  readonly pricing: QuotePricing
}

export type PricingEvent =
  | { readonly kind: 'select'; readonly rule: CatalogRule; readonly snapshot: CatalogSnapshot }
  /** Propose a price. Its cost basis governs every open sale of the offer from now on. */
  | {
      readonly kind: 'price'
      readonly decision: string
      readonly offer: string
      readonly capability: string
      readonly policy: PricePolicy
      readonly basis: CostBasis | null
      /** An explicit trial price. Null derives the price or uses the local exception. */
      readonly candidate: string | null
    }
  /** Put a proposal on sale. Releasing an earlier decision again restores it. */
  | {
      readonly kind: 'release'
      readonly offer: string
      readonly decision: string
      readonly replaces: string | null
    }
  | {
      readonly kind: 'trial'
      readonly trial: string
      readonly offer: string
      readonly arms: readonly string[]
    }
  | {
      readonly kind: 'assign'
      readonly trial: string
      readonly business: string
      readonly decision: string
    }
  | { readonly kind: 'stop'; readonly trial: string }
  | { readonly kind: 'expose'; readonly exposure: Exposure }

export const pricing$ = fields({
  decision: ref,
  capability: ref,
  rule: ref,
  snapshot: ref,
  eligibility: ref,
  policy: ref,
  basis: ref,
  unit: ref,
  increment: positive,
  rounding: oneOf('up'),
  onReprice: oneOf('honor', 'refuse'),
})
const exposure$ = fields({ id: ref, quote: ref, price: charge$, unit: ref })
export const pricingShapes = {
  select: { rule: rule$, snapshot: snapshot$ },
  price: {
    decision: ref,
    offer: name,
    capability: name,
    policy: policy$,
    basis: nullable(basis$),
    candidate: nullable(positive),
  },
  release: { offer: ref, decision: ref, replaces: nullable(ref) },
  trial: { trial: ref, offer: ref, arms: list(ref) },
  assign: { trial: ref, business: ref, decision: ref },
  stop: { trial: ref },
  expose: { exposure: exposure$ },
}

interface Trial {
  readonly offer: string
  readonly arms: readonly string[]
  readonly assigned: Map<string, string>
  active: boolean
}

/** Placeholder for a held decision, which can never reach a quote. */
const NONE = 'none'

/** The seller's private pricing state inside one purchase journal. */
export function pricingBook(scope: BookScope) {
  let entries: CatalogEntries = {}
  let changes: readonly CatalogChange[] = []
  const rules = new Map<string, CatalogRule>()
  const snapshots = new Map<string, CatalogSnapshot>()
  const policies = new Map<string, PricePolicy>()
  const bases = new Map<string, CostBasis>()
  const decisions = new Map<string, RecordedDecision>()
  const latest = new Map<string, RecordedDecision>()
  const released = new Map<string, string>()
  const trials = new Map<string, Trial>()
  const exposures = new Map<string, Exposure & { readonly at: number }>()
  const shown = new Map<string, Exposure>()

  /** One reference always means the same content. */
  function pin<T extends { readonly id: string }>(known: Map<string, T>, value: T, kind: string) {
    const prior = known.get(value.id)
    check(!prior || same(prior, value), `Changed ${kind} revision`)
    known.set(value.id, value)
  }
  function quotable(id: string, offer: string): RecordedDecision {
    const decision = decisions.get(id)
    check(decision && decision.offer === offer, 'Unknown pricing decision')
    check(decision.status === 'quotable', 'Pricing decision is held')
    return decision
  }
  function trialFor(id: string): Trial {
    const trial = trials.get(id)
    check(trial, 'Unknown trial')
    check(trial.active, 'Trial stopped')
    return trial
  }
  /** Current eligibility, regardless of when the price was decided. */
  function eligible(decision: RecordedDecision): CatalogEntry {
    const { capability } = decision.pricing
    const entry = Object.hasOwn(entries, capability) ? entries[capability]! : undefined
    // A new revision needs its own eligibility evidence and price.
    check(entry?.definition === decision.definition, 'Offer withdrawn')
    return entry
  }
  /** Why current costs stop a sale. For the seller only, since it reveals the margin. */
  function costProblem(decision: RecordedDecision, at: number): string | null {
    const { policy, basis } = latest.get(decision.offer)!
    if (!basis || at < basis.from || at >= basis.until) return 'No current cost basis'
    if (basis.currency !== decision.policy.currency) return 'Currency mismatch'
    if (basis.unit !== decision.policy.unit) return 'Unit mismatch'
    // A proposal can raise the floor under a price on sale. Lowering it takes a release.
    for (const floor of [decision.policy, policy])
      if (!meetsFloor(decision.amount!, floor, basis)) return 'Price below the margin floor'
    return null
  }
  /** Whether the seller may offer this price now. */
  function checkSellable(decision: RecordedDecision, at: number) {
    const { price } = eligible(decision)
    check(price === null || price === decision.amount, 'Price differs from the local price')
    const problem = costProblem(decision, at)
    check(problem === null, problem ?? '')
  }
  /** The single decision a buyer may be quoted now. */
  function effective(offer: string, business: string): string | undefined {
    for (const trial of trials.values()) {
      const assigned = trial.active && trial.offer === offer && trial.assigned.get(business)
      if (assigned) return assigned
    }
    return released.get(offer)
  }

  return {
    apply(event: PricingEvent & { readonly at: number; readonly by: string }, operator: string) {
      const { at, by } = event
      if (event.kind === 'release' || event.kind === 'trial' || event.kind === 'stop')
        check(by === scope.company, 'Only the seller can change what is on sale')
      else check(by === operator, 'Only the current operator can maintain offers')
      switch (event.kind) {
        case 'select': {
          pin(rules, event.rule, 'rule')
          pin(snapshots, event.snapshot, 'snapshot')
          const selection = selectCatalog(entries, event.rule, event.snapshot)
          entries = selection.entries
          changes = selection.changes
          return
        }
        case 'price': {
          const { decision: id, offer, capability, policy, basis, candidate } = event
          check(!decisions.has(id), 'Pricing decision already recorded')
          check(Object.hasOwn(entries, capability), 'Capability not in catalog')
          const prior = latest.get(offer)
          check(!prior || prior.pricing.capability === capability, 'Offer capability changed')
          const entry = entries[capability]!
          check(candidate === null || entry.price === null, 'An explicit price stays out of trials')
          pin(policies, policy, 'policy')
          if (basis) pin(bases, basis, 'cost basis')
          const amount = candidate ?? entry.price
          const source = candidate === null ? ('exception' as const) : ('candidate' as const)
          const decision = decidePrice(
            { policy, basis, fixed: amount === null ? null : { source, amount } },
            at
          )
          const recorded: RecordedDecision = {
            ...decision,
            offer,
            definition: entry.definition,
            pricing: {
              decision: id,
              capability,
              rule: entry.rule,
              snapshot: entry.snapshot,
              eligibility: entry.qualified,
              policy: policy.id,
              basis: basis?.id ?? NONE,
              unit: policy.unit,
              increment: policy.increment,
              rounding: policy.rounding,
              onReprice: policy.quote.onReprice,
            },
          }
          decisions.set(id, recorded)
          latest.set(offer, recorded)
          return
        }
        case 'release': {
          const { offer, decision, replaces } = event
          check((released.get(offer) ?? null) === replaces, 'Stale release')
          checkSellable(quotable(decision, offer), at)
          released.set(offer, decision)
          return
        }
        case 'trial': {
          const { trial, offer, arms } = event
          check(!trials.has(trial), 'Trial already recorded')
          check(arms.length > 1 && new Set(arms).size === arms.length, 'Invalid trial arms')
          for (const other of trials.values())
            check(!other.active || other.offer !== offer, 'Offer already in a trial')
          for (const arm of arms) checkSellable(quotable(arm, offer), at)
          trials.set(trial, { offer, arms, assigned: new Map(), active: true })
          return
        }
        case 'assign': {
          const trial = trialFor(event.trial)
          check(!trial.assigned.has(event.business), 'Buyer already assigned')
          check(trial.arms.includes(event.decision), 'Price outside the trial')
          trial.assigned.set(event.business, event.decision)
          return
        }
        case 'stop':
          trialFor(event.trial).active = false
          return
        case 'expose':
          pin(shown, event.exposure, 'exposure')
          exposures.set(event.exposure.quote, { ...event.exposure, at })
          return
      }
    },

    checkQuote(quote: PurchaseQuote, at: number) {
      const { pricing, offer } = quote
      if (!pricing) {
        check(!latest.has(offer), 'Quote omits its pricing decision')
        return
      }
      const decision = quotable(pricing.decision, offer)
      check(same(pricing, decision.pricing), 'Quote differs from its pricing decision')
      const { currency } = decision.policy
      check(same(quote.price, { currency, amount: decision.amount }), 'Quote changes the price')
      check(quote.until <= at + decision.policy.quote.ttl, 'Quote outlives its policy')
      check(quote.definition === decision.definition, 'Quote changes the definition')
      checkSellable(decision, at)
      check(effective(offer, quote.business) === pricing.decision, 'Price no longer offered')
    },

    /** Recheck at acceptance, then return what the buyer saw. */
    checkAcceptance(quote: PurchaseQuote, at: number): PurchaseExposure | null {
      const seen = exposures.get(quote.id) ?? null
      const { pricing, offer } = quote
      if (seen) check(same(seen.price, quote.price), 'Shown terms differ from the quote')
      if (!pricing) return seen
      const decision = quotable(pricing.decision, offer)
      eligible(decision)
      // The buyer reads this refusal, so it must not mention costs or margins.
      check(costProblem(decision, at) === null, 'Price no longer offered')
      if (pricing.onReprice === 'refuse')
        check(effective(offer, quote.business) === pricing.decision, 'Price no longer offered')
      check(seen, 'Quote was never shown')
      check(seen.unit === pricing.unit, 'Shown terms differ from the quote')
      return seen
    },

    view: () => ({
      catalog: entries,
      changes,
      decisions: [...decisions.values()],
      released: Object.fromEntries(released),
    }),
  }
}

export interface PurchaseExposure extends Exposure {
  readonly at: number
}
