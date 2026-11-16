/**
 * generateObject on the shared spend ledger and response cache, with a mock
 * model (AI SDK 6 MockLanguageModelV3): no key, no network.
 */

import { describe, it, expect } from 'vitest'
import { MockLanguageModelV3 } from 'ai/test'
import type { LanguageModelV3GenerateResult } from '@ai-sdk/provider'
import {
  generateObject,
  createSpendLedger,
  MemoryResponseCache,
  ReplayMiss,
  SpendLedgerExceeded,
  normalizeUsage,
} from '../src/index.js'

function result(json: string): LanguageModelV3GenerateResult {
  return {
    content: [{ type: 'text', text: json }],
    finishReason: { unified: 'stop', raw: 'stop' },
    usage: {
      inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 200, text: 200, reasoning: 0 },
    },
    warnings: [],
  }
}

function mockModel() {
  let calls = 0
  const model = new MockLanguageModelV3({
    modelId: 'mock-define',
    doGenerate: async () => {
      calls++
      return result(JSON.stringify({ definition: `def ${calls}` }))
    },
  })
  return { model, calls: () => calls }
}

const schema = { definition: 'What the noun means' }
const pricing = { inputPerM: 0.5, outputPerM: 3 }

describe('generateObject with a ledger and a cache', () => {
  it('pays once, prices the tokens, then answers from the cache for free', async () => {
    const { model, calls } = mockModel()
    const ledger = createSpendLedger({ maxUsd: 1 })
    const cache = new MemoryResponseCache<never>()
    const opts = {
      model,
      schema,
      prompt: 'Define Invoice',
      ledger,
      cache,
      pricing,
      cacheVersion: 'define-1',
    }
    const a = await generateObject(opts)
    const b = await generateObject(opts)
    expect(a.object).toEqual({ definition: 'def 1' })
    expect(b.object).toEqual({ definition: 'def 1' })
    expect(a.cached).toBe(false)
    expect(b.cached).toBe(true)
    expect(calls()).toBe(1)
    const r = ledger.report()
    expect(r).toMatchObject({ calls: 1, cachedAnswers: 1, inputTokens: 1000, outputTokens: 200 })
    expect(r.usd).toBeCloseTo((1000 * 0.5 + 200 * 3) / 1e6)
    expect(r.byKind['generate']!.calls).toBe(1)
    expect(a.spend).toEqual({ inputTokens: 1000, outputTokens: 200, costUsd: r.usd })
  })

  it('a different prompt or cache version is a different answer', async () => {
    const { model, calls } = mockModel()
    const cache = new MemoryResponseCache<never>()
    await generateObject({ model, schema, prompt: 'Define Invoice', cache })
    await generateObject({ model, schema, prompt: 'Define Payment', cache })
    await generateObject({ model, schema, prompt: 'Define Invoice', cache, cacheVersion: 'v2' })
    expect(calls()).toBe(3)
  })

  it('refuses before calling when the estimate would pass the ceiling', async () => {
    const { model, calls } = mockModel()
    const ledger = createSpendLedger({ maxUsd: 0.000001 })
    await expect(
      generateObject({ model, schema, prompt: 'Define Invoice', ledger, pricing })
    ).rejects.toBeInstanceOf(SpendLedgerExceeded)
    expect(calls()).toBe(0)
  })

  it('in replay mode a miss is refused and nothing is called', async () => {
    const { model, calls } = mockModel()
    const ledger = createSpendLedger({ replay: true })
    await expect(
      generateObject({
        model,
        schema,
        prompt: 'Define Invoice',
        ledger,
        pricing,
        cache: new MemoryResponseCache(),
      })
    ).rejects.toBeInstanceOf(ReplayMiss)
    expect(calls()).toBe(0)
    expect(ledger.report().misses).toBe(1)
  })
})

describe('normalizeUsage', () => {
  it('reads every usage spelling the SDK versions use', () => {
    expect(normalizeUsage({ inputTokens: 3, outputTokens: 4 })).toEqual({
      inputTokens: 3,
      outputTokens: 4,
    })
    expect(normalizeUsage({ promptTokens: 3, completionTokens: 4 })).toEqual({
      inputTokens: 3,
      outputTokens: 4,
    })
    expect(normalizeUsage({ inputTokens: { total: 3 }, outputTokens: { total: 4 } })).toEqual({
      inputTokens: 3,
      outputTokens: 4,
    })
    expect(normalizeUsage(undefined)).toEqual({ inputTokens: 0, outputTokens: 0 })
  })
})
