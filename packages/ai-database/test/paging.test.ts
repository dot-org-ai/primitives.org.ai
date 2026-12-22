/** Every provider reads `limit`, `offset` and `status` in the same way. */
import { describe, expect, it, vi } from 'vitest'
import { createClickHouseProvider } from '../src/ch-adapter.js'
import { createDOSqliteAdapter } from '../src/do-sqlite-adapter.js'
import { ClickHouseDurableProvider } from '../src/durable-clickhouse.js'
import { createMemoryProvider } from '../src/memory-provider.js'
import { createPostgresProvider } from '../src/pg-adapter.js'
import { createRDBAdapter } from '../src/rdb-provider-adapter.js'
import { DB, setProvider } from '../src/schema.js'
import { InMemoryRDB } from './utils/in-memory-rdb.js'

const badLimits = [-1, NaN, 0.5, 1e300, '1' as never]
const badOffsets = [...badLimits, Infinity]

const executor = vi.fn(async () => [])
const fetcher = vi.fn(async () => '{"data":[]}')
const postgres = createPostgresProvider({ executor })
const clickhouse = createClickHouseProvider({ fetcher })

describe('limit and offset', () => {
  it('limit 0 finds nothing', async () => {
    const memory = createMemoryProvider()
    const rdb = createRDBAdapter(new InMemoryRDB())
    for (const provider of [memory, rdb]) {
      for (const id of ['a', 'b', 'c']) await provider.create('Item', id, { title: 'match' })
      for (const read of [
        (options: object) => provider.list('Item', options),
        (options: object) => provider.search('Item', 'match', options),
      ]) {
        expect(await read({ limit: 0 })).toEqual([])
        expect(await read({ limit: 0, offset: 1 })).toEqual([])
        expect(await read({ limit: Infinity })).toHaveLength(3)
        expect(await read({ limit: 2, offset: 2 })).toHaveLength(1)
      }
    }
    memory.setEmbeddingsConfig({ Item: { fields: ['title'] } })
    await memory.create('Item', 'd', { title: 'match' })
    expect(await memory.semanticSearch('Item', 'match', { limit: 0 })).toEqual([])
    expect(await memory.hybridSearch('Item', 'match', { limit: 0 })).toEqual([])
    await memory.createAction({ actor: 'ann', action: 'send' })
    expect(await memory.listActions({ limit: 0 })).toEqual([])
    expect(await memory.listActions({ limit: 1 })).toHaveLength(1)
    expect(await memory.listEvents({ limit: 0 })).toEqual([])
    expect(await memory.listEvents({ limit: 1 })).toHaveLength(1)
  })

  it('refuses a count that is not a whole number before it reaches the database', async () => {
    const memory = createMemoryProvider()
    const rdb = createRDBAdapter(new InMemoryRDB())
    for (const provider of [memory, rdb, postgres, clickhouse]) {
      for (const read of [
        (options: object) => provider.list('Item', options),
        (options: object) => provider.search('Item', 'match', options),
      ]) {
        for (const limit of badLimits) await expect(read({ limit })).rejects.toThrow('limit')
        for (const offset of badOffsets) await expect(read({ offset })).rejects.toThrow('offset')
      }
    }
    for (const limit of badLimits) {
      await expect(memory.semanticSearch('Item', 'x', { limit })).rejects.toThrow('limit')
      await expect(memory.hybridSearch('Item', 'x', { limit })).rejects.toThrow('limit')
      await expect(memory.listActions({ limit })).rejects.toThrow('limit')
      await expect(memory.listEvents({ limit })).rejects.toThrow('limit')
      await expect(postgres.queryActions({ limit })).rejects.toThrow('limit')
      await expect(clickhouse.queryActions({ limit })).rejects.toThrow('limit')
    }
    expect([executor.mock.calls, fetcher.mock.calls]).toEqual([[], []])
  })

  it('applies to a vector search', async () => {
    const query = vi.fn(async () => ({ matches: [] }))
    const durable = createDOSqliteAdapter({ namespace: {}, vectorize: { query } } as never)
    for (const provider of [postgres, clickhouse, durable]) {
      expect(await provider.vectorSearch('Item', [1, 0], { limit: 0 })).toEqual([])
      for (const limit of [...badLimits, Infinity]) {
        await expect(provider.vectorSearch('Item', [1, 0], { limit })).rejects.toThrow('limit')
      }
    }
    expect([executor.mock.calls, fetcher.mock.calls, query.mock.calls]).toEqual([[], [], []])
  })

  it('limits the actions of ClickHouseDurableProvider to none', async () => {
    const query = vi.fn(async (_sql: string) => [])
    const provider = new ClickHouseDurableProvider({
      executor: { query } as never,
      autoRecover: false,
    })
    await provider.listActions({ limit: 0 })
    expect(query.mock.lastCall?.[0]).toMatch(/LIMIT 0$/)
    await provider.listActions({ limit: Infinity })
    expect(query.mock.lastCall?.[0]).not.toContain('LIMIT')
    await expect(provider.listActions({ status: '' as never })).rejects.toThrow('status')
  })
})

it('refuses an unknown status of actions in the memory provider', async () => {
  const memory = createMemoryProvider()
  await memory.createAction({ actor: 'ann', action: 'send' })
  expect(await memory.listActions({ status: 'pending' })).toHaveLength(1)
  for (const status of ['', 'nonsense']) {
    await expect(memory.listActions({ status: status as never })).rejects.toThrow('Unknown Action')
  }
})

it('looks for the owner of a one-to-one relation page by page', async () => {
  const memory = createMemoryProvider()
  setProvider(memory)
  try {
    const { db } = DB({
      User: { name: 'string', profiles: ['->Profile'] },
      Profile: { bio: 'string', user: '<-User' },
    })
    const profile = await db.Profile.create({ bio: 'Hello' } as never)
    for (let n = 0; n < 1200; n++) {
      const link = n === 1100 ? { profiles: [profile.$id] } : {}
      await memory.create('User', `u${n}`, { name: `User ${n}`, ...link })
    }
    await memory.relate('User', 'u1100', 'profiles', 'Profile', profile.$id as string)
    const list = vi.spyOn(memory, 'list')
    const found = await db.Profile.get(profile.$id as string)
    expect(await found!.user).toMatchObject({ $id: 'u1100' })
    const pages = list.mock.calls.filter(([type]) => type === 'User')
    expect(pages.map(([, options]) => options)).toEqual([
      { limit: 1000, offset: 0 },
      { limit: 1000, offset: 1000 },
    ])
  } finally {
    setProvider(createMemoryProvider())
  }
})
