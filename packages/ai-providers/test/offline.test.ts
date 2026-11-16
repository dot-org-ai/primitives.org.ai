/**
 * Offline stand-ins (a hashed bag-of-words embedder and a word-overlap judge)
 * and the judge's ledger wrapper. No network: the setup makes fetch throw.
 */

import { describe, it, expect } from 'vitest'
import { createHashEmbedder, createOfflineJudge } from '../src/offline.js'
import { withJudgeLedger, judgeCacheKey, type JudgeRequest } from '../src/judge.js'
import {
  createSpendLedger,
  MemoryResponseCache,
  ReplayMiss,
  SpendLedgerExceeded,
} from '../src/ledger.js'
import { createGeminiEmbedder } from '../src/providers/gemini.js'

const request: JudgeRequest = {
  noun: 'Noun',
  proposal: { name: 'charge', definition: 'a payment taken from a customer card' },
  candidates: [
    {
      id: 'Payment',
      name: 'Payment',
      definition: 'a payment taken from a card',
      rank: 1,
      score: 0.8,
    },
    { id: 'Invoice', name: 'Invoice', definition: 'a bill sent to a buyer', rank: 2, score: 0.5 },
  ],
}

describe('createHashEmbedder', () => {
  it('is deterministic, offline and names its dimensions in the model id', async () => {
    const e = createHashEmbedder({ dimensions: 64 })
    expect(e.model).toBe('stub-hash@64')
    expect(e.thresholds).toBeNull()
    expect(e.usdPerMInputTokens).toBe(0)
    const { embeddings } = await e.embedTexts(['Email address', 'email ADDRESS', 'invoice'])
    expect(embeddings[0]).toHaveLength(64)
    expect(embeddings[0]).toEqual(embeddings[1])
    expect(embeddings[0]).not.toEqual(embeddings[2])
  })
})

describe('createOfflineJudge', () => {
  it('needs no decide function: picks the candidate whose definition overlaps most', async () => {
    const judge = createOfflineJudge()
    const d = await judge.judge(request)
    expect(d).toMatchObject({ verdict: 'same', candidateId: 'Payment' })
    const none = await judge.judge({
      ...request,
      proposal: { name: 'weather', definition: 'rain and wind forecast for a city' },
    })
    expect(none.verdict).toBe('none')
  })
})

describe('withJudgeLedger', () => {
  it('charges the ledger once and serves a repeat from the cache for free', async () => {
    const ledger = createSpendLedger({ maxUsd: 1 })
    const cache = new MemoryResponseCache<never>()
    const base = createOfflineJudge({ costUsd: 0.01 })
    const judge = withJudgeLedger(base, { ledger, cache })
    const a = await judge.judge(request)
    const b = await judge.judge(request)
    expect(a.cached).toBeFalsy()
    expect(b.cached).toBe(true)
    expect(await cache.get(judgeCacheKey(base, request))).toBeDefined()
    expect(ledger.report()).toMatchObject({ calls: 1, cachedAnswers: 1, usd: 0.01 })
    expect(judge.estimateUsd(request)).toBe(0.01)
  })

  it('refuses past the ceiling, and in replay refuses every miss', async () => {
    const tight = withJudgeLedger(createOfflineJudge({ costUsd: 0.01 }), {
      ledger: createSpendLedger({ maxUsd: 0.005 }),
    })
    await expect(tight.judge(request)).rejects.toBeInstanceOf(SpendLedgerExceeded)
    const replay = createSpendLedger({ replay: true })
    const r = withJudgeLedger(createOfflineJudge({ costUsd: 0.01 }), {
      ledger: replay,
      cache: new MemoryResponseCache(),
    })
    await expect(r.judge(request)).rejects.toBeInstanceOf(ReplayMiss)
    expect(replay.report()).toMatchObject({ misses: 1, missEstimateUsd: 0.01 })
  })
})

describe('createGeminiEmbedder price', () => {
  it('states its input price so a ledger can estimate an embedding call', () => {
    const e = createGeminiEmbedder({ apiKey: 'test-key', fetch: (() => {}) as never })
    expect(e.usdPerMInputTokens).toBe(0.2)
    const other = createGeminiEmbedder({
      apiKey: 'k',
      fetch: (() => {}) as never,
      usdPerMInputTokens: 0.15,
    })
    expect(other.usdPerMInputTokens).toBe(0.15)
  })
})
