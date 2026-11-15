/**
 * meter/basis — a named, ledger-derived quantity a `Pricing` refers to.
 *
 * A `Basis` defines the DERIVATION ONLY, never the price: which events
 * (`select`, a 5W+H predicate), who the quantity groups by (`subject`), and HOW
 * it folds (`reduce`, a monoid → AMT -State). It compiles to exactly one
 * AggregatingMergeTree rollup keyed `(ns, subject, window_bucket)`, fed by an MV
 * off `events`, deduped across Meters by Basis IDENTITY (a stable hash of
 * `select` + `subject` + `reduce`) so two price plans over the same events share
 * one rollup.
 */

import { createHash } from 'node:crypto'
import type { Reducer } from './reduce.js'
import type { ChAggregate, Event, EventQuery, Ref } from './types.js'

/** How a Basis groups its quantity. String forms compile to SQL; a function folds in-process only. */
export type Subject = 'who' | 'entity' | 'ns' | ((e: Event) => Ref)

export interface Basis<A = unknown> {
  /** WHICH events — a 5W+H predicate over the append-only ledger. */
  select: EventQuery
  /** WHO the quantity groups by. */
  subject: Subject
  /** HOW folded → AMT -State. */
  reduce: Reducer<A>
}

/** Author a basis. Pure — construction-time coverage is enforced by `Meter()`. */
export function basis<A>(def: Basis<A>): Basis<A> {
  return def
}

// ─────────────────────────────────────────────────────────────────────────────
// Grouping-subject resolution (in-process fold + SQL compile share this map).
// ─────────────────────────────────────────────────────────────────────────────

/** The grouping-subject value for one event, or `undefined` when it doesn't apply. */
export function subjectOf(e: Event, subject: Subject): Ref | undefined {
  if (typeof subject === 'function') return subject(e)
  switch (subject) {
    case 'who':
      return e.who.id
    case 'entity':
      return e.what.subject
    case 'ns':
      return e.where.ns
  }
}

/** The SQL column a string subject maps to. Throws for a function subject (not expressible in SQL). */
export function subjectColumn(subject: Subject): string {
  if (typeof subject === 'function') {
    throw new Error(
      'compile(): a function subject cannot be expressed as SQL. Use a string subject ' +
        "('who' | 'entity' | 'ns') for a materialized basis, or fold it in-process via usage()/settle().",
    )
  }
  switch (subject) {
    case 'who':
      return 'who_id'
    case 'entity':
      return 'what_subject'
    case 'ns':
      return 'where_ns'
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Basis identity — the cross-Meter dedup key. A stable, canonical hash of
// select + subject + reduce (via the reduce's fully-descriptive `ch` aggregate).
// Two structurally-identical bases hash equal ⇒ one shared rollup.
// ─────────────────────────────────────────────────────────────────────────────

function subjectSignature(subject: Subject): string {
  // A function subject has no structural signature; fall back to its name (or 'anon').
  // Documented limitation: two distinct anonymous function subjects collide.
  return typeof subject === 'function' ? `fn:${subject.name || 'anon'}` : subject
}

function canonicalSelect(q: EventQuery): unknown {
  // Only the predicate-defining fields participate in identity (not limit/cursor).
  return {
    ns: q.ns,
    verb: q.verb ?? null,
    subject: q.subject ?? null,
    object: q.object ?? null,
    type: q.type ?? null,
    since: q.since ? q.since.toISOString() : null,
    until: q.until ? q.until.toISOString() : null,
  }
}

function canonicalCh(ch: ChAggregate): unknown {
  if (ch.kind === 'struct') {
    const children: Record<string, unknown> = {}
    for (const k of Object.keys(ch.children).sort()) children[k] = canonicalCh(ch.children[k]!)
    return { kind: 'struct', children }
  }
  return {
    kind: 'simple',
    stateFn: ch.stateFn,
    aggregate: ch.aggregate,
    argType: ch.argType,
    source: ch.source === 'id' ? 'id' : { field: ch.source.field },
  }
}

/** The canonical, stable descriptor of a basis (order-independent). */
export function basisDescriptor(b: Basis): unknown {
  return {
    select: canonicalSelect(b.select),
    subject: subjectSignature(b.subject),
    reduce: canonicalCh(b.reduce.ch),
  }
}

/** The Basis identity — a 16-char hex hash of the canonical descriptor. */
export function basisIdentity(b: Basis): string {
  const json = JSON.stringify(basisDescriptor(b))
  return createHash('sha256').update(json).digest('hex').slice(0, 16)
}
