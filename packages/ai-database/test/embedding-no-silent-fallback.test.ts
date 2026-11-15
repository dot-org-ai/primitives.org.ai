/**
 * A configured embedding provider that fails is an error, not fake vectors.
 *
 * Before this, the memory provider logged a warning and silently substituted
 * its deterministic mock embedding whenever a configured provider (a custom
 * `embeddingProvider`, or `useAiFunctions`) threw or returned nothing. Every
 * similarity score after that was meaningless, and nothing said so. The mock
 * is used only when no real provider is configured.
 */

import { describe, it, expect, vi } from 'vitest'
import { createMemoryProvider, EmbeddingError, SemanticSearchError } from '../src/index.js'

vi.mock('ai-functions', () => ({
  embedTexts: vi.fn(async () => {
    throw new Error('no embedding key')
  }),
}))

const failing = {
  async embedTexts(): Promise<{ embeddings: number[][] }> {
    throw new Error('provider down')
  },
}

const empty = {
  async embedTexts(): Promise<{ embeddings: number[][] }> {
    return { embeddings: [] }
  },
}

describe('no silent fallback to mock embeddings', () => {
  it('a failing custom provider fails the write that needed the embedding', async () => {
    const provider = createMemoryProvider({ embeddingProvider: failing })

    await expect(provider.create('Vendor', undefined, { name: 'Stripe' })).rejects.toBeInstanceOf(
      EmbeddingError
    )
    await expect(provider.create('Vendor', undefined, { name: 'Stripe' })).rejects.toThrow(
      /provider down/
    )
  })

  it('a custom provider that returns no vector is a failure too', async () => {
    const provider = createMemoryProvider({ embeddingProvider: empty })

    await expect(provider.create('Vendor', undefined, { name: 'Stripe' })).rejects.toBeInstanceOf(
      EmbeddingError
    )
  })

  it('a failing ai-functions embedder fails loudly', async () => {
    const provider = createMemoryProvider({ useAiFunctions: true })

    await expect(provider.create('Vendor', undefined, { name: 'Stripe' })).rejects.toThrow(
      /no embedding key/
    )
  })

  it('a failing provider fails semantic search instead of scoring against fake vectors', async () => {
    let calls = 0
    const flaky = {
      async embedTexts(texts: string[]) {
        calls++
        if (calls > 1) throw new Error('provider down')
        return { embeddings: texts.map(() => [1, 0, 0]) }
      },
    }
    const provider = createMemoryProvider({ embeddingProvider: flaky })
    await provider.create('Vendor', undefined, { name: 'Stripe' })

    await expect(provider.semanticSearch('Vendor', 'Stripe')).rejects.toBeInstanceOf(
      SemanticSearchError
    )
  })

  it('with no provider configured, the deterministic mock still works', async () => {
    const provider = createMemoryProvider()
    await provider.create('Vendor', undefined, { name: 'Stripe' })

    const results = await provider.semanticSearch('Vendor', 'Stripe')
    expect(results).toHaveLength(1)
  })
})
