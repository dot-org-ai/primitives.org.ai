/**
 * PostgresProvider adapter tests
 *
 * Adapter-logic tests against a fake `PgExecutor` that interprets the
 * SQL the adapter emits — no real Postgres process involved. The fake
 * captures the parameter shape (positional `$1`/`$2`/...) and the SQL
 * statement family (INSERT into `things`, JOIN on `actions`, etc.) and
 * answers from in-memory tables.
 *
 * These tests cover:
 * - Capability declaration (Tier 3 with caveats, Tier 4 pgvector, sharding)
 * - CRUD round-trip
 * - Tier 2 graph (`relate`/`related`/`unrelate`)
 * - SVO `recordAction`/`queryActions` with role / time / status filters
 * - Verb registry round-trip
 * - `commitBatch` cascade write path (CTE jsonb-bulk shape)
 *
 * Integration tests against PGLite or a real Postgres are out of scope
 * for this adapter-logic suite.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import {
  PostgresProvider,
  createPostgresProvider,
  createNeonHttpExecutor,
  createPgClientExecutor,
  bootstrapSchema,
  type PgExecutor,
} from '../src/pg-adapter.js'
import {
  getProviderCapabilities,
  hasActionRecording,
  hasVerbRegistry,
  hasVectorSearch,
  hasFullTextSearch,
  hasAnalytics,
} from '../src/db-provider-port.js'

// ---------------------------------------------------------------------------
// FTS test helpers — mirror the adapter's normalizedKeyExpr / searchableTextExpr
// so the fake executor scores the way Postgres would (close enough for unit).
// ---------------------------------------------------------------------------

/** Mirror of normalizedKeyExpr: explicit key wins, else name/title/code; normalized. */
function normalizedKeyOf(data: Record<string, unknown>): string {
  const raw =
    (data['key'] as string) ??
    (data['name'] as string) ??
    (data['title'] as string) ??
    (data['code'] as string) ??
    ''
  return String(raw).trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Mirror of searchableTextExpr: name/title/code + all jsonb text, tokenized. */
function searchableTermsOf(data: Record<string, unknown>): Set<string> {
  const text = `${data['name'] ?? ''} ${data['title'] ?? ''} ${data['code'] ?? ''} ${JSON.stringify(
    data
  )}`
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
  )
}

// =============================================================================
// Fake PgExecutor — interprets the SQL family the adapter emits
// =============================================================================

interface ThingRow {
  ns: string
  id: string
  type: string
  data: Record<string, unknown>
  created_at: Date
  updated_at: Date
}

interface ActionRow {
  ns: string
  id: string
  verb: string
  subject: string | null
  object: string | null
  roles: Record<string, string>
  data: Record<string, unknown>
  status: 'pending' | 'active' | 'completed' | 'failed' | 'cancelled'
  created_at: Date
  completed_at: Date | null
}

interface VerbRow {
  name: string
  data: Record<string, unknown>
  created_at: Date
}

interface EmbeddingRow {
  ns: string
  thing_id: string
  type: string
  embedding: number[]
}

class FakeStore {
  things = new Map<string, ThingRow>() // key = `${ns}:${id}`
  actions = new Map<string, ActionRow>()
  verbs = new Map<string, VerbRow>()
  embeddings = new Map<string, EmbeddingRow>() // key = `${ns}:${thing_id}`
  /** SQL statements seen by the executor for assertions. */
  log: Array<{ sql: string; params: ReadonlyArray<unknown> }> = []

  thingKey(ns: string, id: string): string {
    return `${ns}:${id}`
  }

  reset(): void {
    this.things.clear()
    this.actions.clear()
    this.verbs.clear()
    this.embeddings.clear()
    this.log = []
  }
}

/**
 * Build a fake executor backed by an in-memory `FakeStore`. We pattern
 * match the SQL family by leading keyword + table mention; that's enough
 * to drive every method on the adapter.
 */
function makeFakeExecutor(store: FakeStore): PgExecutor {
  return async (sql, params = []) => {
    store.log.push({ sql, params })
    const trimmed = sql.trim()
    const head = trimmed.split(/\s+/)[0]?.toUpperCase()

    // SELECT statements
    if (head === 'SELECT') {
      // commitBatch summary CTE: WITH inserted_things AS (...) SELECT ...
      if (/SELECT\s+\(SELECT COUNT/i.test(trimmed) || /things_inserted/.test(trimmed)) {
        // commit-batch summary path; counts will be answered by the WITH parser.
        return [{ things_inserted: 0, actions_inserted: 0 }]
      }
      // embeddings JOIN things — vectorSearch
      if (/FROM\s+\w+\.embeddings\s+e/i.test(trimmed) && /JOIN\s+\w+\.things/i.test(trimmed)) {
        return vectorSearchFromStore(store, sql, params)
      }
      // verbs table reads
      if (/FROM\s+\w+\.verbs/i.test(trimmed)) {
        if (/WHERE\s+name\s*=\s*\$1/.test(trimmed)) {
          const name = String(params[0])
          const verb = store.verbs.get(name)
          if (!verb) return []
          return [{ data: verb.data, created_at: verb.created_at }]
        }
        // listVerbs — order by name
        const verbs = [...store.verbs.values()].sort((a, b) =>
          a.name < b.name ? -1 : a.name > b.name ? 1 : 0
        )
        return verbs.map((v) => ({ data: v.data, created_at: v.created_at }))
      }
      // actions JOIN things — related()
      if (/FROM\s+\w+\.actions\s+a\s+JOIN/i.test(trimmed)) {
        const ns = String(params[0])
        const subject = String(params[1])
        const verb = String(params[2])
        const matches: Array<{ id: string; type: string; data: Record<string, unknown> }> = []
        for (const a of store.actions.values()) {
          if (a.ns !== ns) continue
          if (a.subject !== subject) continue
          if (a.verb !== verb) continue
          if (!a.object) continue
          const t = store.things.get(store.thingKey(ns, a.object))
          if (t) matches.push({ id: t.id, type: t.type, data: t.data })
        }
        return matches
      }
      // actions list — queryActions
      if (/FROM\s+\w+\.actions/i.test(trimmed)) {
        return queryActionsFromStore(store, sql, params)
      }
      // things list / get / search
      if (/FROM\s+\w+\.things/i.test(trimmed)) {
        return queryThingsFromStore(store, sql, params)
      }
      return []
    }

    // INSERT statements
    if (head === 'INSERT') {
      if (/INTO\s+\w+\.things/i.test(trimmed)) {
        const [ns, id, type, dataJson] = params as [string, string, string, string]
        const key = store.thingKey(ns, id)
        if (!store.things.has(key)) {
          store.things.set(key, {
            ns,
            id,
            type,
            data: JSON.parse(dataJson),
            created_at: new Date(),
            updated_at: new Date(),
          })
        }
        return []
      }
      if (/INTO\s+\w+\.actions/i.test(trimmed)) {
        const [
          ns,
          id,
          verb,
          subject,
          object,
          rolesJson,
          dataJson,
          status,
          createdAtIso,
          completedAtIso,
        ] = params as [
          string,
          string,
          string,
          string | null,
          string | null,
          string,
          string,
          ActionRow['status'],
          string,
          string | null
        ]
        store.actions.set(id, {
          ns,
          id,
          verb,
          subject: subject ?? null,
          object: object ?? null,
          roles: JSON.parse(rolesJson),
          data: JSON.parse(dataJson),
          status,
          created_at: new Date(createdAtIso),
          completed_at: completedAtIso ? new Date(completedAtIso) : null,
        })
        return []
      }
      if (/INTO\s+\w+\.verbs/i.test(trimmed)) {
        const [name, dataJson] = params as [string, string]
        if (!store.verbs.has(name)) {
          store.verbs.set(name, {
            name,
            data: JSON.parse(dataJson),
            created_at: new Date(),
          })
        }
        return []
      }
      if (/INTO\s+\w+\.embeddings/i.test(trimmed)) {
        const [ns, thingId, type, vectorLiteral] = params as [string, string, string, string]
        // Parse `[v1,v2,...]` literal
        const stripped = vectorLiteral.replace(/^\[|\]$/g, '')
        const embedding = stripped
          .split(',')
          .filter((s) => s.length > 0)
          .map((s) => Number(s))
        store.embeddings.set(store.thingKey(ns, thingId), {
          ns,
          thing_id: thingId,
          type,
          embedding,
        })
        return []
      }
    }

    // WITH (... CTE for commitBatch)
    if (head === 'WITH') {
      return commitBatchFromStore(store, sql, params)
    }

    // UPDATE
    if (head === 'UPDATE' && /\.things/i.test(trimmed)) {
      const [dataJson, ns, type, id] = params as [string, string, string, string]
      const key = store.thingKey(ns, id)
      const row = store.things.get(key)
      if (row) {
        row.data = JSON.parse(dataJson)
        row.updated_at = new Date()
        if (row.type !== type) row.type = type
      }
      return []
    }

    // DELETE
    if (head === 'DELETE') {
      if (/FROM\s+\w+\.things/i.test(trimmed)) {
        const [ns, _type, id] = params as [string, string, string]
        store.things.delete(store.thingKey(ns, id))
        return []
      }
      if (/FROM\s+\w+\.actions/i.test(trimmed)) {
        // Either by (subject OR object) cascade, or by (ns, verb, subject, object)
        if (/subject\s*=\s*\$2\s+OR\s+object\s*=\s*\$2/i.test(trimmed)) {
          const [ns, id] = params as [string, string]
          for (const [aid, a] of store.actions) {
            if (a.ns === ns && (a.subject === id || a.object === id)) {
              store.actions.delete(aid)
            }
          }
          return []
        }
        const [ns, verb, subject, object] = params as [string, string, string, string]
        for (const [aid, a] of store.actions) {
          if (a.ns === ns && a.verb === verb && a.subject === subject && a.object === object) {
            store.actions.delete(aid)
          }
        }
        return []
      }
    }

    // CREATE / DDL — accepted as no-op in tests
    if (head === 'CREATE') return []

    return []
  }
}

function queryThingsFromStore(
  store: FakeStore,
  sql: string,
  params: ReadonlyArray<unknown>
): Array<Record<string, unknown>> {
  const ns = String(params[0])
  const type = String(params[1])

  // get(): single LIMIT 1 with id = $3
  if (/AND\s+id\s*=\s*\$3/i.test(sql)) {
    const id = String(params[2])
    const row = store.things.get(store.thingKey(ns, id))
    return row ? [{ data: row.data }] : []
  }

  // keyLookup(): normalized-key expression index probe (regexp_replace(...) = $3)
  if (/regexp_replace\(.*\)\s*=\s*\$3/is.test(sql) && /SELECT\s+id\s+FROM/i.test(sql)) {
    const want = String(params[2])
    const row = [...store.things.values()].find(
      (t) => t.ns === ns && t.type === type && normalizedKeyOf(t.data) === want
    )
    return row ? [{ id: row.id }] : []
  }

  // fullTextSearch(): ts_rank + websearch_to_tsquery (term-aware, ranked)
  if (/ts_rank\s*\(/i.test(sql) && /websearch_to_tsquery/i.test(sql)) {
    const query = String(params[2])
    const limit = Number(params[3] ?? 100)
    const queryTerms = new Set(
      query
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter(Boolean)
    )
    const matches = [...store.things.values()]
      .filter((t) => t.ns === ns && t.type === type)
      .map((t) => {
        const docTerms = searchableTermsOf(t.data)
        let overlap = 0
        for (const term of queryTerms) if (docTerms.has(term)) overlap += 1
        // Mimic ts_rank normalized to [0,1]: rank ~ overlap, score = rank/(rank+1).
        const rank = overlap
        return { id: t.id, data: t.data, score: rank === 0 ? 0 : rank / (rank + 1) }
      })
      .filter((m) => m.score > 0)
    matches.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.id < b.id ? -1 : 1))
    return matches.slice(0, limit).map((m) => ({ id: m.id, data: m.data, score: m.score }))
  }

  // search(): ILIKE $3
  if (/data::text\s+ILIKE\s+\$3/i.test(sql)) {
    const pattern = String(params[2])
    const limit = Number(params[3] ?? 100)
    const needle = pattern.replace(/^%|%$/g, '').toLowerCase()
    const matches = [...store.things.values()].filter(
      (t) => t.ns === ns && t.type === type && JSON.stringify(t.data).toLowerCase().includes(needle)
    )
    matches.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    return matches.slice(0, limit).map((t) => ({ id: t.id, data: t.data }))
  }

  // list(): equality terms pushed into SQL, then LIMIT $n OFFSET $m
  const paging = sql.match(/LIMIT\s+\$(\d+)\s+OFFSET\s+\$(\d+)/i)
  const limit = Number(params[Number(paging?.[1] ?? 3) - 1] ?? 1000)
  const offset = Number(params[Number(paging?.[2] ?? 4) - 1] ?? 0)
  const terms = [...sql.matchAll(/data->>?'(\w+)'\s*=\s*\$(\d+)(::jsonb)?|\bid\s*=\s*\$(\d+)/g)]
  const matches = [...store.things.values()].filter((t) => {
    if (t.ns !== ns || t.type !== type) return false
    return terms.every((m) => {
      if (m[4]) return t.id === String(params[Number(m[4]) - 1])
      const want = params[Number(m[2]) - 1]
      const have = (t.data as Record<string, unknown>)[m[1]!]
      return m[3] ? JSON.stringify(have) === want : String(have) === want
    })
  })
  matches.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return matches.slice(offset, offset + limit).map((t) => ({ id: t.id, data: t.data }))
}

function queryActionsFromStore(
  store: FakeStore,
  sql: string,
  params: ReadonlyArray<unknown>
): Array<Record<string, unknown>> {
  // Walk through the conditions in the order they were appended by the
  // adapter. We don't perfectly mirror the SQL generation; we re-parse the
  // conditions list. Simplest robust path: filter in JS by inspecting the
  // params array along with the WHERE clause.
  const ns = String(params[0])
  let acts = [...store.actions.values()].filter((a) => a.ns === ns)

  // The adapter appends: ns, verb?, subject?, object?, roles..., status..., since?, until?, limit, offset
  // We use the SQL string to extract which fields are filtered.
  let n = 1
  if (/\bverb\s*=\s*\$\d+/i.test(sql)) {
    const v = String(params[n++])
    acts = acts.filter((a) => a.verb === v)
  }
  if (/\bsubject\s*=\s*\$\d+(?!.*roles->)/i.test(sql)) {
    // Direct subject filter (not a role->>'subject' since the adapter routes those through subject= as well)
    const cnt = (sql.match(/\bsubject\s*=\s*\$\d+/g) ?? []).length
    if (cnt > 0) {
      const subj = String(params[n++])
      acts = acts.filter((a) => a.subject === subj)
      // additional same-column filters from role.subject if present in role
    }
  }
  if (/\bobject\s*=\s*\$\d+/i.test(sql)) {
    const cnt = (sql.match(/\bobject\s*=\s*\$\d+/g) ?? []).length
    if (cnt > 0) {
      const obj = String(params[n++])
      acts = acts.filter((a) => a.object === obj)
    }
  }
  // roles->>'role' = $N — we evaluate by extracting role names from SQL
  const roleMatches = [...sql.matchAll(/roles->>'([^']+)'\s*=\s*\$\d+/g)]
  for (const rm of roleMatches) {
    const roleName = rm[1]!
    const want = String(params[n++])
    acts = acts.filter((a) => a.roles[roleName] === want)
  }
  if (/\bstatus\s+IN\s*\(/i.test(sql)) {
    // We just need to count the IN-list parameters; the SQL captures `IN ($X, $Y, ...)`
    const inSegment = sql.match(/\bstatus\s+IN\s*\(([^)]*)\)/i)
    const placeholderCount = inSegment ? inSegment[1]?.match(/\$\d+/g)?.length ?? 0 : 0
    const wanted = new Set<string>()
    for (let i = 0; i < placeholderCount; i++) {
      wanted.add(String(params[n++]))
    }
    acts = acts.filter((a) => wanted.has(a.status))
  }
  if (/\bcreated_at\s*>=\s*\$\d+/i.test(sql)) {
    const since = new Date(String(params[n++]))
    acts = acts.filter((a) => a.created_at >= since)
  }
  if (/\bcreated_at\s*<=\s*\$\d+/i.test(sql)) {
    const until = new Date(String(params[n++]))
    acts = acts.filter((a) => a.created_at <= until)
  }

  acts.sort((a, b) => a.created_at.getTime() - b.created_at.getTime())

  const limit = Number(params[n++] ?? 1000)
  const offset = Number(params[n++] ?? 0)

  return acts.slice(offset, offset + limit).map((a) => ({
    id: a.id,
    verb: a.verb,
    subject: a.subject,
    object: a.object,
    roles: a.roles,
    data: a.data,
    status: a.status,
    created_at: a.created_at,
    completed_at: a.completed_at,
  }))
}

function vectorSearchFromStore(
  store: FakeStore,
  sql: string,
  params: ReadonlyArray<unknown>
): Array<Record<string, unknown>> {
  // params: [namespace, vectorLiteral, type, limit]
  const ns = String(params[0])
  const vectorLiteral = String(params[1])
  const type = String(params[2])
  const limit = Number(params[3] ?? 10)
  const stripped = vectorLiteral.replace(/^\[|\]$/g, '')
  const query = stripped
    .split(',')
    .filter((s) => s.length > 0)
    .map((s) => Number(s))

  // Determine metric from operator in SQL
  let metric: 'cosine' | 'l2' | 'dot' = 'cosine'
  if (/<->/.test(sql) && !/<=>/.test(sql)) metric = 'l2'
  else if (/<#>/.test(sql) && !/<=>/.test(sql)) metric = 'dot'

  type Row = { id: string; type: string; data: Record<string, unknown>; score: number }
  const hits: Row[] = []
  for (const e of store.embeddings.values()) {
    if (e.ns !== ns) continue
    const t = store.things.get(store.thingKey(ns, e.thing_id))
    if (!t || t.type !== type) continue
    const score = computeScore(e.embedding, query, metric)
    hits.push({ id: t.id, type: t.type, data: t.data, score })
  }
  hits.sort((a, b) => b.score - a.score)
  return hits.slice(0, limit)
}

function computeScore(a: number[], b: number[], metric: 'cosine' | 'l2' | 'dot'): number {
  const len = Math.min(a.length, b.length)
  if (metric === 'dot') {
    let s = 0
    for (let i = 0; i < len; i++) s += a[i]! * b[i]!
    return s
  }
  if (metric === 'l2') {
    let s = 0
    for (let i = 0; i < len; i++) {
      const d = a[i]! - b[i]!
      s += d * d
    }
    return -Math.sqrt(s)
  }
  // cosine
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < len; i++) {
    dot += a[i]! * b[i]!
    na += a[i]! * a[i]!
    nb += b[i]! * b[i]!
  }
  if (na === 0 || nb === 0) return 0
  const cosine = dot / (Math.sqrt(na) * Math.sqrt(nb))
  return cosine // 1 - (1 - cosine) = cosine
}

function commitBatchFromStore(
  store: FakeStore,
  sql: string,
  params: ReadonlyArray<unknown>
): Array<Record<string, unknown>> {
  // Walk the SQL to identify how many things and actions are in the batch.
  // We rely on the placeholder-shape: things take 5 cols (ns, id, type, data, key), actions take 10 cols.
  // We scan params in chunks.
  const hasThings = /inserted_things/.test(sql)
  const hasActions = /inserted_actions/.test(sql)
  let i = 0
  let thingsInserted = 0
  let actionsInserted = 0
  if (hasThings) {
    // count placeholders in first VALUES (...) group block
    const thingsMatch = sql.match(
      /INSERT INTO\s+\w+\.things\s+\([^)]+\)\s+VALUES\s+([\s\S]+?)\s+ON CONFLICT/i
    )
    const placeholders = thingsMatch?.[1]?.match(/\$\d+/g) ?? []
    const cnt = placeholders.length / 5
    for (let k = 0; k < cnt; k++) {
      const ns = String(params[i++])
      const id = String(params[i++])
      const type = String(params[i++])
      const data = JSON.parse(String(params[i++]))
      i++ // the declared key (null for types with no $key)
      const key = store.thingKey(ns, id)
      if (!store.things.has(key)) {
        store.things.set(key, {
          ns,
          id,
          type,
          data,
          created_at: new Date(),
          updated_at: new Date(),
        })
        thingsInserted++
      }
    }
  }
  if (hasActions) {
    const actionsMatch = sql.match(
      /INSERT INTO\s+\w+\.actions\s+\([^)]+\)\s+VALUES\s+([\s\S]+?)\s+ON CONFLICT/i
    )
    const placeholders = actionsMatch?.[1]?.match(/\$\d+/g) ?? []
    const cnt = placeholders.length / 10
    for (let k = 0; k < cnt; k++) {
      const ns = String(params[i++])
      const id = String(params[i++])
      const verb = String(params[i++])
      const subject = (params[i++] ?? null) as string | null
      const object = (params[i++] ?? null) as string | null
      const roles = JSON.parse(String(params[i++]))
      const data = JSON.parse(String(params[i++]))
      const status = String(params[i++]) as ActionRow['status']
      const createdAtIso = String(params[i++])
      const completedAtIso = (params[i++] ?? null) as string | null
      if (!store.actions.has(id)) {
        store.actions.set(id, {
          ns,
          id,
          verb,
          subject,
          object,
          roles,
          data,
          status,
          created_at: new Date(createdAtIso),
          completed_at: completedAtIso ? new Date(completedAtIso) : null,
        })
        actionsInserted++
      }
    }
  }
  return [{ things_inserted: thingsInserted, actions_inserted: actionsInserted }]
}

// =============================================================================
// Tests — capabilities
// =============================================================================

describe('PostgresProvider — capability declaration', () => {
  let store: FakeStore
  let adapter: PostgresProvider

  beforeEach(() => {
    store = new FakeStore()
    adapter = new PostgresProvider({ executor: makeFakeExecutor(store) })
  })

  it('declares partitioned-by-tenant sharding by default', () => {
    expect(adapter.capabilities.adapter).toBe('pg+pgvector')
    expect(adapter.capabilities.shardingModel).toBe('partitioned-by-tenant')
  })

  it('allows overriding the sharding model to unsharded', () => {
    const a = new PostgresProvider({
      executor: makeFakeExecutor(store),
      shardingModel: 'unsharded',
    })
    expect(a.capabilities.shardingModel).toBe('unsharded')
  })

  it('declares Tier 3 analytics with hasLargeScans=false (per ADR-0003 caveats)', () => {
    const caps = adapter.capabilities
    expect(caps.analytics?.hasAggregations).toBe(true)
    expect(caps.analytics?.hasTimeSeries).toBe(true)
    expect(caps.analytics?.hasLargeScans).toBe(false)
  })

  it('declares Tier 4 vector search via pgvector (cosine, l2, dot)', () => {
    const caps = adapter.capabilities
    expect(caps.vectorSearch?.implementation).toBe('native')
    expect(caps.vectorSearch?.metrics).toEqual(['cosine', 'l2', 'dot'])
    expect(caps.vectorSearch?.maxDimensions).toBe(1536)
  })

  it('honours custom vectorDimensions', () => {
    const a = new PostgresProvider({
      executor: makeFakeExecutor(store),
      vectorDimensions: 3072,
    })
    expect(a.capabilities.vectorSearch?.maxDimensions).toBe(3072)
  })

  it('declares hasActionRecording: true and hasVerbRegistry: true', () => {
    expect(adapter.capabilities.hasActionRecording).toBe(true)
    expect(adapter.capabilities.hasVerbRegistry).toBe(true)
  })

  it('participates in capability discovery via getProviderCapabilities()', () => {
    const caps = getProviderCapabilities(adapter)
    expect(caps.adapter).toBe('pg+pgvector')
  })

  it('passes hasActionRecording / hasVerbRegistry / hasAnalytics type guards', () => {
    expect(hasActionRecording(adapter)).toBe(true)
    expect(hasVerbRegistry(adapter)).toBe(true)
    expect(hasAnalytics(adapter)).toBe(true)
  })

  it('passes hasVectorSearch type guard (Tier 4 implemented in aip-kh9l)', () => {
    expect(hasVectorSearch(adapter)).toBe(true)
  })

  it('declares ranked tsvector full-text search + key-lookup (aip-j10o)', () => {
    const caps = adapter.capabilities
    expect(caps.fullTextSearch?.implementation).toBe('tsvector')
    expect(caps.fullTextSearch?.rankedScores).toBe(true)
    expect(caps.fullTextSearch?.hasKeyLookup).toBe(true)
  })

  it('passes hasFullTextSearch type guard (method + capability agree)', () => {
    expect(hasFullTextSearch(adapter)).toBe(true)
  })
})

// =============================================================================
// Tests — Tier 1 CRUD
// =============================================================================

describe('PostgresProvider — Tier 1 CRUD', () => {
  let store: FakeStore
  let adapter: PostgresProvider

  beforeEach(() => {
    store = new FakeStore()
    adapter = new PostgresProvider({
      executor: makeFakeExecutor(store),
      namespace: 'tenant-1',
    })
  })

  it('create() inserts a row and returns the entity with $id/$type', async () => {
    const entity = await adapter.create('User', 'u1', { name: 'Alice' })
    expect(entity['$id']).toBe('u1')
    expect(entity['$type']).toBe('User')
    expect(entity['name']).toBe('Alice')
    expect(store.things.has('tenant-1:u1')).toBe(true)
  })

  it('create() generates an id when none provided', async () => {
    const entity = await adapter.create('User', undefined, { name: 'Bob' })
    expect(typeof entity['$id']).toBe('string')
    expect((entity['$id'] as string).length).toBeGreaterThan(0)
  })

  it('get() returns null for missing rows', async () => {
    const entity = await adapter.get('User', 'missing')
    expect(entity).toBeNull()
  })

  it('get() returns a row created via create()', async () => {
    await adapter.create('User', 'u1', { name: 'Alice' })
    const fetched = await adapter.get('User', 'u1')
    expect(fetched).not.toBeNull()
    expect(fetched?.['name']).toBe('Alice')
    expect(fetched?.['$id']).toBe('u1')
  })

  it('list() returns rows for the (ns, type)', async () => {
    await adapter.create('User', 'u1', { name: 'Alice' })
    await adapter.create('User', 'u2', { name: 'Bob' })
    await adapter.create('Order', 'o1', { total: 10 })
    const users = await adapter.list('User')
    expect(users.length).toBe(2)
    const names = users.map((u) => u['name'])
    expect(names).toContain('Alice')
    expect(names).toContain('Bob')
  })

  it('list() supports limit/offset', async () => {
    for (let i = 0; i < 5; i++) {
      await adapter.create('Item', `i${i}`, { idx: i })
    }
    const page = await adapter.list('Item', { limit: 2, offset: 1 })
    expect(page.length).toBe(2)
  })

  it('list() applies the where filter', async () => {
    await adapter.create('User', 'u1', { team: 'eng' })
    await adapter.create('User', 'u2', { team: 'sales' })
    const eng = await adapter.list('User', { where: { team: 'eng' } })
    expect(eng.length).toBe(1)
    expect(eng[0]?.['$id']).toBe('u1')
  })

  it('search() returns rows matching the query string', async () => {
    await adapter.create('User', 'u1', { name: 'Alice', team: 'engineering' })
    await adapter.create('User', 'u2', { name: 'Bob', team: 'sales' })
    const results = await adapter.search('User', 'engineering')
    expect(results.length).toBe(1)
    expect(results[0]?.['$id']).toBe('u1')
  })

  it('update() merges fields and bumps updatedAt', async () => {
    await adapter.create('User', 'u1', { name: 'Alice' })
    const updated = await adapter.update('User', 'u1', { team: 'eng' })
    expect(updated['name']).toBe('Alice')
    expect(updated['team']).toBe('eng')
    expect(updated['$id']).toBe('u1')
  })

  it('update() throws EntityNotFoundError for missing rows', async () => {
    await expect(adapter.update('User', 'missing', { x: 1 })).rejects.toThrow()
  })

  it('delete() removes the row and returns true', async () => {
    await adapter.create('User', 'u1', { name: 'Alice' })
    const result = await adapter.delete('User', 'u1')
    expect(result).toBe(true)
    expect(store.things.has('tenant-1:u1')).toBe(false)
  })

  it('delete() returns false for missing rows', async () => {
    const result = await adapter.delete('User', 'missing')
    expect(result).toBe(false)
  })

  it('namespace isolation: rows in one namespace are invisible to another', async () => {
    const a1 = new PostgresProvider({
      executor: makeFakeExecutor(store),
      namespace: 'tenant-A',
    })
    const a2 = new PostgresProvider({
      executor: makeFakeExecutor(store),
      namespace: 'tenant-B',
    })
    await a1.create('User', 'u1', { name: 'Alice' })
    expect(await a2.get('User', 'u1')).toBeNull()
    expect(await a1.get('User', 'u1')).not.toBeNull()
  })
})

// =============================================================================
// Tests — Tier 2 graph
// =============================================================================

describe('PostgresProvider — Tier 2 graph traversal via Actions', () => {
  let store: FakeStore
  let adapter: PostgresProvider

  beforeEach(() => {
    store = new FakeStore()
    adapter = new PostgresProvider({
      executor: makeFakeExecutor(store),
      namespace: 'tenant-1',
    })
  })

  it('relate() records a completed Action and related() reads it back', async () => {
    await adapter.create('User', 'u1', { name: 'Alice' })
    await adapter.create('Order', 'o1', { total: 100 })
    await adapter.relate('User', 'u1', 'placed', 'Order', 'o1')
    const orders = await adapter.related('User', 'u1', 'placed')
    expect(orders.length).toBe(1)
    expect(orders[0]?.['$id']).toBe('o1')
    expect(orders[0]?.['$type']).toBe('Order')
  })

  it('unrelate() removes the Action', async () => {
    await adapter.create('User', 'u1', { name: 'Alice' })
    await adapter.create('Order', 'o1', { total: 100 })
    await adapter.relate('User', 'u1', 'placed', 'Order', 'o1')
    await adapter.unrelate('User', 'u1', 'placed', 'Order', 'o1')
    const orders = await adapter.related('User', 'u1', 'placed')
    expect(orders.length).toBe(0)
  })

  it('delete() cascades to actions where the entity is subject or object', async () => {
    await adapter.create('User', 'u1', { name: 'Alice' })
    await adapter.create('Order', 'o1', { total: 100 })
    await adapter.relate('User', 'u1', 'placed', 'Order', 'o1')
    await adapter.delete('User', 'u1')
    expect(store.actions.size).toBe(0)
  })
})

// =============================================================================
// Tests — SVO Action recording
// =============================================================================

describe('PostgresProvider — SVO recordAction / queryActions', () => {
  let store: FakeStore
  let adapter: PostgresProvider

  beforeEach(() => {
    store = new FakeStore()
    adapter = new PostgresProvider({
      executor: makeFakeExecutor(store),
      namespace: 'tenant-1',
    })
  })

  it('recordAction() persists a row and returns the Action', async () => {
    const action = await adapter.recordAction({
      verb: 'approve',
      subject: 'priya',
      object: 'refund-1',
      status: 'completed',
    })
    expect(action.verb).toBe('approve')
    expect(action.subject).toBe('priya')
    expect(action.object).toBe('refund-1')
    expect(action.status).toBe('completed')
    expect(action.completedAt).toBeDefined()
    expect(action.id).toBeDefined()
  })

  it('recordAction() defaults status to pending and omits completedAt', async () => {
    const action = await adapter.recordAction({
      verb: 'create',
      subject: 'priya',
    })
    expect(action.status).toBe('pending')
    expect(action.completedAt).toBeUndefined()
  })

  it('queryActions() with no filter returns all actions in the namespace', async () => {
    await adapter.recordAction({ verb: 'create', subject: 'priya', status: 'completed' })
    await adapter.recordAction({ verb: 'approve', subject: 'priya', status: 'completed' })
    const all = await adapter.queryActions()
    expect(all.length).toBe(2)
  })

  it('queryActions() filters by verb', async () => {
    await adapter.recordAction({ verb: 'create', subject: 'priya', status: 'completed' })
    await adapter.recordAction({ verb: 'approve', subject: 'priya', status: 'completed' })
    const approves = await adapter.queryActions({ verb: 'approve' })
    expect(approves.length).toBe(1)
    expect(approves[0]?.verb).toBe('approve')
  })

  it('queryActions() filters by subject and object', async () => {
    await adapter.recordAction({
      verb: 'approve',
      subject: 'priya',
      object: 'r1',
      status: 'completed',
    })
    await adapter.recordAction({
      verb: 'approve',
      subject: 'priya',
      object: 'r2',
      status: 'completed',
    })
    const filtered = await adapter.queryActions({ subject: 'priya', object: 'r1' })
    expect(filtered.length).toBe(1)
    expect(filtered[0]?.object).toBe('r1')
  })

  it('queryActions() filters by status', async () => {
    await adapter.recordAction({ verb: 'create', status: 'completed' })
    await adapter.recordAction({ verb: 'create', status: 'pending' })
    const completed = await adapter.queryActions({ status: 'completed' })
    expect(completed.length).toBe(1)
    expect(completed[0]?.status).toBe('completed')
  })

  it('queryActions() supports an array of statuses', async () => {
    await adapter.recordAction({ verb: 'a', status: 'completed' })
    await adapter.recordAction({ verb: 'b', status: 'failed' })
    await adapter.recordAction({ verb: 'c', status: 'pending' })
    const terminal = await adapter.queryActions({ status: ['completed', 'failed'] })
    expect(terminal.length).toBe(2)
  })

  it('queryActions() filters by Frame role (recipient)', async () => {
    await adapter.recordAction({
      verb: 'send',
      subject: 'alice',
      object: 'msg-1',
      roles: { recipient: 'bob' },
      status: 'completed',
    })
    await adapter.recordAction({
      verb: 'send',
      subject: 'alice',
      object: 'msg-2',
      roles: { recipient: 'carol' },
      status: 'completed',
    })
    const toBob = await adapter.queryActions({ role: { recipient: 'bob' } })
    expect(toBob.length).toBe(1)
    expect(toBob[0]?.roles?.recipient).toBe('bob')
  })

  it('queryActions() supports limit/offset and orders by createdAt ASC', async () => {
    for (let i = 0; i < 3; i++) {
      await adapter.recordAction({
        verb: 'create',
        subject: `s${i}`,
        status: 'completed',
      })
      // tick the wall clock so created_at differs
      await new Promise((r) => setTimeout(r, 5))
    }
    const first = await adapter.queryActions({ limit: 1, offset: 0 })
    const second = await adapter.queryActions({ limit: 1, offset: 1 })
    expect(first[0]?.subject).toBe('s0')
    expect(second[0]?.subject).toBe('s1')
  })
})

// =============================================================================
// Tests — Verb registry
// =============================================================================

describe('PostgresProvider — Verb registry', () => {
  let store: FakeStore
  let adapter: PostgresProvider

  beforeEach(() => {
    store = new FakeStore()
    adapter = new PostgresProvider({
      executor: makeFakeExecutor(store),
      namespace: 'tenant-1',
    })
  })

  it('defineVerb() persists a verb with derived conjugations', async () => {
    const verb = await adapter.defineVerb({ name: 'approve' })
    expect(verb.name).toBe('approve')
    expect(verb.action).toBe('approve')
    expect(verb.act).toBe('approves')
    expect(verb.activity).toBe('approveing')
    expect(verb.event).toBe('approved')
  })

  it('getVerb() returns null for missing verbs', async () => {
    const v = await adapter.getVerb('missing')
    expect(v).toBeNull()
  })

  it('getVerb() returns a defined verb', async () => {
    await adapter.defineVerb({ name: 'approve', description: 'Approve a thing' })
    const v = await adapter.getVerb('approve')
    expect(v?.name).toBe('approve')
    expect(v?.description).toBe('Approve a thing')
  })

  it('listVerbs() returns all verbs ordered by name', async () => {
    await adapter.defineVerb({ name: 'create' })
    await adapter.defineVerb({ name: 'approve' })
    const verbs = await adapter.listVerbs()
    expect(verbs.map((v) => v.name)).toEqual(['approve', 'create'])
  })
})

// =============================================================================
// Tests — Cascade write fast path
// =============================================================================

describe('PostgresProvider — commitBatch (CTE jsonb-bulk write path)', () => {
  let store: FakeStore
  let adapter: PostgresProvider

  beforeEach(() => {
    store = new FakeStore()
    adapter = new PostgresProvider({
      executor: makeFakeExecutor(store),
      namespace: 'tenant-1',
    })
  })

  it('commits things and actions in one round-trip', async () => {
    const result = await adapter.commitBatch({
      things: [
        { type: 'Customer', id: 'c1', data: { name: 'Acme' } },
        { type: 'Order', id: 'o1', data: { total: 100 } },
      ],
      actions: [{ id: 'a1', verb: 'placedBy', subject: 'o1', object: 'c1', status: 'completed' }],
    })
    expect(result.thingsInserted).toBe(2)
    expect(result.actionsInserted).toBe(1)
    expect(store.things.size).toBe(2)
    expect(store.actions.size).toBe(1)
  })

  it('handles empty batches', async () => {
    const result = await adapter.commitBatch({})
    expect(result.thingsInserted).toBe(0)
    expect(result.actionsInserted).toBe(0)
  })

  it('handles things-only batches', async () => {
    const result = await adapter.commitBatch({
      things: [{ type: 'Customer', id: 'c1', data: { name: 'Acme' } }],
    })
    expect(result.thingsInserted).toBe(1)
    expect(result.actionsInserted).toBe(0)
  })

  it('handles actions-only batches', async () => {
    const result = await adapter.commitBatch({
      actions: [{ verb: 'noted', subject: 's1', status: 'completed' }],
    })
    expect(result.thingsInserted).toBe(0)
    expect(result.actionsInserted).toBe(1)
  })

  it('skips on conflict (DO NOTHING) for duplicate ids', async () => {
    await adapter.commitBatch({
      things: [{ type: 'Customer', id: 'c1', data: { name: 'Acme' } }],
    })
    const second = await adapter.commitBatch({
      things: [{ type: 'Customer', id: 'c1', data: { name: 'Acme v2' } }],
    })
    expect(second.thingsInserted).toBe(0)
    // First version remains
    const fetched = await adapter.get('Customer', 'c1')
    expect(fetched?.['name']).toBe('Acme')
  })

  it('emits a single SQL statement for the entire batch (cascade-write shape)', async () => {
    store.log = []
    await adapter.commitBatch({
      things: [
        { type: 'Customer', id: 'c1', data: { name: 'Acme' } },
        { type: 'Customer', id: 'c2', data: { name: 'Beta' } },
      ],
      actions: [{ id: 'a1', verb: 'noted', subject: 's1', status: 'completed' }],
    })
    // The CTE wraps both inserts in one statement.
    const cteEntries = store.log.filter((e) => e.sql.trim().toUpperCase().startsWith('WITH'))
    expect(cteEntries.length).toBe(1)
  })
})

// =============================================================================
// Tests — analyticsQuery + describe()
// =============================================================================

describe('PostgresProvider — analyticsQuery + describe', () => {
  it('describe() returns adapter / driver / namespace / schema', () => {
    const adapter = new PostgresProvider({
      executor: makeFakeExecutor(new FakeStore()),
      namespace: 'tenant-7',
      schema: 'custom',
      driver: 'neon-http',
    })
    const meta = adapter.describe()
    expect(meta.adapter).toBe('pg+pgvector')
    expect(meta.driver).toBe('neon-http')
    expect(meta.namespace).toBe('tenant-7')
    expect(meta.schema).toBe('custom')
  })

  it('analyticsQuery() forwards SQL to the executor', async () => {
    const store = new FakeStore()
    const adapter = new PostgresProvider({ executor: makeFakeExecutor(store) })
    await adapter.analyticsQuery('SELECT 1', {})
    expect(store.log.length).toBeGreaterThan(0)
    expect(store.log[store.log.length - 1]?.sql).toContain('SELECT 1')
  })
})

// =============================================================================
// Tests — Executor wrappers
// =============================================================================

describe('PostgresProvider — executor factories', () => {
  it('createNeonHttpExecutor wraps a neon function', async () => {
    const calls: Array<{ sql: string; params: ReadonlyArray<unknown> }> = []
    const fakeNeon = async (sql: string, params?: ReadonlyArray<unknown>) => {
      calls.push({ sql, params: params ?? [] })
      return [{ value: 1 }]
    }
    const exec = createNeonHttpExecutor(fakeNeon)
    const rows = await exec('SELECT 1', [42])
    expect(rows).toEqual([{ value: 1 }])
    expect(calls[0]?.sql).toBe('SELECT 1')
    expect(calls[0]?.params).toEqual([42])
  })

  it('createPgClientExecutor wraps postgres.js unsafe()', async () => {
    const calls: Array<{ sql: string; params: ReadonlyArray<unknown> }> = []
    const client = {
      unsafe: async (sql: string, params?: ReadonlyArray<unknown>) => {
        calls.push({ sql, params: params ?? [] })
        return [{ value: 2 }]
      },
    }
    const exec = createPgClientExecutor(client)
    const rows = await exec('SELECT 2', [99])
    expect(rows).toEqual([{ value: 2 }])
    expect(calls[0]?.sql).toBe('SELECT 2')
  })

  it('createPostgresProvider factory returns a usable PostgresProvider', () => {
    const provider = createPostgresProvider({
      executor: makeFakeExecutor(new FakeStore()),
    })
    expect(provider).toBeInstanceOf(PostgresProvider)
  })
})

// =============================================================================
// Tests — Tier 4 vector search (pgvector)
// =============================================================================

describe('PostgresProvider — Tier 4 vector search', () => {
  let store: FakeStore
  let adapter: PostgresProvider

  beforeEach(() => {
    store = new FakeStore()
    adapter = new PostgresProvider({
      executor: makeFakeExecutor(store),
      namespace: 'tenant-1',
    })
  })

  it('upsertEmbedding writes the vector literal as $4::vector', async () => {
    await adapter.create('Document', 'd1', { title: 'Alpha' })
    await adapter.upsertEmbedding('Document', 'd1', [0.1, 0.2, 0.3])

    const insert = store.log.find((l) => l.sql.includes('INTO') && l.sql.includes('embeddings'))
    expect(insert).toBeDefined()
    expect(insert?.sql).toContain('::vector')
    expect(insert?.params[0]).toBe('tenant-1')
    expect(insert?.params[1]).toBe('d1')
    expect(insert?.params[2]).toBe('Document')
    expect(insert?.params[3]).toBe('[0.1,0.2,0.3]')
    expect(store.embeddings.size).toBe(1)
  })

  it('upsertEmbedding rejects empty embeddings', async () => {
    await expect(adapter.upsertEmbedding('Document', 'd1', [])).rejects.toThrow(/non-empty/)
  })

  it('upsertEmbedding rejects oversize embeddings', async () => {
    const bigAdapter = new PostgresProvider({
      executor: makeFakeExecutor(store),
      vectorDimensions: 4,
    })
    await expect(bigAdapter.upsertEmbedding('Document', 'd1', [1, 2, 3, 4, 5])).rejects.toThrow(
      /exceeds/
    )
  })

  it('upsertEmbedding rejects NaN/Infinity values', async () => {
    await expect(adapter.upsertEmbedding('Document', 'd1', [0.1, NaN, 0.3])).rejects.toThrow(
      /finite/
    )
  })

  it('vectorSearch with default cosine metric uses <=> operator and returns ranked hits', async () => {
    await adapter.create('Document', 'd1', { title: 'Alpha' })
    await adapter.create('Document', 'd2', { title: 'Beta' })
    await adapter.upsertEmbedding('Document', 'd1', [1, 0, 0])
    await adapter.upsertEmbedding('Document', 'd2', [0, 1, 0])
    store.log = [] // reset to inspect query

    const hits = await adapter.vectorSearch('Document', [1, 0, 0])
    const select = store.log[store.log.length - 1]
    expect(select?.sql).toContain('<=>')
    expect(select?.sql).toContain('1 - (e.embedding <=>')
    expect(hits).toHaveLength(2)
    expect(hits[0]?.entity['$id']).toBe('d1')
    expect(hits[0]?.score).toBeGreaterThan(hits[1]?.score ?? -Infinity)
  })

  it('vectorSearch with l2 metric uses <-> operator', async () => {
    await adapter.create('Document', 'd1', { title: 'Alpha' })
    await adapter.upsertEmbedding('Document', 'd1', [1, 0, 0])
    store.log = []
    await adapter.vectorSearch('Document', [1, 0, 0], { metric: 'l2' })
    const select = store.log[store.log.length - 1]
    expect(select?.sql).toContain('<->')
    expect(select?.sql).not.toContain('<=>')
  })

  it('vectorSearch with dot metric uses <#> operator', async () => {
    await adapter.create('Document', 'd1', { title: 'Alpha' })
    await adapter.upsertEmbedding('Document', 'd1', [1, 0, 0])
    store.log = []
    await adapter.vectorSearch('Document', [1, 0, 0], { metric: 'dot' })
    const select = store.log[store.log.length - 1]
    expect(select?.sql).toContain('<#>')
  })

  it('vectorSearch passes positional params: [namespace, vector, type, limit]', async () => {
    await adapter.create('Document', 'd1', { title: 'A' })
    await adapter.upsertEmbedding('Document', 'd1', [1, 0])
    store.log = []
    await adapter.vectorSearch('Document', [1, 0], { limit: 5 })
    const select = store.log[store.log.length - 1]
    expect(select?.params).toEqual(['tenant-1', '[1,0]', 'Document', 5])
  })

  it('vectorSearch defaults limit to 10', async () => {
    store.log = []
    await adapter.vectorSearch('Document', [1, 0])
    const select = store.log[store.log.length - 1]
    expect(select?.params[3]).toBe(10)
  })

  it('vectorSearch filters by minScore', async () => {
    await adapter.create('Document', 'd1', { title: 'A' })
    await adapter.create('Document', 'd2', { title: 'B' })
    await adapter.upsertEmbedding('Document', 'd1', [1, 0])
    // d2 is orthogonal: cosine score will be 0
    await adapter.upsertEmbedding('Document', 'd2', [0, 1])
    const hits = await adapter.vectorSearch('Document', [1, 0], { minScore: 0.5 })
    expect(hits).toHaveLength(1)
    expect(hits[0]?.entity['$id']).toBe('d1')
  })

  it('vectorSearch rejects empty embeddings', async () => {
    await expect(adapter.vectorSearch('Document', [])).rejects.toThrow(/non-empty/)
  })

  it('vectorSearch rejects hamming metric', async () => {
    await expect(adapter.vectorSearch('Document', [1, 0], { metric: 'hamming' })).rejects.toThrow(
      /hamming/
    )
  })

  it('vectorSearch only returns rows of the requested type', async () => {
    await adapter.create('Document', 'd1', { title: 'A' })
    await adapter.create('Article', 'a1', { headline: 'X' })
    await adapter.upsertEmbedding('Document', 'd1', [1, 0])
    await adapter.upsertEmbedding('Article', 'a1', [1, 0])
    const hits = await adapter.vectorSearch('Document', [1, 0])
    expect(hits).toHaveLength(1)
    expect(hits[0]?.entity['$type']).toBe('Document')
  })

  it('hits carry $id, $type, and entity data', async () => {
    await adapter.create('Document', 'd1', { title: 'Alpha', words: 3 })
    await adapter.upsertEmbedding('Document', 'd1', [1, 0])
    const hits = await adapter.vectorSearch('Document', [1, 0])
    expect(hits[0]?.entity['$id']).toBe('d1')
    expect(hits[0]?.entity['$type']).toBe('Document')
    expect(hits[0]?.entity['title']).toBe('Alpha')
    expect(hits[0]?.entity['words']).toBe(3)
  })
})

// =============================================================================
// Tests — Lexical / exact tiers (tsvector FTS + normalized-key index, aip-j10o)
// =============================================================================

describe('PostgresProvider — fullTextSearch (tsvector query construction)', () => {
  let store: FakeStore
  let adapter: PostgresProvider

  beforeEach(() => {
    store = new FakeStore()
    adapter = new PostgresProvider({ executor: makeFakeExecutor(store), namespace: 'tenant-1' })
  })

  it('emits websearch_to_tsquery + ts_rank with the configured regconfig', async () => {
    await adapter.create('Doc', 'd1', { name: 'neural network training' })
    await adapter.fullTextSearch('Doc', 'neural network')
    const ftsSql = store.log.find((e) => /ts_rank/i.test(e.sql))
    expect(ftsSql).toBeDefined()
    expect(ftsSql!.sql).toMatch(/websearch_to_tsquery\('english'/)
    expect(ftsSql!.sql).toMatch(/ts_rank\(/)
    // ts_rank normalization flag 32 => score in [0,1].
    expect(ftsSql!.sql).toMatch(/,\s*32\)\s*AS score/)
    // index expression is built with the same to_tsvector(...) the query uses.
    expect(ftsSql!.sql).toMatch(/to_tsvector\('english'/)
    expect(ftsSql!.sql).toMatch(/@@/)
    // user query is a bound param, never interpolated.
    expect(ftsSql!.params).toContain('neural network')
    expect(ftsSql!.sql).not.toContain('neural network ')
  })

  it('honours a custom ftsConfig in both the query and the rank', async () => {
    const a = new PostgresProvider({ executor: makeFakeExecutor(store), ftsConfig: 'simple' })
    await a.create('Doc', 'd1', { name: 'audit trails' })
    await a.fullTextSearch('Doc', 'audit')
    const ftsSql = store.log.find((e) => /ts_rank/i.test(e.sql))
    expect(ftsSql!.sql).toMatch(/websearch_to_tsquery\('simple'/)
    expect(ftsSql!.sql).toMatch(/to_tsvector\('simple'/)
  })

  it('rejects an injection-shaped ftsConfig at construction', () => {
    expect(
      () => new PostgresProvider({ executor: makeFakeExecutor(store), ftsConfig: "x'; --" })
    ).toThrow(/ftsConfig/)
  })

  it('ranks multi-term overlap highest and normalizes score into [0,1]', async () => {
    await adapter.create('Doc', 'd1', { name: 'neural network training' })
    await adapter.create('Doc', 'd2', { name: 'neural pasta recipe' })
    const hits = await adapter.fullTextSearch('Doc', 'neural network')
    expect(hits.length).toBeGreaterThanOrEqual(1)
    expect(hits[0]!.entity['$id']).toBe('d1')
    for (const h of hits) {
      expect(h.score).toBeGreaterThan(0)
      expect(h.score).toBeLessThanOrEqual(1)
    }
  })

  it('applies minScore filtering client-side', async () => {
    await adapter.create('Doc', 'd1', { name: 'neural network training' })
    await adapter.create('Doc', 'd2', { name: 'pasta neural' })
    const all = await adapter.fullTextSearch('Doc', 'neural network')
    const filtered = await adapter.fullTextSearch('Doc', 'neural network', { minScore: 0.6 })
    expect(filtered.length).toBeLessThanOrEqual(all.length)
    for (const h of filtered) expect(h.score).toBeGreaterThanOrEqual(0.6)
  })

  it('passes the limit through as a bound param', async () => {
    await adapter.create('Doc', 'd1', { name: 'alpha beta' })
    await adapter.fullTextSearch('Doc', 'alpha', { limit: 5 })
    const ftsSql = store.log.find((e) => /ts_rank/i.test(e.sql))
    expect(ftsSql!.params).toContain(5)
  })
})

describe('PostgresProvider — keyLookup (normalized-key expression index)', () => {
  let store: FakeStore
  let adapter: PostgresProvider

  beforeEach(() => {
    store = new FakeStore()
    adapter = new PostgresProvider({ executor: makeFakeExecutor(store), namespace: 'tenant-1' })
  })

  it('resolves an exact normalized name in a single indexed probe (no ILIKE)', async () => {
    await adapter.create('Problem', 'p1', { name: 'Keep audit trails accurate' })
    const id = await adapter.keyLookup('Problem', 'keep audit trails accurate')
    expect(id).toBe('p1')
    const probe = store.log.find((e) => /regexp_replace/i.test(e.sql))
    expect(probe).toBeDefined()
    expect(probe!.sql).toMatch(/lower\(/)
    expect(probe!.sql).toMatch(/LIMIT 1/i)
    // It must NOT be an ILIKE substring narrow.
    expect(store.log.some((e) => /ILIKE/i.test(e.sql))).toBe(false)
    // The normalized key is a bound param.
    expect(probe!.params).toContain('keep audit trails accurate')
  })

  it('resolves via an explicit normalized key field (key wins over name)', async () => {
    await adapter.create('SKU', 's1', { code: 'ABC-123', key: 'abc-123' })
    const id = await adapter.keyLookup('SKU', 'abc-123')
    expect(id).toBe('s1')
  })

  it('returns null for a substring that is not an exact normalized key', async () => {
    await adapter.create('Problem', 'p1', { name: 'Keep audit trails accurate' })
    expect(await adapter.keyLookup('Problem', 'keep audit trail')).toBeNull()
  })

  it('returns null for an empty key without touching the executor', async () => {
    const before = store.log.length
    expect(await adapter.keyLookup('Problem', '')).toBeNull()
    expect(store.log.length).toBe(before)
  })
})

describe('bootstrapSchema — lexical/exact-tier index DDL (aip-j10o)', () => {
  function capturingExecutor(): { executor: PgExecutor; sql: string[] } {
    const sql: string[] = []
    const executor: PgExecutor = async (text) => {
      sql.push(text)
      return []
    }
    return { executor, sql }
  }

  it('creates the FTS GIN index over the same to_tsvector expression the query uses', async () => {
    const { executor, sql } = capturingExecutor()
    await bootstrapSchema(executor, { withVector: false })
    const ddl = sql.find((s) => /things_fts_gin_idx/.test(s))
    expect(ddl).toBeDefined()
    expect(ddl!).toMatch(/USING gin/i)
    expect(ddl!).toMatch(/to_tsvector\('english'/)
  })

  it('creates the normalized-key expression index', async () => {
    const { executor, sql } = capturingExecutor()
    await bootstrapSchema(executor, { withVector: false })
    const ddl = sql.find((s) => /things_normkey_idx/.test(s))
    expect(ddl).toBeDefined()
    expect(ddl!).toMatch(/lower\(/)
    expect(ddl!).toMatch(/regexp_replace/)
  })

  it('honours a custom ftsConfig in the FTS index DDL', async () => {
    const { executor, sql } = capturingExecutor()
    await bootstrapSchema(executor, { withVector: false, ftsConfig: 'simple' })
    const ddl = sql.find((s) => /things_fts_gin_idx/.test(s))
    expect(ddl!).toMatch(/to_tsvector\('simple'/)
  })

  it('keeps the FTS index best-effort: a failing CREATE does not abort bootstrap', async () => {
    const sql: string[] = []
    const executor: PgExecutor = async (text) => {
      sql.push(text)
      if (/things_fts_gin_idx/.test(text)) throw new Error('FTS config not available')
      return []
    }
    await expect(bootstrapSchema(executor, { withVector: false })).resolves.toBeUndefined()
    // bootstrap still ran the later DDL (verbs table) despite the FTS failure.
    expect(sql.some((s) => /\.verbs/.test(s))).toBe(true)
  })
})
