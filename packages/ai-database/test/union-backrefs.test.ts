import { beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { DB, createMemoryProvider, parseSchema, setProvider } from '../src/index.js'
import { SchemaValidationError } from '../src/schema/parse.js'
import type { DatabaseSchema, InferEntity } from '../src/schema.js'
import { dynamicDB } from './utils/dynamic-db.js'

vi.mock('ai-functions', () => import('./utils/fixture-model.js'))

type Row = Record<string, unknown>
const named = { name: 'string' } as const
const owners = { Person: named, Company: named } as const
const names = async (value: unknown) => ((await value) as Row[]).map((row) => row['name']).sort()

describe('a union with a back reference', () => {
  let store: ReturnType<typeof createMemoryProvider>
  beforeEach(async () => {
    setProvider((store = createMemoryProvider()))
    // The id alone does not say which one it is
    for (const type of ['Person', 'Company']) await store.create(type, 'x', { name: `${type} x` })
  })

  it.each(['->', '~>'])('of %s has the records on every type', async (operator) => {
    const { db } = dynamicDB({
      ...owners,
      Deal: { name: 'string', owner: `${operator}Person|Company.deals` },
    })
    await db.Deal!.create('a', { name: 'a', owner: 'x', owner$matchedType: 'Company' })
    await db.Deal!.create('b', { name: 'b', owner: 'x', owner$matchedType: 'Person' })
    await db.Deal!.create('c', { name: 'c', owner: 'x', owner$matchedType: 'Company' })

    const deal = await db.Deal!.get('a')
    expect(await deal!['owner']).toMatchObject({ $type: 'Company', name: 'Company x' })
    expect(await names((await db.Company!.get('x'))!['deals'])).toEqual(['a', 'c'])
    expect(await names((await db.Person!.get('x'))!['deals'])).toEqual(['b'])

    await db.Deal!.update('a', { owner: 'x', owner$matchedType: 'Person' })
    expect(await names((await db.Company!.get('x'))!['deals'])).toEqual(['c'])
    expect(await names((await db.Person!.get('x'))!['deals'])).toEqual(['a', 'b'])
  })

  it.each(['->', '~>'])('of a list of %s has the records on every type', async (operator) => {
    const { db } = dynamicDB({
      ...owners,
      Deal: { name: 'string', readers: [`${operator}Person|Company.reads`] },
    })
    const both = { readers: ['x', 'x'], readers$matchedTypes: ['Person', 'Company'] }
    await db.Deal!.create('a', { name: 'a', ...both })
    await db.Deal!.create('b', { name: 'b', readers: ['x'], readers$matchedTypes: ['Company'] })

    const readers = (await (await db.Deal!.get('a'))!['readers']) as Row[]
    expect(readers.map(({ name }) => name)).toEqual(['Person x', 'Company x'])
    expect(await names((await db.Company!.get('x'))!['reads'])).toEqual(['a', 'b'])
    expect(await names((await db.Person!.get('x'))!['reads'])).toEqual(['a'])
  })

  it('generates the first type, which then has the record', async () => {
    const { db } = dynamicDB({
      ...owners,
      Deal: { name: 'string', owner: '->Person|Company.deals' },
    })
    const deal = await db.Deal!.create('g', { name: 'g' })
    const owner = (await deal['owner']) as Row
    expect(owner['$type']).toBe('Person')
    expect(await names((await db.Person!.get(owner['$id'] as string))!['deals'])).toEqual(['g'])
  })

  it('is loaded with a list of records', async () => {
    const { db } = dynamicDB({
      ...owners,
      Deal: { name: 'string', owner: '->Person|Company.deals' },
    })
    await db.Deal!.create('a', { name: 'a', owner: 'x', owner$matchedType: 'Company' })
    const reads = vi.spyOn(store, 'get')
    const found = await (
      db.Deal!.list() as unknown as { map(f: (d: Row) => unknown): unknown }
    ).map((deal) => ({ owner: (deal['owner'] as Row)['name'] }))
    expect(found).toEqual([{ owner: 'Company x' }])
    expect(reads.mock.calls.filter(([type]) => type === 'Person')).toEqual([])
    const deals = await (
      db.Company!.list() as unknown as { map(f: (d: Row) => unknown): unknown }
    ).map((company) => ({ deals: company['deals'] }))
    expect(await names(((await deals) as Row[])[0]!['deals'])).toEqual(['a'])
  })

  it('works for <- too, where it names the field of every type', async () => {
    const { db } = dynamicDB({
      Blog: { name: 'string', entries: ['<-Post|Page.blog'] },
      Post: { name: 'string', blog: '->Blog' },
      Page: { name: 'string', other: '->Blog?', blog: '->Blog' },
    })
    for (const id of ['x', 'y']) await store.create('Blog', id, { name: id })
    await db.Post!.create('p', { name: 'post', blog: 'x' })
    await db.Page!.create('q', { name: 'page', blog: 'x', other: 'y' })
    await db.Page!.create('r', { name: 'other', blog: 'y', other: 'x' })
    expect(await names((await db.Blog!.get('x'))!['entries'])).toEqual(['page', 'post'])
  })

  it('has an Edge for each type, and one back', async () => {
    const { db } = dynamicDB({ ...owners, Deal: { owner: '->Person|Company.deals' } })
    const edges = (await db.Edge!.list()) as Row[]
    expect(edges.map(({ $id, to, backref }) => [$id, to, backref]).sort()).toEqual([
      ['Company:deals', 'Deal', 'owner'],
      ['Deal:owner', 'Person', 'deals'],
      ['Deal:owner:Company', 'Company', 'deals'],
      ['Person:deals', 'Deal', 'owner'],
    ])
  })

  it.each(['->Person|Company.deals', '->Person|Company.deals?', '~>Person|Company(0.8).deals'])(
    '%s is parsed as one back reference of every type',
    (owner) => {
      const { entities } = parseSchema({ ...owners, Deal: { owner } })
      expect(entities.get('Deal')!.fields.get('owner')).toMatchObject({
        ...{ relatedType: 'Person', unionTypes: ['Person', 'Company'], backref: 'deals' },
      })
      for (const type of ['Person', 'Company']) {
        expect(entities.get(type)!.fields.get('deals')).toMatchObject({
          ...{ relatedType: 'Deal', backref: 'owner', isArray: true },
        })
      }
    }
  )

  it('keeps the back reference of one type that is named twice', () => {
    const { entities } = parseSchema({ Person: named, Deal: { owner: '->Person|Person.deals' } })
    const owner = entities.get('Deal')!.fields.get('owner')!
    expect(owner).toMatchObject({ type: 'Person', relatedType: 'Person', backref: 'deals' })
    expect(owner.unionTypes).toBeUndefined()
    expect(entities.get('Person')!.fields.has('deals')).toBe(true)
  })

  it.each([
    '->Person.deals|Company',
    '->Person.deals|Company.deals',
    '~>Person.a|Company.b?',
    '->Person|Company.a|Person',
  ])('%s is refused, with the form that works', (owner) => {
    const parse = () => parseSchema({ ...owners, Deal: { owner } })
    expect(parse).toThrow(SchemaValidationError)
    expect(parse).toThrow(/once, after the last type.*Person\|Company[|\w]*\.\w+'/)
  })

  it('is typed as every type', () => {
    const schema = {
      ...owners,
      Deal: {
        owner: '->Person|Company.deals',
        readers: ['~>Person|Company.reads'],
        by: '->Person.d',
      },
    } as const satisfies DatabaseSchema
    type Deal = InferEntity<typeof schema, 'Deal'>
    type Owner = InferEntity<typeof schema, 'Person'> | InferEntity<typeof schema, 'Company'>
    expectTypeOf<Deal['owner']>().toEqualTypeOf<Owner>()
    expectTypeOf<Deal['readers']>().toEqualTypeOf<Owner[]>()
    expectTypeOf<Deal['by']>().toEqualTypeOf<InferEntity<typeof schema, 'Person'>>()
    DB(schema)
  })
})
