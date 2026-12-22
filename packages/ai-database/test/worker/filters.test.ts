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
  [{ age: { $nin: 'Ann' } }, '$nin'],
  [{ age: { $eq: {} } }, '$eq'],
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
  const needed: Record<string, Row> = {
    '/query/search': { query: 'person' },
    '/search/semantic': { query: 'person', minScore: -1 },
    '/search/hybrid': { query: 'person' },
  }
  const ask = (path: string, where: unknown, options: Row = {}) =>
    doJSON(stub, path, { type: 'Person', ...needed[path], where, ...options })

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
      [{ age: { $eq: 30 } }, ['ann']],
      [{ age: { $eq: null } }, ['cat']],
      [{ age: { $nin: [30, null] } }, ['bob']],
      [{ age: { $nin: [] } }, ['ann', 'bob']],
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

  it('tells booleans from numbers', async () => {
    const flags = { one: 1, yes: true, zero: 0, no: false, none: null }
    for (const [id, flag] of Object.entries(flags)) {
      await insertData(stub, { id, type: 'Flag', data: { title: 'person', flag } })
    }
    await insertData(stub, { id: '1', type: 'Flag', data: { title: 'person' } })
    const cases: Array<[unknown, string[]]> = [
      [true, ['yes']],
      [1, ['one']],
      [false, ['no']],
      [0, ['zero']],
      [{ $eq: true }, ['yes']],
      [{ $in: [true, 0] }, ['yes', 'zero']],
      [{ $in: [false, null] }, ['1', 'no', 'none']],
      [{ $ne: true }, ['no', 'one', 'zero']],
      [{ $nin: [1, false] }, ['yes', 'zero']],
      [{ $gte: 0 }, ['one', 'zero']],
      [{ $lt: 1 }, ['zero']],
    ]
    for (const path of routes) {
      const flagged = (where: unknown) => ask(path, where, { type: 'Flag' })
      for (const [flag, expected] of cases) {
        const found = await idsOf(await flagged({ flag }))
        expect([path, flag, found.sort()]).toEqual([path, flag, expected])
      }
      expect(await idsOf(await flagged({ $id: true }))).toEqual([])
      expect(await idsOf(await flagged({ $id: '1' }))).toEqual(['1'])
    }
  })

  it('sorts records without the field last, or first when descending', async () => {
    const list = async (order?: string) =>
      idsOf(await doJSON(stub, '/query/list', { type: 'Person', orderBy: 'age', order, limit: 10 }))
    await insertData(stub, { id: 'eve', type: 'Person', data: {} })
    expect(await list()).toEqual(['ann', 'bob', 'cat', 'eve'])
    expect(await list('asc')).toEqual(['ann', 'bob', 'cat', 'eve'])
    expect(await list('desc')).toEqual(['cat', 'eve', 'bob', 'ann'])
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
        expect(await idsOf(await ask(path, { $id: id }, { limit: 1 }))).toEqual([id])
      }
    }
  })

  it('refuses a sort, a page or a search option that it cannot read', async () => {
    const list = (options: object) => doJSON(stub, '/query/list', { type: 'Person', ...options })
    const search = (options: object) =>
      doJSON(stub, '/query/search', { type: 'Person', query: 'person', ...options })
    for (const ask of [list, search]) {
      expect(await idsOf(await ask({ orderBy: 'first-name', order: 'desc' }))).toEqual([
        'cat',
        'bob',
        'ann',
      ])
      expect(await idsOf(await ask({ orderBy: '$id', order: 'desc', limit: 1 }))).toEqual(['cat'])
      expect(await idsOf(await ask({ limit: 0 }))).toEqual([])
      expect(await idsOf(await ask({ limit: 1, offset: 1 }))).toEqual(['bob'])
      expect(await idsOf(await ask({ offset: 2 }))).toEqual(['cat'])
      await refused(await ask({ orderBy: 'a"b' }), 'orderBy')
      await refused(await ask({ orderBy: 7 }), 'orderBy')
      expect(await idsOf(await ask({ orderBy: '$id', order: 'DESC', limit: 1 }))).toEqual(['cat'])
      for (const order of ['descending', '', 1]) {
        await refused(await ask({ orderBy: '$id', order }), 'order')
        await refused(await ask({ order }), 'order')
      }
      for (const count of ['', -1, 1.5, 1e300, 'x', {}]) {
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
  expect(await idsOf(await ask({ level: { $eq: 3 } }))).toEqual(['b'])
  expect(await idsOf(await ask({ level: { $nin: [3] } }))).toEqual(['c'])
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
  for (const depth of ['', 'one', '-1', '1.5']) {
    const path = `/data/a?cascade=true&cascadeDepth=${depth}`
    await refused(await doRequest(stub, path, { method: 'DELETE' }), 'cascadeDepth')
    await refused(
      await doRequest(stub, `/traverse?from_id=a&relation=owns&maxDepth=${depth}`),
      'maxDepth'
    )
  }
  for (const [query, reason] of [
    ['cascade=true&cascadeDepth', 'cascadeDepth'],
    ['cascade=true&depth=1', 'depth'],
    ['cascade=true&cascadeDepth=1&cascadeDepth=2', 'cascadeDepth'],
    ['cascade=yes', 'cascade'],
    ['type=Other', 'type'],
  ] as const) {
    await refused(await doRequest(stub, `/data/a?${query}`, { method: 'DELETE' }), reason)
  }
  await refused(
    await doRequest(stub, '/events/subscriptions/x?all=true', { method: 'DELETE' }),
    'all'
  )
  await refused(await doJSON(stub, '/data/a/undo-create', { typ: 'Node' }), 'typ')

  const link = { from_id: 'a', relation: 'owns', to_id: 'b' }
  for (const body of [null, [], 'text', 7, {}, { from_id: 'a' }, { ...link, to_id: null }]) {
    expect((await doJSON(stub, '/rels/delete', body, 'DELETE')).status).toBe(400)
  }
  const text = { method: 'DELETE', body: 'not json' }
  expect((await doRequest(stub, '/rels/delete', text)).status).toBe(400)
  await refused(await doJSON(stub, '/rels/delete', { ...link, metadata: {} }, 'DELETE'), 'metadata')

  expect(await idsOf(await doRequest(stub, '/data'))).toEqual(['a', 'b'])
  expect(await (await doRequest(stub, '/rels')).json()).toHaveLength(1)
  expect(await (await doJSON(stub, '/rels/delete', link, 'DELETE')).json()).toEqual({
    deleted: true,
  })
})

it('refuses a weight that is not a number, zero or more', async () => {
  await insertData(stub, { id: 'a', type: 'Post', data: { title: 'x' } })
  const ask = (options: Row) =>
    doJSON(stub, '/search/hybrid', { type: 'Post', query: 'x', ...options })
  for (const name of ['ftsWeight', 'semanticWeight', 'rrfK']) {
    for (const value of ['1', 'high', -1, [], {}, true]) {
      await refused(await ask({ [name]: value }), name)
    }
    for (const value of [0, 0.7, null, undefined]) {
      expect(await idsOf(await ask({ [name]: value }))).toEqual(['a'])
    }
  }
})

it('refuses an option that it does not know', async () => {
  const query = { type: 'Post', query: 'x' }
  const bodies: Array<[string, Row, string]> = [
    ['/query/list', { type: 'Post', filter: {} }, 'filter'],
    ['/query/find', { type: 'Post', offset: 1 }, 'offset'],
    ['/query/search', { ...query, filter: {} }, 'filter'],
    ['/search/semantic', { ...query, offset: 1 }, 'offset'],
    ['/search/hybrid', { ...query, minScore: 1 }, 'minScore'],
    ['/search/hybrid', { ...query, offset: 1 }, 'offset'],
    ['/search/hybrid', { ...query, since: '2026-01-01' }, 'since'],
    ['/traverse/filter', { from_id: 'a', relation: 'r', where: {} }, 'where'],
    ['/traverse/filter', { from_id: 'a', relation: 'r', direction: 'incoming' }, 'direction'],
    ['/events/replay', { user: 'ann' }, 'user'],
  ]
  for (const [path, body, reason] of bodies) {
    await refused(await doJSON(stub, path, body), reason)
    await refused(await doJSON(stub, `${path}?limit=1`, body), 'limit')
    for (const other of [null, [], 'text']) {
      await refused(await doJSON(stub, path, other), 'JSON body')
    }
  }
  for (const path of [
    '/data?kind=Post',
    '/query/list?type=Post&kind=1',
    '/rels?kind=a',
    '/traverse?kind=a',
    '/events?kind=a',
    '/embeddings?kind=a',
  ]) {
    await refused(await doRequest(stub, path), 'kind')
  }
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
    for (const query of [
      'until=soon',
      'since=soon',
      'limit=x',
      'offset=x',
      'cursor=gone',
      'until=',
      'since=',
      'limit=',
      'offset=',
      'cursor=',
      'order=newest',
    ]) {
      await refused(await doRequest(stub, `/events?${query}`), query.split('=')[0]!)
    }

    const replay = async (body: object) => {
      const response = await doJSON(stub, '/events/replay', body)
      return ((await response.json()) as { events: Row[] }).events
    }
    expect(await replay({})).toHaveLength(5)
    expect(await replay({ until: '2000-01-01' })).toEqual([])
    expect(await replay({ object: '' })).toEqual([])
    expect(await replay({ actor: 'ann' })).toHaveLength(2)
    expect(await replay({ event: 'Blog_Post.*' })).toHaveLength(1)
    await refused(await doJSON(stub, '/events/replay', { until: 'soon' }), 'until')
  })
})

describe('a large where', () => {
  // A query of a Durable Object can have 100 parameters
  const fields = (count: number, value: (n: number) => unknown): Row =>
    Object.fromEntries(Array.from({ length: count }, (_, n) => [`field-${n}`, value(n)]))
  const numbers = fields(48, (n) => n)
  const texts = fields(48, (n) => `text ${n}`)
  const flags = fields(48, (n) => n % 2 === 0)
  const records: Record<string, Row> = { numbers, texts, flags, bare: {} }
  const cases: Array<[string, Row, string[]]> = [
    ['equal numbers', numbers, ['numbers']],
    ['equal text', texts, ['texts']],
    ['equal booleans', flags, ['flags']],
    ['$eq', fields(48, (n) => ({ $eq: n })), ['numbers']],
    ['$in', fields(48, (n) => ({ $in: [n, null] })), ['numbers', 'bare']],
    ['$gte', fields(48, (n) => ({ $gte: n })), ['numbers', 'texts']],
    ['$ne', fields(48, () => ({ $ne: 'other' })), ['numbers', 'texts', 'flags']],
    ['$nin', fields(48, () => ({ $nin: ['other', null] })), ['numbers', 'texts', 'flags']],
    ['null', fields(48, () => null), ['bare']],
    ['60 of null', fields(60, () => null), ['bare']],
    ['$ne null', fields(48, () => ({ $ne: null })), ['numbers', 'texts', 'flags']],
  ]

  it('is applied, with a sort and a page', async () => {
    for (const [id, data] of Object.entries(records)) {
      for (const rank of [1, 2]) {
        const post = { title: 'x', rank, ...data }
        await insertData(stub, { id: `${id}-${rank}`, type: 'Post', data: post })
      }
    }
    for (const [path, query] of [
      ['/query/list', {}],
      ['/query/search', { query: 'x' }],
    ] as const) {
      for (const [name, where, matching] of cases) {
        const ask = async (options: Row) =>
          idsOf(await doJSON(stub, path, { type: 'Post', where, ...query, ...options }))
        const sorted = [2, 1].flatMap((rank) => matching.map((id) => `${id}-${rank}`))
        const sort = { orderBy: 'rank', order: 'desc' }
        expect([name, await ask(sort)]).toEqual([name, sorted])
        expect([name, await ask({ ...sort, limit: 1, offset: 1 })]).toEqual([name, [sorted[1]]])
      }
    }
  })

  it('works through the adapter, which passes on why one is refused', async () => {
    const provider = createDOSqliteAdapter({
      namespace: env.DATABASE,
      defaultCascadeId: crypto.randomUUID(),
    } as never)
    for (const [id, data] of Object.entries(records)) {
      await provider.create('Post', id, { title: 'x', ...data })
    }
    for (const [name, where, matching] of cases) {
      const options = { where, orderBy: 'title', limit: 5, offset: 0 }
      for (const rows of [
        await provider.list('Post', options),
        await provider.search('Post', 'x', options),
      ]) {
        expect([name, rows.map((row) => row['$id'])]).toEqual([name, matching])
      }
    }
    const where = fields(100, (n) => ({ $gte: n }))
    await expect(provider.list('Post', { where })).rejects.toThrow('too many conditions')
  })

  it('is refused when one query cannot hold it', async () => {
    const where = fields(60, (n) => ({ $gte: n }))
    for (const path of ['/query/list', '/query/find']) {
      await refused(await doJSON(stub, path, { type: 'Post', where }), 'too many conditions')
    }
    for (const path of ['/query/search', '/search/semantic', '/search/hybrid']) {
      const body = { type: 'Post', query: 'x', where }
      await refused(await doJSON(stub, path, body), 'too many conditions')
    }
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
      // So that no two are created in the same millisecond
      await new Promise((resolve) => setTimeout(resolve, 3))
      const day = { a: new Date(0), b: new Date(1e12) }[id]
      await provider.create('Post', id, { title: 'match', rank, 'sub-title': id, day })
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
      const past = new Date(0)
      const invalid = new Date(NaN)
      expect(await ids({ where: { day: past } })).toEqual(['a'])
      expect(await ids({ where: { day: { $in: [past, 'x'] } } })).toEqual(['a'])
      expect(await ids({ where: { day: { $lte: past } } })).toEqual(['a'])
      expect(await ids({ where: { day: { $gt: past, $lt: new Date(3e12) } } })).toEqual(['b'])
      expect(await ids({ where: { day: { $ne: past } } })).toEqual(['b'])
      expect(await ids({ where: { day: { $nin: [past] } } })).toEqual(['b'])
      for (const day of [invalid, { $gt: invalid }, { $ne: invalid }, { $in: [invalid] }]) {
        await expect(read({ where: { day } })).rejects.toThrow('day')
      }
      await expect(read({ orderBy: 'rank', order: 'descending' })).rejects.toThrow('order')
      for (const limit of [NaN, -1, 1.5]) await expect(read({ limit })).rejects.toThrow('limit')
      for (const offset of [NaN, -1, 1.5, Infinity]) {
        await expect(read({ offset })).rejects.toThrow('offset')
      }
    }
  })
})
