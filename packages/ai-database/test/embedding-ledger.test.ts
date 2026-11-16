/**
 * The embedding cache on the run's shared spend ledger: misses are estimated
 * and refused past the ceiling (or in replay mode); hits are free.
 */

import { describe, it, expect } from 'vitest'
import { createSpendLedger, ReplayMiss, SpendLedgerExceeded } from 'ai-functions'
import { withEmbeddingCache, MemoryEmbeddingStore } from '../src/embedding.js'

function priced(usdPerMInputTokens: number) {
  let calls = 0
  return {
    model: 'priced@4',
    usdPerMInputTokens,
    calls: () => calls,
    async embedTexts(texts: string[]) {
      calls++
      return { embeddings: texts.map((t) => [t.length, 1, 0, 0]) }
    },
  }
}

describe('withEmbeddingCache with a ledger', () => {
  it('charges the uncached texts once, at the provider price, and records hits as free', async () => {
    const ledger = createSpendLedger({ maxUsd: 1 })
    const base = priced(0.2)
    const e = withEmbeddingCache(base, { store: new MemoryEmbeddingStore(), ledger })
    await e.embedTexts(['a'.repeat(400), 'b'.repeat(400)])
    await e.embedTexts(['a'.repeat(400)])
    const r = ledger.report()
    expect(base.calls()).toBe(1)
    expect(r.byKind['embedding']).toMatchObject({ calls: 1, cachedAnswers: 1, inputTokens: 200 })
    expect(r.usd).toBeCloseTo((200 * 0.2) / 1e6)
  })

  it('refuses before calling when the uncached part would pass the ceiling', async () => {
    const base = priced(1000)
    const e = withEmbeddingCache(base, {
      store: new MemoryEmbeddingStore(),
      ledger: createSpendLedger({ maxUsd: 0.0001 }),
    })
    await expect(e.embedTexts(['x'.repeat(4000)])).rejects.toBeInstanceOf(SpendLedgerExceeded)
    expect(base.calls()).toBe(0)
  })

  it('in replay mode only cached vectors are served; a miss is refused and counted', async () => {
    const store = new MemoryEmbeddingStore()
    const base = priced(0.2)
    await withEmbeddingCache(base, { store }).embedTexts(['known'])
    const ledger = createSpendLedger({ replay: true })
    const e = withEmbeddingCache(base, { store, ledger })
    expect((await e.embedTexts(['known'])).embeddings).toHaveLength(1)
    await expect(e.embedTexts(['known', 'new text'])).rejects.toBeInstanceOf(ReplayMiss)
    expect(base.calls()).toBe(1)
    expect(ledger.report()).toMatchObject({ misses: 1 })
  })
})
