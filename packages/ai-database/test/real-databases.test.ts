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
} from '../src/ch-adapter.js'
import { bootstrapSchema, createPostgresProvider, type PgExecutor } from '../src/pg-adapter.js'
import { createUndoSuite } from './undo-suite.js'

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
  const rows = /^\s*select|returning/i.test(query)
  const command = rows
    ? `WITH rows AS (${query}) SELECT coalesce(json_agg(rows), '[]') FROM rows`
    : query
  const { stdout } = await run('psql', [pgUrl!, '-XqAt', '-v', 'ON_ERROR_STOP=1', '-c', command])
  return rows ? JSON.parse(stdout) : []
}

describe.runIf(pgUrl)('Postgres', () => {
  const open = () => createPostgresProvider({ executor: psql, namespace: 'test', schema: NAME })

  beforeEach(async () => {
    await psql(`DROP SCHEMA IF EXISTS ${NAME} CASCADE`)
    await psql(`CREATE SCHEMA ${NAME}`)
    await bootstrapSchema(psql, { schema: NAME, withVector: false })
  })

  createUndoSuite('PostgresProvider', { factory: open })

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

  createUndoSuite('ClickHouseProvider', { factory: open })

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
