/** Options which were accepted and had no effect */
import { describe, expect, it, vi } from 'vitest'
import { ClickHouseProvider } from '../src/ch-adapter.js'
import { DB } from '../src/schema.js'
import { createMemoryProvider } from '../src/memory-provider.js'
import {
  createEdgeEntityOperations,
  createNounEntityOperations,
  createVerbEntityOperations,
} from '../src/schema/entity-operations.js'

describe('list() of the records of the schema', () => {
  const names = ['b', 'c', 'a']
  const provider = createMemoryProvider()
  const edges = names.map((from) => ({ from, name: 'x' }))
  const lists = {
    Noun: createNounEntityOperations(names.map((name) => ({ name }))),
    Verb: createVerbEntityOperations(names.map((action) => ({ action }))),
    Edge: createEdgeEntityOperations(edges, async () => provider),
  }

  it.each(Object.entries(lists))('%s sorts and pages', async (_, { list }) => {
    const ids = async (options: Parameters<typeof list>[0]) =>
      (await list(options)).map((record) => String(record['$id'])[0])
    expect(await ids({})).toEqual(names)
    expect(await ids({ orderBy: '$id' })).toEqual(['a', 'b', 'c'])
    expect(await ids({ orderBy: '$id', order: 'desc', limit: 2 })).toEqual(['c', 'b'])
    expect(await ids({ offset: 1 })).toEqual(['c', 'a'])
    expect(await ids({ offset: 1, limit: 1 })).toEqual(['c'])
    expect(await ids({ limit: 0 })).toEqual([])
    for (const options of [{ limit: -1 }, { limit: NaN }, { offset: -1 }]) {
      await expect(list(options)).rejects.toThrow(Object.keys(options)[0])
    }
  })
})

describe('forEach() of a type', () => {
  const setup = async () => {
    const { db } = DB(
      { Lead: { rank: 'number' }, Team: { leads: ['->Lead'], head: '->Lead' } },
      { provider: createMemoryProvider() }
    )
    for (const rank of [2, 3, 1]) await db.Lead.create(`l${rank}`, { rank })
    return db
  }

  it.each(['Lead', 'Noun', 'Verb', 'Edge'] as const)('sorts and pages %s', async (type) => {
    const db = (await setup()) as unknown as Record<string, unknown>
    const operations = db[type] as {
      list(options?: object): Promise<{ $id: string }[]>
      forEach(callback: (row: { $id: string }) => void, options?: object): Promise<unknown>
      forEach(options: object, callback: (row: { $id: string }) => void): Promise<unknown>
    }
    const all = (await operations.list()).map(({ $id }) => $id)
    expect(all.length).toBeGreaterThan(1)
    const sorted = [...all].sort()
    for (const [options, expected] of [
      [{ orderBy: '$id' }, sorted],
      [{ orderBy: '$id', order: 'desc', limit: 1 }, sorted.slice(-1)],
      [{ offset: 1 }, all.slice(1)],
      [{ limit: 0 }, []],
    ] as const) {
      const seen: string[] = []
      await operations.forEach(({ $id }) => void seen.push($id), options)
      await operations.forEach(options, ({ $id }) => void seen.push($id))
      expect(seen).toEqual([...expected, ...expected])
    }
    for (const options of [{ limit: -1 }, { limit: NaN }, { offset: -1 }]) {
      await expect(operations.forEach(() => {}, options)).rejects.toThrow(Object.keys(options)[0])
    }
  })
})

it('an orderBy that names no field is refused for every type', async () => {
  const provider = createMemoryProvider()
  const { db } = DB({ Lead: { status: 'string' } }, { provider })
  const types = db as unknown as Record<string, { list(options: object): Promise<unknown> }>
  for (const type of ['Lead', 'Noun', 'Verb', 'Edge']) {
    for (const orderBy of ['', 'a b', 1]) {
      await expect(types[type]!.list({ orderBy }), `${type} ${orderBy}`).rejects.toThrow('orderBy')
    }
    await expect(types[type]!.list({ orderBy: '$id' })).resolves.toBeDefined()
  }
})

describe('where and paging of forEach()', () => {
  const setup = async () => {
    const { db } = DB({ Lead: { status: 'string' } }, { provider: createMemoryProvider() })
    await db.Lead.create('1', { status: 'new' })
    await db.Lead.create('2', { status: 'old' })
    return db
  }

  it('is refused for a list, which is there already', async () => {
    const db = await setup()
    const seen = vi.fn()
    for (const options of [{ where: { status: 'new' } }, { orderBy: 'status' }, { limit: 0 }]) {
      const name = Object.keys(options)[0]
      await expect(db.Lead.list().forEach(seen, options)).rejects.toThrow(`list({ ${name} })`)
    }
    expect(seen).not.toHaveBeenCalled()
  })

  it('still selects the entities of a type', async () => {
    const db = await setup()
    const seen: string[] = []
    await db.Lead.forEach((lead) => void seen.push(lead.$id), { where: { status: 'new' } })
    expect(seen).toEqual(['1'])
  })
})

it('analyticsQuery() of ClickHouse refuses parameters', async () => {
  const fetcher = vi.fn(async () => '{"data":[]}')
  const adapter = new ClickHouseProvider({ fetcher })
  const run = adapter.analyticsQuery('SELECT {a:String}', { a: 'x' })
  await expect(run).rejects.toThrow('does not take parameters')
  expect(fetcher).not.toHaveBeenCalled()
  await expect(adapter.analyticsQuery('SELECT 1', {})).resolves.toEqual([])
})

it('a type with `enabled: false` gets no vectors', async () => {
  const provider = createMemoryProvider({
    embeddings: { Off: { enabled: false }, On: { enabled: true } },
  })
  await provider.create('Off', '1', { text: 'red car' })
  await provider.create('On', '1', { text: 'red car' })
  expect(await provider.semanticSearch('Off', 'red car')).toEqual([])
  expect(await provider.semanticSearch('On', 'red car')).toHaveLength(1)
})
