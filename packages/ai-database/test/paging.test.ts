/** Every provider reads `limit`, `offset` and `status` in the same way. */
import { afterEach, describe, expect, it, vi } from 'vitest'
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

it('refuses an unknown order', async () => {
  const memory = createMemoryProvider()
  const rdb = createRDBAdapter(new InMemoryRDB())
  const options = { orderBy: 'title', order: 'descending' as never }
  for (const provider of [memory, rdb, postgres, clickhouse]) {
    await expect(provider.list('Item', options)).rejects.toThrow('Invalid order')
    await expect(provider.search('Item', 'x', options)).rejects.toThrow('Invalid order')
  }
})

describe('the owner of a one-to-one relation', () => {
  /** A profile that belongs to user `owner` of `count` users, or to nobody */
  async function profileOf(count: number, owner?: number) {
    const memory = createMemoryProvider()
    setProvider(memory)
    const { db } = DB({
      User: { name: 'string', profiles: ['->Profile'] },
      Profile: { bio: 'string', user: '<-User' },
    })
    const { $id } = await db.Profile.create({ bio: 'Hello' } as never)
    for (let n = 0; n < count; n++) await memory.create('User', `u${n}`, { name: `User ${n}` })
    if (owner !== undefined) {
      await memory.relate('User', `u${owner}`, 'profiles', 'Profile', $id as string)
    }
    const profile = (await db.Profile.get($id as string))!
    const list = memory.list.bind(memory)
    const spy = vi.spyOn(memory, 'list')
    const related = vi.spyOn(memory, 'related')
    const pages = () => spy.mock.calls.flatMap(([type, page]) => (type === 'User' ? [page] : []))
    return { memory, profile, list, spy, related, pages }
  }
  afterEach(() => setProvider(createMemoryProvider()))

  it('is looked for page by page', async () => {
    const { profile, pages } = await profileOf(1200, 1100)
    expect(await profile.user).toMatchObject({ $id: 'u1100' })
    expect(pages()).toEqual([
      { limit: 1000, offset: 0 },
      { limit: 1000, offset: 1000 },
    ])
  })

  it('is found when an earlier record is deleted between two pages', async () => {
    const { memory, profile, list, spy, related } = await profileOf(1200, 1000)
    spy.mockImplementation(async (type, options) => {
      if (options?.offset === 1000) await memory.delete('User', 'u5')
      return list(type, options)
    })
    expect(await profile.user).toMatchObject({ $id: 'u1000' })
    // It tries no record twice
    expect(related.mock.calls.filter(([type]) => type === 'User')).toHaveLength(1200)
  })

  it('is looked for once in a type of one page', async () => {
    const { profile, pages } = await profileOf(3)
    expect(await profile.user).toBeNull()
    expect(pages()).toHaveLength(1)
  })

  it('is looked for in a provider that ignores paging', async () => {
    const { profile, list, spy, pages } = await profileOf(1000)
    spy.mockImplementation(async (type) => {
      if (pages().length > 5) throw new Error('does not end')
      return list(type)
    })
    expect(await profile.user).toBeNull()
  })
})
