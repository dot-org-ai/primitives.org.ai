/**
 * SQLite: one store for D1, a Durable Object and local SQLite, with declared
 * keys and indexed fields as real indexes.
 *
 * The benchmark's worst SQLite shape was the natural-key upsert: 29,000 rows
 * read per upsert at 100x on D1, because the find was json_extract over every
 * row of the type. Each suite below runs the shared store through one
 * executor (a D1 binding, a Durable Object's storage.sql, node:sqlite) over a
 * real SQLite database and asserts on the query plan: an index probe
 * (SEARCH ... USING INDEX) where the old shape scanned the type.
 */

import { describe, it, expect, beforeAll } from 'vitest'
import {
  createSqliteProvider,
  createD1Executor,
  createDurableObjectSqlExecutor,
  createSyncSqliteExecutor,
  migrateSqliteSchema,
  type SqliteExecutor,
  type SqliteProvider,
  type D1DatabaseLike,
} from '../src/sqlite-store.js'
import { DatabaseDO } from '../src/worker.js'
import type { MockDurableObjectState } from '../src/worker.js'
import type { TypeIndexSpec } from '../src/store-indexes.js'
import {
  nodeSqliteDatabase,
  sqlStorage,
  d1Binding,
  type NodeSqliteDatabase,
} from './helpers/local-stores.js'

const PRODUCTS = 2000
const KINDS = 20
const SPECS: TypeIndexSpec[] = [{ type: 'Product', key: ['vendor', 'slug'], index: ['kind'] }]

/** Records every SELECT the store issues, so a test can read its plan. */
function recording(inner: SqliteExecutor) {
  const seen: Array<{ sql: string; params: unknown[] }> = []
  const executor: SqliteExecutor = {
    all: (sql, params) => {
      if (/^\s*select\b/i.test(sql)) seen.push({ sql, params: [...(params ?? [])] })
      return inner.all(sql, params)
    },
    batch: (statements) => inner.batch(statements),
  }
  return { executor, seen, reset: () => void seen.splice(0) }
}

/** The query plan of one statement, one line per step. */
function plan(db: NodeSqliteDatabase, sql: string, params: unknown[]): string {
  const rows = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as Array<{ detail: string }>
  return rows.map((r) => r.detail).join('\n')
}

const EXECUTORS: Array<[string, (db: NodeSqliteDatabase) => SqliteExecutor]> = [
  ['a D1 binding', (db) => createD1Executor(d1Binding(db) as unknown as D1DatabaseLike)],
  ['a Durable Object storage.sql', (db) => createDurableObjectSqlExecutor({ sql: sqlStorage(db) })],
  ['node:sqlite', (db) => createSyncSqliteExecutor(db)],
]

for (const [name, make] of EXECUTORS) {
  describe(`SQLite store over ${name}`, () => {
    let db: NodeSqliteDatabase
    let rec: ReturnType<typeof recording>
    let store: SqliteProvider

    beforeAll(async () => {
      db = await nodeSqliteDatabase()
      rec = recording(make(db))
      store = createSqliteProvider({ executor: rec.executor })
      await store.declareIndexes(SPECS)
      for (let i = 0; i < PRODUCTS; i++) {
        await store.create('Product', `p-${i}`, {
          vendor: `v${i % 20}.com`,
          slug: `s-${i}`,
          kind: `k${i % KINDS}`,
        })
      }
      for (let n = 0; n < 10; n++) await store.create('Noun', `noun-${n}`, { name: `Noun ${n}` })
      for (let i = 0; i < PRODUCTS; i++) {
        await store.relate('Product', `p-${i}`, 'actsOn', 'Noun', `noun-${i % 10}`)
        // Many rows point at noun-0 by another relation.
        if (i < 1000) await store.relate('Product', `p-${i}`, 'mentions', 'Noun', 'noun-0')
      }
      db.exec('ANALYZE')
    }, 60_000)

    it('finds by key with one index probe; the old find scanned the type', async () => {
      // Before: the benchmark's generic upsert found by json_extract over every row of the type.
      const before = plan(
        db,
        `SELECT id FROM _data WHERE type = ? AND json_extract(data, '$.vendor') = ? AND json_extract(data, '$.slug') = ?`,
        ['Product', 'v4.com', 's-1224']
      )
      // Either plan reads every row of the type.
      expect(before).toMatch(/SCAN _data|USING INDEX idx_data_type \(type=\?\)/)
      rec.reset()
      const found = await store.findByKey('Product', { vendor: 'V4.com', slug: 'S 1224' })
      expect(found?.$id).toBe('p-1224')
      const q = rec.seen.at(-1)!
      expect(plan(db, q.sql, q.params)).toMatch(
        /SEARCH _data USING INDEX idx_data_type_key \(type=\? AND key=\?\)/
      )
    })

    it('a second record with the same key is the first one: find, never a duplicate', async () => {
      const again = await store.create('Product', 'another-id', {
        vendor: 'v4.com',
        slug: 's-1224',
        kind: 'k4',
      })
      expect(again.$id).toBe('p-1224')
      expect(await store.get('Product', 'another-id')).toBeNull()
      await expect(
        store.update('Product', 'p-1', { vendor: 'v4.com', slug: 's-1224' })
      ).rejects.toThrow(/already exists/)
    })

    it('an equality filter on an indexed field is an index range, and returns every match', async () => {
      rec.reset()
      const rows = await store.list('Product', { where: { kind: 'k7' } })
      expect(rows).toHaveLength(PRODUCTS / KINDS)
      const q = rec.seen.at(-1)!
      expect(plan(db, q.sql, q.params)).toMatch(
        /SEARCH _data USING INDEX idx_data_f_kind_\w+ \(type=\? AND <expr>=\?\)/
      )
    })

    it('reads relationships from either end by relation through an index', async () => {
      rec.reset()
      const products = await store.relatedFrom('Noun', 'noun-0', 'actsOn')
      expect(products).toHaveLength(PRODUCTS / 10)
      const q = rec.seen.at(-1)!
      expect(plan(db, q.sql, q.params)).toMatch(
        /SEARCH r USING (COVERING )?INDEX idx_rels_to_id_relation \(to_id=\? AND relation=\?\)/
      )
      expect((await store.related('Product', 'p-3', 'actsOn')).map((n) => n.$id)).toEqual([
        'noun-3',
      ])
    })
  })
}

describe('SQLite store: databases DatabaseDO wrote', () => {
  it('opens a DatabaseDO database and keys it; DatabaseDO creates the key column too', async () => {
    const db = await nodeSqliteDatabase()
    // DatabaseDO before the key column: its old _data table and a few records.
    db.exec(`CREATE TABLE _data (id TEXT PRIMARY KEY, type TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`)
    const insert = db.prepare(
      `INSERT INTO _data (id, type, data, created_at, updated_at) VALUES (?, ?, ?, 'x', 'x')`
    )
    insert.run('noun_contact', 'Noun', JSON.stringify({ id: 'CONTACT', name: 'Contact' }))
    insert.run('Contact', 'Noun', JSON.stringify({ id: 'Contact', name: 'Contact, again' }))
    insert.run('noun-x', 'Noun', JSON.stringify({ name: 'No key' }))

    // DatabaseDO itself, over the same database, adds the column.
    const state: MockDurableObjectState = {
      waitUntil: () => {},
      id: { toString: () => 'x', equals: () => true, name: 'x' },
      storage: { sql: sqlStorage(db) },
    }
    const object = new DatabaseDO(state, {})
    const res = await object.fetch(
      new Request('https://do.test/data', {
        method: 'POST',
        body: JSON.stringify({
          type: 'Noun',
          id: 'noun_email',
          data: { id: 'Email', name: 'Email' },
        }),
      })
    )
    expect(res.ok).toBe(true)
    const columns = db.prepare(`PRAGMA table_info(_data)`).all() as Array<{ name: string }>
    expect(columns.map((c) => c.name)).toContain('key')

    const executor = createSyncSqliteExecutor(db)
    const report = await migrateSqliteSchema(executor, { specs: [{ type: 'Noun', key: ['id'] }] })
    expect(report.types['Noun']).toEqual({
      keyed: 2,
      missingKey: ['noun-x'],
      duplicates: [{ key: 'contact', keptId: 'noun_contact', duplicateIds: ['Contact'] }],
    })
    const store = createSqliteProvider({ executor })
    await store.declareIndexes([{ type: 'Noun', key: ['id'] }])
    expect((await store.findByKey('Noun', 'email'))?.['name']).toBe('Email')
  })
})
