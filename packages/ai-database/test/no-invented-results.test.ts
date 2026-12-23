/** Search and generation report only what a model gave. */
import { describe, expect, it, vi } from 'vitest'
import { createMemoryProvider, DB, type EmbeddingProvider } from '../src/index.js'

const asked = vi.hoisted(() => ({ embed: vi.fn(), object: vi.fn() }))
vi.mock('ai-functions', async (original) => ({
  ...(await original<object>()),
  embedTexts: asked.embed,
  generateObject: asked.object,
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
      { Post: { title: 'An engaging title', topic: 'string?' } },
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
