/** The other side of `author: 'Author.posts'`, as content/database/relationships.mdx shows it */
import { describe, expect, it } from 'vitest'
import { createDigitalObjectsProvider, createMemoryProvider } from '../src/index.js'
import type { DBProvider } from '../src/schema/provider.js'
import { dynamicDB } from './utils/dynamic-db.js'

type Rows = Array<Record<string, unknown>>

const schema = {
  Post: { title: 'string', author: 'Author.posts', tags: ['Tag.posts'] },
  Author: { name: 'string', boss: 'Author.team' },
  Tag: { name: 'string' },
} as const

describe.each<[string, () => DBProvider]>([
  ['memory', createMemoryProvider],
  ['digital-objects', createDigitalObjectsProvider],
])('back references of the %s provider', (_name, create) => {
  async function open() {
    const provider = create()
    const { db } = dynamicDB(schema, { provider })
    await db.Author.create('ann', { name: 'Ann' })
    await db.Author.create('bob', { name: 'Bob', boss: 'ann' })
    for (const id of ['news', 'tips', 'none']) await db.Tag.create(id, { name: id })
    await db.Post.create('one', { title: 'One', author: 'ann', tags: ['news'] })
    await db.Post.create('two', { title: 'Two', author: 'bob', tags: ['news', 'tips'] })
    await db.Post.create('three', { title: 'Three', author: 'ann' })
    return db
  }
  const read = async (row: unknown, field: string) =>
    ((await (row as Record<string, unknown>)[field]) as Rows).map((found) => found['$id']).sort()

  it('finds the records that point at one', async () => {
    const db = await open()
    expect(await read(await db.Author.get('ann'), 'posts')).toEqual(['one', 'three'])
    expect(await read(await db.Author.get('bob'), 'posts')).toEqual(['two'])
    expect(await read(await db.Author.get('ann'), 'team')).toEqual(['bob'])
    expect(await read(await db.Author.get('bob'), 'team')).toEqual([])
  })

  it('finds the records that have it in a list', async () => {
    const db = await open()
    expect(await read(await db.Tag.get('news'), 'posts')).toEqual(['one', 'two'])
    expect(await read(await db.Tag.get('tips'), 'posts')).toEqual(['two'])
    expect(await read(await db.Tag.get('none'), 'posts')).toEqual([])
  })

  it('follows a change, and can go on from what it found', async () => {
    const db = await open()
    await db.Post.update('three', { author: 'bob' })
    expect(await read(await db.Author.get('ann'), 'posts')).toEqual(['one'])
    expect(await read(await db.Author.get('bob'), 'posts')).toEqual(['three', 'two'])
    const [post] = (await ((await db.Author.get('ann')) as unknown as { posts: Promise<Rows> })
      .posts) as Rows
    expect(await post!['author']).toMatchObject({ name: 'Ann' })
  })
})

it('returns a record once that is also related under the name of the back reference', async () => {
  const provider = createMemoryProvider()
  const { db } = dynamicDB(schema, { provider })
  await db.Author.create('ann', { name: 'Ann' })
  await db.Post.create('one', { title: 'One', author: 'ann' })
  await db.Post.create('two', { title: 'Two' })
  await provider.relate('Author', 'ann', 'posts', 'Post', 'one')
  await provider.relate('Author', 'ann', 'posts', 'Post', 'two')
  const ann = (await db.Author.get('ann')) as unknown as { posts: Promise<Rows> }
  expect((await ann.posts).map((post) => post['$id'])).toEqual(['one', 'two'])
})
