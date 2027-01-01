import type { Currency } from './types.js'
import {
  check,
  currency,
  fields,
  nullable,
  oneOf,
  parse,
  positive,
  ref,
  tick,
  units,
} from './wire.js'
import type { Check } from './wire.js'

/** One revision of a pricing policy. Changing it needs a new ID. */
export interface PricePolicy {
  readonly id: string
  readonly currency: Currency
  /** What the buyer pays for, e.g. one successful lookup. */
  readonly unit: string
  /** Gross margin used to derive a price. 8000 is 80%. */
  readonly targetBasisPoints: number
  /** No price may go below this margin, however it was chosen. */
  readonly floorBasisPoints: number
  readonly minimum: string
  readonly maximum: string | null
  readonly increment: string
  readonly rounding: 'up'
  readonly quote: {
    /** Longest validity of a quote, in host clock ticks. */
    readonly ttl: number
    /** Whether an unaccepted quote survives the release of another price. */
    readonly onReprice: 'honor' | 'refuse'
  }
}

/**
 * Total direct cost across a number of delivered units, including failed attempts.
 * Keeping the total avoids fractions of a minor unit. A confirmed zero is explicit.
 */
export interface CostBasis {
  readonly id: string
  readonly currency: Currency
  readonly unit: string
  readonly total: string
  readonly units: string
  readonly from: number
  readonly until: number
}

export interface PriceInputs {
  readonly policy: PricePolicy
  readonly basis: CostBasis | null
  /** A price chosen by the brand or proposed for a trial instead of derived. */
  readonly fixed: { readonly source: 'exception' | 'candidate'; readonly amount: string } | null
}

/** Private to the seller. It discloses the cost and margin behind a price. */
export interface PriceDecision {
  readonly status: 'quotable' | 'held'
  readonly reason:
    | 'missing-basis'
    | 'stale-basis'
    | 'margin-floor'
    | 'maximum'
    | 'minimum'
    | 'increment'
    | null
  readonly source: 'derived' | 'exception' | 'candidate'
  /** The evaluated price, even when held. Null when no price could be evaluated. */
  readonly amount: string | null
  /** Expected gross margin, rounded toward zero for display. Checks use exact values. */
  readonly marginBasisPoints: number | null
  readonly policy: PricePolicy
  readonly basis: CostBasis | null
}

const share$: Check = (value, path) =>
  check(
    Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) < 10000,
    `Invalid basis points at ${path}`
  )
export const policy$ = fields({
  id: ref,
  currency,
  unit: ref,
  targetBasisPoints: share$,
  floorBasisPoints: share$,
  minimum: positive,
  maximum: nullable(positive),
  increment: positive,
  rounding: oneOf('up'),
  quote: fields({ ttl: tick, onReprice: oneOf('honor', 'refuse') }),
})
export const basis$ = fields({
  id: ref,
  currency,
  unit: ref,
  total: units,
  units: positive,
  from: tick,
  until: tick,
})
const inputs$ = fields({
  policy: policy$,
  basis: nullable(basis$),
  fixed: nullable(fields({ source: oneOf('exception', 'candidate'), amount: positive })),
})

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b

/** Exact comparison of (price - cost) / price with the floor, without division. */
export function meetsFloor(amount: string, policy: PricePolicy, basis: CostBasis): boolean {
  const revenue = BigInt(amount) * BigInt(basis.units)
  return (revenue - BigInt(basis.total)) * 10000n >= revenue * BigInt(policy.floorBasisPoints)
}

/** Evaluate one price. An unusable cost basis holds it and never counts as zero cost. */
export function decidePrice(inputs: PriceInputs, at: number): PriceDecision {
  const { policy, basis, fixed } = parse(inputs, inputs$, 'pricing')
  tick(at, 'at')
  check(policy.floorBasisPoints <= policy.targetBasisPoints, 'Floor above target margin')
  const source = fixed?.source ?? 'derived'
  const decide = (reason: PriceDecision['reason'], amount: bigint | null): PriceDecision => {
    let marginBasisPoints: number | null = null
    if (amount !== null && basis) {
      const revenue = amount * BigInt(basis.units)
      marginBasisPoints = Number(((revenue - BigInt(basis.total)) * 10000n) / revenue)
    }
    return Object.freeze({
      status: reason ? 'held' : 'quotable',
      reason,
      source,
      amount: amount?.toString() ?? null,
      marginBasisPoints,
      policy,
      basis,
    })
  }

  if (!basis) return decide('missing-basis', null)
  check(basis.currency === policy.currency, 'Currency mismatch')
  check(basis.unit === policy.unit, 'Unit mismatch')
  if (at < basis.from || at >= basis.until) return decide('stale-basis', null)

  const increment = BigInt(policy.increment)
  const minimum = BigInt(policy.minimum)
  let amount: bigint
  if (fixed) {
    amount = BigInt(fixed.amount)
    if (amount % increment !== 0n) return decide('increment', amount)
    if (amount < minimum) return decide('minimum', amount)
  } else {
    // cost / (1 - target), rounded once and only after combining every term.
    const share = BigInt(basis.units) * BigInt(10000 - policy.targetBasisPoints)
    const steps = ceilDiv(BigInt(basis.total) * 10000n, share * increment)
    const least = ceilDiv(minimum, increment)
    amount = (steps > least ? steps : least) * increment
  }
  if (policy.maximum !== null && amount > BigInt(policy.maximum)) return decide('maximum', amount)
  if (!meetsFloor(amount.toString(), policy, basis)) return decide('margin-floor', amount)
  return decide(null, amount)
}
