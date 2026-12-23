/**
 * PostgresProvider and ClickHouseProvider over real servers. Skipped unless named:
 *
 *   PG_TEST_URL=postgresql://user@localhost/db   (needs psql on the PATH, and a UTF-8 database)
 *   CLICKHOUSE_TEST_URL=http://localhost:8123   (or http://user:password@localhost:8123)
 *
 * With REQUIRE_DATABASES, as in CI, a missing name is an error.
 *
 * Every run drops and recreates its own `ai_database_test` schema and databases.
 */

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  bootstrapClickHouseSchema,
  createClickHouseHttpFetcher,
  createClickHouseProvider,
  type ClickHouseProvider,
} from '../src/ch-adapter.js'
import { ClickHouseDurableProvider } from '../src/durable-clickhouse.js'
import { setBatchScheduler } from '../src/durable-promise.js'
import { createMemoryProvider } from '../src/memory-provider.js'
import {
  bootstrapSchema,
  createPostgresProvider,
  type PgExecutor,
  type PostgresProvider,
} from '../src/pg-adapter.js'
import type { DBProvider } from '../src/schema/provider.js'
import { recordWrites } from '../src/schema/recorded-writes.js'
import { filtersActions } from './action-filters.js'
import { linksEqualText } from './exact-references.js'
import { createProviderComplianceSuite } from './provider-compliance-suite.js'
import {
  acceptsTheWrongType,
  deletesActionsWithTheLastRecord,
  deletesOnlyItsRelations,
  findsRelationsWithTheWrongType,
  followsAChangedMatch,
  followsAChangedReference,
  keepsOneEdgePerRelation,
  keepsTheTypeOfAGivenId,
  keepsTheTypesOfAResolvedList,
  keepsTheTypesOnUpdate,
  storesTheTypeOfAGivenId,
  searchesVectorsOfTheType,
  tellsTypesApart,
  unrelatesWithTheWrongType,
  updatesFromACopy,
  writesEdgesOfLongIds,
} from './relations-of-two-types.js'
import { refusesHandlers } from './db-on.js'
import { followsIds, followsTheTypeOfAnId } from './follows-ids.suite.js'
import { storesCopiesOfRecords } from './record-copies.js'
import { replacesRecords } from './replaces-records.js'
import { findsRelationsOfOlderVersions, storesRelationsOnce } from './repeated-cascade.js'
import { sortsRecords } from './sort-order.js'

const NAME = 'ai_database_test'
const pgUrl = process.env['PG_TEST_URL']
const chUrl = process.env['CLICKHOUSE_TEST_URL']
const run = promisify(execFile)

if (process.env['REQUIRE_DATABASES'] && !(pgUrl && chUrl)) {
  throw new Error('Set PG_TEST_URL and CLICKHOUSE_TEST_URL, or these tests are skipped')
}

/** fetch() does not take a URL with a name and a password in it */
function clickHouse(database?: string) {
  const { origin, username, password } = new URL(chUrl ?? 'http://localhost')
  return createClickHouseHttpFetcher({
    url: origin,
    ...(username && { username, password }),
    ...(database && { database }),
  })
}

function literal(value: unknown): string {
  if (value === null || value === undefined) return 'NULL'
  return typeof value === 'number' ? String(value) : `'${String(value).replace(/'/g, "''")}'`
}

/** Runs SQL from stdin, because Linux refuses an argument of 128 KB or more */
async function psqlOutput(sql: string, url = pgUrl!): Promise<string> {
  const running = run('psql', [url, '-XqAt', '-v', 'ON_ERROR_STOP=1'], { maxBuffer: 2 ** 26 })
  // psql can exit before it has read everything. Its exit code and message say why, not EPIPE.
  running.child.stdin!.on('error', () => {})
  running.child.stdin!.end(`${sql}\n;\n`)
  return (await running).stdout
}

/** Saves a driver dependency. PREPARE keeps the parameters apart from the SQL, as a driver does. */
const psqlAs =
  (role?: string): PgExecutor =>
  async (sql, params = []) => {
    // commitBatch() writes in a WITH, which cannot be wrapped. Its counts are not needed here
    const rows = /^\s*select|returning/i.test(sql) && !/^\s*with/i.test(sql)
    const query = rows
      ? `WITH rows AS (${sql}) SELECT coalesce(json_agg(rows), '[]') FROM rows`
      : sql
    const command = params.length
      ? `PREPARE query AS ${query}; EXECUTE query(${params.map(literal).join(', ')})`
      : query
    const stdout = await psqlOutput(role ? `SET ROLE ${role}; ${command}` : command)
    return rows ? JSON.parse(stdout) : []
  }
const psql = psqlAs()

/** The memory provider is the reference for filters, order and paging */
function createQueryParitySuite(
  open: (namespace?: string) => PostgresProvider | ClickHouseProvider,
  /** Replaces the data of every thing without the checks of the provider */
  setData: (json: string) => Promise<unknown>
) {
  it('stores the relations of a repeated cascade once', () => storesRelationsOnce(open()), 60_000)
  it('refuses a handler of db.on(), because it has no events', () => refusesHandlers(open()))
  it('replaces a record with db.set()', () => replacesRecords(open()), 60_000)
  it('commits many actions with an id once', async () => {
    const actions = Array.from({ length: 1000 }, (_, n) => ({
      id: `${'i'.repeat(200)}${n}`,
      verb: 'sent',
      subject: `${'s'.repeat(200)}${n}`,
    }))
    const provider = open()
    await provider.commitBatch({ actions: actions.slice(0, 600) })
    await provider.commitBatch({ actions: [...actions, actions[999]!] })
    const ids = (await provider.queryActions({ verb: 'sent' })).map(({ id }) => id)
    expect(ids.sort()).toEqual(actions.map(({ id }) => id).sort())
  }, 60_000)
  it(
    'finds the relations that an older version stored',
    () => findsRelationsOfOlderVersions(open()),
    60_000
  )

  it('undoes an update of a value that is not accepted any more', async () => {
    const provider = open()
    await provider.create('Part', 'p', {})
    const old = { constructor: { by: 'Ann' } }
    await setData(JSON.stringify({ old, count: 1, createdAt: '2026-01-01T00:00:00.000Z' }))
    const { provider: recorded, undo } = recordWrites(provider)
    await recorded.update('Part', 'p', { old: null, count: 2 })
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect((await undo(new Error('disk full'))).message).toBe('disk full')
    expect(await provider.get('Part', 'p')).toMatchObject({ old, count: 1 })
    await expect(provider.update('Part', 'p', { old })).rejects.toThrow('cannot hold')
  })

  it('says when a record of a batch was created', async () => {
    const provider = open()
    const createdAt = '2001-01-01T00:00:00.000Z'
    const before = Date.now()
    await provider.commitBatch({
      things: [
        { id: 'new', type: 'Part', data: { n: 1 } },
        { id: 'old', type: 'Part', data: { n: 2, createdAt } },
      ],
    })
    const [fresh, imported] = await provider.list('Part', { orderBy: 'n' })
    expect(Date.parse(fresh!['createdAt'] as string)).toBeGreaterThanOrEqual(before)
    expect(fresh!['updatedAt']).toBe(fresh!['createdAt'])
    expect(imported).toMatchObject({ createdAt })
    expect(imported!['updatedAt']).toBe(fresh!['updatedAt'])
  })

  const values = [
    1,
    2,
    10,
    -1.5,
    0,
    1e21,
    true,
    false,
    null,
    undefined,
    '',
    '10',
    'b',
    'B',
    'a',
    'é',
    '名',
    '\u{1F600}',
    "it's",
    'back\\slash',
    'tab\tnew\nline',
    '"quoted"',
    '100%',
    '$1 {p0:String}',
    '\\N',
  ]
  const things = values.map((value, n) => ({
    id: `t${String(n).padStart(2, '0')}`,
    type: 'Thing',
    data: {
      value,
      "o'dd \\ key": value,
      even: n % 2 === 0,
      title: `${'x'.repeat(n % 5)} find ${n}`,
    },
  }))

  async function load(rows: typeof things) {
    const memory = createMemoryProvider()
    const provider = open()
    for (const { id, data } of rows) await memory.create('Thing', id, data)
    await provider.commitBatch({ things: rows })
    const same = async (read: (from: DBProvider) => Promise<Record<string, unknown>[]>) => {
      const ids = (found: Record<string, unknown>[]) => found.map((row) => row['$id'])
      const expected = ids(await read(memory))
      expect(ids(await read(provider))).toEqual(expected)
      return expected
    }
    return { provider, same }
  }

  it('filters by any scalar as the memory provider does', async () => {
    const { same } = await load(things)
    for (const value of [...values, 'missing', 11, -0, NaN, {}, []]) {
      for (const field of ['value', "o'dd \\ key"]) {
        await same((from) => from.list('Thing', { where: { [field]: value } }))
        await same((from) =>
          from.search('Thing', 'find', { fields: ['title'], where: { [field]: value } })
        )
      }
    }
    for (const where of [{ $id: 't03' }, { $type: 'Thing' }, { $type: 'Other' }, { $id: 3 }]) {
      await same((from) => from.list('Thing', { where }))
    }
  })

  it('sorts as the memory provider does', async () => {
    const { same } = await load(things)
    for (const order of ['asc', 'desc'] as const) {
      for (const orderBy of ['value', '$id', 'missing', 'title', 'even']) {
        await same((from) => from.list('Thing', { orderBy, order }))
        await same((from) => from.list('Thing', { orderBy, order, offset: 2, limit: 3 }))
      }
    }
  })

  it('searches, scores and pages as the memory provider does', async () => {
    const { same } = await load(things)
    const fields = ['title']
    expect(await same((from) => from.search('Thing', 'FIND', { fields }))).toHaveLength(
      things.length
    )
    for (const options of [
      { offset: 3, limit: 4 },
      { where: { even: true }, offset: 2, limit: 100 },
      { offset: 1000 },
      { minScore: 0.8 },
      { orderBy: 'title', order: 'desc' as const, limit: 7 },
      { fields: ['title', 'missing'] },
      { fields: ['__proto__'] },
      { fields: [] },
    ]) {
      await same((from) => from.search('Thing', 'find', { fields, ...options }))
    }
    for (const query of [
      "it's",
      '100%',
      'É',
      '名',
      '\u{1F600}',
      '%',
      '_',
      '\\',
      '{p0:String}',
      "'; --",
    ]) {
      await same((from) => from.search('Thing', query, { fields: ['value'] }))
    }
  })

  it('stays in its namespace whatever a role is called', async () => {
    await open('other').recordAction({ verb: 'send', roles: { recipient: 'bob' } as never })
    for (const role of ["x' = 'y' OR ns <> 'z' OR '1", "x') = 'y' OR ns <> 'z' OR ('1"]) {
      expect(await open().queryActions({ role: { [role]: 'bob' } } as never)).toEqual([])
    }
  })

  it('takes the names and values of an action query as text', async () => {
    const roles = [
      'recipient',
      "o'clock",
      'back\\slash',
      '"quoted"',
      '$1 {p0:String}',
      "x' = 'y' OR ns <> '",
      "x' OR 1=1 --",
      "\\' OR 1=1 --",
    ]
    for (const namespace of ['test', "o'ther"]) {
      for (const role of roles) {
        await open(namespace).recordAction({
          verb: role,
          subject: role,
          object: role,
          roles: { [role]: namespace } as never,
          status: 'completed',
        })
      }
    }
    for (const namespace of ['test', "o'ther"]) {
      const provider = open(namespace)
      for (const text of roles) {
        for (const query of [
          { role: { [text]: namespace } },
          { verb: text },
          { subject: text },
          { object: text },
          { role: { subject: text, object: text } },
        ]) {
          const found = await provider.queryActions(query as never)
          expect(found.map((action) => action.roles)).toEqual([{ [text]: namespace }])
        }
        expect(await provider.queryActions({ role: { [text]: 'nobody' } } as never)).toEqual([])
        expect(await provider.queryActions({ role: { recipient: text } } as never)).toEqual([])
        expect(await provider.queryActions({ role: { [text]: undefined } } as never)).toEqual([])
      }
    }
  })

  it('sorts as every provider does', () => sortsRecords(open()))

  it('links equal text only', async () => {
    const provider = open()
    await linksEqualText(provider, (type, rows) =>
      provider.commitBatch({ things: rows.map((row) => ({ ...row, type })) })
    )
  }, 60_000)

  it('filters actions by status and role as every provider does', async () => {
    const provider = open()
    await filtersActions(provider)
    for (const limit of [NaN, 0.5, 1e300]) {
      await expect(provider.list('Thing', { limit })).rejects.toThrow('Invalid limit')
      await expect(provider.search('Thing', 'x', { limit })).rejects.toThrow('Invalid limit')
    }
    expect(await provider.list('Thing', { limit: Number.MAX_SAFE_INTEGER })).toEqual([])
  })

  it('returns every match unless limited', async () => {
    const provider = open()
    const rows = Array.from({ length: 2500 }, (_, n) => ({
      id: `r${n}`,
      type: 'Row',
      data: { text: 'match', half: n % 2 },
    }))
    await provider.commitBatch({ things: rows })
    expect(await provider.list('Row')).toHaveLength(2500)
    expect(await provider.list('Row', { offset: 2400 })).toHaveLength(100)
    expect(await provider.list('Row', { limit: 0 })).toEqual([])
    expect(await provider.search('Row', 'match')).toHaveLength(2500)
    expect(
      await provider.search('Row', 'match', { where: { half: 1 }, offset: 1200 })
    ).toHaveLength(50)
  })

  it('returns every action unless limited, and pages through those of one moment', async () => {
    const provider = open()
    const actions = Array.from({ length: 2500 }, (_, n) => ({ id: `a${n}`, verb: 'send' }))
    await provider.commitBatch({ actions })
    expect(await provider.queryActions()).toHaveLength(2500)
    expect(await provider.queryActions({ limit: Infinity, offset: 2400 })).toHaveLength(100)
    expect(await provider.queryActions({ limit: 0 })).toEqual([])
    const ids = new Set<string>()
    for (let offset = 0; offset < 2500; offset += 500) {
      const page = await provider.queryActions({ verb: 'send', limit: 500, offset })
      for (const { id } of page) ids.add(id)
    }
    expect(ids.size).toBe(2500)
    await expect(provider.queryActions({ limit: -1 })).rejects.toThrow('Invalid limit')
    await expect(provider.queryActions({ offset: '1' as never })).rejects.toThrow('Invalid offset')
  })
}

describe.runIf(pgUrl)('Postgres', () => {
  const open = (namespace = 'test') =>
    createPostgresProvider({ executor: psql, namespace, schema: NAME })

  beforeAll(async () => {
    // In any other, psql counts and compares the bytes of the texts that these tests send
    const encoding = (await psqlOutput('SHOW server_encoding')).trim()
    if (encoding !== 'UTF8') {
      throw new Error(
        `PG_TEST_URL needs a database with the encoding UTF8, and this one has ${encoding}`
      )
    }
  })

  beforeEach(async () => {
    await psql(`DROP SCHEMA IF EXISTS ${NAME} CASCADE`)
    await psql(`CREATE SCHEMA ${NAME}`)
    await bootstrapSchema(psql, { schema: NAME, withVector: false })
  })

  createProviderComplianceSuite('PostgresProvider', { factory: open })
  it('accepts the wrong type of a union', async () => acceptsTheWrongType(await open()))
  it('deletes a relation by the wrong type of a union', async () =>
    unrelatesWithTheWrongType(await open()))
  it('stores the type of a given id', async () => storesTheTypeOfAGivenId(await open()))
  it('follows a changed reference', async () => followsAChangedReference(await open()))
  it('follows a changed match', async () => followsAChangedMatch(await open()))
  it('writes Edges of long ids', async () => writesEdgesOfLongIds(await open()))
  it('updates from a copy', async () => updatesFromACopy(await open()), 60_000)
  it.each(followsIds)('%s', (_name, check) => check(async () => open(crypto.randomUUID())), 120_000)
  it('finds relations with the wrong type', async () =>
    findsRelationsWithTheWrongType(await open()))
  it('stores copies of records', async () => storesCopiesOfRecords(await open()), 60_000)
  it('is asked by a helper that takes long queries and reports errors', async () => {
    const long = 'é'.repeat(2 ** 20)
    expect(await psql('SELECT length($1::text) AS length', [long])).toEqual([{ length: 2 ** 20 }])
    await expect(psql('SELECT missing')).rejects.toThrow('column "missing" does not exist')
    await expect(psqlOutput(`SELECT missing;\nSELECT 1`)).rejects.toMatchObject({ stdout: '' })
    // Nothing listens on port 1, so psql exits without reading its input
    const nowhere = 'postgresql://test@127.0.0.1:1/test'
    await expect(psqlOutput(`SELECT '${long}'`, nowhere)).rejects.toThrow('connection to server')
  })

  createQueryParitySuite(open, (json) => psql(`UPDATE ${NAME}.things SET data = $1::jsonb`, [json]))

  it('deletes the embedding with the record', async () => {
    const provider = open()
    // As bootstrapSchema() makes it, without the extension pgvector
    await psql(`CREATE TABLE ${NAME}.embeddings (ns text, thing_id text, type text, embedding text,
      PRIMARY KEY (ns, thing_id))`)
    const created: Record<string, Record<string, unknown>> = {}
    for (const id of ['a', 'b', 'c']) created[id] = await provider.create('Post', id, {})
    await psql(`INSERT INTO ${NAME}.embeddings
      SELECT ns, id, type, '[1]' FROM (VALUES ('test'), ('other')) n (ns),
      (VALUES ('a', 'Post'), ('b', 'Post'), ('c', 'Post')) t (id, type)`)
    const embedded = async () =>
      (await psql(`SELECT ns || ' ' || thing_id AS id FROM ${NAME}.embeddings ORDER BY 1`)).map(
        ({ id }) => id
      )

    expect(await provider.delete('Post', 'a')).toBe(true)
    await provider.undoCreate('Post', 'b', created['b']!)
    // Not the record that it is told of
    await provider.undoCreate('Post', 'c', { createdAt: 'x' })
    expect(await provider.get('Post', 'a')).toBeNull()
    expect(await provider.get('Post', 'b')).toBeNull()
    expect(await provider.get('Post', 'c')).not.toBeNull()
    expect(await embedded()).toEqual(['other a', 'other b', 'other c', 'test c'])

    // The same provider goes on when the table is gone
    await psql(`DROP TABLE ${NAME}.embeddings`)
    expect(await provider.delete('Post', 'c')).toBe(true)
  })

  it('leaves another table with the name embeddings alone', async () => {
    const provider = open()
    await psql(`CREATE TABLE ${NAME}.embeddings (id text, vector text)`)
    await psql(`INSERT INTO ${NAME}.embeddings VALUES ('a', '[1]')`)
    await provider.create('Post', 'a', {})
    expect(await provider.delete('Post', 'a')).toBe(true)
    expect(await psql(`SELECT id FROM ${NAME}.embeddings`)).toEqual([{ id: 'a' }])
  })

  it('needs SELECT and DELETE on the table of embeddings to delete', async () => {
    await psql(`CREATE TABLE ${NAME}.embeddings (ns text, thing_id text)`)
    const role = `${NAME}_role`
    await psql(`DROP ROLE IF EXISTS ${role}`)
    await psql(`CREATE ROLE ${role}`)
    try {
      await psql(`GRANT USAGE ON SCHEMA ${NAME} TO ${role}`)
      await psql(`GRANT ALL ON ALL TABLES IN SCHEMA ${NAME} TO ${role}`)
      const allowed = async (rights: string) => {
        await psql(`REVOKE ALL ON ${NAME}.embeddings FROM ${role}`)
        await psql(`GRANT ${rights} ON ${NAME}.embeddings TO ${role}`)
        const id = rights.replace(/\W+/g, '-')
        await open().create('Post', id, {})
        const provider = createPostgresProvider({
          executor: psqlAs(role),
          namespace: 'test',
          schema: NAME,
        })
        const error = await provider.delete('Post', id).then(
          () => undefined,
          (thrown: Error) => thrown.message
        )
        return { error, stays: (await open().get('Post', id)) !== null }
      }
      const denied = expect.stringContaining('permission denied for table embeddings')
      expect(await allowed('SELECT')).toEqual({ error: denied, stays: true })
      expect(await allowed('DELETE')).toEqual({ error: denied, stays: true })
      expect(await allowed('SELECT, DELETE')).toEqual({ error: undefined, stays: false })
    } finally {
      await psql(`DROP OWNED BY ${role}`)
      await psql(`DROP ROLE ${role}`)
    }
  })

  it('lets one of several concurrent creates win', async () => {
    const attempts = Array.from({ length: 8 }, (_, n) => open().create('User', 'u', { n }))
    const results = await Promise.allSettled(attempts)
    const winners = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
    expect(winners).toHaveLength(1)
    expect(await open().get('User', 'u')).toEqual(winners[0])
  })

  it('rejects an id that another type uses', async () => {
    await open().create('User', 'u', {})
    await expect(open().create('Post', 'u', {})).rejects.toThrow('already exists')
  })
})

describe.runIf(chUrl)('ClickHouse', () => {
  const fetcher = clickHouse()
  const open = (namespace = 'test') =>
    createClickHouseProvider({ fetcher, namespace, database: NAME })

  beforeAll(async () => {
    await fetcher(`DROP DATABASE IF EXISTS ${NAME}`)
    await bootstrapClickHouseSchema(fetcher, { database: NAME })
  })

  beforeEach(async () => {
    for (const table of ['things', 'actions', 'verbs', 'embeddings']) {
      await fetcher(`TRUNCATE TABLE ${NAME}.${table}`)
    }
  })

  createProviderComplianceSuite('ClickHouseProvider', { factory: open })
  it('accepts the wrong type of a union', async () => acceptsTheWrongType(await open()))
  it('deletes a relation by the wrong type of a union', async () =>
    unrelatesWithTheWrongType(await open()))
  it('stores the type of a given id', async () => storesTheTypeOfAGivenId(await open()))
  it('follows a changed reference', async () => followsAChangedReference(await open()))
  it('follows a changed match', async () => followsAChangedMatch(await open()))
  it('writes Edges of long ids', async () => writesEdgesOfLongIds(await open()))
  it('updates from a copy', async () => updatesFromACopy(await open()), 60_000)
  it('a relation follows the type of the same id', async () => followsTheTypeOfAnId(await open()))
  it.each(followsIds)('%s', (_name, check) => check(async () => open(crypto.randomUUID())), 120_000)
  it('finds relations with the wrong type', async () =>
    findsRelationsWithTheWrongType(await open()))
  it('keeps the types of a resolved list', async () => keepsTheTypesOfAResolvedList(await open()))
  it('keeps the type of a given id', async () => keepsTheTypeOfAGivenId(await open()))
  it('keeps the types on update', async () => keepsTheTypesOnUpdate(await open()))
  it('tells the types of relations apart', async () => tellsTypesApart(await open()))
  it('deletes only the relations of the record', async () => deletesOnlyItsRelations(await open()))
  it('keeps one Edge per relation', async () => keepsOneEdgePerRelation(await open()))
  it('deletes actions with the last record', async () =>
    deletesActionsWithTheLastRecord(await open()))
  it('searches only the vectors of the type', async () => searchesVectorsOfTheType(await open()))
  it('stores copies of records', async () => storesCopiesOfRecords(await open()), 60_000)
  createQueryParitySuite(open, async (json) => {
    await fetcher(
      `INSERT INTO ${NAME}.things (ns, id, type, data, version)
       SELECT ns, id, type, {json:String}, toUnixTimestamp64Milli(now64(3)) - 60000
       FROM ${NAME}.things FINAL`,
      undefined,
      { json }
    )
  })

  it('reads related entities at their latest version', async () => {
    const provider = open()
    await provider.create('User', 'ann', { name: 'Ann' })
    await provider.create('Post', 'p', { title: 'Hello' })
    await new Promise((resolve) => setTimeout(resolve, 5))
    await provider.update('Post', 'p', { title: 'Changed' })
    await provider.relate('User', 'ann', 'wrote', 'Post', 'p')

    const related = await provider.related('User', 'ann', 'wrote')
    expect(related).toEqual([
      expect.objectContaining({ $id: 'p', $type: 'Post', title: 'Changed' }),
    ])
  })

  it('searches by vector', async () => {
    const provider = open()
    await provider.create('Post', 'p', { title: 'Hello' })
    await provider.upsertEmbedding('Post', 'p', [1, 0])
    const [hit] = await provider.vectorSearch('Post', [1, 0], { limit: 1 })
    expect(hit?.entity).toMatchObject({ $id: 'p', title: 'Hello' })
  })

  it('deletes the embedding with the record', async () => {
    const provider = open()
    const created: Record<string, Record<string, unknown>> = {}
    for (const id of ['a', 'b', 'c']) {
      created[id] = await provider.create('Post', id, {})
      await provider.upsertEmbedding('Post', id, [1, 0])
      await provider.upsertEmbedding('Note', id, [1, 0])
      await open('other').upsertEmbedding('Post', id, [1, 0])
    }
    const embedded = async () =>
      (
        await fetcher(
          `SELECT concat(ns, ' ', type, ' ', thing_id) FROM ${NAME}.embeddings FINAL
           WHERE ns = 'test' AND type = 'Post' OR thing_id = 'a' ORDER BY 1 FORMAT TSV`
        )
      )
        .trim()
        .split('\n')
    expect(await provider.delete('Post', 'a')).toBe(true)
    await provider.undoCreate('Post', 'b', created['b']!)
    // Not the record that it is told of
    await provider.undoCreate('Post', 'c', { createdAt: 'x' })
    expect(await embedded()).toEqual(['other Post a', 'test Note a', 'test Post c'])

    await provider.create('Post', 'a', { title: 'new' })
    expect(await provider.vectorSearch('Post', [1, 0], { limit: 5 })).toHaveLength(1)
  })

  it('commits many actions with long ids once', async () => {
    const actions = Array.from({ length: 300 }, (_, n) => ({
      id: `${n}`.padEnd(1000, "'"),
      verb: 'sent',
      subject: `${n}`.padEnd(1000, 'é'),
    }))
    const provider = open()
    expect((await provider.commitBatch({ actions })).actionsInserted).toBe(300)
    expect((await provider.commitBatch({ actions })).actionsInserted).toBe(0)
    // Too long for a query, so it is stored without a look at what is there
    const huge = { id: 'huge', verb: 'sent', subject: 'x'.repeat(300_000) }
    expect((await provider.commitBatch({ actions: [huge] })).actionsInserted).toBe(1)
  })

  it('deletes from a database of an older version, without the table of embeddings', async () => {
    await fetcher(`RENAME TABLE ${NAME}.embeddings TO ${NAME}.embeddings_away`)
    try {
      await open().create('Post', 'a', {})
      expect(await open().delete('Post', 'a')).toBe(true)
    } finally {
      await fetcher(`RENAME TABLE ${NAME}.embeddings_away TO ${NAME}.embeddings`)
    }
  })

  it('gives up when another instance created the id after the first look', async () => {
    const ours = await open().create('User', 'u', { name: 'same' })
    await new Promise((resolve) => setTimeout(resolve, 5))
    const late = open()
    late.get = async () => null

    await expect(late.create('User', 'u', { name: 'same' })).rejects.toThrow('already exists')
    expect(await open().get('User', 'u')).toEqual(ours)
  })

  /** An empty table for ClickHouseDurableProvider, and the executor for it */
  async function durableTable() {
    // Its table differs from ours only in case, which some file systems ignore
    const name = `${NAME}_durable`
    await fetcher(`DROP DATABASE IF EXISTS ${name}`)
    await fetcher(`CREATE DATABASE ${name}`)
    const database = clickHouse(name)
    await database(`CREATE TABLE Actions (
      id String, ns String, actor String, act String, action String, activity String,
      object String, objectData String, status String, progress UInt32, total UInt32,
      result String, error String, data String, meta String, priority UInt8, batch String,
      batchIndex UInt32, batchTotal UInt32, dependencies Array(String),
      scheduledAt Nullable(String), startedAt Nullable(String), completedAt Nullable(String),
      createdAt String, updatedAt String,
      version DateTime64(3) MATERIALIZED parseDateTime64BestEffort(updatedAt, 3)
    ) ENGINE = ReplacingMergeTree(version) ORDER BY (ns, id)`)
    return {
      query: async (sql: string) => JSON.parse(await database(`${sql} FORMAT JSON`)).data,
      insert: async <T>(table: string, rows: T[]) => {
        const text = rows.map((row) =>
          JSON.stringify(row, (key, value) =>
            key && key !== 'dependencies' && value && typeof value === 'object'
              ? JSON.stringify(value)
              : value
          )
        )
        await database(`INSERT INTO ${table} FORMAT JSONEachRow`, text.join('\n'))
      },
      command: async () => {},
      close: async () => {},
    }
  }

  it('keeps the actions of durable promises, also in a batch', async () => {
    const provider = new ClickHouseDurableProvider({
      executor: await durableTable(),
      namespace: 'test',
      autoRecover: false,
    })
    try {
      const work = { method: 'report.write', args: ['q3'], actor: 'ann' }
      const direct = provider.createPromise({ ...work, executor: async () => 'direct' })
      expect(await direct).toBe('direct')

      const batch = { ...work, priority: 'batch' as const }
      const promises = [1, 2].map((n) =>
        provider.createPromise({ ...batch, executor: async () => n })
      )
      let ran = false
      const cancelled = provider.createPromise({
        ...batch,
        executor: async () => {
          ran = true
        },
      })
      const outcome = expect(cancelled.then()).rejects.toThrow('Promise cancelled')
      const flushed = provider.flush()
      await Promise.all([cancelled.cancel(), cancelled.cancel()])
      await Promise.all([flushed, outcome])
      expect(await Promise.all(promises)).toEqual([1, 2])
      expect(ran).toBe(false)

      const row = { actor: 'ann', object: 'report.write' }
      expect(await provider.getAction(direct.actionId)).toMatchObject({
        ...{ ...row, status: 'completed', batch: '' },
        result: JSON.stringify({ value: 'direct' }),
      })
      for (const [n, { actionId }] of promises.entries()) {
        expect(await provider.getAction(actionId)).toMatchObject({
          ...{ ...row, status: 'completed', batch: expect.stringMatching(/.+/), batchTotal: 3 },
          result: JSON.stringify({ value: n + 1 }),
        })
      }
      expect(await provider.getAction(cancelled.actionId)).toMatchObject({
        ...row,
        status: 'cancelled',
      })
    } finally {
      await provider.close()
    }
  })

  it('keeps the actions of a durable provider in their namespace', async () => {
    const executor = await durableTable()
    const names = ["a' OR 1=1 --", "a\\' OR 1=1 --", 'back\\', "' OR ns != '"]
    const providers = names.map(
      (namespace) => new ClickHouseDurableProvider({ executor, namespace, autoRecover: false })
    )
    for (const provider of providers) {
      for (const id of names) await provider.createAction({ id, method: id, priority: 'batch' })
    }
    for (const [n, provider] of providers.entries()) {
      const all = await provider.listActions({ status: ['pending', 'failed'], priority: 'batch' })
      expect(all.map((action) => [action.ns, action.id]).sort()).toEqual(
        names.map((id) => [names[n], id]).sort()
      )
      expect((await provider.getStats()).pending).toBe(names.length)
      const completedAt = new Date(0).toISOString()
      await provider.updateAction(names[n]!, { status: 'failed', completedAt })
      expect(await provider.getAction(names[n]!)).toMatchObject({ ns: names[n], status: 'failed' })
      expect(await provider.retryFailed({ method: `${names[n]}x` })).toBe(0)
      expect(await provider.retryFailed({ since: new Date() })).toBe(0)
      expect(await provider.retryFailed({ method: names[n]! })).toBe(1)
      expect(await provider.listActions({ limit: 2 })).toHaveLength(2)
      await provider.close()
    }
    setBatchScheduler(null)
  })

  it('undoes only the creation it is given', async () => {
    const ours = await open().create('User', 'u', { name: 'same' })
    await open().undoCreate('User', 'u', { ...ours, createdAt: new Date().toISOString() })
    expect(await open().get('User', 'u')).toEqual(ours)
    await open().undoCreate('User', 'u', ours)
    expect(await open().get('User', 'u')).toBeNull()
  })
})
