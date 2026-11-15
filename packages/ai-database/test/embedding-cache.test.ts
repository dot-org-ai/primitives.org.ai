/**
 * The embedding cache: keyed by model id + normalised text hash, backed by a
 * pluggable store, so a rerun embeds nothing twice.
 */

import { describe, it, expect } from 'vitest'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  withEmbeddingCache,
  MemoryEmbeddingStore,
  JsonlEmbeddingStore,
  embeddingCacheKey,
  normalizeEmbeddingText,
} from '../src/embedding.js'
import type { EmbeddingProvider } from '../src/embedding.js'

/** A counting stub: every text it is asked to embed is recorded. */
function countingEmbedder(model = 'stub-1'): EmbeddingProvider & { calls: string[][] } {
  const calls: string[][] = []
  return {
    model,
    calls,
    async embedTexts(texts: string[]) {
      calls.push([...texts])
      return { embeddings: texts.map((t) => [t.length, 1]) }
    },
  }
}

describe('embedding cache', () => {
  it('keys on model and normalised text', async () => {
    expect(normalizeEmbeddingText('  Stripe\n\tPayments ')).toBe('Stripe Payments')
    const a = await embeddingCacheKey('m1', 'Stripe  Payments')
    expect(a).toBe(await embeddingCacheKey('m1', ' Stripe Payments'))
    expect(a).not.toBe(await embeddingCacheKey('m2', 'Stripe Payments'))
    expect(a).not.toBe(await embeddingCacheKey('m1', 'stripe payments'))
    expect(a).toMatch(/^m1:[0-9a-f]{64}$/)
  })

  it('embeds each text once and counts hits and misses', async () => {
    const inner = countingEmbedder()
    const cached = withEmbeddingCache(inner)

    const first = await cached.embedTexts(['Stripe', 'Adyen', 'Stripe '])
    expect(inner.calls).toEqual([['Stripe', 'Adyen']])
    expect(first.embeddings).toEqual([
      [6, 1],
      [5, 1],
      [6, 1],
    ])
    expect(cached.stats()).toEqual({ hits: 1, misses: 2 })

    await cached.embedTexts(['Adyen', 'Plaid'])
    expect(inner.calls).toEqual([['Stripe', 'Adyen'], ['Plaid']])
    expect(cached.stats()).toEqual({ hits: 2, misses: 3 })

    cached.resetStats()
    expect(cached.stats()).toEqual({ hits: 0, misses: 0 })
  })

  it('does not share vectors across models', async () => {
    const store = new MemoryEmbeddingStore()
    const one = withEmbeddingCache(countingEmbedder('a'), { store })
    const two = countingEmbedder('b')
    await one.embedTexts(['Stripe'])
    await withEmbeddingCache(two, { store }).embedTexts(['Stripe'])
    expect(two.calls).toEqual([['Stripe']])
    expect(store.size).toBe(2)
  })

  it('refuses a provider with no model id', () => {
    expect(() => withEmbeddingCache({ embedTexts: async () => ({ embeddings: [] }) })).toThrow(
      /model/
    )
  })

  it('a JSONL store survives a rerun: the second run embeds nothing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'aidb-embed-'))
    try {
      const path = join(dir, 'nested', 'embeddings.jsonl')
      const run1 = countingEmbedder()
      await withEmbeddingCache(run1, { store: new JsonlEmbeddingStore(path) }).embedTexts([
        'Stripe',
        'Adyen',
      ])
      expect(run1.calls).toHaveLength(1)
      const lines = (await readFile(path, 'utf8')).trim().split('\n')
      expect(lines).toHaveLength(2)

      const run2 = countingEmbedder()
      const cached = withEmbeddingCache(run2, { store: new JsonlEmbeddingStore(path) })
      const again = await cached.embedTexts(['Adyen', 'Stripe'])
      expect(run2.calls).toHaveLength(0)
      expect(again.embeddings).toEqual([
        [5, 1],
        [6, 1],
      ])
      expect(cached.stats()).toEqual({ hits: 2, misses: 0 })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('a JSONL store skips a truncated last line', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'aidb-embed-'))
    try {
      const path = join(dir, 'embeddings.jsonl')
      const key = await embeddingCacheKey('stub-1', 'Stripe')
      await writeFile(
        path,
        JSON.stringify({ key, vector: [6, 1] }) + '\n{"key": "stub-1:ab',
        'utf8'
      )
      const store = new JsonlEmbeddingStore(path)
      expect(await store.size()).toBe(1)
      expect(await store.get(key)).toEqual([6, 1])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('passes model, dimensions and thresholds through', () => {
    const cached = withEmbeddingCache({
      model: 'm',
      dimensions: 2,
      thresholds: { find: 0.9 },
      embedTexts: async () => ({ embeddings: [] }),
    })
    expect(cached.model).toBe('m')
    expect(cached.dimensions).toBe(2)
    expect(cached.thresholds).toEqual({ find: 0.9 })
  })
})
