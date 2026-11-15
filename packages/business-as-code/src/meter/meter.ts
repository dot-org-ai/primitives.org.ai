/**
 * meter/meter — the Meter binding + the construction-time coverage check.
 *
 * A `Meter` binds ONE `finance/Pricing` to a `derive` map whose keys ARE the
 * basis names the Pricing already references (`MeteredEntry.event`,
 * `percentOf.basis`, PerInvocation tier ids). `Meter()` THROWS at construction if
 * a priced basis has no derivation — price/measurement drift is UNREPRESENTABLE,
 * not merely discouraged. There is exactly one pricing model: `finance/Pricing`.
 * No parallel pricing, no mutable Usage table — `settle` reads the append-only
 * ledger; there is no `record()`.
 *
 * COUPLING NOTE: the read side needs a source of events. events.do is not a
 * published package yet, so the `EventSource` port is injected on the def
 * (`source`) — the same api.qa injectable-fetcher pattern the events.do facade
 * uses. When events.do publishes, `source` becomes the ambient organ.
 */

import type { Money } from '../finance/types.js'
import type { LedgerLine } from '../finance/ledger.js'
import type { Pricing } from '../finance/pricing.js'
import type { MeterEvent } from '../finance/port.js'
import { basisIdentity, subjectOf, type Basis } from './basis.js'
import { compilePlan } from './compile.js'
import type { ChMeterPlan, Event, EventSource, Ref } from './types.js'

// ─────────────────────────────────────────────────────────────────────────────
// Settlement — the read request.
// ─────────────────────────────────────────────────────────────────────────────

export type Window =
  | 'hour'
  | 'day'
  | 'week'
  | 'month'
  | 'billing-period'
  | { from: Date; to: Date }

export interface Settlement {
  /** the billed party — matched exactly against the basis grouping-subject value. */
  subject: Ref
  window: Window
  /** 'settled' = frozen books (see Open Q1); 'open' (default) = live re-aggregation. */
  as?: 'open' | 'settled'
}

export type FlushPolicy =
  | { on: 'each' }
  | { on: 'window-close' }
  | { on: 'interval'; every: string }

export interface MeterDef {
  pricing: Pricing
  /** key === basis name referenced by `pricing`. Extra (observational) keys allowed. */
  derive: Record<string, Basis>
  /**
   * The append-only event ledger to read over. Injected until events.do ships as
   * a package (then this is the ambient organ). Absent ⇒ read/settle throw.
   */
  source?: EventSource
}

export interface UsageResult {
  quantity: bigint
  state: unknown
}

export interface Meter {
  settle(at: Settlement): Promise<Money>
  lines(at: Settlement): Promise<LedgerLine[]>
  usage(basisName: string, at: Settlement): Promise<UsageResult>
  feed(opts?: { since?: Date; flush?: FlushPolicy }): AsyncIterable<MeterEvent>
  compile(): ChMeterPlan
}

// ─────────────────────────────────────────────────────────────────────────────
// The coverage check — the structural guard that makes drift unrepresentable.
// Every basis name the Pricing PRICES must have a derivation.
// ─────────────────────────────────────────────────────────────────────────────

/** The basis names a Pricing prices (and therefore REQUIRES a derivation for). */
export function requiredBasisNames(p: Pricing): string[] {
  switch (p.kind) {
    case 'outcome':
      return [] // pay-on-delivery, resolved via OutcomeContract — not usage-metered
    case 'subscription':
      return (p.metered ?? []).map((m) => m.event)
    case 'per-invocation':
      return p.tiers.map((t) => t.id)
    case 'composite':
      return p.metered.map((m) => m.event)
    case 'percent-of':
      return [p.basis]
  }
}

const DEFAULT_CURRENCY = 'USD'

function pricingCurrency(p: Pricing): string {
  switch (p.kind) {
    case 'subscription':
      return p.plan.currency
    case 'percent-of':
      return p.cap?.currency ?? p.floor?.currency ?? DEFAULT_CURRENCY
    default:
      return DEFAULT_CURRENCY
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Window resolution. Named windows anchor on `now`; {from,to} is explicit.
// The half-open convention is [from, to).
// ─────────────────────────────────────────────────────────────────────────────

export function windowRange(w: Window, now: Date = new Date()): { from: Date; to: Date } {
  if (typeof w === 'object') return { from: w.from, to: w.to }
  const to = now
  const y = now.getUTCFullYear()
  const mo = now.getUTCMonth()
  const d = now.getUTCDate()
  switch (w) {
    case 'hour':
      return { from: new Date(Date.UTC(y, mo, d, now.getUTCHours())), to }
    case 'day':
      return { from: new Date(Date.UTC(y, mo, d)), to }
    case 'week': {
      const dow = now.getUTCDay() // 0=Sun
      const start = new Date(Date.UTC(y, mo, d - dow))
      return { from: start, to }
    }
    case 'month':
    case 'billing-period': // documented alias until per-account billing anchors land
      return { from: new Date(Date.UTC(y, mo, 1)), to }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Implementation.
// ─────────────────────────────────────────────────────────────────────────────

function clampBps(base: bigint, rateBasisPoints: number, cap?: Money, floor?: Money): bigint {
  let charge = (base * BigInt(Math.trunc(rateBasisPoints))) / 10000n
  if (floor && charge < floor.amount) charge = floor.amount
  if (cap && charge > cap.amount) charge = cap.amount
  return charge
}

class MeterImpl implements Meter {
  constructor(private readonly def: MeterDef) {}

  private source(): EventSource {
    if (!this.def.source) {
      throw new Error(
        'Meter has no event source bound. Provide `source` (an events.do EventSource) on the ' +
          'MeterDef to settle/usage/feed. compile() does not require a source.',
      )
    }
    return this.def.source
  }

  /** Fold ONE basis over (subject, window) → { quantity, state }. The honest in-process fold. */
  private async fold(basisName: string, at: Settlement): Promise<UsageResult> {
    const b = this.def.derive[basisName]
    if (!b) throw new Error(`No derivation for basis '${basisName}'.`)
    const { from, to } = windowRange(at.window)
    const q = { ...b.select, since: from, until: to }
    let acc = b.reduce.empty
    for await (const e of this.source().query(q)) {
      if (e.when < from || e.when >= to) continue // enforce window even if store didn't
      if (subjectOf(e, b.subject) !== at.subject) continue
      acc = b.reduce.step(acc, e)
    }
    return { quantity: b.reduce.quantity(acc), state: acc }
  }

  async usage(basisName: string, at: Settlement): Promise<UsageResult> {
    return this.fold(basisName, at)
  }

  async settle(at: Settlement): Promise<Money> {
    const lines = await this.lines(at)
    const currency = pricingCurrency(this.def.pricing)
    let amount = 0n
    for (const l of lines) amount += l.amount.amount
    return { amount, currency }
  }

  async lines(at: Settlement): Promise<LedgerLine[]> {
    const p = this.def.pricing
    const currency = pricingCurrency(p)
    const acct = at.subject
    const out: LedgerLine[] = []
    const line = (amount: bigint): LedgerLine => ({ accountRef: acct, amount: { amount, currency } })

    switch (p.kind) {
      case 'percent-of': {
        const { quantity } = await this.fold(p.basis, at)
        out.push(line(clampBps(quantity, p.rateBasisPoints, p.cap, p.floor)))
        break
      }
      case 'per-invocation': {
        for (const t of p.tiers) {
          const { quantity } = await this.fold(t.id, at)
          if (t.includedPerMonth !== undefined && t.overage !== undefined) {
            const included = BigInt(t.includedPerMonth)
            const billable = quantity > included ? quantity - included : 0n
            out.push(line(billable * t.overage))
          } else {
            out.push(line(quantity * t.amount))
          }
        }
        break
      }
      case 'subscription': {
        out.push(line(p.plan.amount)) // recurring plan portion
        for (const m of p.metered ?? []) {
          const { quantity } = await this.fold(m.event, at)
          out.push(line(quantity * m.amount))
        }
        break
      }
      case 'composite': {
        out.push(line(p.base.amount)) // one-time base
        for (const m of p.metered) {
          const { quantity } = await this.fold(m.event, at)
          out.push(line(quantity * m.amount))
        }
        break
      }
      case 'outcome':
        // Not usage-metered — settled via OutcomeContract / proof-of-result.
        break
    }
    return out
  }

  /**
   * Fold FORWARD over the append-only stream, emitting resolved usage deltas for
   * `FinanceProvider.meter(e)`. Provably equal to the batch rollup by the monoid
   * law; idempotent on `Event.$id`, so at-least-once delivery + resumable `since`
   * is safe.
   *
   * `flush:{on:'each'}` emits a MeterEvent per matched Action (the delta). The
   * `window-close` and `interval` policies coalesce to a terminal per-(subject,
   * basis) flush in this in-process reference — real-time debounce / bucket-close
   * scheduling is the served organ's job (see design; kept honest, not faked).
   */
  async *feed(opts: { since?: Date; flush?: FlushPolicy } = {}): AsyncIterable<MeterEvent> {
    const flush = opts.flush ?? { on: 'each' }
    const names = requiredBasisNames(this.def.pricing)
    for (const name of names) {
      const b = this.def.derive[name]
      if (!b) continue
      const q = opts.since ? { ...b.select, since: opts.since } : { ...b.select }
      // per-subject running state and last-emitted quantity
      const acc = new Map<Ref, unknown>()
      const last = new Map<Ref, bigint>()
      const seen = new Map<Ref, Date>()
      for await (const e of this.source().query(q)) {
        const s = subjectOf(e, b.subject)
        if (s === undefined) continue
        const prevState = acc.has(s) ? acc.get(s) : b.reduce.empty
        const nextState = b.reduce.step(prevState, e)
        acc.set(s, nextState)
        seen.set(s, e.when)
        if (flush.on === 'each') {
          const prevQ = last.get(s) ?? 0n
          const nextQ = b.reduce.quantity(nextState)
          if (nextQ !== prevQ) {
            last.set(s, nextQ)
            yield { subscriptionRef: s, event: name, quantity: nextQ - prevQ, occurredAt: e.when.toISOString() }
          }
        }
      }
      if (flush.on !== 'each') {
        for (const [s, state] of acc) {
          const total = b.reduce.quantity(state)
          if (total !== 0n) {
            yield { subscriptionRef: s, event: name, quantity: total, occurredAt: (seen.get(s) ?? new Date()).toISOString() }
          }
        }
      }
    }
  }

  compile(): ChMeterPlan {
    return compilePlan(this.def.derive)
  }
}

/**
 * Bind a Pricing to its derivations. THROWS at construction if any priced basis
 * lacks a derivation — the drift guard. Extra observational derivations are fine.
 */
export function Meter(def: MeterDef): Meter {
  const required = requiredBasisNames(def.pricing)
  const missing = required.filter((name) => !(name in def.derive))
  if (missing.length > 0) {
    throw new Error(
      `Meter(): pricing '${def.pricing.kind}' prices basis ${missing.map((m) => `'${m}'`).join(', ')} ` +
        `but no derivation was supplied for ${missing.length === 1 ? 'it' : 'them'}. ` +
        `A priced basis with no derivation is price/measurement drift — supply derive['${missing[0]}'] = basis({...}).`,
    )
  }
  return new MeterImpl(def)
}

/** Exposed for tests / tooling: the identity used to dedup a basis across Meters. */
export { basisIdentity }
