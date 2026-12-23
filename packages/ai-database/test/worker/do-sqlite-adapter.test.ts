/** DOSqliteAdapter over a real DatabaseDO. test/do-sqlite-adapter.test.ts uses a fake one. */
import { env } from 'cloudflare:test'
import { expect, it } from 'vitest'
import { createDOSqliteAdapter } from '../../src/do-sqlite-adapter.js'
import { DB } from '../../src/index.js'
import { recordWrites } from '../../src/schema/recorded-writes.js'
import { filtersActions } from '../action-filters.js'
import { linksEqualText } from '../exact-references.js'
import { storesCopiesOfRecords } from '../record-copies.js'
import {
  findsTheEdgeOfALongId,
  followsAChangedMatch,
  followsAChangedReference,
  updatesFromACopy,
} from '../relations-of-two-types.js'
import { findsRelationsOfOlderVersions, storesRelationsOnce } from '../repeated-cascade.js'
import { sortsRecords } from '../sort-order.js'
import { doJSON, doRequest } from './test-helpers.js'

function open(defaultCascadeId: string = crypto.randomUUID()) {
  return createDOSqliteAdapter({ namespace: env.DATABASE, defaultCascadeId } as never)
}

it('search() filters before it applies offset and limit', async () => {
  const provider = open()
  for (let n = 0; n < 12; n++) {
    await provider.create('Post', `p${n}`, { title: 'match', draft: n < 6 })
  }
  const ids = async (options: object) =>
    (await provider.search('Post', 'match', options)).map((post) => post['$id'])

  const where = { draft: false }
  expect(await ids({ where, limit: 2 })).toEqual(['p6', 'p7'])
  expect(await ids({ where, limit: 2, offset: 3 })).toEqual(['p9', 'p10'])
  expect(await ids({ limit: 2, offset: 5 })).toEqual(['p5', 'p6'])
  expect(await ids({ where: {}, limit: 2, offset: 11 })).toEqual(['p11'])
  expect(await ids({ limit: 0 })).toEqual([])
  expect(await ids({ limit: Infinity, offset: 10 })).toEqual(['p10', 'p11'])
  expect(await ids({ where })).toHaveLength(6)
})

it('sorts as every provider does', () => sortsRecords(open()))

it('stores copies of records', () => storesCopiesOfRecords(open()), 60_000)

it('follows a changed reference', () => followsAChangedReference(open()), 60_000)

it('finds the Edge of a long id', () => findsTheEdgeOfALongId(open()), 60_000)

it('follows a changed match', () => followsAChangedMatch(open()), 60_000)

it('updates from a copy', () => updatesFromACopy(open()), 60_000)

it(
  'stores the relations of a repeated cascade once',
  () => storesRelationsOnce(open('once')),
  60_000
)

it(
  'finds the relations that an older version stored',
  () => findsRelationsOfOlderVersions(open('c')),
  60_000
)

it('links equal text only', () => linksEqualText(open()), 60_000)

it('filters actions by status and role as every provider does', async () => {
  const provider = open()
  await filtersActions(provider)
  for (const limit of [NaN, -1, 0.5]) {
    await expect(provider.queryActions({ limit })).rejects.toThrow('limit')
  }
  expect(await provider.queryActions({ limit: 0 })).toEqual([])
  expect(await provider.queryActions({ limit: 1, offset: 1 })).toHaveLength(1)
})

it('undoes an update of a value that is not accepted any more, and accepts no other', async () => {
  const name = crypto.randomUUID()
  const provider = open(name)
  await provider.create('Part', 'p', {})
  const old = { constructor: { by: 'Ann' } }
  const stub = env.DATABASE.get(env.DATABASE.idFromName(`cascade:${name}`))
  // A migration writes without the checks
  const up = `UPDATE _data SET data = '${JSON.stringify({ old, count: 1 })}'`
  expect((await doJSON(stub, '/schema/migrate', { version: 1, up })).status).toBe(200)
  const { provider: recorded, undo } = recordWrites(provider)
  await recorded.update('Part', 'p', { count: 2 })
  await recorded.update('Part', 'p', { old: null, count: 3 })
  expect((await undo(new Error('disk full'))).message).toBe('disk full')
  expect(await provider.get('Part', 'p')).toMatchObject({ old, count: 1 })

  for (const data of ['{"old":{"constructor":{"by":"Bob"}}}', '{"count":{"constructor":{}}}']) {
    const body = `{"data":${data}}`
    expect((await doRequest(stub, '/data/p', { method: 'PATCH', body })).status).toBe(400)
  }
  expect(await provider.get('Part', 'p')).toMatchObject({ old, count: 1 })
})

it('counts with operators, as content/database/count.mdx shows', async () => {
  const { db } = DB({ Post: { title: 'string', views: 'number' } }, { provider: open() })
  const lastWeek = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
  for (const [id, views] of Object.entries({ few: 2, many: 9, text: 'none' })) {
    await db.Post.create(id, { title: id, views } as never)
  }
  expect(await db.count('Post', { createdAt: { $gte: lastWeek.toISOString() } })).toBe(3)
  expect(await db.count('Post', { createdAt: { $lt: lastWeek.toISOString() } })).toBe(0)
  // All text is greater than any number
  expect(await db.count('Post', { views: { $gt: 5 } })).toBe(2)
})
