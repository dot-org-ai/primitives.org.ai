/**
 * Shared fixtures for the Meter lens tests: a minimal Event builder and an
 * in-memory EventSource (the injected events.do port). Not a *.test.ts file, so
 * vitest does not run it as a suite.
 */

import type { Event, EventQuery, EventSource } from '../../src/meter/types.js'

let ulidCounter = 0
/** Monotonic, lexicographically-sortable-enough id for tests. */
export function ulid(): string {
  ulidCounter += 1
  return `01ID${String(ulidCounter).padStart(20, '0')}`
}

export interface MkOpts {
  verb: string
  type?: string
  ns?: string
  who?: string
  subject?: string
  object?: string
  when?: Date
  data?: Record<string, unknown>
  $id?: string
}

export function mk(o: MkOpts): Event {
  const when = o.when ?? new Date('2026-07-15T12:00:00Z')
  const what: Event['what'] = { verb: o.verb }
  if (o.subject !== undefined) what.subject = o.subject
  if (o.object !== undefined) what.object = o.object
  return {
    what,
    who: { id: o.who ?? 'who:anon', grade: 'claimed' },
    where: { ns: o.ns ?? 'acme' },
    when,
    $id: o.$id ?? ulid(),
    $type: `https://events.do/${o.type ?? o.verb}`,
    hash: `ni:///sha-256;${o.$id ?? 'x'}`,
    recordedAt: when,
    data: o.data,
  }
}

/** An in-memory, append-only event source implementing the 5W+H read lens. */
export class MemoryEvents implements EventSource {
  constructor(private readonly events: Event[]) {}

  async *query<D = unknown>(q: EventQuery): AsyncIterable<Event<D>> {
    for (const e of this.events) {
      if (e.where.ns !== q.ns) continue
      if (q.verb !== undefined && e.what.verb !== q.verb) continue
      if (q.type !== undefined && e.$type !== `https://events.do/${q.type}` && !e.$type.endsWith(q.type)) continue
      if (q.subject !== undefined && e.what.subject !== q.subject) continue
      if (q.object !== undefined && e.what.object !== q.object) continue
      if (q.since !== undefined && e.when < q.since) continue
      if (q.until !== undefined && e.when >= q.until) continue
      yield e as Event<D>
    }
  }
}

/** Deterministic, order-independent serialization of any fold state. */
export function canon(v: unknown): string {
  if (typeof v === 'bigint') return `big:${v}`
  if (v === null) return 'null'
  if (v === undefined) return 'undef'
  if (v instanceof Set) return `set:[${[...v].map(String).sort().join(',')}]`
  if (v instanceof Map)
    return `map:{${[...v.entries()].map(([k, val]) => `${String(k)}=${canon(val)}`).sort().join(',')}}`
  if (typeof v === 'object')
    return `obj:{${Object.keys(v as object)
      .sort()
      .map((k) => `${k}:${canon((v as Record<string, unknown>)[k])}`)
      .join(',')}}`
  return String(v)
}
