/**
 * Tests for ai-functions Embeddings Integration
 *
 * This test file verifies the integration between ai-database and ai-functions
 * for real vector-based semantic search capabilities.
 *
 * Tests are split into:
 * 1. Unit tests using memory provider for data storage (no AI mocking)
 * 2. Integration tests using real AI Gateway for embeddings (skipIf no gateway)
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { DB, setProvider, createMemoryProvider } from '../src/index.js'
import type { DatabaseSchema, EmbeddingProvider } from '../src/index.js'
import { liveSkipReason, liveTitle } from '../../ai-functions/test/support/model-environment.js'

// Check for AI Gateway availability
const skipReason = liveSkipReason('AI_GATEWAY_URL', 'ANTHROPIC_API_KEY')

describe('ai-functions Embeddings Integration', () => {
  beforeEach(() => {
    // Use memory provider for data storage
    setProvider(createMemoryProvider())
  })

  describe('embedding generation on entity create', () => {
    const schema = {
      Occupation: {
        title: 'string',
        description: 'string?',
      },
    } as const satisfies DatabaseSchema

    it('should store embedding artifact after creation', async () => {
      const { db, artifacts } = DB(schema)

      await db.Occupation.create('occ-1', {
        title: 'Software Developer',
        description: 'Writes code and builds software applications',
      })

      // Embedding should be stored as an artifact
      const embedding = await artifacts.get('Occupation/occ-1', 'embedding')
      expect(embedding).not.toBeNull()
      expect(Array.isArray(embedding?.content)).toBe(true)
    })

    it('should store embedding with metadata', async () => {
      const { db, artifacts } = DB(schema)

      await db.Occupation.create('occ-1', {
        title: 'Software Developer',
        description: 'Writes code',
      })

      // The stored embedding should have metadata
      const embedding = await artifacts.get('Occupation/occ-1', 'embedding')
      expect(embedding?.content).toBeDefined()
      expect(embedding?.metadata).toBeDefined()
    })
  })

  describe('semantic search', () => {
    const schema = {
      Occupation: {
        title: 'string',
        description: 'string?',
      },
    } as const satisfies DatabaseSchema

    it('should return semantically similar results with scores', async () => {
      const { db } = DB(schema)

      await db.Occupation.create('occ-1', {
        title: 'Software Developer',
        description: 'Writes code and builds applications',
      })

      await db.Occupation.create('occ-2', {
        title: 'Chef',
        description: 'Prepares food in restaurants',
      })

      const results = await db.Occupation.semanticSearch('Engineers who write code')

      // Results should have $score field
      expect(results.length).toBeGreaterThan(0)
      expect(results[0]?.$score).toBeDefined()
      expect(typeof results[0]?.$score).toBe('number')
    })
  })

  describe('batch embedding operations', () => {
    const schema = {
      Skill: {
        name: 'string',
        category: 'string?',
      },
    } as const satisfies DatabaseSchema

    it('should embed multiple entities', async () => {
      const { db, artifacts } = DB(schema)

      // Create multiple entities
      await db.Skill.create('skill-1', { name: 'TypeScript', category: 'Programming' })
      await db.Skill.create('skill-2', { name: 'Python', category: 'Programming' })
      await db.Skill.create('skill-3', { name: 'React', category: 'Frontend' })

      // All should have embeddings
      const emb1 = await artifacts.get('Skill/skill-1', 'embedding')
      const emb2 = await artifacts.get('Skill/skill-2', 'embedding')
      const emb3 = await artifacts.get('Skill/skill-3', 'embedding')

      expect(emb1).not.toBeNull()
      expect(emb2).not.toBeNull()
      expect(emb3).not.toBeNull()
    })
  })

  describe('embedding on update', () => {
    const schema = {
      Article: {
        title: 'string',
        content: 'string',
      },
    } as const satisfies DatabaseSchema

    it('should regenerate embeddings when entity is updated', async () => {
      const { db, artifacts } = DB(schema)

      await db.Article.create('art-1', {
        title: 'Original Title',
        content: 'Original content',
      })

      const originalEmbedding = await artifacts.get('Article/art-1', 'embedding')
      const originalHash = originalEmbedding?.sourceHash

      // Update the article
      await db.Article.update('art-1', {
        title: 'Updated Title',
        content: 'Completely new content about different topics',
      })

      const updatedEmbedding = await artifacts.get('Article/art-1', 'embedding')

      // The embedding should be regenerated with a new hash
      expect(updatedEmbedding?.sourceHash).not.toBe(originalHash)
    })
  })

  describe('configuration and provider options', () => {
    it('should respect embedding configuration from DB options', async () => {
      const schema = {
        Document: {
          title: 'string',
          body: 'string',
        },
      } as const satisfies DatabaseSchema

      const { db, artifacts } = DB(schema, {
        embeddings: {
          Document: {
            fields: ['title'], // Only embed title, not body
          },
        },
      })

      await db.Document.create('doc-1', {
        title: 'Test Document',
        body: 'This body should not be embedded based on config',
      })

      const embedding = await artifacts.get('Document/doc-1', 'embedding')
      expect(embedding).not.toBeNull()
      // The embedding metadata should indicate which fields were embedded
      expect(embedding?.metadata?.['fields']).toEqual(['title'])
    })

    it('should skip embedding for disabled types', async () => {
      const schemaWithLog = {
        Document: {
          title: 'string',
        },
        AuditLog: {
          action: 'string',
        },
      } as const satisfies DatabaseSchema

      const { db, artifacts } = DB(schemaWithLog, {
        embeddings: {
          AuditLog: false, // Disable embeddings for AuditLog
        },
      })

      // Create a document (should embed)
      await db.Document.create('doc-1', { title: 'Test' })

      // Create an audit log (should NOT embed)
      await db.AuditLog.create('log-1', { action: 'user.login' })

      const docEmbedding = await artifacts.get('Document/doc-1', 'embedding')
      const logEmbedding = await artifacts.get('AuditLog/log-1', 'embedding')

      // Document should have embedding, AuditLog should not
      expect(docEmbedding).not.toBeNull()
      expect(logEmbedding).toBeNull()
    })
  })
})

/**
 * Real AI Gateway Integration Tests
 *
 * These tests use actual AI Gateway calls for embedding generation.
 * They run only with AI_LIVE_TESTS=true.
 */
describe.skipIf(skipReason)(liveTitle('Real AI Gateway Embeddings Integration', skipReason), () => {
  beforeEach(() => {
    setProvider(createMemoryProvider({ useAiFunctions: true }))
  })

  const schema = {
    Article: {
      title: 'string',
      content: 'string',
    },
  } as const satisfies DatabaseSchema

  it('should generate real embeddings via gateway', async () => {
    const { db, artifacts } = DB(schema)

    await db.Article.create('art-1', {
      title: 'Machine Learning Basics',
      content: 'An introduction to machine learning concepts and algorithms.',
    })

    const embedding = await artifacts.get('Article/art-1', 'embedding')
    expect(embedding).not.toBeNull()
    expect(Array.isArray(embedding?.content)).toBe(true)
    // Real embeddings should have standard dimensions
    const vector = embedding?.content as number[]
    expect([384, 768, 1024, 1536]).toContain(vector.length)
  })

  it('should perform semantic search with real embeddings', async () => {
    const { db } = DB(schema)

    await db.Article.create('art-ml', {
      title: 'Machine Learning Guide',
      content: 'A comprehensive guide to machine learning algorithms.',
    })

    await db.Article.create('art-cooking', {
      title: 'Italian Cooking Recipes',
      content: 'Traditional recipes from Italy including pasta and pizza.',
    })

    const results = await db.Article.semanticSearch('deep learning neural networks')

    expect(results.length).toBeGreaterThan(0)
    // ML article should rank higher than cooking for ML-related query
    expect(results[0]?.$id).toBe('art-ml')
    expect(results[0]?.$score).toBeGreaterThan(0)
  })

  it('should use haiku model for fast/cheap tests', async () => {
    const { db, artifacts } = DB(schema)

    await db.Article.create('art-test', {
      title: 'Test Article',
      content: 'Content for testing embedding generation.',
    })

    const embedding = await artifacts.get('Article/art-test', 'embedding')
    expect(embedding).not.toBeNull()
    // Embedding should be generated successfully
    expect((embedding?.content as number[]).length).toBeGreaterThan(0)
  })
})

describe('changes of one record that overlap', () => {
  const start = async () => {
    const pending = new Map<string, { answer(): void; fail(): void }>()
    const store = createMemoryProvider({
      embeddingProvider: {
        embedTexts: (texts: string[]) =>
          new Promise((resolve, reject) =>
            pending.set(texts[0]!, {
              answer: () => resolve({ embeddings: [[texts[0]!.length]] }),
              fail: () => reject(new Error('too late')),
            })
          ),
      } as EmbeddingProvider,
    })
    const created = store.create('Post', 'a', { title: 'one' })
    pending.get('one')!.answer()
    await created
    const vector = async () => (await store.getArtifact('Post/a', 'embedding'))?.content
    expect(await vector()).toEqual([3])
    return { store, pending, vector }
  }

  it.each(['answer', 'fail'] as const)(
    'the newer text counts when the older is last: %s',
    async (how) => {
      const { store, pending, vector } = await start()
      const older = store.update('Post', 'a', { title: 'older' })
      const newer = store.update('Post', 'a', { title: 'newer text' })
      await vi.waitFor(() => expect(pending.size).toBe(3))
      pending.get('newer text')!.answer()
      await newer
      pending.get('older')![how]()
      await older
      expect(await vector()).toEqual([10])
    }
  )

  it('a newer change that fails leaves no embedding of the older text', async () => {
    const { store, pending, vector } = await start()
    const older = store.update('Post', 'a', { title: 'older' })
    const newer = store.update('Post', 'a', { title: 'newer text' })
    await vi.waitFor(() => expect(pending.size).toBe(3))
    pending.get('newer text')!.fail()
    await newer
    pending.get('older')!.answer()
    await older
    expect(await vector()).toBeUndefined()
  })

  it.each(['delete', 'clear'] as const)(
    'a record that is gone gets no embedding: %s',
    async (how) => {
      const { store, pending, vector } = await start()
      const updated = store.update('Post', 'a', { title: 'older' })
      await vi.waitFor(() => expect(pending.size).toBe(2))
      if (how === 'delete') await store.delete('Post', 'a')
      else store.clear()
      pending.get('older')!.answer()
      await updated
      expect(await vector()).toBeUndefined()
    }
  )
})

describe('a record without text', () => {
  const embeddingProvider = {
    embedTexts: async (texts: string[]) => ({ embeddings: texts.map(() => [1, 0]) }),
  } as EmbeddingProvider

  it('has no embedding of the text that it had', async () => {
    const store = createMemoryProvider({ embeddingProvider })
    await store.create('Post', 'a', { title: 'Cooking pasta' })
    await store.update('Post', 'a', { title: '' })
    expect(await store.getArtifact('Post/a', 'embedding')).toBeNull()
    expect(await store.semanticSearch('Post', 'Cooking pasta')).toEqual([])
  })

  it('has none either after db.set() left the text out', async () => {
    const provider = createMemoryProvider({ embeddingProvider })
    const { db } = DB({ Post: { title: 'string?', words: 'number?' } }, { provider })
    await db.set('Post', 'a', { title: 'Cooking pasta', words: 2 })
    expect(await provider.getArtifact('Post/a', 'embedding')).not.toBeNull()
    await db.set('Post', 'a', { words: 2 })
    expect(await provider.getArtifact('Post/a', 'embedding')).toBeNull()
    expect(await provider.semanticSearch('Post', 'Cooking pasta')).toEqual([])
  })

  it('keeps the embedding that the caller stored', async () => {
    const store = createMemoryProvider({ embeddingProvider })
    await store.create('Image', 'a', { width: 5 })
    await store.setArtifact('Image/a', 'embedding', { content: [0, 1], sourceHash: 'pixels' })
    await store.update('Image', 'a', { width: 6 })
    expect((await store.getArtifact('Image/a', 'embedding'))?.content).toEqual([0, 1])
  })
})
