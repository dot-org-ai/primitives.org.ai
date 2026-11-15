/**
 * meter/types — the shared vocabulary of the Meter lens.
 *
 * The Meter lens reads over the `events.do` append-only 5W+H ledger and binds a
 * `finance/Pricing` to a set of monoid-fold derivations. This file holds the
 * types that the fold algebra (`reduce.ts`), the basis (`basis.ts`), the meter
 * binding (`meter.ts`) and the ClickHouse compile (`compile.ts`) all share.
 *
 * COUPLING NOTE (deliberate, load-bearing):
 *   events.do is NOT a published package yet. The canonical `Event` / `EventQuery`
 *   shape lives at `epcis.dev/src/events/types.ts` (the served organ facade over
 *   the epcis.dev spine). Until that ships as `events.do` (or the Event/Action
 *   convergence lands in `@org.ai/types`, stack-q9g.8.2), we mirror the exact
 *   structural shape here and read over it via an injected `EventSource` port —
 *   the same api.qa injectable-fetcher pattern the events.do facade itself uses.
 *   When events.do publishes, delete this local mirror and
 *     `import type { Event, EventQuery, Ref } from 'events.do'`.
 *   The mirror is intentionally minimal: only the fields the fold + compile read.
 */

// ─────────────────────────────────────────────────────────────────────────────
// events.do mirror (TODO: replace with `import type { ... } from 'events.do'`)
// Kept byte-faithful to epcis.dev/src/events/types.ts for the fields we touch.
// ─────────────────────────────────────────────────────────────────────────────

/** A Thing `$id` — an id.org.ai-resolvable reference. (events.do `Ref`) */
export type Ref = string

/** The resolved, graded Who (events.do `ResolvedWho`, minimal). */
export interface ResolvedWho {
  id: Ref
  grade: 'anonymous' | 'claimed' | 'attested' | 'hardware-attested'
  warrantedBy?: Ref
}

/**
 * A 5W+H event as it rests in the ledger (events.do `Event`, minimal mirror).
 * `$id` is a ULID — lexicographically sortable, minted by the spine — and is the
 * key the fold dedupes on (idempotent, out-of-order-safe ingestion by construction).
 */
export interface Event<D = unknown> {
  /** WHAT — the SVO action frame. */
  what: {
    verb: string
    subject?: Ref
    object?: Ref
  }
  /** WHO — the resolved, graded actor. */
  who: ResolvedWho
  /** WHERE — `ns` is REQUIRED; every store keys on it. */
  where: { ns: string; url?: string }
  /** WHEN — resolved eventTime. */
  when: Date
  /** ULID, minted by the spine. The dedup key. */
  $id: string
  /** Event type URL — the served 5W+H canonical type. */
  $type: string
  /** Idempotency + integrity hash. */
  hash: string
  /** Gateway clock — when the spine learned of the event. */
  recordedAt: Date
  data?: D
}

/** The read lens — 5W+H (events.do `EventQuery`). `ns` is required. */
export interface EventQuery {
  ns: string
  verb?: string
  subject?: Ref
  object?: Ref
  type?: string
  /** over eventTime */
  since?: Date
  until?: Date
  limit?: number
  cursor?: string
}

/**
 * The store seam we read over. Matches events.do `EventsDO.query`. Injected so
 * the Meter is served over the current store today and re-homed on the converged
 * primitive later with zero surface change.
 */
export interface EventSource {
  query<D = unknown>(q: EventQuery): AsyncIterable<Event<D>>
}

// ─────────────────────────────────────────────────────────────────────────────
// The ClickHouse aggregate descriptor a monoid Reducer NAMES.
// This fully describes the CH AggregateFunction so it drives THREE things from
// one source: (1) the AggregatingMergeTree column type, (2) the MV -State select
// expression, and (3) the Basis-identity signature used for cross-Meter dedup.
// ─────────────────────────────────────────────────────────────────────────────

/** Where a simple aggregate reads its argument from in the source `events` row. */
export type ChSource = 'id' | { readonly field: string }

export type ChAggregate =
  | {
      readonly kind: 'simple'
      /** The -State combinator, e.g. `sumState`, `uniqExactState`, `maxState`. */
      readonly stateFn: string
      /** The base aggregate for the `AggregateFunction(<agg>, <arg>)` type. */
      readonly aggregate: string
      /** CH argument type, e.g. `Int64`, `String`. */
      readonly argType: 'Int64' | 'String'
      /** Where the argument comes from. */
      readonly source: ChSource
    }
  | {
      readonly kind: 'struct'
      /** Child aggregates folded together in ONE materialized view. */
      readonly children: Readonly<Record<string, ChAggregate>>
    }

// ─────────────────────────────────────────────────────────────────────────────
// The compile() output — the MV + AMT DDL, for the api.qa / DDL gate. Never on
// the hot read path; produced only to hand to the gate and to close the
// headless.ly hand-rolled-MV duplication.
// ─────────────────────────────────────────────────────────────────────────────

/** One deduped basis rollup: an MV off `events` feeding an AggregatingMergeTree. */
export interface ChBasisRollup {
  /** Stable identity (hash of select+subject+reduce) — the dedup key. */
  identity: string
  /** The basis names (across all Meters) that share this one rollup. */
  basisNames: string[]
  /** The AggregatingMergeTree target table name. */
  rollupTable: string
  /** The materialized view name. */
  mvName: string
  /** `CREATE TABLE ... ENGINE = AggregatingMergeTree`. */
  targetDDL: string
  /** `CREATE MATERIALIZED VIEW ... TO <rollupTable> AS SELECT ...`. */
  mvDDL: string
}

export interface ChMeterPlan {
  /** One entry per DEDUPED basis identity (shared derivations compile once). */
  bases: ChBasisRollup[]
}
