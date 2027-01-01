/**
 * Text from a caller that cannot be a query parameter: names of schemas and databases, sizes, and
 * all of ClickHouseDurableProvider, whose executor takes only SQL. real-databases.test.ts covers
 * what does go in as a parameter or a string.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildPgCommitBatchSql } from '../src/cascade-write-strategy.js'
import { bootstrapClickHouseSchema, createClickHouseProvider } from '../src/ch-adapter.js'
import { createMigrationSql } from '../src/docs-rels/migrations/index.js'
import { createDocsRelsSchema, halfvec, vector } from '../src/docs-rels/index.js'
import { ClickHouseDurableProvider } from '../src/durable-clickhouse.js'
import { setBatchScheduler } from '../src/durable-promise.js'
import { bootstrapSchema, createPostgresProvider } from '../src/pg-adapter.js'

const hostile = [
  '',
  'a b',
  'a;b',
  'a--b',
  "a'b",
  'a.b',
  '1a',
  '"a"b"',
  '"a',
  '""',
  '"a\\"',
  'a\n',
  'a\0',
] as string[]

describe('Names of schemas and databases', () => {
  it('are refused by Postgres helpers unless they are one identifier', async () => {
    const executor = vi.fn(async () => [])
    const batch = { namespace: 'n', now: '', things: [{ id: 'a', type: 'T', data: {} }] }
    for (const schema of [...hostile, '`a`', ['a']] as unknown as string[]) {
      expect(() => createPostgresProvider({ executor, schema })).toThrow('Invalid')
      await expect(bootstrapSchema(executor, { schema })).rejects.toThrow('Invalid')
      expect(() => buildPgCommitBatchSql({ ...batch, schema, actions: [] })).toThrow('Invalid')
    }
    expect(executor).not.toHaveBeenCalled()
    for (const schema of ['aidb', '_a1$', 'été', '"my-schema"']) {
      const provider = createPostgresProvider({ executor, schema })
      await provider.list('T')
      expect(executor).toHaveBeenLastCalledWith(
        expect.stringContaining(`FROM ${schema}.things`),
        expect.anything()
      )
    }
  })

  it('are refused by ClickHouse helpers unless they are one identifier', async () => {
    const fetcher = vi.fn(async () => '')
    for (const database of [...hostile, '`a`b`', '`a\\`']) {
      expect(() => createClickHouseProvider({ fetcher, database })).toThrow('Invalid')
      await expect(bootstrapClickHouseSchema(fetcher, { database })).rejects.toThrow('Invalid')
    }
    expect(fetcher).not.toHaveBeenCalled()
    for (const database of ['aidb', '_a1', '`my-db`', '"my-db"']) {
      await createClickHouseProvider({ fetcher, database }).list('T')
      expect(fetcher).toHaveBeenLastCalledWith(expect.stringContaining(`FROM ${database}.things`))
    }
  })

  it('cannot leave the quotes of the docs-rels schema', () => {
    for (const schemaName of ['', 'a"b', 'a\0']) {
      expect(() => createMigrationSql({ schemaName })).toThrow('Invalid')
      expect(() => createDocsRelsSchema({ schemaName })).toThrow('Invalid')
    }
    expect(createMigrationSql({ schemaName: 'my-schema' })[1]).toContain('"my-schema"')
    const sql = createMigrationSql({ embeddingModel: "it's" }).join('\n')
    expect(sql).toContain("DEFAULT 'it''s'")
  })
})

it('Vector sizes are positive whole numbers', async () => {
  const executor = vi.fn(async () => [])
  for (const size of ['3); SELECT (1', '3', 0, -1, 1.5, NaN] as number[]) {
    await expect(bootstrapSchema(executor, { vectorDimensions: size })).rejects.toThrow('Invalid')
    expect(() => createMigrationSql({ embeddingDim: size })).toThrow('Invalid')
    expect(() => halfvec(size)).toThrow('Invalid')
    expect(() => vector(size)).toThrow('Invalid')
  }
  expect(executor).not.toHaveBeenCalled()
})

describe('ClickHouseDurableProvider', () => {
  afterEach(() => setBatchScheduler(null))

  function open(namespace?: string) {
    const query = vi.fn(async (_sql: string) => [])
    const executor = { query, insert: vi.fn(), command: vi.fn(), close: vi.fn() }
    const provider = new ClickHouseDurableProvider({
      executor: executor as never,
      autoRecover: false,
      ...(namespace !== undefined && { namespace }),
    })
    return { query, provider }
  }

  it('sends nothing for a status, priority, limit, date or id that it does not know', async () => {
    const { query, provider } = open()
    const bad = "x' OR 1=1 --"
    for (const read of [
      () => provider.listActions({ status: bad as never }),
      () => provider.listActions({ status: ['pending', bad] as never }),
      () => provider.listActions({ status: { toString: () => 'pending' } as never }),
      () => provider.listActions({ priority: bad as never }),
      () => provider.listActions({ priority: 'constructor' as never }),
      ...['1 UNION ALL SELECT 1', '1', -1, 1.5, NaN].map(
        (limit) => () => provider.listActions({ limit: limit as number })
      ),
      () => provider.retryFailed({ since: new Date(NaN) }),
      () => provider.retryFailed({ since: { toISOString: () => bad } as never }),
      () => provider.retryFailed({ method: [bad] as never }),
      () => provider.getAction({ replace: () => bad } as never),
      () => provider.updateAction([bad] as never, {}),
    ]) {
      await expect(read()).rejects.toThrow()
    }
    expect(query).not.toHaveBeenCalled()
    expect(() => open(["a'"] as never)).toThrow('Invalid namespace')
  })

  it('finds nothing for an empty list of statuses', async () => {
    const { query, provider } = open()
    expect(await provider.listActions({ status: [] })).toEqual([])
    expect(query).not.toHaveBeenCalled()
  })
})
