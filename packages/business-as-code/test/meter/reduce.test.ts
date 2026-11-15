/**
 * The fold algebra — monoid laws (associativity, identity, commutativity) for
 * every Reduce combinator, plus batch-fold ≡ incremental-merge equivalence and
 * structural $id-idempotency. These are the properties that make
 * compile-to-AggregatingMergeTree the SAME computation as the in-process fold.
 */

import { describe, it, expect } from 'vitest'
import { Reduce, field, type Reducer } from '../../src/meter/reduce.js'
import type { Event } from '../../src/meter/types.js'
import { mk, canon } from './_fixtures.js'

// A shared event set whose payload carries every field the combinators read.
function events(): Event[] {
  return [
    mk({ verb: 'x', who: 'a', data: { outputTokens: 10, amount: 100, concurrency: 3, endpoint: '/a' } }),
    mk({ verb: 'x', who: 'b', data: { outputTokens: 25, amount: 250, concurrency: 7, endpoint: '/b' } }),
    mk({ verb: 'x', who: 'a', data: { outputTokens: 5, amount: 50, concurrency: 1, endpoint: '/a' } }),
    mk({ verb: 'x', who: 'c', data: { outputTokens: 40, amount: 400, concurrency: 5, endpoint: '/c' } }),
    mk({ verb: 'x', who: 'b', data: { outputTokens: 15, amount: 150, concurrency: 9, endpoint: '/b' } }),
  ]
}

const oTok = field<{ outputTokens: bigint }>('outputTokens')
const amt = field<{ amount: bigint }>('amount')
const conc = field<{ concurrency: bigint }>('concurrency')
const endp = field<{ endpoint: string }>('endpoint')

const combinators: Record<string, Reducer<unknown>> = {
  count: Reduce.count(),
  sum: Reduce.sum(oTok),
  uniq: Reduce.uniq(endp),
  max: Reduce.max(conc),
  min: Reduce.min(conc),
  money: Reduce.money(amt),
  struct: Reduce.struct({
    calls: Reduce.count(),
    peak: Reduce.max(conc),
    endpoints: Reduce.uniq(endp),
    collected: Reduce.money(amt),
  }),
}

function foldAll(r: Reducer<unknown>, es: Event[]): unknown {
  return es.reduce((acc, e) => r.step(acc, e), r.empty)
}

describe.each(Object.entries(combinators))('Reduce.%s is a commutative monoid', (_name, r) => {
  const es = events()
  const singletons = es.map((e) => r.step(r.empty, e))

  it('identity: merge(empty, x) === x === merge(x, empty)', () => {
    for (const x of singletons) {
      expect(canon(r.merge(r.empty, x))).toBe(canon(x))
      expect(canon(r.merge(x, r.empty))).toBe(canon(x))
    }
  })

  it('associativity: merge(merge(a,b),c) === merge(a,merge(b,c))', () => {
    const [a, b, c] = [singletons[0]!, singletons[1]!, singletons[2]!]
    expect(canon(r.merge(r.merge(a, b), c))).toBe(canon(r.merge(a, r.merge(b, c))))
  })

  it('commutativity: merge(a,b) === merge(b,a)', () => {
    const [a, b] = [singletons[0]!, singletons[3]!]
    expect(canon(r.merge(a, b))).toBe(canon(r.merge(b, a)))
  })

  it('batch-fold ≡ incremental-merge (the AMT equivalence)', () => {
    const batch = foldAll(r, es)
    const merged = singletons.reduce((acc, s) => r.merge(acc, s), r.empty)
    expect(canon(merged)).toBe(canon(batch))
  })

  it('idempotent on Event.$id: folding the same event twice is a no-op', () => {
    const once = r.step(r.empty, es[0]!)
    const twice = r.step(once, es[0]!)
    expect(canon(twice)).toBe(canon(once))
    // and a re-merge of the same state changes nothing
    expect(canon(r.merge(once, once))).toBe(canon(once))
  })
})

describe('quantity() projections', () => {
  const es = events()
  it('count → distinct $ids (all 5 unique here)', () => {
    expect(Reduce.count().quantity(foldAll(Reduce.count(), es) as never)).toBe(5n)
  })
  it('sum → summed field over $id-deduped rows', () => {
    expect(Reduce.sum(oTok).quantity(foldAll(Reduce.sum(oTok), es) as never)).toBe(95n)
  })
  it('uniq → distinct field values (/a,/b,/c = 3)', () => {
    expect(Reduce.uniq(endp).quantity(foldAll(Reduce.uniq(endp), es) as never)).toBe(3n)
  })
  it('max / min → extrema', () => {
    expect(Reduce.max(conc).quantity(foldAll(Reduce.max(conc), es) as never)).toBe(9n)
    expect(Reduce.min(conc).quantity(foldAll(Reduce.min(conc), es) as never)).toBe(1n)
  })
  it('money → summed Money amount, unit money', () => {
    const m = Reduce.money(amt)
    expect(m.unit).toBe('money')
    expect(m.quantity(foldAll(m, es) as never)).toBe(950n)
  })
  it('empty min/max project to 0n (null identity)', () => {
    expect(Reduce.max(conc).quantity(Reduce.max(conc).empty)).toBe(0n)
  })
})

describe('struct', () => {
  it('folds many dimensions in one state; quantity() throws (observational)', () => {
    const s = Reduce.struct({ calls: Reduce.count(), peak: Reduce.max(conc) })
    const st = foldAll(s, events()) as { calls: ReadonlySet<string>; peak: bigint | null }
    expect(st.calls.size).toBe(5)
    expect(st.peak).toBe(9n)
    expect(() => s.quantity(st as never)).toThrow(/observational|struct/)
  })
})

describe('idempotency under out-of-order + duplicate ingestion', () => {
  it('sum over a duplicated, reordered stream equals the clean sum', () => {
    const es = events()
    const dupReordered = [es[4]!, es[0]!, es[0]!, es[2]!, es[1]!, es[3]!, es[4]!, es[1]!]
    const r = Reduce.sum(oTok)
    const clean = r.quantity(es.reduce((a, e) => r.step(a, e), r.empty))
    const messy = r.quantity(dupReordered.reduce((a, e) => r.step(a, e), r.empty))
    expect(messy).toBe(clean)
    expect(messy).toBe(95n)
  })
})
