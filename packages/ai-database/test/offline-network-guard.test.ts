/**
 * No embedding call without a configured embedder, on any path.
 *
 * The per-type findOrCreate verb on a live vector adapter (Postgres,
 * ClickHouse, DO) used to embed through ai-functions' default model on a miss,
 * a real network call nobody configured. Every embedding now goes through the
 * configured provider; with none, nothing is embedded and nothing is called.
 * The suite-wide guard (test/setup/offline-network-guard.ts) makes any fetch
 * throw, so these tests also prove no code path reached the network.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { DB, createMemoryProvider } from '../src/index.js'
import type { DBProvider } from '../src/index.js'
import { blockedFetches, OfflineNetworkError } from './setup/offline-network-guard.js'

/** A memory provider dressed as a live vector adapter (the pg/ch shape). */
function liveAdapter() {
  const base = createMemoryProvider({ mockEmbeddings: false })
  const upsertEmbedding = vi.fn(async () => {})
  const vectorSearch = vi.fn(async () => [])
  const adapter = Object.assign(Object.create(base) as DBProvider, {
    capabilities: {
      adapter: 'fake-live',
      vectorSearch: { maxDimensions: 3, metrics: ['cosine'], implementation: 'native' },
    },
    vectorSearch,
    upsertEmbedding,
  })
  return { adapter, upsertEmbedding, vectorSearch }
}

const schema = { Vendor: { name: 'string', domain: 'string' } }

describe('offline network guard', () => {
  beforeEach(() => {
    blockedFetches.length = 0
  })

  it('is installed: fetch throws in this suite', async () => {
    await expect(fetch('https://example.com/')).rejects.toBeInstanceOf(OfflineNetworkError)
    expect(blockedFetches).toEqual(['https://example.com/'])
  })

  it('per-type findOrCreate on a live adapter with no embedder embeds nothing', async () => {
    const { adapter, upsertEmbedding, vectorSearch } = liveAdapter()
    const { db } = DB(schema, { provider: adapter })

    const result = await (db.Vendor as any).findOrCreate({
      text: 'Stripe',
      data: { name: 'Stripe', domain: 'stripe.com' },
    })

    expect(result.decision).toBe('minted')
    expect(upsertEmbedding).not.toHaveBeenCalled()
    expect(vectorSearch).not.toHaveBeenCalled()
    expect(blockedFetches).toEqual([])
  })

  it('with an embedder configured, every embedding goes through it', async () => {
    const { adapter, upsertEmbedding } = liveAdapter()
    const embedTexts = vi.fn(async (texts: string[]) => ({
      embeddings: texts.map(() => [1, 0, 0]),
    }))
    const { db } = DB(schema, {
      provider: adapter,
      embeddingProvider: { model: 'stub', embedTexts },
    })

    await (db.Vendor as any).findOrCreate({
      text: 'Stripe',
      data: { name: 'Stripe', domain: 'stripe.com' },
    })

    expect(embedTexts).toHaveBeenCalled()
    expect(upsertEmbedding).toHaveBeenCalledTimes(1)
    expect(blockedFetches).toEqual([])
  })

  it('the memory provider with nothing configured never calls out', async () => {
    const provider = createMemoryProvider({ mockEmbeddings: false })
    await provider.create('Vendor', 'v1', { name: 'Stripe' })
    await provider.semanticSearch('Vendor', 'Stripe')
    await provider.hybridSearch('Vendor', 'Stripe')
    expect(blockedFetches).toEqual([])
  })
})
