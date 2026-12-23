/** Runs the examples of content/database/{search,count,delete}.mdx */
import { beforeEach, describe, expect, expectTypeOf, it } from 'vitest'
import { createMemoryProvider, DB } from '../src/index.js'

const ids = (rows: readonly { $id: string }[]) => rows.map(({ $id }) => $id)

describe('search.mdx', () => {
  const open = () =>
    DB(
      {
        Post: { title: 'string', content: 'markdown', published: 'boolean' },
        Comment: { text: 'string' },
      },
      { provider: createMemoryProvider() }
    )
  let db: ReturnType<typeof open>['db']

  beforeEach(async () => {
    db = open().db
    const post = (id: string, title: string, content: string, published = true) =>
      db.Post.create(id, { title, content, published })
    await post('late', 'A long introduction to machine learning', 'Text')
    await post('early', 'Machine Learning', 'Text')
    await post('draft', 'machine learning, unfinished', 'Text', false)
    await post('body', 'Other', 'About machine learning')
    await post('turned', 'Learning machines', 'Text')
    await db.Comment.create('comment', { text: 'I like machine learning' })
  })

  it('searches text', async () => {
    const found = ids(await db.Post.search('machine learning'))
    expect([...found].sort()).toEqual(['body', 'draft', 'early', 'late'])
    expect(found.indexOf('early')).toBeLessThan(found.indexOf('late'))
    const options = { fields: ['title'], where: { published: true }, limit: 10 }
    expect(ids(await db.Post.search('machine learning', options))).toEqual(['early', 'late'])
  })

  it('searches all types', async () => {
    const found = (await db.search('machine learning')) as Array<{ $type: string }>
    expect(found.map(({ $type }) => $type)).toEqual([...Array(4).fill('Post'), 'Comment'])
    expect(await db.search('machine learning', { limit: 1 })).toHaveLength(2)
  })

  it('searches by meaning, and both ways', async () => {
    const semantic = await db.Post.semanticSearch('machine learning', { minScore: 0.5, limit: 5 })
    const scores = semantic.map(({ $score }) => $score)
    expect(scores.length).toBeGreaterThan(0)
    expect(scores).toEqual([...scores].sort((a, b) => b - a))
    expect(typeof semantic[0]!.title).toBe('string')
    expect((await db.semanticSearch('machine learning')).length).toBeGreaterThan(0)

    const weights = { ftsWeight: 0.7, semanticWeight: 0.3, limit: 10 }
    const [best] = await db.Post.hybridSearch('machine learning', weights)
    for (const key of ['$rrfScore', '$ftsRank', '$semanticRank', '$score'] as const) {
      expect(typeof best![key]).toBe('number')
    }

    const post = await db.Post.get('early')
    if (!post) throw new Error('No such post')
    expectTypeOf(post.title).toEqualTypeOf<unknown>()
    const found = await db.Post.semanticSearch(String(post.title), { limit: 6 })
    expect(ids(found.filter(({ $id }) => $id !== post.$id))).not.toContain('early')
  })

  it('says that a provider has no semantic search', async () => {
    const { semanticSearch: _s, hybridSearch: _h, ...rest } = bound(createMemoryProvider())
    const { db } = DB({ Post: { title: 'string' } }, { provider: rest as never })
    const refusal = { name: 'CapabilityNotSupportedError' }
    await expect(db.Post.semanticSearch('x')).rejects.toMatchObject(refusal)
    await expect(db.Post.hybridSearch('x')).rejects.toMatchObject(refusal)
    await expect(db.semanticSearch('x')).rejects.toMatchObject(refusal)
  })

  it('embeds the chosen fields, again after an update', async () => {
    const texts: string[] = []
    const provider = createMemoryProvider({
      embeddingProvider: {
        embedTexts: async (batch) => {
          texts.push(...batch)
          return { embeddings: batch.map(() => [1, 0]) }
        },
        cosineSimilarity: () => 1,
        findSimilar: () => [],
      },
    })
    const { db } = DB(
      { Post: { title: 'string', content: 'markdown' }, Comment: { text: 'string' } },
      { provider, embeddings: { Post: { fields: ['title'] }, Comment: false } }
    )
    await db.Post.create('a', { title: 'One', content: 'Not embedded' })
    await db.Comment.create('b', { text: 'Not embedded' })
    await db.Post.update('a', { title: 'Two' })
    expect(texts).toEqual(['One', 'Two'])
  })
})

/** The methods of a provider as own properties, so that a test can leave some out */
function bound(provider: object): Record<string, unknown> {
  const methods = Object.getOwnPropertyNames(Object.getPrototypeOf(provider))
  const all = provider as Record<string, unknown>
  return Object.fromEntries(
    methods
      .filter((name) => name !== 'constructor' && typeof all[name] === 'function')
      .map((name) => [name, (all[name] as () => unknown).bind(provider)])
  )
}

it('count.mdx', async () => {
  const { db } = DB(
    { Post: { title: 'string', published: 'boolean' } },
    { provider: createMemoryProvider() }
  )
  for (const [i, published] of [true, true, false].entries()) {
    await db.Post.create(`p${i}`, { title: 'x', published })
  }
  const total = await db.count('Post')
  expectTypeOf(total).toEqualTypeOf<number>()
  expect(total).toBe(3)
  expect(await db.count('Post', { published: true })).toBe(2)
  expect(await db.count('Post', { published: false })).toBe(1)
  expect((await db.Post.list()).length).toBe(3)
  let processed = 0
  await db.forEach({ type: 'Post' }, async () => {
    processed++
  })
  expect(processed).toBe(total)
})

it('delete.mdx', async () => {
  const { db, events, artifacts } = DB(
    {
      Post: { title: 'string', status: 'string', author: 'Author.posts?', deletedAt: 'date?' },
      Author: { name: 'string' },
    },
    { provider: createMemoryProvider() }
  )
  const post = (id: string, status = 'done') =>
    db.Post.create(id, { title: id, status, author: 'alice' } as never)
  await db.Author.create('alice', { name: 'Alice' })
  for (const id of ['hello-world', 'post-1', 'post-2']) await post(id)
  await post('draft', 'draft')

  const drafts = await db.Post.find({ status: 'draft' })
  await Promise.all(drafts.map((draft) => db.Post.delete(draft.$id)))
  expect(await db.Post.get('draft')).toBeNull()
  await Promise.all([db.Post.delete('post-1'), db.Post.delete('post-2')])
  expect(await db.count('Post')).toBe(1)

  await db.Post.update('hello-world', { deletedAt: new Date().toISOString() } as never)
  expect(await db.Post.list().filter((row) => !row.deletedAt)).toEqual([])
  expect(await db.Post.list().filter((row) => !!row.deletedAt)).toHaveLength(1)

  await db.Author.delete('alice')
  const read = await db.Post.get('hello-world')
  expect(await read?.author).toBeNull()
  expect(await db.Post.find({ author: 'alice' })).toHaveLength(1)

  const heard: unknown[] = []
  events.on('Post.deleted', (event) => {
    heard.push(event.object)
  })
  expect(await artifacts.get('Post/hello-world', 'embedding')).not.toBeNull()
  expect(await db.Post.delete('hello-world')).toBe(true)
  expect(await db.Post.delete('hello-world')).toBe(false)
  expect(heard).toEqual(['Post/hello-world'])
  expect(await artifacts.get('Post/hello-world', 'embedding')).toBeNull()
})
