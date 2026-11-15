/**
 * meter/reduce — the fold algebra (grafted from the stream-fold candidate).
 *
 * A `Reducer<A>` is a COMMUTATIVE MONOID (`empty` / `merge`, with `step` the
 * single-element injection) that also NAMES the ClickHouse AggregateFunction it
 * compiles to (`ch`). Being a real monoid is what makes compile-to-
 * AggregatingMergeTree the SAME computation as the in-process fold and the live
 * stream fold — not a lossy translation — so batch ≡ streaming ≡ MV is provable.
 *
 * The accumulator `A` is the FOLD STATE, and `quantity(acc)` projects it to the
 * billable bigint. Idempotency is structural: every combinator's state is keyed
 * so that folding the same `Event.$id` (or the same field value, for `uniq`)
 * twice is a no-op — re-emitting a ULID cannot change the number.
 *
 * DEVIATION FROM THE ILLUSTRATIVE INTERFACE (documented):
 *   The synthesized interface annotates the combinators as `Reducer<bigint>`.
 *   Taken literally that yields monoids that are either identity-less (`max`/`min`
 *   have no bigint identity element) or non-associative under `merge`
 *   (`uniq` distinct-count cannot merge two bigints without overcounting overlaps).
 *   Since the WHOLE thesis of the chosen shape is "each derivation is a
 *   commutative monoid, so batch ≡ stream is provable", we honor the thesis over
 *   the annotation: `A` is the TRUE fold state (a keyed Map / Set / nullable
 *   scalar) for which the monoid laws and structural idempotency actually hold,
 *   and `quantity(acc)` projects to the bigint. `StateOf<R>` therefore reflects
 *   the real state. The authored surface (`Reduce.count()`, `Reduce.sum(field)`,
 *   …) is unchanged; only the inferred state type differs from the doc's `bigint`.
 */

import type { ChAggregate, Event } from './types.js'

// ─────────────────────────────────────────────────────────────────────────────
// Reducer — commutative monoid that names its CH aggregate.
// ─────────────────────────────────────────────────────────────────────────────

export interface Reducer<A> {
  /** identity element → AMT initial -State. */
  readonly empty: A
  /** fold one Action → single-element -State. */
  step(acc: A, e: Event): A
  /** combine partial states → AMT -Merge across parts. Commutative + associative. */
  merge(a: A, b: A): A
  /** project fold state → billable bigint (Money smallest units). */
  quantity(acc: A): bigint
  /** dimension of the reduced value. `money` lets a percentOf basis reduce Money. */
  readonly unit: 'quantity' | 'money'
  /** the CH AggregateFunction this monoid IS. Drives DDL, MV expr, and identity. */
  readonly ch: ChAggregate
}

/** Recover a combinator's fold-state type. */
export type StateOf<R> = R extends Reducer<infer A> ? A : never

// ─────────────────────────────────────────────────────────────────────────────
// Typed field path — NOT stringly JSONExtract. `field<D,K>()` is checked against
// the event's payload shape D; misuse (a key not in D) is a compile error, not a
// runtime `undefined`. The runtime value carries the key so the fold + compile
// can reach the payload.
// ─────────────────────────────────────────────────────────────────────────────

export type FieldPath = string & { readonly __field: unique symbol }

/**
 * A typed path into the Action payload shape `D`. The key is checked against `D`,
 * so a key not in the payload is a COMPILE error, not a runtime `undefined`.
 *
 * NOTE (deviation from the doc's `field<D, K extends keyof D>(k: K)`): TypeScript
 * does not support partial type-argument application, so the two-parameter form
 * cannot be called as `field<Payload>('key')` — the documented usage. We collapse
 * to a single type parameter `field<D>(k: keyof D & string)`, which keeps the
 * exact guarantee (key ∈ keyof D) while making the intended call site compile.
 */
export function field<D>(k: keyof D & string): FieldPath {
  return k as unknown as FieldPath
}

// ─────────────────────────────────────────────────────────────────────────────
// Payload extraction helpers (private).
// ─────────────────────────────────────────────────────────────────────────────

function readField(e: Event, key: string): unknown {
  const data = e.data
  if (data === null || typeof data !== 'object') return undefined
  return (data as Record<string, unknown>)[key]
}

/** Coerce a payload value to bigint smallest-units, or `undefined` if absent/non-numeric. */
function toBig(v: unknown): bigint | undefined {
  if (typeof v === 'bigint') return v
  if (typeof v === 'number' && Number.isFinite(v)) return BigInt(Math.trunc(v))
  if (typeof v === 'string' && /^-?\d+$/.test(v)) return BigInt(v)
  return undefined
}

// ─────────────────────────────────────────────────────────────────────────────
// State kinds. Each is a commutative, idempotent (by $id / by value) monoid.
// ─────────────────────────────────────────────────────────────────────────────

/** count / uniq state: a set (of $ids or of field values). Union-merge, idempotent. */
type SetState = ReadonlySet<string>

/** sum / money state: $id → contribution. Map-union merge, idempotent by $id. */
type SumState = ReadonlyMap<string, bigint>

/** max / min state: nullable scalar. `null` is the identity; idempotent. */
type ExtremaState = bigint | null

function mergeSets(a: SetState, b: SetState): SetState {
  if (a.size === 0) return b
  if (b.size === 0) return a
  const out = new Set(a)
  for (const v of b) out.add(v)
  return out
}

function mergeSums(a: SumState, b: SumState): SumState {
  if (a.size === 0) return b
  if (b.size === 0) return a
  const out = new Map(a)
  // Same $id ⇒ same content-addressed contribution, so union is well-defined.
  for (const [k, v] of b) out.set(k, v)
  return out
}

function sumValues(m: SumState): bigint {
  let acc = 0n
  for (const v of m.values()) acc += v
  return acc
}

// ─────────────────────────────────────────────────────────────────────────────
// The combinator library — the ONLY aggregation on the safe path. Every one is a
// monoid by construction and names its CH aggregate. There is NO arbitrary
// `(acc, e) => acc` escape hatch here (see Open Q3 in the design).
// ─────────────────────────────────────────────────────────────────────────────

const EMPTY_SET: SetState = new Set<string>()
const EMPTY_SUM: SumState = new Map<string, bigint>()

/** Distinct Actions — `uniqExact($id)`. Idempotent: re-emitting a ULID is a no-op. */
function count(): Reducer<SetState> {
  return {
    empty: EMPTY_SET,
    step: (acc, e) => {
      if (acc.has(e.$id)) return acc
      const out = new Set(acc)
      out.add(e.$id)
      return out
    },
    merge: mergeSets,
    quantity: (acc) => BigInt(acc.size),
    unit: 'quantity',
    ch: { kind: 'simple', stateFn: 'uniqExactState', aggregate: 'uniqExact', argType: 'String', source: 'id' },
  }
}

/** Sum of a numeric payload field over $id-deduped rows. */
function sum(f: FieldPath): Reducer<SumState> {
  return sumLike(f, 'quantity')
}

/** Sum of a Money-amount payload field. Same fold as `sum`, dimension `money`. */
function money(f: FieldPath): Reducer<SumState> {
  return sumLike(f, 'money')
}

function sumLike(f: FieldPath, unit: 'quantity' | 'money'): Reducer<SumState> {
  const key = String(f)
  return {
    empty: EMPTY_SUM,
    step: (acc, e) => {
      const v = toBig(readField(e, key))
      if (v === undefined) return acc
      if (acc.get(e.$id) === v) return acc
      const out = new Map(acc)
      out.set(e.$id, v)
      return out
    },
    merge: mergeSums,
    quantity: sumValues,
    unit,
    ch: { kind: 'simple', stateFn: 'sumState', aggregate: 'sum', argType: 'Int64', source: { field: key } },
  }
}

/** Distinct field values — `uniqExact(field)` (seats, endpoints, …). */
function uniq(f: FieldPath): Reducer<SetState> {
  const key = String(f)
  return {
    empty: EMPTY_SET,
    step: (acc, e) => {
      const raw = readField(e, key)
      if (raw === undefined || raw === null) return acc
      const v = String(raw)
      if (acc.has(v)) return acc
      const out = new Set(acc)
      out.add(v)
      return out
    },
    merge: mergeSets,
    quantity: (acc) => BigInt(acc.size),
    unit: 'quantity',
    ch: { kind: 'simple', stateFn: 'uniqExactState', aggregate: 'uniqExact', argType: 'String', source: { field: key } },
  }
}

function extrema(f: FieldPath, which: 'max' | 'min'): Reducer<ExtremaState> {
  const key = String(f)
  const pick = (a: bigint, b: bigint): bigint => (which === 'max' ? (a > b ? a : b) : a < b ? a : b)
  const mergeExtrema = (a: ExtremaState, b: ExtremaState): ExtremaState => {
    if (a === null) return b
    if (b === null) return a
    return pick(a, b)
  }
  return {
    empty: null,
    step: (acc, e) => {
      const v = toBig(readField(e, key))
      if (v === undefined) return acc
      return acc === null ? v : pick(acc, v)
    },
    merge: mergeExtrema,
    quantity: (acc) => acc ?? 0n,
    unit: 'quantity',
    ch: { kind: 'simple', stateFn: `${which}State`, aggregate: which, argType: 'Int64', source: { field: key } },
  }
}

/** Running maximum of a numeric payload field. */
function max(f: FieldPath): Reducer<ExtremaState> {
  return extrema(f, 'max')
}

/** Running minimum of a numeric payload field. */
function min(f: FieldPath): Reducer<ExtremaState> {
  return extrema(f, 'min')
}

type StructState<S extends Record<string, Reducer<unknown>>> = { [K in keyof S]: StateOf<S[K]> }

/**
 * Fold MANY dimensions in ONE materialized view. The struct itself is a monoid
 * (component-wise), so calls + peak-concurrency + distinct-endpoints + collected
 * Money all rest in one AMT rollup. `quantity()` is undefined for a struct
 * (there is no single billable number) and THROWS — a struct basis is
 * observational; to PRICE a struct, reference a scalar sub-dimension.
 */
function struct<S extends Record<string, Reducer<any>>>(
  shape: S,
): Reducer<{ [K in keyof S]: StateOf<S[K]> }> {
  const keys = Object.keys(shape) as (keyof S)[]
  const empty = {} as StructState<S>
  for (const k of keys) empty[k] = (shape[k] as Reducer<unknown>).empty as StateOf<S[typeof k]>
  const children: Record<string, ChAggregate> = {}
  for (const k of keys) children[String(k)] = (shape[k] as Reducer<unknown>).ch

  return {
    empty,
    step: (acc, e) => {
      const out = { ...acc }
      for (const k of keys) out[k] = (shape[k] as Reducer<unknown>).step(acc[k], e) as StateOf<S[typeof k]>
      return out
    },
    merge: (a, b) => {
      const out = {} as StructState<S>
      for (const k of keys) out[k] = (shape[k] as Reducer<unknown>).merge(a[k], b[k]) as StateOf<S[typeof k]>
      return out
    },
    quantity: () => {
      throw new Error(
        'Reduce.struct has no single billable quantity — a struct basis is observational. ' +
          'Read it with meter.usage(); to PRICE it, reference a scalar sub-dimension.',
      )
    },
    unit: 'quantity',
    ch: { kind: 'struct', children },
  }
}

/**
 * The safe surface. Every combinator is a commutative monoid by construction and
 * names its ClickHouse AggregateFunction. No arbitrary reducer lives here.
 */
export const Reduce = {
  count,
  sum,
  uniq,
  max,
  min,
  money,
  struct,
}
