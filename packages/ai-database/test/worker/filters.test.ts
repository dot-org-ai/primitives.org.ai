/** Filters that DatabaseDO cannot apply are refused, so none returns or deletes too much. */
import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDOSqliteAdapter } from '../../src/do-sqlite-adapter.js'
import { doJSON, doRequest, getStub, insertData, insertRel } from './test-helpers.js'

type Row = Record<string, unknown>

let stub: DurableObjectStub
beforeEach(() => {
  stub = getStub()
})

async function idsOf(response: Response): Promise<unknown[]> {
  expect(response.status).toBe(200)
  return ((await response.json()) as Row[]).map((row) => row['id'])
}

async function refused(response: Response, reason: string) {
  const body = (await response.json()) as Row
  expect([response.status, body['error']]).toEqual([400, expect.stringContaining(reason)])
}

const unreadable: Array<[unknown, string]> = [
  [{ 'first"name': 'Ann' }, 'first'],
  [{ 'first\\name': 'Ann' }, 'first'],
  [{ '': 'Ann' }, 'not a field'],
  [{ 'a..b': 'Ann' }, 'not a field'],
  [{ $or: [{ age: 1 }] }, '$or'],
  [{ $or: 1 }, '$or'],
  [{ age: { $regex: 'x' } }, '$regex'],
  [{ age: { $gt: 1, near: 2 } }, 'near'],
  [{ age: {} }, 'age'],
  [{ age: [1, 2] }, 'age'],
  [{ age: { $gt: null } }, '$gt'],
  [{ age: { $lt: [1] } }, '$lt'],
  [{ age: { $ne: {} } }, '$ne'],
  [{ age: { $in: 'Ann' } }, '$in'],
  [{ age: { $in: [{}] } }, '$in'],
  ['age', 'must be an object'],
  [[{ age: 1 }], 'must be an object'],
]

describe('where', () => {
  const people = {
    ann: { 'first-name': 'Ann', 'año de': 1, age: 30, home: { 'zip-code': 'A1' } },
    bob: { 'first-name': 'Bob', 'año de': 2, age: 40, home: { 'zip-code': 'B2' } },
    cat: { age: null, active: true },
  }
  const routes = ['/query/list', '/query/search', '/search/semantic', '/search/hybrid']
  const ask = (path: string, where: unknown) =>
    doJSON(stub, path, { type: 'Person', query: 'person', minScore: -1, where })

  beforeEach(async () => {
    for (const [id, data] of Object.entries(people)) {
      await insertData(stub, { id, type: 'Person', data: { title: 'person', ...data } })
    }
    await insertData(stub, { id: 'dog', type: 'Pet', data: { title: 'person', age: 30 } })
  })

  it('filters by every field name that can be read, on every route', async () => {
    const cases: Array<[object, string[]]> = [
      [{ 'first-name': 'Ann' }, ['ann']],
      [{ 'año de': 2 }, ['bob']],
      [{ 'home.zip-code': 'B2' }, ['bob']],
      [{ "name'; DROP TABLE _data; --": 'x' }, []],
      [{ $id: 'bob' }, ['bob']],
      [{ $id: 'dog' }, []],
      [{ $type: 'Pet' }, []],
      [{ $createdAt: { $gt: '2000' } }, ['ann', 'bob', 'cat']],
      [{ age: { $in: [] } }, []],
      [{ age: { $in: [40, 'x'] } }, ['bob']],
      [{ age: { $in: [40, null] } }, ['bob', 'cat']],
      [{ active: { $in: [true] } }, ['cat']],
      [{ age: { $in: Array.from({ length: 300 }, (_, n) => n) } }, ['ann', 'bob']],
      [{ age: { $ne: null } }, ['ann', 'bob']],
      [{ age: null }, ['cat']],
      [{ age: { $gt: 30, $lte: 40 } }, ['bob']],
      [{}, ['ann', 'bob', 'cat']],
    ]
    for (const path of routes) {
      for (const [where, expected] of cases) {
        const found = await idsOf(await ask(path, where))
        expect([path, where, found.sort()]).toEqual([path, where, expected])
      }
    }
    const found = await doJSON(stub, '/query/find', {
      type: 'Person',
      where: { 'first-name': 'Bob' },
    })
    expect(await found.json()).toMatchObject({ id: 'bob' })
  })

  it('refuses the rest', async () => {
    for (const path of [...routes, '/query/find']) {
      for (const [where, reason] of unreadable) await refused(await ask(path, where), reason)
    }
    for (const path of ['/query/list', '/data']) {
      await refused(await doRequest(stub, `${path}?type=Person&where={}`), 'POST /query/list')
    }
  })

  it('applies the filters of a semantic search before its limit', async () => {
    for (const path of ['/search/semantic', '/search/hybrid']) {
      for (const id of ['ann', 'bob', 'cat']) {
        const body = { type: 'Person', query: 'person', minScore: -1, limit: 1, where: { $id: id } }
        expect(await idsOf(await doJSON(stub, path, body))).toEqual([id])
      }
    }
  })

  it('refuses a sort, a page or a search option that it cannot read', async () => {
    const list = (options: object) =>
      doJSON(stub, '/query/list', { type: 'Person', query: 'person', ...options })
    const search = (options: object) =>
      doJSON(stub, '/query/search', { type: 'Person', query: 'person', ...options })
    for (const ask of [list, search]) {
      expect(await idsOf(await ask({ orderBy: 'first-name', order: 'desc' }))).toEqual([
        'bob',
        'ann',
        'cat',
      ])
      expect(await idsOf(await ask({ orderBy: '$id', order: 'desc', limit: 1 }))).toEqual(['cat'])
      expect(await idsOf(await ask({ limit: 0 }))).toEqual([])
      expect(await idsOf(await ask({ limit: 1, offset: 1 }))).toEqual(['bob'])
      expect(await idsOf(await ask({ offset: 2 }))).toEqual(['cat'])
      await refused(await ask({ orderBy: 'a"b' }), 'orderBy')
      await refused(await ask({ orderBy: 7 }), 'orderBy')
      for (const count of [-1, 1.5, 1e300, 'x', {}]) {
        await refused(await ask({ limit: count }), 'limit')
        await refused(await ask({ offset: count }), 'offset')
      }
    }
    await refused(await search({ fields: 'title' }), 'fields')
    await refused(await search({ minScore: 'high' }), 'minScore')
    expect(await idsOf(await search({ fields: [] }))).toEqual([])
    for (const path of ['/data', '/query/list']) {
      expect(await idsOf(await doRequest(stub, `${path}?type=Person&offset=2`))).toEqual(['cat'])
      await refused(await doRequest(stub, `${path}?type=Person&limit=2.5`), 'limit')
    }
    expect(await idsOf(await doRequest(stub, '/data?type='))).toEqual([])
  })
})

it('filters relationships by metadata, and refuses a filter it cannot read', async () => {
  for (const id of ['a', 'b', 'c']) await insertData(stub, { id, type: 'Node', data: {} })
  const link = (to_id: string, metadata: Row) =>
    insertRel(stub, { from_id: 'a', relation: 'knows', to_id, metadata })
  await link('b', { 'met-in': 'Rome', level: 3, place: { city: 'Rome' } })
  await link('c', { 'met-in': 'Oslo', level: 'high' })
  const ask = (filter: unknown) =>
    doJSON(stub, '/traverse/filter', { from_id: 'a', relation: 'knows', filter })

  expect(await idsOf(await ask({ 'met-in': 'Rome' }))).toEqual(['b'])
  expect(await idsOf(await ask({ 'place.city': 'Rome' }))).toEqual(['b'])
  expect(await idsOf(await ask({ level: { $gt: 2 } }))).toEqual(['b'])
  expect(await idsOf(await ask({ level: { $in: [] } }))).toEqual([])
  expect(await idsOf(await ask({ level: { $ne: 3 } }))).toEqual(['c'])
  expect(await idsOf(await ask(undefined))).toEqual(['b', 'c'])
  for (const [filter, reason] of unreadable) await refused(await ask(filter), reason)
  await refused(await ask({ $id: 'b' }), '$id')

  for (const query of ['from_id=', 'to_id=', 'relation=']) {
    const response = await doRequest(stub, `/rels?${query}`)
    expect([query, await response.json()]).toEqual([query, []])
  }
  expect(await idsOf(await doRequest(stub, '/traverse?from_id=a&relation='))).toEqual([])
  expect(await idsOf(await doRequest(stub, '/traverse?from_id=a&type='))).toEqual([])
})

it('deletes nothing when it cannot read how far to go', async () => {
  for (const id of ['a', 'b']) await insertData(stub, { id, type: 'Node', data: {} })
  await insertRel(stub, { from_id: 'a', relation: 'owns', to_id: 'b' })
  for (const depth of ['one', '-1', '1.5']) {
    const path = `/data/a?cascade=true&cascadeDepth=${depth}`
    await refused(await doRequest(stub, path, { method: 'DELETE' }), 'cascadeDepth')
    await refused(
      await doRequest(stub, `/traverse?from_id=a&relation=owns&maxDepth=${depth}`),
      'maxDepth'
    )
  }
  expect(await idsOf(await doRequest(stub, '/data'))).toEqual(['a', 'b'])
})

describe('events', () => {
  const names = ['Blog_Post.created', 'BlogXPost.created', 'A%.sent', 'AB.sent', 'AB.re_sent']
  beforeEach(async () => {
    for (const event of names) {
      const actor = event.startsWith('AB') ? 'ann' : 'bob'
      expect((await doJSON(stub, '/events', { event, actor })).status).toBe(200)
    }
  })
  const list = async (query: Record<string, string>) => {
    const response = await doRequest(stub, `/events?order=asc&${new URLSearchParams(query)}`)
    expect(response.status).toBe(200)
    return ((await response.json()) as Row[]).map((row) => row['event'])
  }

  it('takes _ and % as text', async () => {
    expect(await list({ event: 'Blog_Post.*' })).toEqual(['Blog_Post.created'])
    expect(await list({ event: 'A%.*' })).toEqual(['A%.sent'])
    expect(await list({ event: '*.re_sent' })).toEqual(['AB.re_sent'])
    expect((await list({ event: '*.sent' })).sort()).toEqual(['A%.sent', 'AB.sent'])
    expect(await list({ event: `${'x'.repeat(200)}.*` })).toEqual([])
  })

  it('applies or refuses every filter', async () => {
    expect((await list({ actor: 'ann' })).sort()).toEqual(['AB.re_sent', 'AB.sent'])
    for (const name of ['event', 'object', 'actor']) expect(await list({ [name]: '' })).toEqual([])
    expect(await list({ offset: '2' })).toHaveLength(3)
    expect(await list({ until: '2000-01-01T00:00:00+02:00' })).toEqual([])
    for (const query of ['until=soon', 'since=soon', 'limit=x', 'offset=x', 'cursor=gone']) {
      await refused(await doRequest(stub, `/events?${query}`), query.split('=')[0]!)
    }

    const replay = async (body: object) => {
      const response = await doJSON(stub, '/events/replay', body)
      return ((await response.json()) as { events: Row[] }).events
    }
    expect(await replay({})).toHaveLength(5)
    expect(await replay({ until: '2000-01-01' })).toEqual([])
    expect(await replay({ object: '' })).toEqual([])
    expect(await replay({ event: 'Blog_Post.*' })).toHaveLength(1)
    await refused(await doJSON(stub, '/events/replay', { until: 'soon' }), 'until')
  })
})

describe('DOSqliteAdapter', () => {
  const open = () =>
    createDOSqliteAdapter({
      namespace: env.DATABASE,
      defaultCascadeId: crypto.randomUUID(),
    } as never)

  it('list() and search() take the same where, order and page', async () => {
    const provider = open()
    for (const [id, rank] of Object.entries({ a: 2, b: 3, c: 1, d: 2 })) {
      await provider.create('Post', id, { title: 'match', rank, 'sub-title': id })
    }
    const reads = [
      (options: object) => provider.list('Post', options),
      (options: object) => provider.search('Post', 'match', options),
    ]
    for (const read of reads) {
      const ids = async (options: object) => (await read(options)).map((post) => post['$id'])
      expect(await ids({ orderBy: 'rank' })).toEqual(['c', 'a', 'd', 'b'])
      expect(await ids({ orderBy: 'rank', order: 'desc', limit: 2 })).toEqual(['b', 'a'])
      expect(await ids({ orderBy: 'createdAt', order: 'desc' })).toEqual(['d', 'c', 'b', 'a'])
      expect(await ids({ orderBy: '$id', order: 'desc', offset: 3 })).toEqual(['a'])
      expect(await ids({ where: { $id: 'b' } })).toEqual(['b'])
      expect(await ids({ where: { 'sub-title': 'c' } })).toEqual(['c'])
      expect(await ids({ where: { rank: { $in: [] } } })).toEqual([])
      expect(await ids({ where: { createdAt: 'never' } })).toEqual([])
      expect(await ids({ limit: 0 })).toEqual([])
      expect(await ids({ limit: Infinity })).toHaveLength(4)
      // JSON would drop or change these on the way to the object
      for (const value of [undefined, NaN, Infinity, { $in: [undefined] }, { $ne: undefined }]) {
        await expect(read({ where: { rank: value } })).rejects.toThrow('rank')
      }
      for (const limit of [NaN, -1, 1.5]) await expect(read({ limit })).rejects.toThrow('limit')
      for (const offset of [NaN, -1, 1.5, Infinity]) {
        await expect(read({ offset })).rejects.toThrow('offset')
      }
    }
  })
})
