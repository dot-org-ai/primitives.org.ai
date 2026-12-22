/**
 * PostgresProvider and ClickHouseProvider over real servers. Skipped unless named:
 *
 *   PG_TEST_URL=postgresql://user@localhost/db   (needs psql on the PATH)
 *   CLICKHOUSE_TEST_URL=http://localhost:8123
 *
 * Every run drops and recreates its own `ai_database_test` schema and database.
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
import { createMemoryProvider } from '../src/memory-provider.js'
import {
  bootstrapSchema,
  createPostgresProvider,
  type PgExecutor,
  type PostgresProvider,
} from '../src/pg-adapter.js'
import type { DBProvider } from '../src/schema/provider.js'
import { createProviderComplianceSuite } from './provider-compliance-suite.js'

const NAME = 'ai_database_test'
const pgUrl = process.env['PG_TEST_URL']
const chUrl = process.env['CLICKHOUSE_TEST_URL']
const run = promisify(execFile)

function literal(value: unknown): string {
  if (value === null || value === undefined) return 'NULL'
  return typeof value === 'number' ? String(value) : `'${String(value).replace(/'/g, "''")}'`
}

/** Saves a driver dependency. For test values only. */
const psql: PgExecutor = async (sql, params = []) => {
  const query = sql.replace(/\$(\d+)/g, (_, n) => literal(params[Number(n) - 1]))
  // commitBatch() writes in a WITH, which cannot be wrapped. Its counts are not needed here
  if (/^\s*with/i.test(query)) {
    await run('psql', [pgUrl!, '-XqAt', '-v', 'ON_ERROR_STOP=1', '-c', query])
    return []
  }
  const rows = /^\s*select|returning/i.test(query)
  const command = rows
    ? `WITH rows AS (${query}) SELECT coalesce(json_agg(rows), '[]') FROM rows`
    : query
  const { stdout } = await run('psql', [pgUrl!, '-XqAt', '-v', 'ON_ERROR_STOP=1', '-c', command])
  return rows ? JSON.parse(stdout) : []
}

/** The memory provider is the reference for filters, order and paging */
function createQueryParitySuite(open: () => PostgresProvider | ClickHouseProvider) {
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
  const numbers = things.filter(({ data }) => typeof data.value === 'number')
  const strings = things.filter(({ data }) => typeof data.value === 'string')

  async function load(rows: typeof things, name = 'Thing') {
    const memory = createMemoryProvider()
    const provider = open()
    for (const { id, data } of rows) await memory.create(name, id, data)
    await provider.commitBatch({ things: rows.map((row) => ({ ...row, type: name })) })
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
    for (const [name, rows] of Object.entries({ Numbers: numbers, Strings: strings })) {
      const { same } = await load(rows, name)
      for (const order of ['asc', 'desc'] as const) {
        for (const orderBy of ['value', '$id', 'missing', 'title']) {
          await same((from) => from.list(name, { orderBy, order }))
          await same((from) => from.list(name, { orderBy, order, offset: 2, limit: 3 }))
        }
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
}

describe.runIf(pgUrl)('Postgres', () => {
  const open = () => createPostgresProvider({ executor: psql, namespace: 'test', schema: NAME })

  beforeEach(async () => {
    await psql(`DROP SCHEMA IF EXISTS ${NAME} CASCADE`)
    await psql(`CREATE SCHEMA ${NAME}`)
    await bootstrapSchema(psql, { schema: NAME, withVector: false })
  })

  createProviderComplianceSuite('PostgresProvider', { factory: open })
  createQueryParitySuite(open)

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
  const fetcher = createClickHouseHttpFetcher({ url: chUrl ?? '' })
  const open = () => createClickHouseProvider({ fetcher, namespace: 'test', database: NAME })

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
  createQueryParitySuite(open)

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

  it('gives up when another instance created the id after the first look', async () => {
    const ours = await open().create('User', 'u', { name: 'same' })
    await new Promise((resolve) => setTimeout(resolve, 5))
    const late = open()
    late.get = async () => null

    await expect(late.create('User', 'u', { name: 'same' })).rejects.toThrow('already exists')
    expect(await open().get('User', 'u')).toEqual(ours)
  })

  it('undoes only the creation it is given', async () => {
    const ours = await open().create('User', 'u', { name: 'same' })
    await open().undoCreate('User', 'u', { ...ours, createdAt: new Date().toISOString() })
    expect(await open().get('User', 'u')).toEqual(ours)
    await open().undoCreate('User', 'u', ours)
    expect(await open().get('User', 'u')).toBeNull()
  })
})
