/**
 * Real Postgres for adapter tests, and a count of the rows each query reads.
 *
 * - {@link createPglite}: an in-process Postgres (PGlite, Postgres compiled to
 *   WebAssembly; no server, no network).
 * - {@link measuredPgExecutor}: a {@link PgExecutor} that runs every SELECT
 *   once under `EXPLAIN (ANALYZE, FORMAT JSON)` first and adds up the rows its
 *   scan nodes read (rows returned plus rows removed by a filter or a recheck,
 *   times loops). That is the number the storage benchmark measured on D1
 *   ("rows read"), so tests can assert on it instead of on wall time.
 */

import type { PgExecutor } from '../../src/pg-adapter.js'

export interface PgliteLike {
  query(sql: string, params?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>
  exec(sql: string): Promise<unknown>
  close(): Promise<void>
}

export async function createPglite(): Promise<PgliteLike> {
  const { PGlite } = (await import('@electric-sql/pglite')) as unknown as {
    PGlite: new () => PgliteLike
  }
  return new PGlite()
}

export function pgliteExecutor(db: PgliteLike): PgExecutor {
  return async (sql, params) => (await db.query(sql, params ? [...params] : [])).rows
}

interface PlanNode {
  'Node Type'?: string
  'Relation Name'?: string
  'Actual Rows'?: number
  'Actual Loops'?: number
  'Rows Removed by Filter'?: number
  'Rows Removed by Index Recheck'?: number
  Plans?: PlanNode[]
}

/** Rows read by the scan nodes of an `EXPLAIN (ANALYZE, FORMAT JSON)` plan. */
export function rowsReadFromPlan(node: PlanNode): number {
  let total = 0
  if (node['Relation Name']) {
    const loops = node['Actual Loops'] ?? 1
    total +=
      ((node['Actual Rows'] ?? 0) + (node['Rows Removed by Filter'] ?? 0)) * loops +
      (node['Rows Removed by Index Recheck'] ?? 0)
  }
  for (const child of node.Plans ?? []) total += rowsReadFromPlan(child)
  return total
}

/** Rows one SELECT reads, measured on the real plan. */
export async function rowsRead(
  db: PgliteLike,
  sql: string,
  params: unknown[] = []
): Promise<number> {
  const res = await db.query(`EXPLAIN (ANALYZE, FORMAT JSON) ${sql}`, params)
  const plan = res.rows[0]?.['QUERY PLAN'] as Array<{ Plan: PlanNode }> | string
  const parsed = typeof plan === 'string' ? (JSON.parse(plan) as Array<{ Plan: PlanNode }>) : plan
  return rowsReadFromPlan(parsed[0]!.Plan)
}

export interface MeasuredExecutor {
  executor: PgExecutor
  /** Rows read by every SELECT since the last reset. */
  rowsRead(): number
  /** The statements seen since the last reset. */
  statements(): string[]
  reset(): void
}

/** An executor that counts the rows each SELECT reads (the SELECT then runs for real). */
export function measuredPgExecutor(db: PgliteLike): MeasuredExecutor {
  let read = 0
  let seen: string[] = []
  const base = pgliteExecutor(db)
  return {
    executor: async (sql, params) => {
      seen.push(sql)
      if (/^\s*(select|with)\b/i.test(sql) && !/\b(insert|update|delete)\b/i.test(sql)) {
        read += await rowsRead(db, sql, params ? [...params] : [])
      }
      return base(sql, params)
    },
    rowsRead: () => read,
    statements: () => [...seen],
    reset: () => {
      read = 0
      seen = []
    },
  }
}
