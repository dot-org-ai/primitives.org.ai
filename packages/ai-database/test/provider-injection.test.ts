/**
 * Tests for per-instance provider injection: DB(schema, { provider })
 *
 * Regression for mdx-8je.56: entity operations (get/list/find/create/update/
 * upsert/delete/search), relation hydration, the Edge entity, and NL queries
 * must go through the DB()-local provider, never the process-global one set
 * by setProvider() / DATABASE_URL. Two DB() instances in one process must be
 * able to use different backends.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { DB, setProvider, createMemoryProvider } from '../src/index.js'

const schema = {
  Post: {
    title: 'string',
    author: 'Author.posts',
  },
  Author: {
    name: 'string',
  },
} as const

describe('DB(schema, { provider }) dependency injection', () => {
  let globalProvider: ReturnType<typeof createMemoryProvider>

  beforeEach(() => {
    // A distinct global provider so any leak to the global path is observable
    globalProvider = createMemoryProvider()
    setProvider(globalProvider)
  })

  afterEach(() => {
    setProvider(createMemoryProvider())
  })

  it('create/get/list/find/update/upsert/delete/search use the injected provider', async () => {
    const injected = createMemoryProvider()
    const db = DB(schema, { provider: injected })

    await db.Post.create('p1', { title: 'hello' })

    // Written to the injected provider, not the global one
    expect(await injected.get('Post', 'p1')).toMatchObject({ title: 'hello' })
    expect(await globalProvider.get('Post', 'p1')).toBeNull()

    expect(await db.Post.get('p1')).toMatchObject({ title: 'hello' })
    expect(await db.Post.list()).toHaveLength(1)
    expect(await db.Post.find({ title: 'hello' })).toHaveLength(1)
    expect(await db.Post.search('hello')).toHaveLength(1)

    await db.Post.update('p1', { title: 'updated' })
    expect(await injected.get('Post', 'p1')).toMatchObject({ title: 'updated' })

    await db.Post.upsert('p2', { title: 'second' })
    expect(await injected.get('Post', 'p2')).toMatchObject({ title: 'second' })
    expect(await globalProvider.list('Post')).toHaveLength(0)

    expect(await db.Post.delete('p1')).toBe(true)
    expect(await injected.get('Post', 'p1')).toBeNull()
  })

  it('accepts a provider factory (sync and async)', async () => {
    const sync = createMemoryProvider()
    const dbSync = DB(schema, { provider: () => sync })
    await dbSync.Post.create('s', { title: 'sync' })
    expect(await sync.get('Post', 's')).not.toBeNull()

    const async = createMemoryProvider()
    const dbAsync = DB(schema, { provider: async () => async })
    await dbAsync.Post.create('a', { title: 'async' })
    expect(await async.get('Post', 'a')).not.toBeNull()

    expect(await globalProvider.list('Post')).toHaveLength(0)
  })

  it('two DB() instances in one process use different backends', async () => {
    const a = createMemoryProvider()
    const b = createMemoryProvider()
    const dbA = DB(schema, { provider: a })
    const dbB = DB(schema, { provider: b })

    await dbA.Post.create('only-a', { title: 'A' })
    await dbB.Post.create('only-b', { title: 'B' })

    expect(await dbA.Post.get('only-a')).not.toBeNull()
    expect(await dbA.Post.get('only-b')).toBeNull()
    expect(await dbB.Post.get('only-b')).not.toBeNull()
    expect(await dbB.Post.get('only-a')).toBeNull()

    // Creating a later instance must not redirect an earlier one
    const dbC = DB(schema, { provider: createMemoryProvider() })
    await dbC.Post.create('only-c', { title: 'C' })
    expect(await dbA.Post.list()).toHaveLength(1)
    expect(await dbB.Post.list()).toHaveLength(1)
  })

  it('relation hydration (forward and backward) resolves through the injected provider', async () => {
    const injected = createMemoryProvider()
    const db = DB(schema, { provider: injected })

    await db.Author.create('ann', { name: 'Ann' })
    await db.Post.create('p1', { title: 'hello', author: 'ann' })

    const post = await db.Post.get('p1')
    expect(post).not.toBeNull()
    const author = await post!.author
    expect(author).toMatchObject({ name: 'Ann' })

    const ann = await db.Author.get('ann')
    expect(ann).not.toBeNull()
    const posts = await ann!.posts
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({ title: 'hello' })

    // Nothing leaked to the global provider
    expect(await globalProvider.list('Author')).toHaveLength(0)
    expect(await globalProvider.list('Post')).toHaveLength(0)
  })

  it('db.get(url) / db.count and the Edge entity use the injected provider', async () => {
    const injected = createMemoryProvider()
    const db = DB(schema, { provider: injected })

    await db.Author.create('ann', { name: 'Ann' })
    await db.Post.create('p1', { title: 'hello', author: 'ann' })

    expect(await db.get('Post/p1')).toMatchObject({ title: 'hello' })
    expect(await db.count('Post')).toBe(1)

    const edges = await db.Edge.list()
    expect(Array.isArray(edges)).toBe(true)
    expect(await globalProvider.list('Post')).toHaveLength(0)
  })

  it('tagged-template NL query (fallback path) reads from the injected provider', async () => {
    const injected = createMemoryProvider()
    const db = DB(schema, { provider: injected })

    await db.Post.create('p1', { title: 'hello world' })

    const result = await db.Post`list all`
    expect(result.results).toHaveLength(1)
  })

  it('falls back to the global provider when no provider option is given', async () => {
    const db = DB(schema)
    await db.Post.create('g', { title: 'global' })
    expect(await globalProvider.get('Post', 'g')).toMatchObject({ title: 'global' })
  })
})
