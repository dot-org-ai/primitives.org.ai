/** Pins what content/database/queries.mdx says about filters. DatabaseDO: test/worker/filters.test.ts */
import { describe, expect, it } from 'vitest'
import { DB, createDigitalObjectsProvider, createMemoryProvider } from '../src/index.js'

describe.each([
  ['memory', createMemoryProvider],
  ['digital-objects', createDigitalObjectsProvider],
])('where of the %s provider', (_name, provider) => {
  it('compares fields exactly, and results can be filtered in code', async () => {
    const { db } = DB(
      {
        Post: { title: 'string', views: 'number', author: 'Author.posts' },
        Author: { name: 'string', verified: 'boolean' },
      },
      { provider: provider() }
    )
    const ann = await db.Author.create({ name: 'Ann', verified: true })
    const bob = await db.Author.create({ name: 'Bob', verified: false })
    await db.Post.create({ title: 'one', views: 5, author: ann.$id })
    await db.Post.create({ title: 'two', views: 500, author: bob.$id })
    const titles = (posts: Array<{ title: unknown }>) => posts.map(({ title }) => title)

    expect(titles(await db.Post.find({ views: 500 }))).toEqual(['two'])
    expect(await db.count('Post', { views: 500 })).toBe(1)
    expect(await db.Post.list({ where: { views: { $gt: 100 } } })).toEqual([])
    expect(titles(await db.Post.list().filter((post) => Number(post.views) > 100))).toEqual(['two'])

    const authors = await db.Author.find({ verified: true })
    const posts = await Promise.all(authors.map(({ $id }) => db.Post.find({ author: $id })))
    expect(titles(posts.flat())).toEqual(['one'])
  })
})
