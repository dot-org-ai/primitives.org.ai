/**
 * Configurable Storage Modes Tests (row | packed | columnar | ring | epoch-drop | chunked embeddings)
 *
 * Uses real `node:sqlite` (`DatabaseSync`) wrapped in the DO `SqlStorage` interface
 * to verify schema shape (`WITHOUT ROWID`), full CRUD/rel/traverse/query/event/embedding
 * parity, range splitting, zone-map pruning, column projection, ring-buffer overwrite,
 * zero-write `epoch-drop` GC, and chunked `Float32Array` embeddings.
 */

// @ts-expect-error - node:sqlite is built into Node 22.5+ but absent in pinned @types/node
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { createDOSqliteAdapter } from '../src/do-sqlite-adapter.js'
import { DatabaseDO, type MockDurableObjectState, type SqlStorage } from '../src/worker.js'
import {
  canBlockContainId,
  canBlockMatchWhere,
  cosineSimilarityChunkSlot,
  decodeColumnBlock,
  encodeColumnBlock,
  materializeBlockRows,
  packVectorsFloat32,
  readVectorFromChunk,
  splitPackedPage,
} from '../src/worker/storage-modes.js'

interface SqlMetrics {
  rowsWritten: number
  rowsRead: number
  execCount: number
  queries: string[]
}

function createSqliteDO(
  env: Record<string, unknown> = {},
  options?: { preSeedLegacySchema?: boolean }
) {
  const db = new DatabaseSync(':memory:')
  const metrics: SqlMetrics = { rowsWritten: 0, rowsRead: 0, execCount: 0, queries: [] }

  if (options?.preSeedLegacySchema) {
    // Simulate a pre-Pack-2 database (schema_rev='2', WITH rowid tables).
    db.exec(`
      CREATE TABLE _data (id TEXT PRIMARY KEY, type TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE _rels (from_id TEXT NOT NULL, relation TEXT NOT NULL, to_id TEXT NOT NULL, metadata TEXT, created_at TEXT NOT NULL, PRIMARY KEY(from_id, relation, to_id));
      CREATE TABLE _meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE _events (id TEXT PRIMARY KEY, event TEXT NOT NULL, actor TEXT, object TEXT, data TEXT, result TEXT, previous_data TEXT, timestamp TEXT NOT NULL);
      CREATE TABLE _embeddings (id TEXT PRIMARY KEY, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, model TEXT NOT NULL, vector TEXT NOT NULL, content_hash TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, source TEXT, UNIQUE(entity_type, entity_id));
      INSERT INTO _meta (key, value) VALUES ('version', '1'), ('schema_rev', '2');
      INSERT INTO _data (id, type, data, created_at, updated_at) VALUES ('legacy-1', 'Note', '{"title":"Keep me"}', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    `)
  }

  const sql: SqlStorage = {
    exec(query: string, ...params: unknown[]) {
      metrics.execCount++
      metrics.queries.push(query.trim().slice(0, 120))
      const trimmed = query.trim().toUpperCase()
      const isRead =
        trimmed.startsWith('SELECT') || trimmed.startsWith('PRAGMA') || trimmed.startsWith('WITH')
      const isDdl =
        trimmed.startsWith('CREATE') || trimmed.startsWith('ALTER') || trimmed.startsWith('DROP')

      if (params.length === 0 && !isRead) {
        const before = db.prepare('SELECT total_changes() AS c').get() as { c: number }
        db.exec(query)
        const after = db.prepare('SELECT total_changes() AS c').get() as { c: number }
        if (!isDdl) metrics.rowsWritten += after.c - before.c
        return {
          toArray: () => [],
          rowsWritten: isDdl ? 0 : after.c - before.c,
        } as { toArray(): unknown[]; rowsWritten: number }
      }

      const stmt = db.prepare(query)
      const bindParams = params as Array<string | number | bigint | Uint8Array | null>
      if (isRead) {
        const rows = stmt.all(...bindParams)
        metrics.rowsRead += Math.max(1, rows.length)
        return { toArray: () => rows }
      }
      const res = stmt.run(...bindParams)
      const changes = Number(res.changes ?? 0)
      if (!isDdl) metrics.rowsWritten += changes
      return {
        toArray: () => [],
        rowsWritten: changes,
      } as { toArray(): unknown[]; rowsWritten: number }
    },
  }

  const state: MockDurableObjectState = {
    waitUntil() {},
    id: { toString: () => 'test-do', equals: () => true, name: 'test-do' },
    storage: {
      sql,
      transactionSync<T>(run: () => T): T {
        db.exec('BEGIN')
        try {
          const out = run()
          db.exec('COMMIT')
          return out
        } catch (err) {
          db.exec('ROLLBACK')
          throw err
        }
      },
    },
  }

  const doInstance = new DatabaseDO(state, env)
  const req = (path: string, init?: RequestInit) =>
    doInstance.fetch(new Request(`https://do.test${path}`, init))
  const json = (path: string, body: unknown, method = 'POST', headers?: Record<string, string>) =>
    req(path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(headers ?? {}) },
      body: JSON.stringify(body),
    })

  /** Simulate a cold wake on the exact same SQLite database. */
  const coldWake = (nextEnv: Record<string, unknown> = env) => new DatabaseDO(state, nextEnv)

  return { db, sql, state, metrics, doInstance, req, json, coldWake }
}

function createAdapterForDO(
  doInstance: DatabaseDO,
  options: Omit<Parameters<typeof createDOSqliteAdapter>[0], 'namespace'> = {}
) {
  const stub = {
    fetch: (input: string | Request, init?: RequestInit) =>
      doInstance.fetch(input instanceof Request ? input : new Request(input, init)),
  }
  const namespace = {
    idFromName: () => ({ toString: () => 'shard' }),
    get: () => stub,
  }
  return createDOSqliteAdapter({ namespace, sharding: 'unsharded', ...options })
}

describe('storage-modes pure helpers', () => {
  it('splits packed pages at byte boundaries while preserving existing min_id', () => {
    const entries: Record<string, { d: Record<string, unknown>; c: string; u: string; s: number }> = {}
    for (let i = 0; i < 20; i++) {
      const id = `doc-${String(i).padStart(3, '0')}`
      entries[id] = {
        d: { title: `Title ${i}`, body: 'x'.repeat(120) },
        c: '2026-01-01T00:00:00.000Z',
        u: '2026-01-01T00:00:00.000Z',
        s: i,
      }
    }
    const pages = splitPackedPage('', entries, 1024)
    expect(pages.length).toBeGreaterThan(2)
    expect(pages[0]!.min_id).toBe('')
    for (let i = 1; i < pages.length; i++) {
      expect(pages[i]!.min_id > pages[i - 1]!.min_id).toBe(true)
    }
    const allKeys = pages.flatMap((p) => p.keys)
    expect(allKeys).toEqual(Object.keys(entries).sort())
  })

  it('prunes columnar blocks soundly using min/max/distinct zone maps', () => {
    const blockA = encodeColumnBlock([
      {
        id: 'a-1',
        type: 'Order',
        data: { region: 'us-east', amount: 10, paid: true },
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
        seq: 1,
      },
      {
        id: 'a-2',
        type: 'Order',
        data: { region: 'us-west', amount: 50, paid: false },
        created_at: '2026-01-02T00:00:00.000Z',
        updated_at: '2026-01-02T00:00:00.000Z',
        seq: 2,
      },
    ])
    const blockB = encodeColumnBlock([
      {
        id: 'b-1',
        type: 'Order',
        data: { region: 'eu-west', amount: 500, paid: true },
        created_at: '2026-02-01T00:00:00.000Z',
        updated_at: '2026-02-01T00:00:00.000Z',
        seq: 3,
      },
    ])

    expect(canBlockMatchWhere(blockA.zoneMap, { amount: { $gt: 200 } })).toBe(false)
    expect(canBlockMatchWhere(blockB.zoneMap, { amount: { $gt: 200 } })).toBe(true)
    expect(canBlockMatchWhere(blockA.zoneMap, { region: 'eu-west' })).toBe(false)
    expect(canBlockMatchWhere(blockB.zoneMap, { region: 'eu-west' })).toBe(true)
    expect(canBlockMatchWhere(blockB.zoneMap, { paid: false })).toBe(false)
    expect(canBlockContainId(blockA.zoneMap, 'b-1')).toBe(false)
    expect(canBlockContainId(blockB.zoneMap, 'b-1')).toBe(true)

    const projected = materializeBlockRows(decodeColumnBlock(blockA.columnsBlob), 'Order', ['region'])
    expect(projected[0]!.data).toEqual({ region: 'us-east' })
    expect(projected[1]!.data).toEqual({ region: 'us-west' })
  })

  it('packs and scores Float32Array vectors without loss of ranking', () => {
    const dims = 8
    const v1 = [1, 0, 0, 0, 0, 0, 0, 0]
    const v2 = [0, 1, 0, 0, 0, 0, 0, 0]
    const blob = packVectorsFloat32([v1, v2], dims)
    expect(blob.byteLength).toBe(2 * dims * 4)
    expect(readVectorFromChunk(blob, 0, dims)).toEqual(v1)
    expect(cosineSimilarityChunkSlot(v1, blob, 0, dims)).toBeCloseTo(1, 5)
    expect(cosineSimilarityChunkSlot(v1, blob, 1, dims)).toBeCloseTo(0.5, 5)
  })
})

describe('DatabaseDO lean row mode (WITHOUT ROWID)', () => {
  it('creates fresh core tables as WITHOUT ROWID and preserves W2 index pruning', async () => {
    const { req, json } = createSqliteDO()
    await json('/data', { id: 'p1', type: 'Post', data: { title: 'Hello' } })

    const meta = (await (await req('/meta/storage')).json()) as {
      config: { storageMode: string }
      schemaFlags: { hasDataRowid: boolean; hasDataSeq: boolean; hasEventsRowid: boolean }
      tables: Array<{ name: string; withoutRowid: boolean }>
    }
    expect(meta.config.storageMode).toBe('row')
    expect(meta.schemaFlags.hasDataRowid).toBe(false)
    expect(meta.schemaFlags.hasDataSeq).toBe(true)
    expect(meta.schemaFlags.hasEventsRowid).toBe(false)

    const byName = new Map(meta.tables.map((t) => [t.name, t.withoutRowid]))
    expect(byName.get('_data')).toBe(true)
    expect(byName.get('_rels')).toBe(true)
    expect(byName.get('_events')).toBe(true)
    expect(byName.get('_embeddings')).toBe(true)
    expect(byName.get('_meta')).toBe(true)
    expect(byName.get('_subscriptions')).toBe(true)

    const indexes = (await (await req('/meta/indexes')).json()) as Array<{ name: string }>
    const names = indexes.map((i) => i.name)
    expect(names).toContain('idx_data_type')
    expect(names).toContain('idx_data_created_at')
    expect(names).toContain('idx_rels_to_id_relation')
    expect(names).not.toContain('idx_rels_from_id_relation')
    expect(names).not.toContain('idx_embeddings_entity')
    expect(names).not.toContain('idx_embeddings_type')
  })

  it('safely upgrades legacy rowid schema_rev=2 DBs without corrupting data', async () => {
    const { req, json, coldWake } = createSqliteDO({}, { preSeedLegacySchema: true })
    const res = await req('/data/legacy-1')
    expect(res.status).toBe(200)
    expect((await res.json()) as { data: { title: string } }).toMatchObject({
      id: 'legacy-1',
      data: { title: 'Keep me' },
    })

    const meta = (await (await req('/meta/storage')).json()) as {
      schemaFlags: { hasDataRowid: boolean; hasEventsRowid: boolean }
    }
    expect(meta.schemaFlags.hasDataRowid).toBe(true)
    expect(meta.schemaFlags.hasEventsRowid).toBe(true)

    // Subsequent inserts & cold wake ordering continue working cleanly.
    const insertRes = await json('/data', { id: 'legacy-2', type: 'Note', data: { title: 'New' } })
    expect(insertRes.status).toBe(200)
    const woke = coldWake()
    const listRes = await woke.fetch(new Request('https://do.test/query/list?type=Note'))
    const rows = (await listRes.json()) as Array<{ id: string }>
    expect(rows.map((r) => r.id)).toEqual(['legacy-1', 'legacy-2'])
  })

  it('preserves insertion order on WITHOUT ROWID _data even for tight same-ms inserts', async () => {
    const { json, req } = createSqliteDO()
    for (let i = 0; i < 12; i++) {
      await json('/data', { id: `p${i}`, type: 'Post', data: { n: i } })
    }
    const listRes = await req('/query/list?type=Post')
    const rows = (await listRes.json()) as Array<{ id: string }>
    expect(rows.map((r) => r.id)).toEqual(Array.from({ length: 12 }, (_, i) => `p${i}`))
  })
})

describe('DatabaseDO packed (blobr64x) mode + ring _events + chunked _embeddings', () => {
  it('supports full CRUD, range splitting, forward packed rels, and lean WITHOUT ROWID reverse rels', async () => {
    const { req, json, db, coldWake } = createSqliteDO({
      DATABASE_STORAGE_MODE: 'packed',
      DATABASE_PAGE_SIZE_BYTES: 1024,
      DATABASE_EVENTS_RING_CAPACITY: 5,
    })

    // Batch-insert 30 entities + forward rels (should range-split across multiple pages).
    const things = Array.from({ length: 30 }, (_, i) => ({
      id: `doc-${String(i).padStart(3, '0')}`,
      type: 'Doc',
      data: { title: `Doc ${i}`, body: 'a'.repeat(80), tag: i % 2 === 0 ? 'even' : 'odd' },
    }))
    things.push({ id: 'hub-1', type: 'Hub', data: { name: 'Main Hub' } as never } as never)
    const rels = Array.from({ length: 10 }, (_, i) => ({
      from_id: `doc-${String(i).padStart(3, '0')}`,
      relation: 'belongsTo',
      to_id: 'hub-1',
      metadata: { slot: i },
    }))

    const batchRes = await json('/batch/commit', { things, rels })
    expect(batchRes.status).toBe(200)
    expect(await batchRes.json()).toEqual({
      thingsInserted: 31,
      actionsInserted: 0,
      relsInserted: 10,
    })

    // Verify range-split pages exist and reverse rels are in lean WITHOUT ROWID _rels_rev (NOT packed).
    const pages = db.prepare('SELECT min_id FROM _data_pages WHERE type = ? ORDER BY min_id').all('Doc')
    expect(pages.length).toBeGreaterThan(2)

    const revSchema = db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = '_rels_rev'")
      .get() as { sql: string }
    expect(revSchema.sql).toMatch(/WITHOUT\s+ROWID/i)
    const revCount = db.prepare('SELECT COUNT(*) AS c FROM _rels_rev').get() as { c: number }
    expect(revCount.c).toBe(10)

    // Cold wake preserves everything and serves point reads + forward/reverse traversals.
    const woke = coldWake()
    const got = (await (
      await woke.fetch(
        new Request('https://do.test/data/doc-005', { headers: { 'X-Entity-Type': 'Doc' } })
      )
    ).json()) as { id: string; data: { title: string } }
    expect(got.data.title).toBe('Doc 5')

    const fwd = (await (
      await woke.fetch(new Request('https://do.test/traverse?from_id=doc-005&relation=belongsTo&includeMetadata=true'))
    ).json()) as Array<{ id: string; $rel?: { slot: number } }>
    expect(fwd).toHaveLength(1)
    expect(fwd[0]!.id).toBe('hub-1')
    expect(fwd[0]!.$rel?.slot).toBe(5)

    const rev = (await (
      await woke.fetch(new Request('https://do.test/traverse?to_id=hub-1&relation=belongsTo&direction=in'))
    ).json()) as Array<{ id: string }>
    expect(rev).toHaveLength(10)

    // Update, search, list, delete parity.
    await woke.fetch(
      new Request('https://do.test/data/doc-005', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: { title: 'Updated Doc 5' } }),
      })
    )
    const searchRes = (await (
      await woke.fetch(
        new Request('https://do.test/query/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'Doc', query: 'Updated Doc 5' }),
        })
      )
    ).json()) as Array<{ id: string }>
    expect(searchRes.map((r) => r.id)).toEqual(['doc-005'])

    // Ring buffer keeps at most 5 events with 0 GC deletes!
    for (let i = 0; i < 8; i++) {
      await json('/events', { event: `custom.tick`, object: `Doc/${i}`, data: { i } })
    }
    const ringCount = db.prepare('SELECT COUNT(*) AS c FROM _events_ring').get() as { c: number }
    expect(ringCount.c).toBe(5)
    const gcRes = (await (await json('/events/gc', {})).json()) as {
      mode: string
      gcWrites: number
    }
    expect(gcRes).toEqual({ mode: 'ring', droppedEpochs: 0, rowsFreed: 0, gcWrites: 0 })

    // Delete removes entity + both forward & reverse edges cleanly.
    const delRes = await req('/data/doc-005', { method: 'DELETE' })
    expect(await delRes.json()).toEqual({ deleted: true })
    expect((await req('/data/doc-005')).status).toBe(404)
    const revAfter = (await (
      await req('/traverse?to_id=hub-1&relation=belongsTo&direction=in')
    ).json()) as Array<{ id: string }>
    expect(revAfter).toHaveLength(9)
  })

  it('packs embeddings into chunked Float32Array BLOB pages and supports semantic + hybrid search', async () => {
    const { db, json, req } = createSqliteDO({
      DATABASE_STORAGE_MODE: 'packed',
      DATABASE_EMBEDDING_CHUNK_SIZE: 4,
    })

    const docs = [
      { id: 'd1', title: 'Machine learning neural networks' },
      { id: 'd2', title: 'Italian pasta cooking recipes' },
      { id: 'd3', title: 'TypeScript programming software' },
      { id: 'd4', title: 'SQL database query optimization' },
      { id: 'd5', title: 'Deep artificial intelligence algorithms' },
    ]
    for (const d of docs) {
      await json('/data', { id: d.id, type: 'Article', data: { title: d.title } })
    }

    const genRes = await json('/embeddings/generate', { type: 'Article' })
    expect(genRes.status).toBe(200)
    expect(await genRes.json()).toEqual({ generated: 5, errors: 0 })

    // 5 vectors with chunk size 4 -> exactly 2 BLOB chunk rows (not 5 or 15 rows!).
    const chunks = db
      .prepare('SELECT chunk_id, count, dims, length(vectors) AS bytes FROM _embedding_chunks WHERE entity_type = ? ORDER BY chunk_id')
      .all('Article') as Array<{ chunk_id: number; count: number; dims: number; bytes: number }>
    expect(chunks).toHaveLength(2)
    expect(chunks[0]).toMatchObject({ chunk_id: 0, count: 4, dims: 768, bytes: 4 * 768 * 4 })
    expect(chunks[1]).toMatchObject({ chunk_id: 1, count: 1, dims: 768, bytes: 1 * 768 * 4 })

    const semRes = (await (
      await json('/search/semantic', { type: 'Article', query: 'machine learning ai', limit: 2 })
    ).json()) as Array<{ id: string; $score: number }>
    expect(semRes).toHaveLength(2)
    expect(['d1', 'd5']).toContain(semRes[0]!.id)

    const hybRes = (await (
      await json('/search/hybrid', { type: 'Article', query: 'pasta cooking', limit: 2 })
    ).json()) as Array<{ id: string; $rrfScore: number }>
    expect(hybRes[0]!.id).toBe('d2')

    const listed = (await (await req('/embeddings?entity_type=Article')).json()) as Array<{
      entity_id: string
      vector: number[]
    }>
    expect(listed).toHaveLength(5)
    expect(listed[0]!.vector).toHaveLength(768)

    // Deleting an entity removes its vector slot from the chunk BLOB.
    await req('/data/d1', { method: 'DELETE' })
    const listedAfter = (await (await req('/embeddings?entity_type=Article')).json()) as Array<{
      entity_id: string
    }>
    expect(listedAfter).toHaveLength(4)
  })
})

describe('DatabaseDO columnar mode (zone-map pruning & projection)', () => {
  it('packs records into _col_blocks, skips non-matching blocks, and projects requested fields', async () => {
    const { db, json, req, metrics } = createSqliteDO({
      DATABASE_STORAGE_MODE: 'columnar',
      DATABASE_BLOCK_ROWS: 50,
    })

    // 4 blocks of 50 rows each: block 0 amount 0..49, block 1 50..99, block 2 100..149, block 3 150..199.
    const things = Array.from({ length: 200 }, (_, i) => ({
      id: `ord-${String(i).padStart(4, '0')}`,
      type: 'Order',
      data: {
        amount: i,
        region: i < 100 ? 'us' : 'eu',
        payload: 'p'.repeat(60),
      },
    }))
    const commitRes = await json('/batch/commit', { things })
    expect(commitRes.status).toBe(200)
    expect(await commitRes.json()).toEqual({
      thingsInserted: 200,
      actionsInserted: 0,
      relsInserted: 0,
    })

    const blocks = db
      .prepare('SELECT block_id, row_count FROM _col_blocks WHERE type = ? ORDER BY block_id')
      .all('Order') as Array<{ block_id: number; row_count: number }>
    expect(blocks).toHaveLength(4)

    // Query matching ONLY block 3 (amount >= 175) with column projection.
    metrics.queries.length = 0
    metrics.rowsRead = 0
    const res = await json('/query/list', {
      type: 'Order',
      where: { amount: { $gte: 175 }, region: 'eu' },
      fields: ['amount'],
    })
    expect(res.status).toBe(200)
    const rows = (await res.json()) as Array<{ id: string; data: Record<string, unknown> }>
    expect(rows).toHaveLength(25)
    expect(rows[0]!.data).toEqual({ amount: 175 })
    expect(rows[0]!.data['payload']).toBeUndefined()

    // Confirm ONLY 1 columns_blob read occurred (blocks 0, 1, 2 skipped via zone map!).
    const blobReads = metrics.queries.filter((q) => q.includes('SELECT columns_blob FROM _col_blocks'))
    expect(blobReads).toHaveLength(1)

    // Point lookup & update/delete parity.
    const getRes = (await (await req('/data/ord-0180')).json()) as {
      id: string
      data: { amount: number }
    }
    expect(getRes.data.amount).toBe(180)
    await json('/data/ord-0180', { data: { amount: 999 } }, 'PATCH')
    const updated = (await (await req('/data/ord-0180')).json()) as { data: { amount: number } }
    expect(updated.data.amount).toBe(999)
    await req('/data/ord-0180', { method: 'DELETE' })
    expect((await req('/data/ord-0180')).status).toBe(404)
  })
})

describe('DatabaseDO epoch-drop GC mode & DOSqliteAdapter integration', () => {
  it('rotates epochs and drops expired tables with 0 GC row writes', async () => {
    const { db, json, req } = createSqliteDO({
      DATABASE_STORAGE_MODE: 'packed',
      DATABASE_EVENTS_GC_MODE: 'epoch-drop',
      DATABASE_EVENTS_RING_CAPACITY: 4,
      DATABASE_EVENTS_MAX_EPOCHS: 2,
    })

    for (let i = 0; i < 12; i++) {
      await json('/events', { event: 'job.step', object: `Job/${i}`, data: { step: i } })
    }

    const epochTables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '_events_e%' ORDER BY name")
      .all() as Array<{ name: string }>
    // Active epoch 2 + retained epoch 1; epoch 0 auto-dropped with DROP TABLE!
    expect(epochTables.map((t) => t.name)).toEqual(['_events_e1', '_events_e2'])

    const gcRes = (await (await json('/events/gc', {})).json()) as {
      mode: string
      gcWrites: number
    }
    expect(gcRes.mode).toBe('epoch-drop')
    expect(gcRes.gcWrites).toBe(0)

    const listed = (await (await req('/events?limit=20')).json()) as Array<{ event: string }>
    expect(listed.length).toBe(8)
  })

  it('configures DatabaseDO via DOSqliteAdapter headers and preserves queryActions/vectorSearch/rel parity', async () => {
    const { doInstance, req } = createSqliteDO()
    const adapter = createAdapterForDO(doInstance, {
      storageMode: 'packed',
      collectionModes: { Metric: 'columnar' },
      blockRows: 4,
    })

    await adapter.create('User', 'u1', { name: 'Alice' })
    await adapter.create('User', 'u2', { name: 'Bob' })
    await adapter.relate('User', 'u1', 'follows', 'User', 'u2')
    await adapter.recordAction({ verb: 'follow', subject: 'u1', object: 'u2', status: 'completed' })
    await adapter.commitBatch({
      things: Array.from({ length: 6 }, (_, i) => ({
        id: `m-${i}`,
        type: 'Metric',
        data: { value: i * 10 },
      })),
    })

    const meta = (await (await req('/meta/storage')).json()) as {
      config: { storageMode: string; collectionModes: Record<string, string> }
    }
    expect(meta.config.storageMode).toBe('packed')
    expect(meta.config.collectionModes).toEqual({ Metric: 'columnar' })

    expect((await adapter.related('User', 'u1', 'follows')).map((r) => r['$id'])).toEqual(['u2'])
    expect((await adapter.reverseRelated('User', 'u2', 'follows')).map((r) => r['$id'])).toEqual(['u1'])
    expect((await adapter.queryActions({ verb: 'follow' })).map((a) => a.object)).toEqual(['u2'])
    expect(await adapter.list('Metric', { where: { value: { $gte: 40 } } })).toHaveLength(2)
  })
})
