/**
 * Real local stores for adapter tests, with no new dependencies.
 *
 * - {@link psqlExecutor}: a {@link PgExecutor} that runs each statement through
 *   the `psql` client against a LOCAL Postgres (localhost only). Each call is
 *   its own connection, so concurrent calls really race.
 * - {@link sqliteDurableObjectNamespace}: the real {@link DatabaseDO} over
 *   Node's built-in `node:sqlite`, behind the namespace binding the DO SQLite
 *   adapter expects.
 */

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { PgExecutor } from '../../src/pg-adapter.js'
import { DatabaseDO } from '../../src/worker.js'
import type { SqlStorage, MockDurableObjectState } from '../../src/worker.js'
import type { DurableObjectNamespaceLike } from '../../src/do-sqlite-adapter.js'

const run = promisify(execFile)

/** Quote one parameter as a Postgres literal. */
function literal(value: unknown): string {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('non-finite number parameter')
    return String(value)
  }
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  const text =
    value instanceof Date
      ? value.toISOString()
      : typeof value === 'object'
      ? JSON.stringify(value)
      : String(value)
  return `'${text.replace(/'/g, "''")}'`
}

/** psql arguments for a local database. Refuses anything that is not local. */
function psqlArgs(database: string, host: string): string[] {
  if (!['localhost', '127.0.0.1', '::1'].includes(host) && !host.startsWith('/')) {
    throw new Error(`psqlExecutor only connects to a local Postgres, not ${host}`)
  }
  return ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-h', host, '-d', database]
}

/** Run one SQL statement with psql; returns stdout. */
export async function psql(database: string, sql: string, host = 'localhost'): Promise<string> {
  const { stdout } = await run('psql', [...psqlArgs(database, host), '-c', sql], {
    maxBuffer: 64 * 1024 * 1024,
  })
  return stdout
}

/** Whether a local Postgres answers. */
export async function localPostgresAvailable(host = 'localhost'): Promise<boolean> {
  try {
    return (await psql('postgres', 'SELECT 1', host)).trim() === '1'
  } catch {
    return false
  }
}

/** A PgExecutor over psql: rows come back through json_agg. */
export function psqlExecutor(database: string, host = 'localhost'): PgExecutor {
  return async (sql, params = []) => {
    const bound = sql.replace(/\$(\d+)/g, (_, n: string) => literal(params[Number(n) - 1]))
    const returnsRows = /^\s*(select|with)\b/i.test(bound) || /\breturning\b/i.test(bound)
    if (!returnsRows) {
      await psql(database, bound, host)
      return []
    }
    const out = await psql(
      database,
      `WITH __q AS (${bound}) SELECT coalesce(json_agg(__q), '[]'::json) FROM __q`,
      host
    )
    return JSON.parse(out.trim() || '[]') as Array<Record<string, unknown>>
  }
}

// =============================================================================
// DatabaseDO over node:sqlite
// =============================================================================

interface NodeSqliteStatement {
  all(...params: unknown[]): unknown[]
  run(...params: unknown[]): unknown
}
export interface NodeSqliteDatabase {
  prepare(sql: string): NodeSqliteStatement
  exec(sql: string): void
}

/** The Durable Object SqlStorage API over a node:sqlite database. */
export function sqlStorage(db: NodeSqliteDatabase): SqlStorage {
  return {
    exec(query: string, ...params: unknown[]) {
      const trimmed = query.trim()
      // Multi-statement DDL has no parameters; exec runs it whole.
      if (params.length === 0 && /;\s*\S/.test(trimmed)) {
        db.exec(trimmed)
        return { toArray: () => [] }
      }
      const stmt = db.prepare(trimmed)
      const bound = params.map((p) => (p === undefined ? null : p))
      if (/^\s*(select|with|pragma)\b/i.test(trimmed) || /\breturning\b/i.test(trimmed)) {
        const rows = stmt.all(...bound)
        return { toArray: () => rows }
      }
      stmt.run(...bound)
      return { toArray: () => [] }
    },
  }
}

/**
 * A namespace binding whose objects are real DatabaseDO instances, each with
 * its own in-memory SQLite database.
 */
export async function sqliteDurableObjectNamespace(): Promise<DurableObjectNamespaceLike> {
  const { DatabaseSync } = (await import('node:sqlite' as string)) as {
    DatabaseSync: new (path: string) => NodeSqliteDatabase
  }
  const objects = new Map<string, DatabaseDO>()
  return {
    idFromName(name: string) {
      return {
        toString: () => name,
        equals: (o: { toString(): string }) => o.toString() === name,
        name,
      }
    },
    get(id: { toString(): string }) {
      const name = id.toString()
      let object = objects.get(name)
      if (!object) {
        const state: MockDurableObjectState = {
          waitUntil: () => {},
          id: { toString: () => name, equals: (o) => o.toString() === name, name },
          storage: { sql: sqlStorage(new DatabaseSync(':memory:')) },
        }
        object = new DatabaseDO(state, {})
        objects.set(name, object)
      }
      const target = object
      return {
        fetch: (input: string | Request, init?: RequestInit) =>
          target.fetch(typeof input === 'string' ? new Request(input, init) : input),
      }
    },
  } as unknown as DurableObjectNamespaceLike
}

/** A new in-memory node:sqlite database. */
export async function nodeSqliteDatabase(): Promise<NodeSqliteDatabase> {
  const { DatabaseSync } = (await import('node:sqlite' as string)) as {
    DatabaseSync: new (path: string) => NodeSqliteDatabase
  }
  return new DatabaseSync(':memory:')
}

/**
 * A D1 binding over a node:sqlite database: prepare/bind/all and an atomic
 * batch, the surface the D1 executor uses. The SQL runs on real SQLite.
 */
export function d1Binding(db: NodeSqliteDatabase) {
  const statement = (sql: string, values: unknown[] = []) => ({
    sql,
    values,
    bind: (...v: unknown[]) => statement(sql, v),
    all: async () => ({
      results: db.prepare(sql).all(...values) as Array<Record<string, unknown>>,
    }),
  })
  return {
    prepare: (sql: string) => statement(sql),
    async batch(statements: Array<{ sql: string; values: unknown[] }>) {
      db.exec('BEGIN')
      try {
        for (const s of statements) db.prepare(s.sql).all(...s.values)
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
      return []
    },
  }
}
