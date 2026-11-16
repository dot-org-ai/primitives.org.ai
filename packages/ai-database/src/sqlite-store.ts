/**
 * The SQLite store: one provider and one set of SQL for D1, a Durable
 * Object's own SQLite, and any local SQLite (node:sqlite, bun:sqlite).
 *
 * It reads and writes the tables {@link DatabaseDO} creates (`_data`,
 * `_rels`, `_meta`), so a database written through the DO's routes opens
 * here unchanged, plus the declared-key column (see store-indexes.ts):
 *
 * - `_data.key`, unique with `type`: find-by-key and upsert are one probe
 * - one expression index per `$index` field on (type, json_extract(data, '$.field'))
 * - `_rels` indexed from both ends with the relation
 *
 * The SQL runs through a small async {@link SqliteExecutor}, so the same
 * statements serve D1 (`env.DB`), a Durable Object (`ctx.storage`), and a
 * local database:
 *
 * ```ts
 * const store = createSqliteProvider({ executor: createD1Executor(env.DB) })
 * const store = createSqliteProvider({ executor: createDurableObjectSqlExecutor(ctx.storage) })
 * ```
 *
 * @packageDocumentation
 */

import type { DBProvider } from './schema/provider.js'
import type { ListOptions, SearchOptions } from './schema/types.js'
import { EntityAlreadyExistsError, EntityNotFoundError } from './errors.js'
import { keyedId } from './natural-key.js'
import { keyValue, specMap, splitWhere, SAFE_FIELD } from './store-indexes.js'
import type { IndexedStore, KeyMigrationReport, TypeIndexSpec } from './store-indexes.js'
import type { RelationshipChange, RepointResult, RepointStore } from './gate-merge.js'
import {
  validateTypeName,
  validateEntityId,
  validateEntityData,
  validateRelationName,
  validateSearchQuery,
  validateListOptions,
  validateSearchOptions,
} from './validation.js'

// =============================================================================
// Executor
// =============================================================================

/** One statement with its positional (`?`) parameters. */
export interface SqliteStatement {
  sql: string
  params?: readonly unknown[]
}

/** Runs SQLite statements: D1, a Durable Object's storage, or a local database. */
export interface SqliteExecutor {
  /** Run one statement and return its rows (none for a write without RETURNING). */
  all(sql: string, params?: readonly unknown[]): Promise<Array<Record<string, unknown>>>
  /** Run statements atomically: all or none. */
  batch(statements: readonly SqliteStatement[]): Promise<void>
}

/** SQLite binds numbers, strings, blobs and NULL: booleans become 1/0, undefined NULL. */
function bindable(params: readonly unknown[] | undefined): unknown[] {
  return (params ?? []).map((p) =>
    p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p
  )
}

/** The subset of a D1 database binding this store uses. */
export interface D1DatabaseLike {
  prepare(sql: string): D1PreparedStatementLike
  batch(statements: D1PreparedStatementLike[]): Promise<unknown>
}
export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike
  all(): Promise<{ results?: Array<Record<string, unknown>> }>
}

/** An executor over a D1 binding (`env.DB`). A batch is one D1 `batch()`, which D1 runs as a transaction. */
export function createD1Executor(db: D1DatabaseLike): SqliteExecutor {
  const prepare = (sql: string, params?: readonly unknown[]) =>
    db.prepare(sql).bind(...bindable(params))
  return {
    async all(sql, params) {
      return (await prepare(sql, params).all()).results ?? []
    },
    async batch(statements) {
      if (statements.length === 0) return
      await db.batch(statements.map((s) => prepare(s.sql, s.params)))
    },
  }
}

/** The subset of a Durable Object's `ctx.storage` this store uses. */
export interface DurableObjectStorageLike {
  sql: { exec(query: string, ...params: unknown[]): { toArray(): unknown[] } }
  transactionSync?<T>(fn: () => T): T
}

/**
 * An executor over a Durable Object's SQLite (`ctx.storage`). A batch runs
 * inside `transactionSync` when the storage has it; without it the
 * statements still run in one synchronous turn, which a Durable Object
 * commits together.
 */
export function createDurableObjectSqlExecutor(storage: DurableObjectStorageLike): SqliteExecutor {
  const exec = (sql: string, params?: readonly unknown[]) =>
    storage.sql.exec(sql, ...bindable(params)).toArray() as Array<Record<string, unknown>>
  return {
    async all(sql, params) {
      return exec(sql, params)
    },
    async batch(statements) {
      const run = () => {
        for (const s of statements) exec(s.sql, s.params)
      }
      if (storage.transactionSync) storage.transactionSync(run)
      else run()
    },
  }
}

/** The subset of a synchronous local database (node:sqlite `DatabaseSync`, bun:sqlite `Database`). */
export interface SyncSqliteDatabaseLike {
  prepare(sql: string): { all(...params: unknown[]): unknown[] }
  exec(sql: string): unknown
}

/** An executor over a local synchronous SQLite database; a batch is BEGIN ... COMMIT. */
export function createSyncSqliteExecutor(db: SyncSqliteDatabaseLike): SqliteExecutor {
  const exec = (sql: string, params?: readonly unknown[]) =>
    db.prepare(sql).all(...bindable(params)) as Array<Record<string, unknown>>
  return {
    async all(sql, params) {
      return exec(sql, params)
    },
    async batch(statements) {
      db.exec('BEGIN')
      try {
        for (const s of statements) exec(s.sql, s.params)
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    },
  }
}

// =============================================================================
// Shared SQL (DatabaseDO runs the same DDL)
// =============================================================================

/**
 * The core tables and indexes, as DatabaseDO creates them, with the declared
 * key column. Idempotent (`IF NOT EXISTS`). A database created before the
 * key column existed gets it from {@link SQLITE_KEY_COLUMN_SQL}.
 */
export const SQLITE_CORE_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS _data (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    data TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    key TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS _rels (
    from_id TEXT NOT NULL,
    relation TEXT NOT NULL,
    to_id TEXT NOT NULL,
    metadata TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY(from_id, relation, to_id)
  )`,
  `CREATE TABLE IF NOT EXISTS _meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `INSERT OR IGNORE INTO _meta (key, value) VALUES ('version', '1')`,
  `CREATE INDEX IF NOT EXISTS idx_data_type ON _data(type)`,
  `CREATE INDEX IF NOT EXISTS idx_data_created_at ON _data(created_at)`,
  // _rels' primary key serves (from_id, relation); this serves the other end.
  `CREATE INDEX IF NOT EXISTS idx_rels_from_id_relation ON _rels(from_id, relation)`,
  `CREATE INDEX IF NOT EXISTS idx_rels_to_id_relation ON _rels(to_id, relation)`,
]

/** Adds the key column to a `_data` table created before it existed. */
export const SQLITE_KEY_COLUMN_SQL = `ALTER TABLE _data ADD COLUMN key TEXT`

/** The unique (type, key) index. NULL keys (types with no $key) never collide. */
export const SQLITE_KEY_INDEX_SQL = `CREATE UNIQUE INDEX IF NOT EXISTS idx_data_type_key ON _data(type, key)`

/** The SQL expression for one data field, shared by its index and every query. */
export function sqliteFieldExpr(field: string): string {
  if (!SAFE_FIELD.test(field)) throw new Error(`Invalid field "${field}"`)
  return `json_extract(data, '$.${field}')`
}

function shortHash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0
  return h.toString(36)
}

/** The expression index for one declared field, shared by every type. */
export function sqliteFieldIndexSQL(field: string): string {
  const name = `idx_data_f_${field.toLowerCase().slice(0, 40)}_${shortHash(field)}`
  return `CREATE INDEX IF NOT EXISTS ${name} ON _data(type, ${sqliteFieldExpr(field)})`
}

/** Create the core tables, add the key column if missing, and create its unique index. */
export async function bootstrapSqliteSchema(executor: SqliteExecutor): Promise<void> {
  for (const sql of SQLITE_CORE_DDL) await executor.all(sql)
  const columns = await executor.all(`PRAGMA table_info(_data)`)
  if (!columns.some((c) => c['name'] === 'key')) await executor.all(SQLITE_KEY_COLUMN_SQL)
  await executor.all(SQLITE_KEY_INDEX_SQL)
}

function parseData(value: unknown): Record<string, unknown> {
  if (typeof value !== 'string') return (value as Record<string, unknown>) ?? {}
  try {
    return JSON.parse(value) as Record<string, unknown>
  } catch {
    return {}
  }
}

function isUniqueViolation(err: unknown): boolean {
  return /UNIQUE constraint failed|SQLITE_CONSTRAINT/i.test(String((err as Error)?.message ?? err))
}

// =============================================================================
// Provider
// =============================================================================

export interface SqliteProviderOptions {
  executor: SqliteExecutor
}

/** DBProvider over SQLite (D1, a Durable Object, or local) with declared keys and indexed fields. */
export class SqliteProvider implements DBProvider, IndexedStore, RepointStore {
  private readonly executor: SqliteExecutor
  private specs = new Map<string, TypeIndexSpec>()
  private ready: Promise<void> | null = null

  constructor(options: SqliteProviderOptions) {
    this.executor = options.executor
  }

  private ensure(): Promise<void> {
    if (!this.ready) this.ready = bootstrapSqliteSchema(this.executor)
    return this.ready
  }

  private row(r: Record<string, unknown>, type?: string): Record<string, unknown> {
    return { ...parseData(r['data']), $id: String(r['id']), $type: type ?? String(r['type']) }
  }

  private keyOf(type: string, data: Record<string, unknown>): string | null {
    const fields = this.specs.get(type)?.key
    return fields ? keyValue(fields, data) : null
  }

  /** Materialise declared keys and indexed fields (idempotent). */
  async declareIndexes(specs: readonly TypeIndexSpec[]): Promise<void> {
    await this.ensure()
    this.specs = specMap([...this.specs.values(), ...specs])
    const fields = new Set([...this.specs.values()].flatMap((s) => s.index ?? []))
    for (const field of fields) await this.executor.all(sqliteFieldIndexSQL(field))
  }

  /** Find a record by its declared key: one probe of the (type, key) unique index. */
  async findByKey(
    type: string,
    key: Record<string, unknown> | string
  ): Promise<Record<string, unknown> | null> {
    validateTypeName(type)
    await this.ensure()
    const value = keyValue(this.specs.get(type)?.key, key)
    if (!value) return null
    const rows = await this.executor.all(
      `SELECT id, data FROM _data WHERE type = ? AND key = ? LIMIT 1`,
      [type, value]
    )
    return rows[0] ? this.row(rows[0], type) : null
  }

  async get(type: string, id: string): Promise<Record<string, unknown> | null> {
    validateTypeName(type)
    validateEntityId(id)
    await this.ensure()
    const rows = await this.executor.all(`SELECT id, data FROM _data WHERE id = ? AND type = ?`, [
      id,
      type,
    ])
    return rows[0] ? this.row(rows[0], type) : null
  }

  async list(type: string, options?: ListOptions): Promise<Record<string, unknown>[]> {
    validateTypeName(type)
    validateListOptions(options)
    await this.ensure()
    const { pushed, rest } = splitWhere(options?.where)
    const conditions = ['type = ?']
    const params: unknown[] = [type]
    for (const [field, value] of pushed) {
      conditions.push(field === '$id' ? 'id = ?' : `${sqliteFieldExpr(field)} = ?`)
      params.push(value)
    }
    params.push(options?.limit ?? 1000, options?.offset ?? 0)
    const rows = await this.executor.all(
      `SELECT id, data FROM _data WHERE ${conditions.join(' AND ')} ORDER BY id LIMIT ? OFFSET ?`,
      params
    )
    let result = rows.map((r) => this.row(r, type))
    if (Object.keys(rest).length > 0) {
      result = result.filter((e) => Object.entries(rest).every(([k, v]) => e[k] === v))
    }
    return result
  }

  /** Substring search over the record's JSON, every word required (as DatabaseDO does). */
  async search(
    type: string,
    query: string,
    options?: SearchOptions
  ): Promise<Record<string, unknown>[]> {
    validateTypeName(type)
    validateSearchQuery(query)
    validateSearchOptions(options)
    await this.ensure()
    const words = query.split(/\s+/).filter(Boolean)
    const like = (w: string) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    const rows = await this.executor.all(
      `SELECT id, data FROM _data WHERE type = ?${words
        .map(() => ` AND data LIKE ? ESCAPE '\\'`)
        .join('')} ORDER BY id LIMIT ?`,
      [type, ...words.map(like), options?.limit ?? 100]
    )
    return rows.map((r) => this.row(r, type))
  }

  async create(
    type: string,
    id: string | undefined,
    data: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    validateTypeName(type)
    if (id !== undefined) validateEntityId(id)
    validateEntityData(data)
    await this.ensure()
    const entityId = id ?? crypto.randomUUID()
    const now = new Date().toISOString()
    const payload = { ...data, createdAt: now, updatedAt: now }
    const key = this.keyOf(type, data)

    // Insert-or-find on the id and, for a keyed type, the (type, key) index.
    const inserted = await this.executor.all(
      `INSERT OR IGNORE INTO _data (id, type, data, created_at, updated_at, key)
       VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
      [entityId, type, JSON.stringify(payload), now, now, key]
    )
    if (inserted.length > 0) return { ...payload, $id: entityId, $type: type }

    const byId = await this.executor.all(`SELECT id, type, data FROM _data WHERE id = ?`, [
      entityId,
    ])
    if (byId[0]) {
      if (String(byId[0]['type']) !== type)
        throw new EntityAlreadyExistsError(type, entityId, 'create')
      return this.row(byId[0], type)
    }
    const byKey = key ? await this.findByKey(type, key) : null
    if (byKey) return byKey
    throw new EntityAlreadyExistsError(type, entityId, 'create')
  }

  async update(
    type: string,
    id: string,
    data: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    validateTypeName(type)
    validateEntityId(id)
    validateEntityData(data)
    const existing = await this.get(type, id)
    if (!existing) throw new EntityNotFoundError(type, id, 'update')
    const { $id: _id, $type: _type, ...rest } = existing
    const now = new Date().toISOString()
    const merged = { ...rest, ...data, updatedAt: now }
    const keyed = this.specs.get(type)?.key !== undefined
    try {
      await this.executor.all(
        `UPDATE _data SET data = ?, updated_at = ?${
          keyed ? ', key = ?' : ''
        } WHERE id = ? AND type = ?`,
        [JSON.stringify(merged), now, ...(keyed ? [this.keyOf(type, merged)] : []), id, type]
      )
    } catch (err) {
      if (isUniqueViolation(err)) throw new EntityAlreadyExistsError(type, id, 'update')
      throw err
    }
    return { ...merged, $id: id, $type: type }
  }

  async delete(type: string, id: string): Promise<boolean> {
    validateTypeName(type)
    validateEntityId(id)
    if (!(await this.get(type, id))) return false
    await this.executor.batch([
      { sql: `DELETE FROM _data WHERE id = ? AND type = ?`, params: [id, type] },
      { sql: `DELETE FROM _rels WHERE from_id = ? OR to_id = ?`, params: [id, id] },
    ])
    return true
  }

  async related(type: string, id: string, relation: string): Promise<Record<string, unknown>[]> {
    validateTypeName(type)
    validateEntityId(id)
    validateRelationName(relation)
    await this.ensure()
    const rows = await this.executor.all(
      `SELECT d.id, d.type, d.data FROM _rels r JOIN _data d ON d.id = r.to_id
       WHERE r.from_id = ? AND r.relation = ? ORDER BY r.created_at, d.id`,
      [id, relation]
    )
    return rows.map((r) => this.row(r))
  }

  /** The records that point at this one by a relation (the other end of {@link related}). */
  async relatedFrom(
    type: string,
    id: string,
    relation: string
  ): Promise<Record<string, unknown>[]> {
    validateTypeName(type)
    validateEntityId(id)
    validateRelationName(relation)
    await this.ensure()
    const rows = await this.executor.all(
      `SELECT d.id, d.type, d.data FROM _rels r JOIN _data d ON d.id = r.from_id
       WHERE r.to_id = ? AND r.relation = ? ORDER BY r.created_at, d.id`,
      [id, relation]
    )
    return rows.map((r) => this.row(r))
  }

  async relate(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string,
    metadata?: { matchMode?: 'exact' | 'fuzzy'; similarity?: number; matchedType?: string }
  ): Promise<void> {
    validateTypeName(fromType)
    validateEntityId(fromId)
    validateRelationName(relation)
    validateTypeName(toType)
    validateEntityId(toId)
    await this.ensure()
    await this.executor.all(
      `INSERT INTO _rels (from_id, relation, to_id, metadata, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(from_id, relation, to_id) DO UPDATE SET metadata = excluded.metadata`,
      [
        fromId,
        relation,
        toId,
        JSON.stringify({ fromType, toType, ...(metadata ?? {}) }),
        new Date().toISOString(),
      ]
    )
  }

  /**
   * Re-point every relationship naming `fromId` (either end) to `toId` in one
   * atomic batch; one that would duplicate an existing relationship is
   * deleted instead (collapsed). See gate-merge.ts.
   */
  async repoint(type: string, fromId: string, toId: string): Promise<RepointResult> {
    validateTypeName(type)
    validateEntityId(fromId)
    validateEntityId(toId)
    await this.ensure()
    const rows = await this.executor.all(
      `SELECT from_id, relation, to_id, metadata, created_at FROM _rels WHERE from_id = ? OR to_id = ?`,
      [fromId, fromId]
    )
    const moved: RelationshipChange[] = []
    const collapsed: RelationshipChange[] = []
    const statements: Array<{ sql: string; params: unknown[] }> = []
    const taken = new Set<string>()
    for (const r of rows) {
      const from = String(r['from_id'])
      const relation = String(r['relation'])
      const to = String(r['to_id'])
      const nf = from === fromId ? toId : from
      const nt = to === fromId ? toId : to
      const change: RelationshipChange = { from, relation, to }
      const key = `${nf}\u0000${relation}\u0000${nt}`
      const there = await this.executor.all(
        `SELECT 1 AS x FROM _rels WHERE from_id = ? AND relation = ? AND to_id = ?`,
        [nf, relation, nt]
      )
      const where = {
        sql: 'from_id = ? AND relation = ? AND to_id = ?',
        params: [from, relation, to],
      }
      if (there.length > 0 || taken.has(key)) {
        collapsed.push({
          ...change,
          row: { metadata: r['metadata'] ?? null, created_at: r['created_at'] },
        })
        statements.push({ sql: `DELETE FROM _rels WHERE ${where.sql}`, params: where.params })
      } else {
        taken.add(key)
        moved.push(change)
        statements.push({
          sql: `UPDATE _rels SET from_id = ?, to_id = ? WHERE ${where.sql}`,
          params: [nf, nt, ...where.params],
        })
      }
    }
    await this.executor.batch(statements)
    return { moved, collapsed }
  }

  /** Put back exactly what {@link repoint} changed, in one atomic batch. */
  async restoreRelationships(
    type: string,
    fromId: string,
    toId: string,
    result: RepointResult
  ): Promise<void> {
    validateTypeName(type)
    await this.ensure()
    const now = (c: RelationshipChange) => [
      c.from === fromId ? toId : c.from,
      c.relation,
      c.to === fromId ? toId : c.to,
    ]
    await this.executor.batch([
      ...result.moved.map((c) => ({
        sql: `UPDATE _rels SET from_id = ?, to_id = ? WHERE from_id = ? AND relation = ? AND to_id = ?`,
        params: [c.from, c.to, ...now(c)],
      })),
      ...result.collapsed.map((c) => ({
        sql: `INSERT OR IGNORE INTO _rels (from_id, relation, to_id, metadata, created_at) VALUES (?, ?, ?, ?, ?)`,
        params: [
          c.from,
          c.relation,
          c.to,
          c.row?.['metadata'] ?? null,
          c.row?.['created_at'] ?? new Date().toISOString(),
        ],
      })),
    ])
  }

  async unrelate(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string
  ): Promise<void> {
    validateTypeName(fromType)
    validateEntityId(fromId)
    validateRelationName(relation)
    validateTypeName(toType)
    validateEntityId(toId)
    await this.ensure()
    await this.executor.all(`DELETE FROM _rels WHERE from_id = ? AND relation = ? AND to_id = ?`, [
      fromId,
      relation,
      toId,
    ])
  }
}

/** Create a {@link SqliteProvider}. */
export function createSqliteProvider(options: SqliteProviderOptions): SqliteProvider {
  return new SqliteProvider(options)
}

/**
 * Key an existing SQLite database (one DatabaseDO or an earlier version
 * created): add the key column and indexes, then backfill the key of every
 * row of each keyed type. A key minted under several ids is held by the row
 * whose id is the keyed id (else the first by id); the others are reported.
 * Idempotent; never merges or deletes a row.
 */
export async function migrateSqliteSchema(
  executor: SqliteExecutor,
  options: { specs: readonly TypeIndexSpec[]; pageSize?: number }
): Promise<{ types: Record<string, KeyMigrationReport> }> {
  await bootstrapSqliteSchema(executor)
  const specs = specMap(options.specs)
  for (const field of new Set([...specs.values()].flatMap((s) => s.index ?? []))) {
    await executor.all(sqliteFieldIndexSQL(field))
  }
  const pageSize = options.pageSize ?? 1000
  const types: Record<string, KeyMigrationReport> = {}
  for (const spec of specs.values()) {
    if (!spec.key) continue
    validateTypeName(spec.type)
    const report: KeyMigrationReport = { keyed: 0, missingKey: [], duplicates: [] }
    const dupes = new Map<string, string[]>()
    for (const pass of [1, 2] as const) {
      let after = ''
      for (;;) {
        const page = await executor.all(
          `SELECT id, data FROM _data WHERE type = ? AND key IS NULL AND id > ? ORDER BY id LIMIT ?`,
          [spec.type, after, pageSize]
        )
        if (page.length === 0) break
        for (const row of page) {
          const id = String(row['id'])
          const data = parseData(row['data'])
          const key = keyValue(spec.key, data)
          if (!key) {
            if (pass === 1) report.missingKey.push(id)
            continue
          }
          const isKeyedId =
            id ===
            keyedId(
              spec.type,
              spec.key.map((f) => data[f])
            )
          if ((pass === 1) !== isKeyedId) continue
          const set = await executor.all(
            `UPDATE _data SET key = ? WHERE id = ? AND key IS NULL
               AND NOT EXISTS (SELECT 1 FROM _data t WHERE t.type = ? AND t.key = ?)
             RETURNING id`,
            [key, id, spec.type, key]
          )
          if (set.length > 0) report.keyed++
          else dupes.set(key, [...(dupes.get(key) ?? []), id])
        }
        after = String(page[page.length - 1]!['id'])
      }
    }
    for (const [key, ids] of dupes) {
      const holder = await executor.all(`SELECT id FROM _data WHERE type = ? AND key = ? LIMIT 1`, [
        spec.type,
        key,
      ])
      report.duplicates.push({
        key,
        keptId: String(holder[0]?.['id'] ?? ''),
        duplicateIds: [...ids].sort(),
      })
    }
    types[spec.type] = report
  }
  return { types }
}

/** The D1 adapter: the SQLite store over a D1 binding (`createD1Provider(env.DB)`). */
export function createD1Provider(db: D1DatabaseLike): SqliteProvider {
  return new SqliteProvider({ executor: createD1Executor(db) })
}

/** The SQLite store inside a Durable Object, over its own storage (`ctx.storage`). */
export function createDurableObjectSqliteProvider(
  storage: DurableObjectStorageLike
): SqliteProvider {
  return new SqliteProvider({ executor: createDurableObjectSqlExecutor(storage) })
}
