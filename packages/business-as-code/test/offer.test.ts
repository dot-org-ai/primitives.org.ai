import { describe, expect, it } from 'vitest'
import { checkOffer, compareOffers, offerMoney, type Offer } from '../src/finance/offer.js'

const offer: Offer = {
  revision: 1,
  terms: '1,000 calls, usable for one year.',
  covers: ['Post.get', 'Post.find'],
  includes: 1000,
  price: { currency: 'USD', amount: 500 },
  every: 'once',
  expires: '365 days',
  ceiling: { currency: 'USD', amount: 500 },
}
const { expires: _, ...rest } = offer
const monthly: Offer = {
  ...rest,
  every: 'month',
  over: { amount: 1, for: 2 },
  ceiling: { currency: 'USD', amount: 5000 },
}
const found = (value: unknown) => checkOffer(value).map(({ code, path }) => `${code} ${path}`)

describe('checkOffer', () => {
  it('accepts a bundle and a monthly plan with a price for further uses', () => {
    expect(found(offer)).toEqual([])
    expect(found(monthly)).toEqual([])
  })

  const { ceiling: __, ...unlimited } = offer
  it.each([
    ['no ceiling', unlimited, 'missing-field offer.ceiling'],
    [
      'a ceiling below the price',
      { ...offer, ceiling: { currency: 'USD', amount: 499 } },
      'ceiling-below-price offer.ceiling.amount',
    ],
    [
      'a ceiling in another currency',
      { ...offer, ceiling: { currency: 'EUR', amount: 500 } },
      'ceiling-currency offer.ceiling.currency',
    ],
    [
      'a ceiling above the price without a price for further uses',
      { ...offer, ceiling: { currency: 'USD', amount: 501 } },
      'ceiling-above-price offer.ceiling.amount',
    ],
    [
      'a price of nothing',
      { ...monthly, price: { currency: 'USD', amount: 0 } },
      'wrong-type offer.price.amount',
    ],
    [
      'a ceiling below one further bundle',
      { ...monthly, ceiling: { currency: 'USD', amount: 500 } },
      'ceiling-below-over offer.ceiling.amount',
    ],
    ['an offer that is not ended', { ...offer, ended: false }, 'wrong-value offer.ended'],
    ['once without expires', rest, 'missing-field offer.expires'],
    ['month with expires', { ...monthly, expires: '30 days' }, 'wrong-value offer.expires'],
    ['an unknown field', { ...offer, discount: 1 }, 'unknown-field offer.discount'],
    [
      'an unknown field of the price',
      { ...offer, price: { ...offer.price, per: 'call' } },
      'unknown-field offer.price.per',
    ],
    ['an operation twice', { ...offer, covers: ['A.b', 'A.b'] }, 'repeated offer.covers[1]'],
    ['no operation', { ...offer, covers: [] }, 'empty offer.covers'],
    [
      'part of a cent',
      { ...offer, price: { currency: 'USD', amount: 0.5 } },
      'wrong-type offer.price.amount',
    ],
    ['revision 0', { ...offer, revision: 0 }, 'wrong-type offer.revision'],
    ['a vague duration', { ...offer, expires: '1 year' }, 'wrong-value offer.expires'],
  ])('refuses %s', (_name, value, problem) => expect(found(value)).toEqual([problem]))

  it('reports every problem', () => {
    expect(found({ ...offer, terms: '', includes: NaN, every: 'week' })).toEqual([
      'not-data offer.includes',
      'wrong-type offer.terms',
      'wrong-value offer.every',
    ])
  })
})

describe('compareOffers', () => {
  const codes = (next: Offer, changed?: string[], previous = offer) =>
    compareOffers(previous, next, 'offer', changed).map(({ code }) => code)
  const dearer = { ...offer, terms: '1,000 calls.' }

  it('needs the next revision for a new promise', () => {
    expect(codes(offer)).toEqual([])
    expect(codes(dearer)).toEqual(['revision-needed'])
    expect(codes({ ...dearer, revision: 2 })).toEqual([])
    expect(codes(offer, ['Post.get'])).toEqual(['revision-needed'])
    expect(codes(monthly)).toEqual(['revision-needed'])
  })

  it('refuses a revision that goes down or skips one', () => {
    expect(codes({ ...dearer, revision: 3 })).toEqual(['revision-skipped'])
    expect(codes(dearer, [], { ...offer, revision: 2 })).toEqual(['revision-down'])
  })

  it('lets a sale end and start again without a new revision', () => {
    const ended: Offer = { ...offer, ended: true }
    expect(found(ended)).toEqual([])
    expect(codes(ended)).toEqual([])
    expect(codes(offer, [], ended)).toEqual([])
    expect(codes(ended, ['Post.get'])).toEqual(['revision-needed'])
    expect(codes({ ...dearer, ended: true }, [], ended)).toEqual(['revision-needed'])
  })

  it('compares durations by their length', () => {
    expect(codes({ ...offer, expires: '8760 hours' })).toEqual([])
    expect(codes({ ...offer, expires: '8761 hours' })).toEqual(['revision-needed'])
  })

  it('does not count the order of the operations', () => {
    expect(codes({ ...offer, covers: ['Post.find', 'Post.get'] })).toEqual([])
  })

  it('names both offers if they are invalid', () => {
    const problems = compareOffers({ ...offer, revision: 0 }, { ...offer, revision: -1 })
    expect(problems.map(({ path }) => path)).toEqual(['previous.offer.revision', 'offer.revision'])
  })
})

it('converts an amount exactly, or not at all', () => {
  const most = Number.MAX_SAFE_INTEGER
  expect(offerMoney({ currency: 'USD', amount: most })).toEqual({
    currency: 'USD',
    amount: 9007199254740991n,
  })
  for (const amount of [most + 1, 0.5, NaN, -1]) {
    expect(() => offerMoney({ currency: 'USD', amount })).toThrow('whole number')
  }
})
