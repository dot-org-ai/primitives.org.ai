import { describe, expect, it, vi, beforeEach } from 'vitest'
import { z } from 'zod'
import {
  cacheMiddleware,
  clearGenerationCache,
  generateObject,
  generateText,
  isCacheableCall,
  MemoryCache,
  promptCacheKey,
  withBudget,
} from '../src/index.js'
import { wrapLanguageModel } from 'ai'

describe('MemoryCache O(1) Map-LRU and zero-timer expiry', () => {
  it('spawns zero background setInterval timers even when cleanupInterval is set', () => {
    const spy = vi.spyOn(globalThis, 'setInterval')
    try {
      const cache = new MemoryCache<string>({
        defaultTTL: 1000,
        cleanupInterval: 100,
        maxSize: 10,
      })
      expect(spy).not.toHaveBeenCalled()
      cache.dispose()
    } finally {
      spy.mockRestore()
    }
  })

  it('evicts in exact LRU order with updates and reads', async () => {
    const cache = new MemoryCache<string>({ maxSize: 3 })
    await cache.set('a', '1')
    await cache.set('b', '2')
    await cache.set('c', '3')

    // Access 'a' -> order is b, c, a
    expect(await cache.get('a')).toBe('1')
    // Update 'b' -> order is c, a, b
    await cache.set('b', '2b')
    // Insert 'd' -> evicts 'c'
    await cache.set('d', '4')

    expect(await cache.has('c')).toBe(false)
    expect(await cache.get('a')).toBe('1')
    expect(await cache.get('b')).toBe('2b')
    expect(await cache.get('d')).toBe('4')
    expect(await cache.size()).toBe(3)
  })
})

describe('promptCacheKey deterministic SHA-256 content addressing', () => {
  it('produces identical 64-hex SHA-256 keys for equivalent inputs regardless of key order', () => {
    const k1 = promptCacheKey({
      model: 'openai/gpt-4o',
      prompt: 'Summarize this',
      temperature: 0,
      schema: z.object({ a: z.string(), b: z.number() }),
      providerOptions: { openai: { user: 'u1', store: false } },
    })
    const k2 = promptCacheKey({
      model: 'openai/gpt-4o',
      prompt: 'Summarize this',
      temperature: 0,
      // Separate equivalent Zod schema instance with keys in reversed order
      schema: z.object({ b: z.number(), a: z.string() }),
      providerOptions: { openai: { store: false, user: 'u1' } },
    })

    expect(k1).toMatch(/^[a-f0-9]{64}$/)
    expect(k1).toBe(k2)
  })

  it('differentiates model, prompt, messages, schema, temperature, and beta headers', () => {
    const base = { model: 'openai/gpt-4o', prompt: 'hello', temperature: 0 }
    const baseKey = promptCacheKey(base)
    expect(promptCacheKey({ ...base, model: 'anthropic/claude-sonnet-4' })).not.toBe(baseKey)
    expect(promptCacheKey({ ...base, prompt: 'world' })).not.toBe(baseKey)
    expect(promptCacheKey({ ...base, messages: [{ role: 'user', content: 'hello' }] })).not.toBe(baseKey)
    expect(promptCacheKey({ ...base, schema: z.object({ x: z.string() }) })).not.toBe(baseKey)
    expect(promptCacheKey({ ...base, temperature: 0.5 })).not.toBe(baseKey)
    expect(promptCacheKey({ ...base, headers: { 'Anthropic-Beta': 'feature-1' } })).not.toBe(baseKey)
    // Non-beta headers are ignored
    expect(promptCacheKey({ ...base, headers: { authorization: 'Bearer secret' } })).toBe(baseKey)
  })

  it('enforces determinism safety for high-temperature calls', () => {
    expect(isCacheableCall({ temperature: 0, maxTemperature: 0 })).toBe(true)
    expect(isCacheableCall({ temperature: 0.8, maxTemperature: 0 })).toBe(false)
    expect(isCacheableCall({ temperature: 0.8, seed: 42, maxTemperature: 0 })).toBe(true)
    expect(
      isCacheableCall({ temperature: 0.8, maxTemperature: 0, shareNonDeterministic: true })
    ).toBe(true)
  })
})

describe('singleflight coalescing', () => {
  beforeEach(() => {
    clearGenerationCache()
  })

  function makeMockModel(
    delayMs: number,
    payload: { text: string; inputTokens?: number; outputTokens?: number }
  ) {
    let calls = 0
    const model = {
      specificationVersion: 'v3' as const,
      provider: 'mock-provider',
      modelId: 'mock-model',
      supportedUrls: {},
      doGenerate: vi.fn(async () => {
        calls++
        await new Promise((r) => setTimeout(r, delayMs))
        return {
          content: [{ type: 'text' as const, text: payload.text }],
          finishReason: { unified: 'stop' as const, raw: 'stop' },
          usage: {
            inputTokens: {
              total: payload.inputTokens ?? 100,
              noCache: payload.inputTokens ?? 100,
              cacheRead: 0,
              cacheWrite: 0,
            },
            outputTokens: {
              total: payload.outputTokens ?? 50,
              text: payload.outputTokens ?? 50,
              reasoning: 0,
            },
          },
          warnings: [],
          response: { id: `resp-${calls}`, timestamp: new Date() },
        }
      }),
      doStream: vi.fn(),
    }
    return { model, getCalls: () => calls }
  }

  it('coalesces 10 concurrent identical cacheMiddleware wrapGenerate calls into 1 provider call', async () => {
    const { model, getCalls } = makeMockModel(25, { text: 'coalesced answer' })
    const middleware = cacheMiddleware({ enabled: true })

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        middleware.wrapGenerate!({
          doGenerate: model.doGenerate as never,
          params: { prompt: [{ role: 'user', content: [{ type: 'text', text: 'same' }] }] },
          model: { modelId: 'mock-model', provider: 'mock-provider' },
        } as never)
      )
    )

    expect(getCalls()).toBe(1)
    expect(results).toHaveLength(10)
    for (const r of results) {
      expect(r.content).toEqual([{ type: 'text', text: 'coalesced answer' }])
    }

    // Verify callers cannot mutate each other's returned objects or the cache
    ;(results[0]!.content[0] as { text: string }).text = 'MUTATED'
    expect((results[1]!.content[0] as { text: string }).text).toBe('coalesced answer')
    const after = await middleware.wrapGenerate!({
      doGenerate: model.doGenerate as never,
      params: { prompt: [{ role: 'user', content: [{ type: 'text', text: 'same' }] }] },
      model: { modelId: 'mock-model', provider: 'mock-provider' },
    } as never)
    expect(getCalls()).toBe(1)
    expect((after.content[0] as { text: string }).text).toBe('coalesced answer')
  })

  it('coalesces 10 concurrent identical generateText calls (with budget accounting once)', async () => {
    const { model, getCalls } = makeMockModel(25, {
      text: 'hello singleflight',
      inputTokens: 100,
      outputTokens: 50,
    })

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        generateText({
          model: model as never,
          prompt: 'same prompt',
          temperature: 0,
          cache: true,
        })
      )
    )

    expect(getCalls()).toBe(1)
    expect(results.every((r) => r.text === 'hello singleflight')).toBe(true)

    // Verify budget charges only 1 call via cacheMiddleware singleflight
    const budgeted = makeMockModel(20, { text: 'budgeted', inputTokens: 100, outputTokens: 50 })
    const wrapped = wrapLanguageModel({
      model: budgeted.model as never,
      middleware: cacheMiddleware({ enabled: true }),
    })
    await withBudget({}, async (tracker) => {
      await Promise.all(
        Array.from({ length: 10 }, () =>
          generateText({ model: wrapped, prompt: 'budget same', temperature: 0 })
        )
      )
      expect(budgeted.getCalls()).toBe(1)
      expect(tracker.getTotalTokens()).toBe(150)
    })
  })

  it('coalesces 10 concurrent identical generateObject calls and isolates mutable results', async () => {
    const { model, getCalls } = makeMockModel(25, {
      text: JSON.stringify({ name: 'Ada', tags: ['math', 'code'] }),
    })

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        generateObject({
          model: model as never,
          schema: z.object({ name: z.string(), tags: z.array(z.string()) }),
          prompt: 'extract user',
          temperature: 0,
          cache: true,
        })
      )
    )

    expect(getCalls()).toBe(1)
    expect(results.every((r) => r.object.name === 'Ada')).toBe(true)

    // Mutate caller 0's object and verify caller 1 and cached copy are unaffected
    results[0]!.object.tags.push('hacked')
    expect(results[1]!.object.tags).toEqual(['math', 'code'])
    const hit = await generateObject({
      model: model as never,
      schema: z.object({ name: z.string(), tags: z.array(z.string()) }),
      prompt: 'extract user',
      temperature: 0,
      cache: true,
    })
    expect(getCalls()).toBe(1)
    expect(hit.object.tags).toEqual(['math', 'code'])
  })

  it('does NOT share high-temperature calls unless opted in or seeded', async () => {
    const { model, getCalls } = makeMockModel(15, { text: 'creative' })

    await Promise.all(
      Array.from({ length: 4 }, () =>
        generateText({
          model: model as never,
          prompt: 'be creative',
          temperature: 0.9,
          cache: true,
        })
      )
    )
    expect(getCalls()).toBe(4)

    // Opt-in via shareNonDeterministic: true coalesces all 4 into 1
    await Promise.all(
      Array.from({ length: 4 }, () =>
        generateText({
          model: model as never,
          prompt: 'be creative opt-in',
          temperature: 0.9,
          cache: { shareNonDeterministic: true },
        })
      )
    )
    expect(getCalls()).toBe(5)

    // Seeded high-temperature call coalesces all 4 into 1
    await Promise.all(
      Array.from({ length: 4 }, () =>
        generateText({
          model: model as never,
          prompt: 'be creative seeded',
          temperature: 0.9,
          seed: 7,
          cache: true,
        })
      )
    )
    expect(getCalls()).toBe(6)
  })

  it('clears in-flight entry and does not cache errors', async () => {
    let calls = 0
    const model = {
      specificationVersion: 'v3' as const,
      provider: 'mock-provider',
      modelId: 'mock-error',
      supportedUrls: {},
      doGenerate: vi.fn(async () => {
        calls++
        await new Promise((r) => setTimeout(r, 10))
        if (calls === 1) throw new Error('transient boom')
        return {
          content: [{ type: 'text' as const, text: 'recovered' }],
          finishReason: { unified: 'stop' as const, raw: 'stop' },
          usage: {
            inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 5, text: 5, reasoning: 0 },
          },
          warnings: [],
        }
      }),
      doStream: vi.fn(),
    }

    const first = await Promise.allSettled([
      generateText({ model: model as never, prompt: 'retry me', temperature: 0, cache: true }),
      generateText({ model: model as never, prompt: 'retry me', temperature: 0, cache: true }),
    ])
    expect(calls).toBe(1)
    expect(first.every((r) => r.status === 'rejected')).toBe(true)

    const retry = await generateText({
      model: model as never,
      prompt: 'retry me',
      temperature: 0,
      cache: true,
    })
    expect(calls).toBe(2)
    expect(retry.text).toBe('recovered')
  })
})
