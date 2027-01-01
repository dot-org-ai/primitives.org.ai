/** SQLite reads no JSON with more than 1,000 levels. One such record must not stop a query. */
import { expect, it } from 'vitest'
import { createDOSqliteAdapter } from '../../src/do-sqlite-adapter.js'
import { doJSON, doRequest, getStub, insertData, setSchema } from './test-helpers.js'

type Row = Record<string, unknown>

function nested(levels: number): unknown {
  let value: unknown = 1
  for (let n = 0; n < levels; n++) value = { in: value }
  return value
}

const records: Record<string, Row> = {
  text: { n: '7', home: { city: 'Oslo' } },
  five: { n: 5, active: true, home: { city: 'Rome' } },
  none: { home: ['Rome'] },
  yes: { n: true },
  object: { n: { a: 1 } },
  ten: { n: 10, active: 1, home: { city: 'Rome' } },
  empty: { n: null },
  5: { n: 2 },
}

const wheres: unknown[] = [
  undefined,
  { n: 5 },
  { n: '7' },
  { n: 1 },
  { n: true },
  { n: null },
  { n: '{"a":1}' },
  { active: true },
  { active: 1 },
  { 'home.city': 'Rome' },
  { 'home.0': 'Rome' },
  { n: { $ne: 5 } },
  { n: { $ne: null } },
  { n: { $gt: 5 } },
  { n: { $gte: 5, $lt: 10 } },
  { n: { $lte: 10 } },
  { n: { $gt: '5' } },
  { n: { $in: [5, null, true] } },
  { n: { $in: [] } },
  { n: { $nin: [5, '7'] } },
  { n: { $nin: [] } },
  { $id: { $in: ['ten', 'five'] } },
  { $id: { $gt: 'n' }, $type: 'Row' },
  { $id: 5 },
  { $id: { $in: [5, true] } },
  { $id: { $ne: 5 } },
  { $id: { $nin: [5] } },
  { $id: { $gt: 5 } },
  { $id: { $gte: 5 } },
]

it('a deep record changes no filter, sort or page', async () => {
  const [plain, deep] = [getStub(), getStub()]
  for (const [id, data] of Object.entries(records)) {
    await insertData(plain, { id, type: 'Row', data })
    await insertData(deep, { id, type: 'Row', data })
  }
  await insertData(plain, { id: 'deep', type: 'Row', data: { n: 6, home: { city: 'Rome' } } })
  await insertData(deep, {
    id: 'deep',
    type: 'Row',
    data: { n: 6, home: { city: 'Rome' }, tree: nested(1500) },
  })
  const pages = [{}, { limit: 2, offset: 1 }]
  const sorts = [{}, { orderBy: 'n' }, { orderBy: 'home.city', order: 'desc' }]
  const more = [{ orderBy: '$id', order: 'desc' }]
  let found = 0
  for (const where of wheres) {
    for (const sort of [...sorts, ...more]) {
      for (const page of pages) {
        const query = { type: 'Row', where, ...sort, ...page }
        const answers = await Promise.all(
          [plain, deep].map(async (stub) => {
            const response = await doJSON(stub, '/query/list', query)
            const body = (await response.json()) as Row[]
            return response.status === 200 ? body.map((row) => row['id']) : body
          })
        )
        expect(answers[1], JSON.stringify(query)).toEqual(answers[0])
        if (answers[1]!.includes('deep')) found++
      }
    }
  }
  expect(found).toBeGreaterThan(20)
})

it('@unique holds in a type with a deep record, and for that record', async () => {
  const stub = getStub()
  const status = async (id: string, data: Row) =>
    (await doJSON(stub, '/data', { id, type: 'User', data })).status
  const setStatus = async (definition: string) =>
    (await doJSON(stub, '/schema', { User: { key: definition } })).status
  const change = async (id: string, data: Row) =>
    (await doRequest(stub, `/data/${id}`, { method: 'PATCH', body: JSON.stringify({ data }) }))
      .status

  await insertData(stub, { id: 'flat', type: 'User', data: { key: 'a' } })
  await insertData(stub, { id: 'deep', type: 'User', data: { key: 'b', tree: nested(1500) } })
  await insertData(stub, { id: 'none', type: 'User', data: { key: null } })
  await insertData(stub, { id: 'missing', type: 'User', data: {} })
  await setSchema(stub, { User: { key: 'string? @unique' } })

  expect(await status('new', { key: 'c' })).toBe(200)
  expect(await status('empty', {})).toBe(200)
  for (const key of ['a', 'b', 'c'])
    expect([key, await status('other', { key })]).toEqual([key, 409])
  expect(await status('deep2', { key: 'b', tree: nested(1500) })).toBe(409)
  expect(await status('deep2', { key: 'd', tree: nested(1500) })).toBe(200)
  expect(await change('deep', { key: 'b', n: 1 })).toBe(200)
  expect(await change('deep', { key: 'a' })).toBe(409)
  expect(await change('flat', { key: 'd' })).toBe(409)
  expect(await change('flat', { key: 'e' })).toBe(200)

  // A schema over records that repeat a value is refused as a whole
  expect(await setStatus('string?')).toBe(200)
  expect(await status('twin', { key: 'b' })).toBe(200)
  expect(await setStatus('string? @unique')).toBe(409)
  expect(await status('triplet', { key: 'b' })).toBe(200)
})

it('a deep record is kept whole, found by a search and changed', async () => {
  const stub = getStub()
  const provider = createDOSqliteAdapter({
    namespace: { idFromName: () => 'id', get: () => stub } as never,
    defaultCascadeId: 'c-1',
  })
  const tree = nested(1500)
  await provider.create('Row', 'deep', { name: 'Deep one', tree })
  await provider.create('Row', 'flat', { name: 'Flat one' })
  const ids = (rows: Row[]) => rows.map((row) => row['$id'])
  expect(ids(await provider.search('Row', 'one', { where: { name: 'Deep one' } }))).toEqual([
    'deep',
  ])
  expect(JSON.stringify((await provider.get('Row', 'deep'))!['tree'])).toBe(JSON.stringify(tree))
  await provider.update('Row', 'deep', { name: 'Changed' })
  expect(ids(await provider.list('Row', { orderBy: 'name' }))).toEqual(['deep', 'flat'])
  expect(ids(await provider.list('Row', { where: { name: 'Changed' } }))).toEqual(['deep'])
})
