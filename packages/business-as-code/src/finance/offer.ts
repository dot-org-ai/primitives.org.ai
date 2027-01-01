import { canonicalize, checkData, minutesOf, type Problem } from '@graphdl/core/definition'
import type { Money } from './types.js'
import { check } from './wire.js'

/** An amount in a definition: a whole number of the currency's minor units. */
type Amount = { readonly currency: string; readonly amount: number }

/** What is sold, at which price and up to which ceiling, as a startup definition writes it. */
export interface Offer {
  /** Rises by one with every change to what the offer promises. */
  readonly revision: number
  readonly terms: string
  /** Operations such as `Post.get`. */
  readonly covers: readonly string[]
  /** Uses in one purchase, for each period. */
  readonly includes: number
  readonly price: Amount
  readonly every: 'once' | 'month'
  /** Such as `365 days`. Only for `once`, and required there. */
  readonly expires?: string
  /** The most that one purchase can cost its buyer, for each period. The price, without `over`. */
  readonly ceiling: Amount
  /** This many minor units for each further bundle of `for` uses that is started, up to the ceiling. */
  readonly over?: { readonly amount: number; readonly for: number }
  /** The offer is not sold to anyone new. Its buyers keep it, renewals included. */
  readonly ended?: true
}

const REQUIRED = ['revision', 'terms', 'covers', 'includes', 'price', 'every', 'ceiling'] as const

/** Returns everything that is wrong with one offer. Any value is safe to pass. */
export function checkOffer(offer: unknown, path = 'offer'): Problem[] {
  return checkData(offer, path, (checker, data) => {
    const row = checker.fields(data, path, REQUIRED, ['expires', 'over', 'ended'])
    if (!row) return
    checker.whole(row.revision, `${path}.revision`)
    checker.text(row.terms, `${path}.terms`)
    checker.names(row.covers, `${path}.covers`)
    checker.whole(row.includes, `${path}.includes`)
    checker.oneOf(row.every, `${path}.every`, ['once', 'month'])
    checker.duration(row.expires, `${path}.expires`)
    if (row.ended !== undefined && row.ended !== true) {
      checker.add(
        'wrong-value',
        `${path}.ended`,
        'Write true, or leave it out while the offer is sold.'
      )
    }
    if (row.every === 'once' && row.expires === undefined) {
      checker.add('missing-field', `${path}.expires`, 'Say when it expires, such as "365 days".')
    }
    if (row.every === 'month' && row.expires !== undefined) {
      checker.add('wrong-value', `${path}.expires`, 'Remove `expires`. A month ends by itself.')
    }

    const amount = (value: unknown, where: string) => {
      const money =
        value === undefined ? undefined : checker.fields(value, where, ['currency', 'amount'])
      const { currency, amount } = money ?? {}
      const known = typeof currency === 'string' && /^[A-Z]{3}$/.test(currency)
      if (currency !== undefined && !known) {
        checker.add('wrong-value', `${where}.currency`, 'Write a currency code such as "USD".')
      }
      const whole = checker.whole(amount, `${where}.amount`)
      return { currency: known ? currency : undefined, amount: whole ? amount : undefined }
    }
    const price = amount(row.price, `${path}.price`)
    const ceiling = amount(row.ceiling, `${path}.ceiling`)
    if (price.currency && ceiling.currency && price.currency !== ceiling.currency) {
      const message = `Write the ceiling in ${price.currency}, the currency of the price.`
      checker.add('ceiling-currency', `${path}.ceiling.currency`, message)
    } else if (
      price.amount !== undefined &&
      ceiling.amount !== undefined &&
      ceiling.amount < price.amount
    ) {
      const message = `Write at least ${price.amount}. A ceiling cannot be below the price.`
      checker.add('ceiling-below-price', `${path}.ceiling.amount`, message)
    } else if (
      price.amount !== undefined &&
      ceiling.amount !== undefined &&
      ceiling.amount > price.amount &&
      row.over === undefined
    ) {
      const message = `Write ${price.amount}, the price, or add \`over\`. Nothing else costs more.`
      checker.add('ceiling-above-price', `${path}.ceiling.amount`, message)
    }

    if (row.over !== undefined) {
      const over = checker.fields(row.over, `${path}.over`, ['amount', 'for'])
      checker.whole(over?.for, `${path}.over.for`)
      const bundle = over?.amount
      if (
        checker.whole(bundle, `${path}.over.amount`) &&
        price.amount !== undefined &&
        ceiling.amount !== undefined &&
        ceiling.amount >= price.amount &&
        ceiling.amount < price.amount + bundle
      ) {
        const least = price.amount + bundle
        const message = `Write at least ${least}, the price and one bundle of \`over\`, or remove \`over\`.`
        checker.add('ceiling-below-over', `${path}.ceiling.amount`, message)
      }
    }
  })
}

/**
 * What an offer promises: everything but its revision, and whether it is still sold. The order of
 * `covers` says nothing.
 */
const promise = ({
  revision: _,
  ended: __,
  covers,
  expires,
  ...rest
}: Offer): Record<string, unknown> => ({
  ...rest,
  ...(expires && { expires: minutesOf(expires) }),
  covers: [...covers].sort(),
})

/**
 * Returns what is wrong with replacing one published offer by another. `changed` names covered
 * operations, or other parts, that now promise something else, although the offer may say the same.
 */
export function compareOffers(
  previous: Offer,
  next: Offer,
  path = 'offer',
  changed: readonly string[] = []
): Problem[] {
  const invalid = [...checkOffer(previous, `previous.${path}`), ...checkOffer(next, path)]
  if (invalid.length) return invalid

  const where = `${path}.revision`
  const expected = previous.revision + 1
  if (next.revision < previous.revision) {
    const message = `Write ${previous.revision} or, for a new promise, ${expected}. It never goes down.`
    return [{ code: 'revision-down', path: where, message }]
  }
  if (next.revision > expected) {
    return [{ code: 'revision-skipped', path: where, message: `Write ${expected}, the next one.` }]
  }
  if (next.revision === expected) return []

  const [before, after] = [promise(previous), promise(next)]
  const differs = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (key) => canonicalize(before[key]) !== canonicalize(after[key])
  )
  const reasons = [...differs, ...changed]
  if (!reasons.length) return []
  const message = `Write ${expected}. The promise changed: ${reasons.join(', ')}.`
  return [{ code: 'revision-needed', path: where, message }]
}

/** The same amount as exact `Money`. Throws for an amount that a number cannot hold exactly. */
export function offerMoney({ currency, amount }: Offer['price']): Money {
  check(Number.isSafeInteger(amount) && amount >= 0, 'Expected a whole number of minor units')
  return { currency, amount: BigInt(amount) }
}
