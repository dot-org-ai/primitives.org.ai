/** Two values with the same key would give the answer for one to who asks for the other */
import { createHash } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import {
  cachedTool,
  cacheMiddleware,
  createCacheKey,
  EmbeddingCache,
  embeddingCacheMiddleware,
  GenerationCache,
  hashKey,
} from '../src/index.js'
import { sha256 } from '../src/sha256.js'
import { stableText } from '../src/stable-text.js'

it.each([0, 1, 55, 56, 63, 64, 65, 1000])('hashes %i letters as Node.js does', (length) => {
  const text = 'é'.repeat(length % 3) + 'a'.repeat(length)
  expect(sha256(text)).toBe(createHash('sha256').update(text).digest('hex'))
})

class User {
  constructor(readonly name: string) {}
}
class Hidden {
  #name: string
  constructor(name: string) {
    this.#name = name
  }
  read() {
    return this.#name
  }
}
const pairs: Array<[string, unknown, unknown]> = [
  // Each is the same in a common hash of 32 bits
  ['the short texts Ab and BA', 'Ab', 'BA'],
  ['the short texts Aa and BB', 'Aa', 'BB'],
  ['fields with such texts', { user: 'Ab' }, { user: 'BA' }],
  ['dates', new Date(1), new Date(2)],
  ['maps', new Map([['a', 1]]), new Map([['a', 2]])],
  ['sets', new Set([1]), new Set([2])],
  ['a map and an object', new Map(), {}],
  ['a big number and a number', 1n, 1],
  ['nothing and no field', { a: undefined }, {}],
  ['nothing in a list and null', [undefined], [null]],
  ['no number and null', NaN, null],
  ['functions', () => 1, () => 1],
  ['Zod schemas', z.object({ a: z.string() }), z.object({ b: z.string() })],
  ['patterns', /a/, /b/],
  ['bytes', new Uint8Array([1, 2]), new Uint8Array([1, 3])],
  [
    'errors',
    Object.assign(new Error('a'), { code: 1 }),
    Object.assign(new Error('b'), { code: 1 }),
  ],
  ['objects of a class and plain ones', new User('Ann'), { name: 'Ann' }],
  ['objects with hidden fields', new Hidden('Ann'), new Hidden('Bob')],
  ['a text and what looks like it', '{"a":1}', { a: 1 }],
]
it.each(pairs)('tells %s apart', (_, one, two) => {
  for (const wrap of [(x: unknown) => x, (x: unknown) => ({ in: [x] })]) {
    expect(stableText(wrap(one))).not.toBe(stableText(wrap(two)))
    expect(hashKey(wrap(one))).not.toBe(hashKey(wrap(two)))
    expect(createCacheKey('generation', { x: wrap(one) })).not.toBe(
      createCacheKey('generation', { x: wrap(two) })
    )
    expect(hashKey(wrap(one))).toBe(hashKey(wrap(one)))
  }
})

it('is the same for equal values', () => {
  const make = (names: string[]) =>
    Object.fromEntries(names.map((name) => [name, [new Date(1), new Map([[{ x: 1 }, 1n]])]]))
  expect(stableText(make(['a', 'b']))).toBe(stableText(make(['b', 'a'])))
  expect(stableText(new User('Ann'))).toBe(stableText(new User('Ann')))
  expect(stableText(runInNewContext('({ a: 1 })'))).toBe(stableText({ a: 1 }))
  expect(stableText({ a: new Date(0) })).toBe('{"a":"1970-01-01T00:00:00.000Z"}')
})

it('ends for an object in itself', () => {
  const loop: Record<string, unknown> = { a: 1 }
  loop['self'] = loop
  expect(stableText(loop)).toBe('{"a":1,"self":#parent(0)}')
})

describe('two short prompts with the same hash of 32 bits', () => {
  it('get their own answers from cacheMiddleware()', async () => {
    const { wrapGenerate } = cacheMiddleware({ enabled: true })
    const ask = async (text: string) => {
      const answer = {
        content: [{ type: 'text', text }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: {},
      }
      const prompt = [{ role: 'user', content: [{ type: 'text', text }] }]
      const input = { doGenerate: async () => answer, params: { prompt }, model: { modelId: 'm' } }
      return (await wrapGenerate!(input as never)).content
    }
    expect(await ask('Ab')).toEqual([{ type: 'text', text: 'Ab' }])
    expect(await ask('BA')).toEqual([{ type: 'text', text: 'BA' }])
  })

  it('get their own vectors from embeddingCacheMiddleware()', async () => {
    const { wrapEmbed } = embeddingCacheMiddleware({ enabled: true })
    const embed = async (text: string) => {
      const doEmbed = async () => ({ embeddings: [[text.charCodeAt(0)]], warnings: [] })
      const input = { doEmbed, params: { values: [text] }, model: { modelId: 'm' } }
      return (await wrapEmbed!(input as never)).embeddings
    }
    expect(await embed('Ab')).toEqual([[65]])
    expect(await embed('BA')).toEqual([[66]])
  })

  it('get nothing of each other from GenerationCache and EmbeddingCache', async () => {
    const generations = new GenerationCache()
    await generations.set({ prompt: 'Ab', model: 'm' }, 'for Ab')
    expect(await generations.get({ prompt: 'BA', model: 'm' })).toBeUndefined()
    const embeddings = new EmbeddingCache()
    await embeddings.set('Ab', [1], { model: 'm' })
    expect(await embeddings.get('BA', { model: 'm' })).toBeUndefined()
  })
})

it('gives a tool the result for its own arguments', async () => {
  const handler = vi.fn(async (input: unknown) => [...(input as Map<string, number>).values()])
  const tool = cachedTool({
    name: 't',
    description: 'T',
    parameters: {},
    handler,
    execute: handler,
  } as never)
  await tool.execute(new Map([['a', 1]]))
  await tool.execute(new Map([['a', 2]]))
  await tool.execute(new Map([['a', 2]]))
  expect(handler.mock.calls).toHaveLength(2)
})

describe('two calls with the same prompt that differ in', () => {
  const tool = { type: 'function', name: 't', inputSchema: { type: 'object' } }
  const differences: Array<[string, object, string?]> = [
    ['tools', { tools: [tool] }],
    ['tool choice', { toolChoice: { type: 'none' } }],
    ['provider options', { providerOptions: { openai: { user: 'Ann' } } }],
    ['temperature', { temperature: 0.5 }],
    ['limit of tokens', { maxOutputTokens: 5 }],
    ['response format', { responseFormat: { type: 'json' } }],
    ['a setting that comes later', { newSetting: 1 }],
    ['features to try', { headers: { 'Anthropic-Beta': 'x' } }],
    ['provider', {}, 'other'],
  ]
  /** How often the model is asked for the two */
  const asked = async (more: object, provider = 'p') => {
    const { wrapGenerate, wrapStream } = cacheMiddleware({ enabled: true })
    const finish = { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: {} }
    const doGenerate = vi.fn(async () => ({ ...finish, content: [] }))
    const doStream = vi.fn(async () => ({ stream: ReadableStream.from([finish]) }))
    for (const [params, model] of [
      [{ prompt: [] }, { modelId: 'm', provider: 'p' }],
      [
        { prompt: [], ...more },
        { modelId: 'm', provider },
      ],
    ]) {
      const input = { doGenerate, doStream, params, model } as never
      await wrapGenerate!(input)
      for await (const _ of (await wrapStream!(input)).stream);
    }
    return [doGenerate.mock.calls.length, doStream.mock.calls.length]
  }
  it.each(differences)('%s have their own answers', async (_, more, provider) => {
    expect(await asked(more, provider)).toEqual([2, 2])
  })

  it('what does not change the answer share it', async () => {
    const more = {
      abortSignal: new AbortController().signal,
      headers: { 'user-agent': 'x', authorization: 'y' },
      includeRawChunks: true,
      temperature: undefined,
    }
    expect(await asked(more)).toEqual([1, 1])
  })

  it.each([
    ['provider options', { providerOptions: { openai: { dimensions: 5 } } }, 'p', 2],
    ['provider', {}, 'other', 2],
    ['nothing that counts', { abortSignal: new AbortController().signal }, 'p', 1],
  ])('%s, for embeddings', async (_, more, provider, times) => {
    const { wrapEmbed } = embeddingCacheMiddleware({ enabled: true })
    const doEmbed = vi.fn(async () => ({ embeddings: [[1]], warnings: [] }))
    const first = { params: { values: ['a'] }, model: { modelId: 'm', provider: 'p' } }
    const second = { params: { values: ['a'], ...more }, model: { modelId: 'm', provider } }
    for (const each of [first, second]) await wrapEmbed!({ doEmbed, ...each } as never)
    expect(doEmbed).toHaveBeenCalledTimes(times)
  })

  it('a setting that GenerationCache does not know', async () => {
    const cache = new GenerationCache()
    const params = { prompt: 'a', model: 'm' }
    await cache.set(params, 'plain')
    const other = { ...params, maxTokens: 5 }
    expect(await cache.get(other)).toBeUndefined()
    expect(await cache.get({ ...params, temperature: undefined } as never)).toBe('plain')
  })
})

it('needs no crypto.randomUUID(), which a page without HTTPS lacks', () => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
  try {
    expect(stableText(() => 1)).not.toBe(stableText(() => 1))
  } finally {
    vi.unstubAllGlobals()
  }
})
