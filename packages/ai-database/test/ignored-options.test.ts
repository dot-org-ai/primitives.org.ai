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
  })
})

describe('where of forEach()', () => {
  const setup = async () => {
    const { db } = DB({ Lead: { status: 'string' } }, { provider: createMemoryProvider() })
    await db.Lead.create('1', { status: 'new' })
    await db.Lead.create('2', { status: 'old' })
    return db
  }

  it('is refused for a list, which is there already', async () => {
    const db = await setup()
    const seen = vi.fn()
    const options = { where: { status: 'new' } } as object
    await expect(db.Lead.list().forEach(seen, options)).rejects.toThrow('list({ where })')
    expect(seen).not.toHaveBeenCalled()
  })

  it('still selects the entities of a type', async () => {
    const db = await setup()
    const seen: string[] = []
    await db.Lead.forEach({ where: { status: 'new' } }, (lead) => void seen.push(lead.$id))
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
