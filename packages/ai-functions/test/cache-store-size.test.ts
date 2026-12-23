/** The memory stores of the cache middlewares grew without a limit */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cacheMiddleware, embeddingCacheMiddleware } from '../src/index.js'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

interface Options {
  maxEntries?: number
  ttlMs?: number
}
const makers = {
  cacheMiddleware: (options: Options) => {
    const { wrapGenerate } = cacheMiddleware({ enabled: true, ...options })
    const answer = { content: [], finishReason: { unified: 'stop', raw: 'stop' }, usage: {} }
    return async (text: string) => {
      const doGenerate = vi.fn(async () => answer)
      const params = { prompt: [{ role: 'user', content: [{ type: 'text', text }] }] }
      await wrapGenerate!({ doGenerate, params, model: { modelId: 'm' } } as never)
      return doGenerate.mock.calls.length === 0
    }
  },
  embeddingCacheMiddleware: (options: Options) => {
    const { wrapEmbed } = embeddingCacheMiddleware({ enabled: true, ...options })
    return async (text: string) => {
      const doEmbed = vi.fn(async () => ({ embeddings: [[1]], warnings: [] }))
      await wrapEmbed!({ doEmbed, params: { values: [text] }, model: { modelId: 'm' } } as never)
      return doEmbed.mock.calls.length === 0
    }
  },
}
it.each(Object.entries(makers))('%s drops the oldest entry over its limit', async (_, make) => {
  /** Whether it is in the cache */
  const ask = make({ maxEntries: 2 })
  for (const text of ['a', 'b', 'c']) expect(await ask(text)).toBe(false)
  expect(await ask('b')).toBe(true)
  expect(await ask('c')).toBe(true)
  expect(await ask('a')).toBe(false)
  expect(await ask('b')).toBe(false)
})

it.each(Object.entries(makers))('%s keeps 1000 by default', async (_, make) => {
  const ask = make({})
  for (let i = 0; i < 1001; i++) await ask(`${i}`)
  expect(await ask('1')).toBe(true)
  expect(await ask('0')).toBe(false)
})

it.each(Object.entries(makers))('%s drops what expired with a new entry', async (_, make) => {
  const deleted = vi.spyOn(Map.prototype, 'delete')
  try {
    const ask = make({ ttlMs: 50 })
    await ask('a')
    await ask('b')
    vi.advanceTimersByTime(60)
    deleted.mockClear()
    await ask('c')
    expect(deleted.mock.results.filter(({ value }) => value)).toHaveLength(2)
  } finally {
    deleted.mockRestore()
  }
})
