import { expect, it } from 'vitest'
import { createDigitalObjectsProvider, createMemoryProvider, parseSchema } from '../src/index.js'
import { createRDBAdapter } from '../src/rdb-provider-adapter.js'
import { findExact } from '../src/schema/exact-match.js'
import { recordWrites } from '../src/schema/recorded-writes.js'
import { linksEqualText } from './exact-references.js'
import { dynamicDB } from './utils/dynamic-db.js'
import { InMemoryRDB } from './utils/in-memory-rdb.js'

it('MemoryProvider links equal text only', () => linksEqualText(createMemoryProvider()))

it('the RDB adapter links equal text only', () =>
  linksEqualText(createRDBAdapter(new InMemoryRDB())))

it('the digital-objects provider links equal text only', () =>
  linksEqualText(createDigitalObjectsProvider()))

it('the RDB adapter reads a type once per create(), and finds what this has made', async () => {
  const rdb = new InMemoryRDB()
  const provider = createRDBAdapter(rdb)
  for (let n = 0; n < 1500; n++) await provider.create('Tag', `t${n}`, { name: `tag ${n}` })
  const reads: unknown[] = []
  const list = rdb.list.bind(rdb)
  rdb.list = async (type, options) => {
    if (type === 'Tag') reads.push(options?.offset)
    return list(type, options)
  }
  const { db } = dynamicDB(
    {
      Post: { main: '~>Tag', tags: ['~>Tag'], seen: ['<~Tag'], spare: '~>Tag' },
      Tag: { name: 'string' },
    },
    { provider, aiGeneration: { enabled: false } }
  )
  const posts = db.Post as unknown as { create(id: string, data: object): Promise<unknown> }
  await posts.create('p', {
    mainHint: 'tag 7',
    tagsHint: ['tag 8', 'TAG 9', 'other'],
    seenHint: ['tag 1', 'tag 1499'],
    spareHint: 'tag 1400',
  })
  // One read of 1,500 records, in pages of 1,000
  expect(reads).toEqual([0, 1000])
  const post = await provider.get('Post', 'p')
  expect(post).toMatchObject({ main: 't7', seen: ['t1', 't1499'], spare: 't1400' })
  expect((post!['tags'] as string[]).slice(0, 2)).toEqual(['t8', 't9'])

  // The next create() reads again, and finds what others have made
  await provider.create('Tag', 'late', { name: 'late' })
  await posts.create('p2', { mainHint: 'late' })
  expect(reads).toHaveLength(4)
  expect(await provider.get('Post', 'p2')).toMatchObject({ main: 'late' })
})

it('a hint finds what the same create() made or changed, and not what was undone', async () => {
  const provider = createRDBAdapter(new InMemoryRDB())
  await provider.create('Tag', 'old', { name: 'old' })
  const schema = parseSchema({ Tag: { name: 'string' } })
  const { provider: recorded, undo } = recordWrites(provider)
  const find = (hint: string) => findExact('Tag', hint, schema, recordWrites(recorded).provider)
  expect(await find('new')).toEqual([])
  const { $id } = await recorded.create('Tag', undefined, { name: 'New' })
  expect(await find('new')).toEqual([$id])
  await recorded.update('Tag', 'old', { name: 'changed' })
  expect(await find('old')).toEqual([])
  expect(await find('changed')).toEqual(['old'])
  await undo(new Error('stop'))
  expect(await find('new')).toEqual([])
  expect(await find('old')).toEqual(['old'])
})
