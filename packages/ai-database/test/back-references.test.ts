/** The other side of `author: 'Author.posts'`, as content/database/relationships.mdx shows it */
import { describe, expect, it, vi } from 'vitest'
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

it.each([
  ['one type', '->Child'],
  ['a union', '->Pet|Child'],
])('a single back reference follows a change of the list of %s', async (_name, children) => {
  const provider = createMemoryProvider()
  const { db } = dynamicDB(
    {
      Parent: { name: 'string', children: [children] },
      Child: { name: 'string', parent: '<-Parent.children' },
      Pet: { name: 'string' },
    },
    { provider }
  )
  for (const id of ['kim', 'lee', 'max']) await db.Child.create(id, { name: id })
  await db.Parent.create('ann', { name: 'Ann', children: ['kim'] })
  await db.Parent.create('bob', { name: 'Bob', children: ['lee'] })
  const parentOf = async (id: string) =>
    ((await (await db.Child.get(id))!['parent']) as { $id: string } | null)?.$id
  expect([await parentOf('kim'), await parentOf('lee')]).toEqual(['ann', 'bob'])

  await db.Parent.update('ann', { children: ['lee'] })
  await db.Parent.update('bob', { children: ['kim'] })
  expect([await parentOf('kim'), await parentOf('lee')]).toEqual(['bob', 'ann'])

  // No list, no parent
  await db.Parent.update('ann', { children: null })
  await db.Parent.upsert('bob', { children: null })
  expect([await parentOf('kim'), await parentOf('lee')]).toEqual([undefined, undefined])

  // A record without the list still counts by its relations
  await provider.create('Parent', 'cy', { name: 'Cy' })
  await provider.relate('Parent', 'cy', 'children', 'Child', 'max')
  expect(await parentOf('max')).toBe('cy')
})

it('reads the other type once for a list, however many records it has', async () => {
  const provider = createMemoryProvider()
  const { db } = dynamicDB(schema, { provider })
  await db.Tag.create('news', { name: 'News' })
  for (let i = 0; i < 1001; i++) await provider.create('Post', `${i}`, { tags: ['news'] })
  const list = vi.spyOn(provider, 'list')
  expect(await (await db.Tag.get('news'))!['posts']).toHaveLength(1001)
  expect(list).toHaveBeenCalledTimes(1)
})

it('reads only when it is awaited, not when the record is copied', async () => {
  const provider = createMemoryProvider()
  const { db } = dynamicDB(
    { ...schema, Tag: { name: 'string', about: ['<-Note.tag'] }, Note: { tag: 'Tag?' } },
    { provider }
  )
  await db.Tag.create('news', { name: 'News' })
  await db.Post.create('one', { title: 'One', author: 'ann', tags: ['news'] })
  await db.Note.create('note', { tag: 'news' })
  const tag = (await db.Tag.get('news'))!
  const reads = [vi.spyOn(provider, 'list'), vi.spyOn(provider, 'related')]
  const count = () => reads.reduce((sum, { mock }) => sum + mock.calls.length, 0)

  const copy = { ...tag }
  JSON.stringify(tag)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(count()).toBe(0)

  const posts = copy['posts'] as Promise<Rows>
  expect(await posts).toHaveLength(1)
  const once = count()
  expect(await posts).toHaveLength(1)
  expect(count()).toBe(once)
  expect(await (copy['about'] as Promise<Rows>)).toHaveLength(1)

  // Callers use it as the promise it was
  expect(tag['posts']).toBeInstanceOf(Promise)
  const promise = () => tag['posts'] as Promise<Rows>
  expect(await promise().then((rows) => rows.length)).toBe(1)
  expect(await Promise.all([promise(), promise()])).toHaveLength(2)
  const done = vi.fn()
  await promise().finally(done)
  expect(done).toHaveBeenCalledTimes(1)
  reads[0]!.mockRejectedValue(new Error('unavailable'))
  expect(await promise().catch((error: Error) => error.message)).toBe('unavailable')
  await expect(promise()).rejects.toThrow('unavailable')
})

it('returns the records of every field that names the back reference, once each', async () => {
  const { db } = dynamicDB(
    {
      Post: { title: 'string', author: 'Author.posts', editor: 'Author.posts?' },
      Book: { title: 'string', author: 'Author.posts', readers: ['Author.library'] },
      Film: { title: 'string', viewers: ['Author.library'] },
      Author: { name: 'string' },
    },
    { provider: createMemoryProvider() }
  )
  await db.Author.create('ann', { name: 'Ann' })
  await db.Author.create('bob', { name: 'Bob' })
  await db.Post.create('both', { title: 'x', author: 'ann', editor: 'ann' })
  await db.Post.create('edited', { title: 'x', author: 'bob', editor: 'ann' })
  await db.Book.create('book', { title: 'x', author: 'ann', readers: ['bob'] })
  await db.Film.create('film', { title: 'x', viewers: ['bob', 'bob'] })
  const read = async (id: string, field: string) =>
    ((await (await db.Author.get(id))![field]) as Rows)
      .map((row) => `${row['$type']}/${row['$id']}`)
      .sort()
  expect(await read('ann', 'posts')).toEqual(['Book/book', 'Post/both', 'Post/edited'])
  expect(await read('bob', 'posts')).toEqual(['Post/edited'])
  expect(await read('bob', 'library')).toEqual(['Book/book', 'Film/film'])
})

it('returns only the declared type of a back reference that the schema spells out', async () => {
  const { db } = dynamicDB(
    {
      Post: { title: 'string', author: 'Author.posts', editor: 'Author.posts?' },
      Book: { title: 'string', author: 'Author.posts' },
      Author: { name: 'string', posts: ['Post.author'] },
    },
    { provider: createMemoryProvider() }
  )
  await db.Author.create('ann', { name: 'Ann' })
  await db.Post.create('post', { title: 'x', author: 'other', editor: 'ann' })
  await db.Book.create('book', { title: 'x', author: 'ann' })
  const posts = (await (await db.Author.get('ann'))!['posts']) as Rows
  expect(posts.map((row) => row['$id'])).toEqual(['post'])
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
