/**
 * meter/compile — the two-stage ClickHouse materialization.
 *
 * `compile()` emits, per DEDUPED basis, an MV off `events` feeding an
 * AggregatingMergeTree rollup keyed `(ns, subject, window_bucket)`. This is the
 * SAME `empty`/`step`/`merge` the in-process fold runs — the AMT -State/-Merge
 * combinators ARE the monoid — so batch ≡ streaming ≡ MV is one computation.
 * The DDL is produced ONLY for the api.qa / DDL gate; it never touches the hot
 * read path, and it closes the headless.ly hand-rolled-MV duplication.
 *
 * The base bucket is `toStartOfHour` (the finest named window), so every named
 * settlement window (hour/day/week/month/billing-period) is an exact -Merge over
 * whole hour buckets.
 */

import { basisIdentity, subjectColumn, type Basis } from './basis.js'
import type { ChAggregate, ChBasisRollup, ChMeterPlan, ChSource, EventQuery } from './types.js'

const SQL_STRING = (s: string): string => `'${s.replace(/'/g, "''")}'`

/** The source row expression for a simple aggregate's argument. */
function sourceExpr(source: ChSource, argType: 'Int64' | 'String'): string {
  if (source === 'id') return 'id'
  const fn = argType === 'String' ? 'JSONExtractString' : 'JSONExtractInt'
  return `${fn}(data, ${SQL_STRING(source.field)})`
}

/** Flatten a ChAggregate into AMT columns: [{ name, type, mvExpr }]. */
function columns(ch: ChAggregate, prefix: string): { name: string; type: string; mvExpr: string }[] {
  if (ch.kind === 'struct') {
    return Object.keys(ch.children)
      .sort()
      .flatMap((k) => columns(ch.children[k]!, `${prefix}_${k}`))
  }
  return [
    {
      name: prefix,
      type: `AggregateFunction(${ch.aggregate}, ${ch.argType})`,
      mvExpr: `${ch.stateFn}(${sourceExpr(ch.source, ch.argType)})`,
    },
  ]
}

/** WHERE clauses from a 5W+H predicate. `ns` is always present. */
function wherePredicate(select: EventQuery): string {
  const clauses: string[] = [`where_ns = ${SQL_STRING(select.ns)}`]
  if (select.verb !== undefined) clauses.push(`verb = ${SQL_STRING(select.verb)}`)
  if (select.type !== undefined) clauses.push(`event_type = ${SQL_STRING(select.type)}`)
  if (select.subject !== undefined) clauses.push(`what_subject = ${SQL_STRING(select.subject)}`)
  if (select.object !== undefined) clauses.push(`what_object = ${SQL_STRING(select.object)}`)
  if (select.since !== undefined) clauses.push(`event_time >= parseDateTimeBestEffort(${SQL_STRING(select.since.toISOString())})`)
  if (select.until !== undefined) clauses.push(`event_time < parseDateTimeBestEffort(${SQL_STRING(select.until.toISOString())})`)
  return clauses.join(' AND ')
}

/** Compile ONE basis to its MV + AMT DDL. */
export function compileBasis(b: Basis, basisNames: string[]): ChBasisRollup {
  const identity = basisIdentity(b)
  const rollupTable = `meter_rollup_${identity}`
  const mvName = `meter_mv_${identity}`
  const cols = columns(b.reduce.ch, 'agg')
  const subjectCol = subjectColumn(b.subject)

  const colDefs = cols.map((c) => `  ${c.name} ${c.type}`).join(',\n')
  const targetDDL =
    `CREATE TABLE IF NOT EXISTS ${rollupTable} (\n` +
    `  ns String,\n` +
    `  subject String,\n` +
    `  window_bucket DateTime,\n` +
    `${colDefs}\n` +
    `)\nENGINE = AggregatingMergeTree\n` +
    `ORDER BY (ns, subject, window_bucket)`

  const selectCols = cols.map((c) => `  ${c.mvExpr} AS ${c.name}`).join(',\n')
  const mvDDL =
    `CREATE MATERIALIZED VIEW IF NOT EXISTS ${mvName}\n` +
    `TO ${rollupTable} AS\n` +
    `SELECT\n` +
    `  where_ns AS ns,\n` +
    `  ${subjectCol} AS subject,\n` +
    `  toStartOfHour(event_time) AS window_bucket,\n` +
    `${selectCols}\n` +
    `FROM events\n` +
    `WHERE ${wherePredicate(b.select)}\n` +
    `GROUP BY ns, subject, window_bucket`

  return { identity, basisNames, rollupTable, mvName, targetDDL, mvDDL }
}

/** Compile a whole `derive` map, deduping by Basis identity. */
export function compilePlan(derive: Record<string, Basis>): ChMeterPlan {
  const byIdentity = new Map<string, { basis: Basis; names: string[] }>()
  for (const [name, b] of Object.entries(derive)) {
    const id = basisIdentity(b)
    const existing = byIdentity.get(id)
    if (existing) existing.names.push(name)
    else byIdentity.set(id, { basis: b, names: [name] })
  }
  return { bases: [...byIdentity.values()].map(({ basis, names }) => compileBasis(basis, names)) }
}
