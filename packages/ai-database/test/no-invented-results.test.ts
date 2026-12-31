/** Search and generation report only what a model gave. */
import { describe, expect, it, vi } from 'vitest'
import {
  createMemoryProvider,
  DB,
  PartialGenerationError,
  type EmbeddingProvider,
} from '../src/index.js'

const asked = vi.hoisted(() => ({ embed: vi.fn(), object: vi.fn() }))
vi.mock('ai-functions', async (original) => ({
  ...(await original<object>()),
  embedTexts: asked.embed,
  generateObject: asked.object,
}))
vi.mock('ai-functions/embeddings', async (original) => ({
  ...(await original<object>()),
  embedTexts: asked.embed,
}))

const working = { embedTexts: async (texts: string[]) => ({ embeddings: texts.map(() => [1, 0]) }) }
const broken = { embedTexts: () => Promise.reject(new Error('quota exceeded')) }
const silent = { embedTexts: async () => ({ embeddings: [] }) }

describe('semantic search with an embedding provider', () => {
  for (const [name, provider] of Object.entries({ broken, silent })) {
    it(`fails for the query when the provider is ${name}`, async () => {
      const store = createMemoryProvider({ embeddingProvider: working as EmbeddingProvider })
      await store.create('Post', 'a', { title: 'Cooking pasta' })
      store.setEmbeddingProvider(provider as EmbeddingProvider)
      await expect(store.semanticSearch('Post', 'pasta')).rejects.toThrow(/quota|no embedding/)
      await expect(store.hybridSearch('Post', 'pasta')).rejects.toThrow(/quota|no embedding/)
    })

    it(`stores a record without an embedding when the provider is ${name}`, async () => {
      const store = createMemoryProvider({ embeddingProvider: provider as EmbeddingProvider })
      await store.create('Post', 'a', { title: 'Cooking pasta' })
      expect(await store.get('Post', 'a')).toMatchObject({ title: 'Cooking pasta' })
      expect(await store.getArtifact('Post/a', 'embedding')).toBeNull()
    })
  }

  it('drops the embedding of the old text when the new one fails', async () => {
    const store = createMemoryProvider({ embeddingProvider: working as EmbeddingProvider })
    await store.create('Post', 'a', { title: 'Cooking pasta' })
    expect(await store.getArtifact('Post/a', 'embedding')).not.toBeNull()
    store.setEmbeddingProvider(broken as EmbeddingProvider)
    await store.update('Post', 'a', { title: 'Repairing cars' })
    expect(await store.getArtifact('Post/a', 'embedding')).toBeNull()
  })

  for (const operator of ['~>', '<~']) {
    it(`fails to create a record with a ${operator} field, for which it must search`, async () => {
      const provider = createMemoryProvider({ embeddingProvider: working as EmbeddingProvider })
      const schema = {
        Topic: { name: 'string' },
        Post: { title: 'string', topic: `${operator}Topic` },
      }
      const { db } = DB(schema, { provider, aiGeneration: { enabled: false } })
      await provider.create('Topic', 'food', { name: 'Food' })
      provider.setEmbeddingProvider(broken as EmbeddingProvider)
      const post = { title: 'Pasta', topicHint: 'Cooking' }
      await expect((db as any).Post.create(post)).rejects.toThrow('quota exceeded')
      expect(await provider.list('Post')).toEqual([])
    })
  }

  it('finds a record without an embedding only by its words, until it is updated', async () => {
    const store = createMemoryProvider({ embeddingProvider: broken as EmbeddingProvider })
    await store.create('Post', 'a', { title: 'Cooking pasta' })
    store.setEmbeddingProvider(working as EmbeddingProvider)
    expect(await store.semanticSearch('Post', 'pasta')).toEqual([])
    expect(await store.hybridSearch('Post', 'pasta')).toMatchObject([{ $id: 'a' }])
    await store.update('Post', 'a', { title: 'Cooking pasta' })
    expect(await store.semanticSearch('Post', 'pasta')).toMatchObject([{ $id: 'a' }])
  })

  it('fails when ai-functions cannot embed the query', async () => {
    asked.embed.mockRejectedValue(new Error('no key'))
    const store = createMemoryProvider({ useAiFunctions: true })
    await store.create('Post', 'a', { title: 'Cooking pasta' })
    expect(await store.getArtifact('Post/a', 'embedding')).toBeNull()
    await expect(store.semanticSearch('Post', 'pasta')).rejects.toThrow('no key')
  })
})

describe('db.generate()', () => {
  const open = (enabled = true) =>
    DB(
      { Post: { title: 'An engaging title', topic: 'string?', slug: 'string' } },
      { provider: createMemoryProvider(), aiGeneration: { enabled, model: 'test' } }
    ).db
  const answer = () => asked.object.mockResolvedValue({ object: { title: 'Types that help' } })

  it('asks a model for the fields that are not given', async () => {
    answer()
    const post = await open().generate({ type: 'Post', data: { topic: 'types' } })
    expect(post).toMatchObject({ title: 'Types that help', topic: 'types' })
  })

  it('fails when no model answers', async () => {
    asked.object.mockRejectedValue(new Error('no key'))
    await expect(open().generate({ type: 'Post', data: {} })).rejects.toThrow(/no key/)
  })

  it('makes as many records as asked for', async () => {
    answer()
    const db = open()
    expect(await db.generate({ type: 'Post', count: 3 })).toHaveLength(3)
    expect(await db.Post.list()).toHaveLength(3)
  })

  it('gives the records that it made before one failed', async () => {
    const db = open()
    const fail = new Error('quota exceeded')
    asked.object.mockReset()
    asked.object.mockResolvedValueOnce({ object: { title: 'One' } })
    asked.object.mockResolvedValueOnce({ object: { title: 'Two' } })
    asked.object.mockRejectedValue(fail)
    const error = await db.generate({ type: 'Post', count: 4 }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(PartialGenerationError)
    expect(error).toMatchObject({
      code: 'PARTIAL_GENERATION',
      message: expect.stringMatching(/2 of 4.*quota exceeded/),
      created: [{ title: 'One' }, { title: 'Two' }],
    })
    expect(await db.Post.list()).toHaveLength(2)

    // With nothing made, the error is the same as for one record
    const none = await db.generate({ type: 'Post', count: 2 }).catch((e: unknown) => e)
    expect(none).not.toBeInstanceOf(PartialGenerationError)
  })

  it('leaves a field with only a type empty', async () => {
    answer()
    const post = await open().generate({ type: 'Post' })
    expect(post).not.toHaveProperty('topic')
    expect(post).not.toHaveProperty('slug')
  })

  it('marks placeholders when generation is off', async () => {
    const post = await open(false).generate({ type: 'Post' })
    expect(post).toMatchObject({ $placeholderFields: ['title'] })
  })

  it('refuses a type that is not in the schema, and a count that is no number of records', async () => {
    await expect(open().generate({ type: 'Pots' })).rejects.toThrow(/Pots/)
    for (const count of [0, -1, 1.5, NaN]) {
      await expect(open().generate({ type: 'Post', count })).rejects.toThrow(RangeError)
    }
  })
})
