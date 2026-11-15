/**
 * The Gemini embedder, with the HTTP layer stubbed: no test reaches Google.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  createGeminiEmbedder,
  geminiApiKeyFromEnv,
  GeminiEmbeddingError,
  DEFAULT_GEMINI_EMBEDDING_MODEL,
} from '../../src/providers/gemini.js'

interface Captured {
  url: string
  headers: Record<string, string>
  body: {
    requests: Array<{
      model: string
      content: { parts: Array<{ text: string }> }
      outputDimensionality?: number
    }>
  }
}

/** A stub fetch that answers like batchEmbedContents and records each call. */
function stubFetch(respond?: (call: Captured, n: number) => Response | undefined) {
  const calls: Captured[] = []
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    const call: Captured = {
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(init.body as string),
    }
    calls.push(call)
    const custom = respond?.(call, calls.length)
    if (custom) return custom
    return new Response(
      JSON.stringify({
        embeddings: call.body.requests.map((r) => ({
          values: [r.content.parts[0]!.text.length, 1, 0],
        })),
      }),
      { status: 200 }
    )
  })
  return { fetch: fn as unknown as typeof fetch, calls }
}

describe('createGeminiEmbedder', () => {
  // A real fetch must never run here, whatever the env holds.
  const realFetch = globalThis.fetch
  beforeEach(() => {
    globalThis.fetch = (async () => {
      throw new Error('network call in an offline test')
    }) as typeof fetch
  })
  afterEach(() => {
    globalThis.fetch = realFetch
  })

  it('defaults to gemini-embedding-2 at 1536 dimensions', () => {
    const e = createGeminiEmbedder({ apiKey: 'test-key', fetch: stubFetch().fetch })
    expect(DEFAULT_GEMINI_EMBEDDING_MODEL).toBe('gemini-embedding-2')
    expect(e.dimensions).toBe(1536)
    expect(e.model).toBe('gemini-embedding-2@1536')
  })

  it('posts a batchEmbedContents request with the key in a header', async () => {
    const { fetch, calls } = stubFetch()
    const e = createGeminiEmbedder({ apiKey: 'test-key', fetch, dimensions: 768 })
    const { embeddings } = await e.embedTexts(['Stripe', 'Adyen'])

    expect(embeddings).toEqual([
      [6, 1, 0],
      [5, 1, 0],
    ])
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:batchEmbedContents'
    )
    expect(calls[0]!.headers['x-goog-api-key']).toBe('test-key')
    expect(calls[0]!.url).not.toContain('test-key')
    expect(calls[0]!.body.requests[0]).toEqual({
      model: 'models/gemini-embedding-2',
      content: { parts: [{ text: 'Stripe' }] },
      outputDimensionality: 768,
    })
  })

  it('batches inputs and keeps their order', async () => {
    const { fetch, calls } = stubFetch()
    const e = createGeminiEmbedder({ apiKey: 'k', fetch, batchSize: 2 })
    const { embeddings } = await e.embedTexts(['a', 'bb', 'ccc', 'dddd', 'eeeee'])
    expect(calls.map((c) => c.body.requests.length)).toEqual([2, 2, 1])
    expect(embeddings.map((v) => v[0])).toEqual([1, 2, 3, 4, 5])
    expect(e.usage()).toEqual({ requests: 3, texts: 5, characters: 15 })
  })

  it('applies a prefix and makes it part of the model id', async () => {
    const { fetch, calls } = stubFetch()
    const prefix = 'task: sentence similarity | query: '
    const e = createGeminiEmbedder({ apiKey: 'k', fetch, prefix })
    await e.embedTexts(['Invoice'])
    expect(calls[0]!.body.requests[0]!.content.parts[0]!.text).toBe(prefix + 'Invoice')
    expect(e.model).toMatch(/^gemini-embedding-2@1536\+p[0-9a-f]+$/)
  })

  it('retries a 429 and then succeeds', async () => {
    const { fetch, calls } = stubFetch((_, n) =>
      n === 1 ? new Response('slow down', { status: 429 }) : undefined
    )
    const e = createGeminiEmbedder({ apiKey: 'k', fetch, retryDelayMs: 1 })
    const { embeddings } = await e.embedTexts(['x'])
    expect(calls).toHaveLength(2)
    expect(embeddings).toHaveLength(1)
  })

  it('does not retry a 400, and the error does not carry the key', async () => {
    const { fetch, calls } = stubFetch(() => new Response('bad request', { status: 400 }))
    const e = createGeminiEmbedder({ apiKey: 'secret-key', fetch, retryDelayMs: 1 })
    const err = await e.embedTexts(['x']).catch((x: unknown) => x)
    expect(err).toBeInstanceOf(GeminiEmbeddingError)
    expect((err as GeminiEmbeddingError).status).toBe(400)
    expect(String((err as Error).message)).not.toContain('secret-key')
    expect(calls).toHaveLength(1)
  })

  it('fails at construction with no key', () => {
    const saved = { ...process.env }
    for (const name of [
      'GOOGLE_GENERATIVE_AI_API_KEY',
      'GOOGLE_AI_STUDIO_API_KEY',
      'GEMINI_API_KEY',
    ])
      delete process.env[name]
    try {
      expect(() => createGeminiEmbedder()).toThrow(/No Gemini API key/)
    } finally {
      process.env = saved
    }
  })

  it('reads the estate env var names in order', () => {
    expect(geminiApiKeyFromEnv({ GEMINI_API_KEY: 'c' })).toBe('c')
    expect(geminiApiKeyFromEnv({ GOOGLE_AI_STUDIO_API_KEY: 'b', GEMINI_API_KEY: 'c' })).toBe('b')
    expect(
      geminiApiKeyFromEnv({
        GOOGLE_GENERATIVE_AI_API_KEY: 'a',
        GOOGLE_AI_STUDIO_API_KEY: 'b',
        GEMINI_API_KEY: 'c',
      })
    ).toBe('a')
    expect(geminiApiKeyFromEnv({})).toBeUndefined()
  })

  it('accepts a custom transport (the Vertex seam)', async () => {
    const transport = vi.fn(async ({ texts }: { texts: string[] }) => texts.map(() => [0, 1]))
    const e = createGeminiEmbedder({ transport })
    await e.embedTexts(['x'])
    expect(transport).toHaveBeenCalledWith({
      model: 'gemini-embedding-2',
      texts: ['x'],
      dimensions: 1536,
    })
  })

  it('declares itself uncalibrated until thresholds are measured or given', () => {
    expect(createGeminiEmbedder({ apiKey: 'k' }).thresholds).toBeNull()
    expect(createGeminiEmbedder({ apiKey: 'k', dimensions: 768 }).thresholds).toBeNull()
    expect(
      createGeminiEmbedder({ apiKey: 'k', thresholds: { find: 0.9, judgeFloor: 0.8 } }).thresholds
    ).toEqual({ find: 0.9, judgeFloor: 0.8 })
  })

  it('rejects an out-of-range dimension', () => {
    expect(() => createGeminiEmbedder({ apiKey: 'k', dimensions: 64 })).toThrow(RangeError)
  })
})
