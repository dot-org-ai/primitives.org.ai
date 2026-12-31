/**
 * Comprehensive real node:sqlite parity verification & billing-accurate benchmark
 * for Pack-1 (`digital-objects` storage modes: baseline | row | packed | columnar,
 * actionGcMode: table | ring | epoch-drop, and DurableOwner batchFrameMode + epoch-drop).
 *
 * Uses Node.js built-in `node:sqlite` (SQLite 3.54.1 with jsonb() support) and inspects
 * `sqlite_master` + `EXPLAIN` / index counts to compute exact Cloudflare DO SQLite billed
 * writes:
 *   - rowid table + TEXT/non-INTEGER PK: 2 writes (table + PK autoindex)
 *   - rowid table + INTEGER PRIMARY KEY: 1 write
 *   - WITHOUT ROWID table: 1 write
 *   - each secondary index (CREATE INDEX or UNIQUE constraint): +1 write
 *   - DELETE: (base + N_secondary_idx) per row deleted (via changes())
 *   - DROP TABLE: 0 billed rows written
 *
 * Run:
 *   node packages/digital-objects/bench-storage-modes.mjs
 */

import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { registerHooks } from 'node:module'
import { performance } from 'node:perf_hooks'

// Provide a minimal cloudflare:workers shim so we can exercise the exact compiled DurableOwner!
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'cloudflare:workers') {
      return {
        shortCircuit: true,
        url: 'data:text/javascript,' + encodeURIComponent(
          `export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }`
        ),
      }
    }
    return nextResolve(specifier, context)
  },
})

const { NS } = await import('./dist/ns.js')
const { DurableOwner } = await import('./dist/durable-worker.js')
const { ZERO } = await import('./dist/durable-contract.js')
const { headAt } = await import('./dist/durable-values.js')

// ==================== Exact Cloudflare DO SQLite Billing Adapter ====================

function createMeteredSqliteState(dbPath = ':memory:', opts = {}) {
  const db = new DatabaseSync(dbPath)
  const disableJsonb = opts.disableJsonb === true
  const stats = {
    statements: 0,
    rowsWritten: 0,
    rowsRead: 0,
    bytesRead: 0,
    ddlDrops: 0,
  }

  function resetStats() {
    stats.statements = 0
    stats.rowsWritten = 0
    stats.rowsRead = 0
    stats.bytesRead = 0
    stats.ddlDrops = 0
  }

  // Inspect actual SQLite schema to compute exact write amplification per table
  function tableWriteFactor(tableName, operation) {
    const row = db
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`)
      .get(tableName)
    if (!row || !row.sql) return 1
    const ddl = row.sql
    const isWithoutRowid = /WITHOUT\s+ROWID/i.test(ddl)
    const isIntegerPK = /\bINTEGER\s+PRIMARY\s+KEY\b/i.test(ddl)
    // Count all indexes (both explicit CREATE INDEX and SQLite autoindexes for UNIQUE/PK)
    const indexes = db
      .prepare(`SELECT name, origin FROM pragma_index_list(?)`)
      .all(tableName)
    const secondaryIdxCount = indexes.filter((i) => i.origin !== 'pk').length
    const hasPkAutoindex = !isWithoutRowid && !isIntegerPK && indexes.some((i) => i.origin === 'pk')
    const base = isWithoutRowid || isIntegerPK ? 1 : hasPkAutoindex ? 2 : 1
    if (operation === 'UPDATE') {
      // Conservative honest bound: assume PK unchanged unless explicit, count base (1) + secondary idx
      return 1 + secondaryIdxCount
    }
    return base + secondaryIdxCount
  }

  function estimateRowBytes(row) {
    if (!row) return 0
    let bytes = 0
    for (const v of Object.values(row)) {
      if (v == null) continue
      if (typeof v === 'string') bytes += Buffer.byteLength(v)
      else if (v instanceof Uint8Array) bytes += v.byteLength
      else if (v instanceof ArrayBuffer) bytes += v.byteLength
      else bytes += 8
    }
    return bytes
  }

  function normalizeParam(p) {
    if (p === undefined) return null
    if (typeof p === 'boolean') return p ? 1 : 0
    return p
  }

  function execSingle(query, params) {
    stats.statements++
    const trimmed = query.trim()

    // Simulate SQLite without jsonb() when testing JSON fallback
    if (disableJsonb && /\bjsonb\(/i.test(trimmed)) {
      throw new Error('no such function: jsonb')
    }

    if (/^DROP\s+TABLE\b/i.test(trimmed)) {
      db.exec(trimmed)
      stats.ddlDrops++
      // Cloudflare DO SQLite bills 0 rows written for DROP TABLE!
      return { rows: [], rowsRead: 0, rowsWritten: 0 }
    }

    if (/^(CREATE|ALTER|PRAGMA)\b/i.test(trimmed) && params.length === 0) {
      db.exec(trimmed)
      return { rows: [], rowsRead: 0, rowsWritten: 0 }
    }

    const stmt = db.prepare(trimmed)
    const normParams = params.map(normalizeParam)
    const isWrite = /^(INSERT|REPLACE|UPDATE|DELETE)\b/i.test(trimmed)

    if (isWrite) {
      const m = trimmed.match(/^(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM)\s+["`']?([a-zA-Z0-9_]+)["`']?/i)
      const tableName = m ? m[1] : ''
      const op = /^DELETE\b/i.test(trimmed)
        ? 'DELETE'
        : /^UPDATE\b/i.test(trimmed)
          ? 'UPDATE'
          : 'INSERT'
      const hasReturning = /\bRETURNING\b/i.test(trimmed)
      const rows = hasReturning ? stmt.all(...normParams) : []
      const changes = hasReturning ? rows.length : Number(stmt.run(...normParams).changes)
      const factor = tableWriteFactor(tableName, op)
      const written = changes * factor
      stats.rowsWritten += written
      // Deletes/updates also scan affected rows
      if (op !== 'INSERT') {
        stats.rowsRead += Math.max(changes, 0)
      }
      if (hasReturning) {
        for (const r of rows) {
          stats.rowsRead++
          stats.bytesRead += estimateRowBytes(r)
        }
      }
      return { rows, rowsRead: op !== 'INSERT' ? changes : 0, rowsWritten: written }
    }

    const rows = stmt.all(...normParams)
    let bytes = 0
    for (const r of rows) bytes += estimateRowBytes(r)
    stats.rowsRead += rows.length
    stats.bytesRead += bytes
    return { rows, rowsRead: rows.length, rowsWritten: 0 }
  }

  function exec(query, ...params) {
    // Support multi-statement DDL scripts (just like Cloudflare SqlStorage.exec)
    if (params.length === 0 && query.includes(';')) {
      const stmts = query
        .split(';')
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && !s.startsWith('--'))
      if (stmts.length > 1) {
        for (const s of stmts) execSingle(s, [])
        return makeCursor([], 0, 0)
      }
    }
    const res = execSingle(query, params)
    return makeCursor(res.rows, res.rowsRead, res.rowsWritten)
  }

  function makeCursor(rows, rowsRead, rowsWritten) {
    return {
      rowsRead,
      rowsWritten,
      toArray: () => rows,
      one: () => {
        if (rows.length !== 1) throw new Error(`Expected 1 row, got ${rows.length}`)
        return rows[0]
      },
      [Symbol.iterator]: () => rows[Symbol.iterator](),
    }
  }

  let txDepth = 0
  function transactionSync(fn) {
    const sp = `sp_${txDepth++}`
    db.exec(txDepth === 1 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`)
    try {
      const out = fn()
      db.exec(txDepth === 1 ? 'COMMIT' : `RELEASE SAVEPOINT ${sp}`)
      txDepth--
      return out
    } catch (err) {
      db.exec(txDepth === 1 ? 'ROLLBACK' : `ROLLBACK TO SAVEPOINT ${sp}; RELEASE SAVEPOINT ${sp}`)
      txDepth--
      throw err
    }
  }

  const kv = new Map()
  let alarm = null

  const state = {
    id: { toString: () => '0'.repeat(64) },
    storage: {
      sql: {
        exec,
        get databaseSize() {
          const pc = db.prepare('PRAGMA page_count').get().page_count
          const ps = db.prepare('PRAGMA page_size').get().page_size
          return pc * ps
        },
      },
      transactionSync,
      getAlarm: async () => alarm,
      setAlarm: async (ts) => { alarm = ts },
      kv: {
        get: (k) => kv.get(k),
        put: (k, v) => kv.set(k, v),
      },
    },
  }

  return { db, state, stats, resetStats }
}

// ==================== Helpers ====================

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b)
  if (sorted.length === 0) return 0
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))
  return sorted[idx]
}

function marginalUsdPer1M({ rowsWritten, rowsRead, doRequests = 0, alarmSets = 0, doActiveMs = 0, N }) {
  return (
    (rowsWritten / N) * 1.0 +
    (rowsRead / N) * 0.001 +
    (doRequests / N) * 0.15 +
    (alarmSets / N) * 1.0 +
    (doActiveMs / N) * 0.0016
  )
}

function makeBaselineSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS nouns (
      name TEXT PRIMARY KEY,
      singular TEXT NOT NULL,
      plural TEXT NOT NULL,
      slug TEXT NOT NULL,
      description TEXT,
      schema TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS verbs (
      name TEXT PRIMARY KEY,
      action TEXT NOT NULL,
      act TEXT NOT NULL,
      activity TEXT NOT NULL,
      event TEXT NOT NULL,
      reverse_by TEXT,
      reverse_at TEXT,
      reverse_in TEXT,
      inverse TEXT,
      description TEXT,
      created_at INTEGER NOT NULL,
      frame TEXT,
      source TEXT,
      canonical INTEGER
    );
    CREATE TABLE IF NOT EXISTS things (
      id TEXT PRIMARY KEY,
      noun TEXT NOT NULL,
      data TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_things_noun ON things(noun);
    CREATE TABLE IF NOT EXISTS actions (
      id TEXT PRIMARY KEY,
      verb TEXT NOT NULL,
      subject TEXT,
      object TEXT,
      data TEXT,
      status TEXT NOT NULL DEFAULT 'completed',
      created_at INTEGER NOT NULL,
      completed_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_actions_verb ON actions(verb);
    CREATE INDEX IF NOT EXISTS idx_actions_subject_verb ON actions(subject, verb);
    CREATE INDEX IF NOT EXISTS idx_actions_object_verb ON actions(object, verb);
    CREATE INDEX IF NOT EXISTS idx_actions_status ON actions(status);
  `)
}

// ==================== Part 1: Full Parity Tests on Real node:sqlite ====================

console.log('=== PART 1: Real node:sqlite Parity Tests ===')

const modeConfigs = [
  { label: 'row (lean WITHOUT ROWID)', opts: { storageMode: 'row' } },
  { label: 'packed (JSONB)', opts: { storageMode: 'packed', pageSizeBytes: 32_768 } },
  { label: 'packed (JSON fallback)', opts: { storageMode: 'packed', pageSizeBytes: 16_384 }, disableJsonb: true },
  { label: 'columnar (actions columnar, things row)', opts: { storageMode: 'columnar', blockRows: 64 } },
  { label: 'columnar (things+actions columnar)', opts: { storageMode: 'columnar', blockRows: 64, columnarThings: true } },
  { label: 'row + ring actions', opts: { storageMode: 'row', actionGcMode: 'ring', actionRingCapacity: 50 } },
  { label: 'columnar + ring actions', opts: { storageMode: 'columnar', blockRows: 16, actionGcMode: 'ring', actionRingCapacity: 48 } },
  { label: 'row + epoch-drop actions', opts: { storageMode: 'row', actionGcMode: 'epoch-drop', actionEpochRows: 25 } },
  { label: 'columnar + epoch-drop actions', opts: { storageMode: 'columnar', blockRows: 16, actionGcMode: 'epoch-drop', actionEpochRows: 32 } },
]

for (const cfg of modeConfigs) {
  const env = createMeteredSqliteState(':memory:', { disableJsonb: cfg.disableJsonb })
  const ns = new NS(env.state, {}, cfg.opts)

  // Nouns & Verbs
  const noun = await ns.defineNoun({ name: 'Post' })
  assert.equal(noun.name, 'Post')
  assert.equal((await ns.getNoun('Post')).plural, 'posts')
  const verb = await ns.defineVerb({ name: 'like' })
  assert.equal(verb.event, 'liked')
  assert.equal((await ns.getVerb('like')).act, 'likes')

  // CRUD
  const t1 = await ns.create('Post', { title: 'Hello World', score: 10, tag: 'news' }, 'p1')
  const t2 = await ns.create('Post', { title: 'Second Post', score: 30, tag: 'tech' }, 'p2')
  const t3 = await ns.create('Post', { title: 'Third Note', score: 20, tag: 'news' }, 'p3')
  const tOther = await ns.create('User', { name: 'Alice', role: 'admin' }, 'u1')

  assert.equal((await ns.get('p1')).data.title, 'Hello World')
  assert.equal(await ns.get('missing'), null)

  // update & put (including cross-noun put!)
  const up1 = await ns.update('p1', { score: 15 })
  assert.equal(up1.data.title, 'Hello World')
  assert.equal(up1.data.score, 15)
  const replaced = await ns.put('Article', { title: 'Moved', score: 99 }, 'p3')
  assert.equal(replaced.noun, 'Article')
  assert.equal((await ns.get('p3')).noun, 'Article')
  assert.equal((await ns.list('Post')).length, 2)
  assert.equal((await ns.list('Article')).length, 1)

  // list, filter, sort, search, find
  assert.deepEqual((await ns.list('Post', { orderBy: 'score', order: 'desc' })).map((x) => x.id), ['p2', 'p1'])
  assert.deepEqual((await ns.list('Post', { where: { tag: 'news' } })).map((x) => x.id), ['p1'])
  assert.deepEqual((await ns.search('hello')).map((x) => x.id), ['p1'])
  assert.deepEqual((await ns.find('User', { role: 'admin' })).map((x) => x.id), ['u1'])

  // Batch createMany, updateMany, deleteMany (triggers page splits & multi-block appends!)
  const batchItems = Array.from({ length: 120 }, (_, i) => ({
    title: `Item ${i}`,
    score: i,
    pad: 'x'.repeat(200),
  }))
  const created = await ns.createMany('Item', batchItems)
  assert.equal(created.length, 120)
  const updated = await ns.updateMany([
    { id: created[0].id, data: { score: 999 } },
    { id: created[60].id, data: { score: 888 } },
    { id: created[119].id, data: { score: 777 } },
    { id: created[0].id, data: { title: 'Updated Twice' } },
  ])
  assert.equal(updated.length, 4)
  assert.equal((await ns.get(created[0].id)).data.title, 'Updated Twice')
  assert.equal((await ns.get(created[0].id)).data.score, 999)

  // deleteMany with duplicate and missing
  const delRes = await ns.deleteMany([created[5].id, created[5].id, 'nope', created[115].id])
  assert.deepEqual(delRes, [true, false, false, true])
  assert.equal(await ns.get(created[5].id), null)
  assert.equal((await ns.list('Item', { limit: 200 })).length, 118)

  // Actions & Graph
  const a1 = await ns.perform('like', 'u1', 'p1', { weight: 2 })
  const a2 = await ns.perform('like', 'u1', 'p2', { weight: 1 })
  await ns.perform('bookmark', 'u1', 'p2')
  assert.equal((await ns.getAction(a1.id)).verb, 'like')
  assert.equal((await ns.listActions({ verb: 'like' })).length, 2)
  assert.equal((await ns.edges('u1', 'like', 'out')).length, 2)
  assert.equal((await ns.edges('p2', undefined, 'in')).length, 2)
  assert.deepEqual((await ns.related('u1', 'like', 'out')).map((t) => t.id), ['p1', 'p2'])
  assert.deepEqual((await ns.related('p2', undefined, 'in')).map((t) => t.id), ['u1'])

  // scanActions projection
  const scanned = await ns.scanActions({ verb: 'like', columns: ['id', 'verb'] })
  assert.equal(scanned.length, 2)
  assert.equal(scanned[0].data, undefined)

  // Export
  const expThings = await ns.exportPage('things', 0, { noun: 'Item' })
  assert.equal(expThings.items.length, 118)
  assert.equal(expThings.next, undefined)

  // deleteAction
  assert.equal(await ns.deleteAction(a1.id), true)
  assert.equal(await ns.getAction(a1.id), null)

  // Cold-wake durability: fresh NS instance on the EXACT SAME SQLite DB!
  const nsCold = new NS(env.state, {}, cfg.opts)
  assert.equal((await nsCold.get('p1')).data.score, 15)
  assert.equal((await nsCold.get('p3')).noun, 'Article')
  assert.equal((await nsCold.get(created[60].id)).data.score, 888)
  assert.equal((await nsCold.getAction(a2.id)).verb, 'like')
  assert.equal((await nsCold.list('Item', { limit: 200 })).length, 118)

  // Ring capacity wrap test
  if (cfg.opts.actionGcMode === 'ring') {
    const cap = cfg.opts.actionRingCapacity
    const more = Array.from({ length: cap + 15 }, (_, i) => ({ verb: 'tick', subject: `s${i}` }))
    await nsCold.performMany(more)
    const ticks = await nsCold.listActions({ verb: 'tick', limit: 200 })
    assert.ok(ticks.length <= cap, `ring exceeded capacity: ${ticks.length} > ${cap}`)
  }

  // Epoch-drop GC test
  if (cfg.opts.actionGcMode === 'epoch-drop') {
    const bulk = Array.from({ length: 80 }, (_, i) => ({ verb: 'evt', subject: `s${i}`, data: { i } }))
    await nsCold.performMany(bulk)
    await nsCold.rotateActionEpoch()
    await nsCold.perform('evt_new', 'fresh', 'target')
    env.resetStats()
    const dropRes = await nsCold.dropActionEpochsBefore(50)
    assert.ok(dropRes.droppedEpochs >= 1, 'should have dropped at least 1 sealed epoch')
    assert.equal(dropRes.billedDeletes, 0)
    assert.equal(env.stats.rowsWritten <= dropRes.droppedEpochs + 1, true, 'DROP TABLE must bill 0 row deletes')
    const fresh = await nsCold.listActions({ verb: 'evt_new' })
    assert.equal(fresh.length, 1)
  }

  // Delete single thing
  assert.equal(await nsCold.delete('p2'), true)
  assert.equal(await nsCold.get('p2'), null)
  assert.equal(await nsCold.delete('p2'), false)

  console.log(`  PASS  ${cfg.label}`)
}

// Legacy DB backwards-compatibility test
{
  const env = createMeteredSqliteState(':memory:')
  makeBaselineSchema(env.db)
  env.db.prepare('INSERT INTO things (id, noun, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    'leg1', 'Legacy', JSON.stringify({ ok: true }), 1000, 1000
  )
  const ns = new NS(env.state, {}, { storageMode: 'row' })
  assert.deepEqual((await ns.get('leg1')).data, { ok: true })
  await ns.update('leg1', { ok: false, migrated: true })
  assert.deepEqual((await ns.get('leg1')).data, { ok: false, migrated: true })
  assert.equal((await ns.list('Legacy')).length, 1)
  assert.equal(await ns.delete('leg1'), true)
  assert.equal(await ns.get('leg1'), null)
  console.log('  PASS  legacy rowid DB compatibility')
}

// Oversized single item isolation in packed mode (>64 KB guardrail)
{
  const env = createMeteredSqliteState(':memory:')
  const ns = new NS(env.state, {}, { storageMode: 'packed', pageSizeBytes: 1_000_000 })
  assert.equal(ns.pageSizeBytes, 65_536, 'pageSizeBytes must cap at 65536 for OLTP')
  await ns.create('Doc', { v: 1 }, 'a')
  await ns.create('Doc', { huge: 'z'.repeat(90_000) }, 'b')
  await ns.create('Doc', { v: 3 }, 'c')
  env.resetStats()
  const got = await ns.get('a')
  assert.equal(got.data.v, 1)
  assert.ok(env.stats.bytesRead <= 65_536, `small lookup read ${env.stats.bytesRead} bytes!`)
  console.log(`  PASS  packed oversized isolation (neighbor lookup = ${env.stats.bytesRead} B)`)
}

// DurableOwner parity test (baseline vs batchFrameMode vs batchFrameMode + epoch-drop)
console.log('\n=== PART 2: DurableOwner Parity Tests ===')

function makeRoute(objId) {
  return {
    tenant: 'tenant-1',
    env: 'test',
    ns: 'ns-1',
    branch: 'main',
    variant: 'default',
    owner: 'owner-1',
    gen: 1,
    epoch: 1,
    obj: objId,
  }
}

function makeCmd(overrides = {}) {
  return {
    key: overrides.key ?? crypto.randomUUID(),
    act: overrides.act ?? crypto.randomUUID(),
    step: overrides.step ?? 0,
    actor: overrides.actor ?? 'actor-1',
    session: overrides.session ?? 'sess-1',
    type: overrides.type ?? 'Note',
    id: overrides.id ?? 'n1',
    event: overrides.event ?? 'saved',
    data: overrides.data ?? JSON.stringify({ text: 'hello' }),
    ...overrides,
  }
}

class BaseTestOwner extends DurableOwner {
  get backlogCap() { return 10_000 }
  get maxBatchSize() { return 64 }
  async authorize() {}
  beforeCommit(row) {
    if (row.event === 'abort') throw Error('injected_rollback')
  }
}

class BatchFrameOwner extends BaseTestOwner {
  get batchFrameMode() { return true }
}

class BatchEpochOwner extends BaseTestOwner {
  get batchFrameMode() { return true }
  get logGcMode() { return 'epoch-drop' }
  get logEpochRows() { return 20 }
}

for (const [label, Cls] of [
  ['baseline owner_versions', BaseTestOwner],
  ['batchFrameMode (owner_batches)', BatchFrameOwner],
  ['batchFrameMode + epoch-drop', BatchEpochOwner],
]) {
  const env = createMeteredSqliteState(':memory:')
  const owner = new Cls(env.state, {})
  const route = makeRoute(env.state.id.toString())

  // Single mutate + idempotency replay
  const c1 = makeCmd({ act: 'a1', step: 0, key: 'k1', id: 'n1', data: JSON.stringify({ n: 1 }) })
  const r1 = await owner.mutate(route, c1)
  const r1Replay = await owner.mutate(route, c1)
  assert.deepEqual(r1Replay, r1)
  await assert.rejects(
    () => owner.mutate(route, { ...c1, data: JSON.stringify({ n: 2 }) }),
    /idempotency_conflict/
  )

  // Batch mutate on same doc + multiple docs
  const batch = [
    makeCmd({ act: 'b1', step: 0, key: 'bk1', id: 'n1', data: JSON.stringify({ n: 2 }) }),
    makeCmd({ act: 'b1', step: 1, key: 'bk2', id: 'n1', data: JSON.stringify({ n: 3 }) }),
    makeCmd({ act: 'b2', step: 0, key: 'bk3', id: 'n2', data: JSON.stringify({ n: 10 }) }),
  ]
  const rs = await owner.mutateBatch(route, batch, route.gen)
  assert.equal(rs.length, 3)
  assert.equal(JSON.parse((await owner.get(route, 'Note', 'n1')).data).n, 3)
  assert.equal(JSON.parse((await owner.get(route, 'Note', 'n2')).data).n, 10)

  // Rollback safety: failed commit must NOT pollute idempotency index or DB
  const bad = makeCmd({ act: 'bad1', step: 0, key: 'badk1', id: 'n1', event: 'abort', data: JSON.stringify({ n: 999 }) })
  await assert.rejects(() => owner.mutate(route, bad), /injected_rollback/)
  assert.equal(JSON.parse((await owner.get(route, 'Note', 'n1')).data).n, 3)
  // Retry same key with non-abort event succeeds cleanly!
  await owner.mutate(route, { ...bad, event: 'saved', data: JSON.stringify({ n: 4 }) })
  assert.equal(JSON.parse((await owner.get(route, 'Note', 'n1')).data).n, 4)

  // History & receiptPage verification
  const hist = await owner.history(route, '0', 100)
  assert.equal(hist.length, 5)
  const head = await owner.head(route)
  const page = await owner.receiptPage(route, head, '0', 100)
  assert.equal(page.receipts.length, 5)

  // Cold wake check
  const cold = new Cls(env.state, {})
  assert.equal(JSON.parse((await cold.get(route, 'Note', 'n1')).data).n, 4)
  assert.deepEqual(await cold.mutate(route, c1), r1)

  if (label.includes('epoch-drop')) {
    // Write 30 more docs to force epoch rotation (logEpochRows = 20)
    const cmds = Array.from({ length: 30 }, (_, i) =>
      makeCmd({ act: `e_${i}`, step: 0, key: `ek_${i}`, id: `doc_${i}`, data: JSON.stringify({ i }) })
    )
    const eRes = await cold.mutateBatch(route, cmds, route.gen)
    const lastHead = eRes.at(-1)

    // Unconfirmed epoch MUST NOT be dropped
    const gcBefore = await cold.gc(route)
    assert.equal(gcBefore.droppedEpochs, 0, 'NEVER drop unconfirmed epoch!')

    // Confirm first 5 rows ONLY (epoch 0; leave epoch 1 rows 6..35 unconfirmed!)
    const epoch0End = (await cold.history(route, '0', 5)).at(-1)
    await cold.ack(route, headAt(route, epoch0End.seq, epoch0End.digest))

    env.resetStats()
    const gcRes = await cold.gc(route)
    assert.equal(gcRes.droppedEpochs, 1, 'should drop confirmed sealed epoch 0')
    assert.equal(gcRes.billedDrops, 0)
    assert.equal(env.stats.ddlDrops, 1)

    // Live doc read still works via owner_snapshots!
    assert.equal(JSON.parse((await cold.get(route, 'Note', 'n1')).data).n, 4)
    assert.equal(JSON.parse((await cold.get(route, 'Note', 'doc_5')).data).i, 5)

    // Unconfirmed suffix is untouched!
    assert.equal(JSON.parse((await cold.get(route, 'Note', 'doc_29')).data).i, 29)

    // Idempotency STILL works after DROP TABLE AND cold restart!
    const cold2 = new Cls(env.state, {})
    assert.deepEqual(await cold2.mutate(route, c1), r1)
    await assert.rejects(
      () => cold2.mutate(route, { ...c1, data: JSON.stringify({ n: 777 }) }),
      /idempotency_conflict/
    )

    // Dropped epoch end-anchor still verifies committed floor!
    cold2.checkCommittedFloor(route, headAt(route, epoch0End.seq, epoch0End.digest))

    // Interior pruned history explicitly throws journal_history_pruned
    await assert.rejects(() => cold2.history(route, '0', 10), /journal_history_pruned/)
    assert.ok(lastHead)
  }

  console.log(`  PASS  ${label}`)
}

// ==================== Part 3: Standardized Benchmark ====================

console.log('\n=== PART 3: node:sqlite Billing-Accurate Benchmark ===')

async function benchNSMode(label, setupFn, opts) {
  const heapBefore = process.memoryUsage().heapUsed
  const env = createMeteredSqliteState(':memory:', { disableJsonb: opts?.disableJsonb })
  if (setupFn) setupFn(env.db)
  const ns = new NS(env.state, {}, opts?.nsOpts)

  // Warm init
  await ns.listNouns()

  // 1) 500-item createMany
  const items = Array.from({ length: 500 }, (_, i) => ({
    title: `Record ${i}`,
    category: i % 5 === 0 ? 'alpha' : 'beta',
    score: i * 3,
    body: `Payload content for benchmark item ${i} padding ` + 'x'.repeat(80),
  }))
  env.resetStats()
  const tCreate0 = performance.now()
  const created = await ns.createMany('Bench', items)
  const createManyMs = performance.now() - tCreate0
  const createWrites = env.stats.rowsWritten
  const createReads = env.stats.rowsRead

  // 2) 200 OLTP point reads (p50/p95 ms + bytes/lookup)
  const readTimes = []
  let totalReadBytes = 0
  let totalPointReads = 0
  for (let i = 0; i < 200; i++) {
    const id = created[(i * 7) % created.length].id
    env.resetStats()
    const t0 = performance.now()
    const r = await ns.get(id)
    readTimes.push(performance.now() - t0)
    assert.ok(r)
    totalReadBytes += env.stats.bytesRead
    totalPointReads += env.stats.rowsRead
  }
  const readP50 = percentile(readTimes, 50)
  const readP95 = percentile(readTimes, 95)
  const bytesPerLookup = Math.round(totalReadBytes / 200)

  // 3) 20 single-item commit latencies
  const commitTimes = []
  let singleWriteTotal = 0
  for (let i = 0; i < 20; i++) {
    env.resetStats()
    const t0 = performance.now()
    await ns.update(created[i].id, { score: 1000 + i })
    commitTimes.push(performance.now() - t0)
    singleWriteTotal += env.stats.rowsWritten
  }
  const commitP50 = percentile(commitTimes, 50)

  // 4) 1,000-action append (performMany)
  const actions = Array.from({ length: 1000 }, (_, i) => ({
    verb: i < 250 ? 'a_create' : i < 500 ? 'b_update' : i < 750 ? 'c_comment' : 'z_archive',
    subject: `user-${i % 20}`,
    object: `obj-${i % 100}`,
    data: { i, note: 'action payload ' + 'y'.repeat(60) },
  }))
  env.resetStats()
  const tAct0 = performance.now()
  await ns.performMany(actions)
  const actionAppendMs = performance.now() - tAct0
  const actionWrites = env.stats.rowsWritten

  // 5) Filtered scan (verb = 'z_archive', projected, page size = 100 = MAX_LIMIT)
  env.resetStats()
  const tScan0 = performance.now()
  const scanned = await ns.scanActions({ verb: 'z_archive', columns: ['id', 'verb', 'createdAt'], limit: 100 })
  const scanMs = performance.now() - tScan0
  const scanReads = env.stats.rowsRead
  const scanBytes = env.stats.bytesRead
  assert.equal(scanned.length, 100)

  const heapDeltaMB = (process.memoryUsage().heapUsed - heapBefore) / (1024 * 1024)

  // Standardized Cost Formula (1500 writes = 500 things + 1000 actions, N=1500 ops)
  const totalWrites = createWrites + actionWrites
  const totalReads = createReads + totalPointReads + scanReads
  const sqlOnlyUsd = marginalUsdPer1M({ rowsWritten: totalWrites, rowsRead: totalReads, N: 1500 })
  const withReqUsd = marginalUsdPer1M({
    rowsWritten: totalWrites,
    rowsRead: totalReads,
    doRequests: 1500,
    doActiveMs: createManyMs + actionAppendMs + scanMs,
    N: 1500,
  })

  return {
    label,
    createWrites,
    createManyMs: +createManyMs.toFixed(2),
    readP50: +readP50.toFixed(3),
    readP95: +readP95.toFixed(3),
    bytesPerLookup,
    commitP50: +commitP50.toFixed(3),
    singleUpdateWrites: +(singleWriteTotal / 20).toFixed(2),
    actionWrites,
    actionAppendMs: +actionAppendMs.toFixed(2),
    scanMs: +scanMs.toFixed(2),
    scanReads,
    scanBytes,
    sqlOnlyUsd: +sqlOnlyUsd.toFixed(4),
    withReqUsd: +withReqUsd.toFixed(4),
    heapDeltaMB: +heapDeltaMB.toFixed(2),
    dbBytes: env.state.storage.sql.databaseSize,
  }
}

const results = []
// True pre-Pack-1 baseline (legacy rowid tables + idx_things_noun + 4 action indexes)
results.push(await benchNSMode('baseline (pre-Pack-1)', makeBaselineSchema, { nsOpts: { storageMode: 'row' } }))
results.push(await benchNSMode('row (lean WITHOUT ROWID)', null, { nsOpts: { storageMode: 'row' } }))
results.push(await benchNSMode('packed (32KB JSONB)', null, { nsOpts: { storageMode: 'packed', pageSizeBytes: 32_768 } }))
results.push(await benchNSMode('packed (32KB JSON)', null, { nsOpts: { storageMode: 'packed', pageSizeBytes: 32_768 }, disableJsonb: true }))
results.push(await benchNSMode('columnar (256r, lean things)', null, { nsOpts: { storageMode: 'columnar', blockRows: 256 } }))
results.push(await benchNSMode('columnar (256r, col things)', null, { nsOpts: { storageMode: 'columnar', blockRows: 256, columnarThings: true } }))

console.table(results)

// DurableOwner benchmark (100 batches x 10 commands = 1,000 mutations + GC)
console.log('\n=== PART 4: DurableOwner Benchmark (100 batches × 10 cmds = 1,000 mutations + GC) ===')

async function benchOwner(label, Cls, mode) {
  const env = createMeteredSqliteState(':memory:')
  const owner = new Cls(env.state, {})
  const route = makeRoute(env.state.id.toString())

  env.resetStats()
  const t0 = performance.now()
  let lastHead
  for (let b = 0; b < 100; b++) {
    const cmds = Array.from({ length: 10 }, (_, j) =>
      makeCmd({
        act: `act_${b}_${j}`,
        step: 0,
        key: `k_${b}_${j}`,
        id: `doc_${j}`, // 10 hot docs updated across batches
        data: JSON.stringify({ b, j, payload: 'd'.repeat(80) }),
      })
    )
    const rs = await owner.mutateBatch(route, cmds, route.gen)
    lastHead = rs.at(-1)
  }
  const writeMs = performance.now() - t0
  const writeRows = env.stats.rowsWritten
  const writeReads = env.stats.rowsRead

  // Ack all 1,000 rows
  await owner.ack(route, headAt(route, lastHead.seq, lastHead.digest))

  // Measure GC cost of retiring 1,000 rows
  env.resetStats()
  const tGc0 = performance.now()
  if (mode === 'delete') {
    env.state.storage.sql.exec('DELETE FROM owner_versions WHERE pos <= ?', lastHead.seq.padStart(20, '0'))
  } else if (mode === 'epoch-drop') {
    await owner.gc(route, { rotate: true })
  }
  const gcMs = performance.now() - tGc0
  const gcWrites = env.stats.rowsWritten

  const totalWrites = writeRows + gcWrites
  const sqlOnlyUsd = marginalUsdPer1M({ rowsWritten: totalWrites, rowsRead: writeReads, N: 1000 })
  return {
    label,
    writeRows,
    writesPerCmd: +(writeRows / 1000).toFixed(2),
    writeMs: +writeMs.toFixed(2),
    gcWrites,
    gcMs: +gcMs.toFixed(2),
    totalWrites,
    sqlOnlyUsd: +sqlOnlyUsd.toFixed(4),
  }
}

class BenchBatchEpochOwner extends BaseTestOwner {
  get batchFrameMode() { return true }
  get logGcMode() { return 'epoch-drop' }
  get logEpochRows() { return 250 }
}

const ownerResults = [
  await benchOwner('baseline (owner_versions + DELETE)', BaseTestOwner, 'delete'),
  await benchOwner('batchFrameMode (no GC)', BatchFrameOwner, 'none'),
  await benchOwner('batchFrameMode + epoch-drop GC', BenchBatchEpochOwner, 'epoch-drop'),
]
console.table(ownerResults)
