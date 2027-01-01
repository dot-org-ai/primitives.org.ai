/**
 * What RDBProviderAdapter has to cope with in RDB
 *
 * Runs over the in-memory RDB, which most tests use, and over the real class when its repository
 * is available, so the two cannot drift apart.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import type { InMemoryRDB } from './utils/in-memory-rdb.js'
import { rdbBackends } from './utils/rdb-backends.js'

describe.each(rdbBackends)('RDB ($name)', ({ create }) => {
  let rdb: InMemoryRDB

  beforeEach(() => {
    rdb = create() as InMemoryRDB
  })

  async function createMany(count: number) {
    for (let n = 0; n < count; n++) await rdb.create('Item', { n: count - n }, `item${n}`)
  }

  it('rejects $regex filters', async () => {
    await rdb.create('Item', { name: 'one' }, 'one')
    await expect(rdb.search('Item', { name: { $regex: 'o' } })).rejects.toThrow(
      'no such function: REGEXP'
    )
    expect(await rdb.search('Item', { name: 'one' })).toHaveLength(1)
  })

  it('returns at most 100 rows by default', async () => {
    await createMany(101)
    await rdb.create('List', {}, 'list')
    for (let n = 0; n < 101; n++) await rdb.relate('List', 'list', 'items', 'Item', `item${n}`)

    expect(await rdb.list('Item')).toHaveLength(100)
    expect(await rdb.search('Item', {})).toHaveLength(100)
    expect(await rdb.related('List', 'list', 'items')).toHaveLength(100)
    expect(await rdb.list('Item', { limit: 200 })).toHaveLength(101)
  })

  it('sorts by its own columns and ignores other fields', async () => {
    await createMany(3)
    const ids = async (orderBy: string) =>
      (await rdb.list('Item', { orderBy, order: 'asc' })).map(({ id }) => id)

    expect(await ids('id')).toEqual(['item0', 'item1', 'item2'])
    expect(await ids('n')).not.toEqual(['item2', 'item1', 'item0'])
  })

  it('names its timestamps _created_at and _updated_at', async () => {
    const created = await rdb.create('Item', { createdAt: 'mine' }, 'one')
    expect(created).toMatchObject({ createdAt: 'mine', _created_at: expect.any(String) })
    expect(await rdb.get('Item', 'one')).toMatchObject({
      createdAt: 'mine',
      _updated_at: expect.any(String),
    })
  })

  it('removes a field that is updated to undefined', async () => {
    await rdb.create('Item', { name: 'one', size: 1 }, 'one')
    await rdb.update('Item', 'one', { size: undefined })
    expect(await rdb.get('Item', 'one')).not.toHaveProperty('size')
  })

  it('keeps ids unique across types', async () => {
    await rdb.create('Item', {}, 'one')
    await expect(rdb.create('Other', {}, 'one')).rejects.toThrow('UNIQUE constraint failed')
  })

  it('counts missing targets towards a page of related entities', async () => {
    await createMany(1)
    await rdb.relate('List', 'list', 'items', 'Item', 'gone')
    await rdb.relate('List', 'list', 'items', 'Item', 'item0')
    expect(await rdb.related('List', 'list', 'items', { limit: 1 })).toEqual([])
  })
})
