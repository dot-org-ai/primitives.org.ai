/**
 * Which existing record a fuzzy reference finds: `~>` in each of its forms, and `<~`.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { dynamicDB, type DynamicData } from './utils/dynamic-db.js'
import { createEntityOperations, createMemoryProvider, parseSchema } from '../src/index.js'
import { setProvider, type DBProvider } from '../src/schema/provider.js'

let provider: DBProvider

/** Every record has the score in its `score` field, whatever the query */
beforeEach(() => {
  const memory = createMemoryProvider()
  provider = Object.assign(memory, {
    semanticSearch: async (
      type: string,
      _query: string,
      { minScore = 0, limit = 10 }: { minScore?: number; limit?: number } = {}
    ) =>
      (await memory.list(type))
        .map((row) => ({ ...row, $id: String(row['$id']), $score: Number(row['score'] ?? 0) }))
        .filter((row) => row.$score >= minScore)
        .sort((a, b) => b.$score - a.$score)
        .slice(0, limit),
  }) as DBProvider
})

function open(post: DynamicData) {
  return dynamicDB(
    { Post: { title: 'string', ...post }, Tag: { name: 'string' }, Topic: { name: 'string' } },
    { provider, aiGeneration: { enabled: false } }
  ).db
}

describe('of two records with the same score, ~> takes the first', () => {
  it.each([
    ['required', '~>Tag|Topic', 'tag-1'],
    ['optional', '~>Tag|Topic?', 'tag-1'],
    ['list', ['~>Tag|Topic'], ['tag-1']],
  ])('%s', async (_, about, expected) => {
    for (const [type, id] of [
      ['Tag', 'tag-1'],
      ['Tag', 'tag-2'],
      ['Topic', 'topic-1'],
    ] as const) {
      await provider.create(type, id, { name: id, score: 0.9 })
    }
    await open({ about }).Post.create('p', { title: 'Hello', aboutHint: 'plants' })
    expect(await provider.get('Post', 'p')).toMatchObject({ about: expected })
  })
})

/** The same records without semantic search, which leaves the text search of the provider */
function withoutSemanticSearch(): void {
  const target = provider
  provider = new Proxy(target, {
    has: (_, key) => key !== 'semanticSearch' && key in target,
    get(_, key) {
      const value: unknown = key === 'semanticSearch' ? undefined : Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

describe('<~', () => {
  beforeEach(async () => {
    await provider.create('Tag', 'tag-1', { name: 'garden plants', score: 0.8 })
    await provider.create('Topic', 'topic-1', { name: 'plants', score: 0.9 })
    await provider.create('Topic', 'topic-2', { name: 'stones', score: 0.1 })
  })

  const create = async (about: unknown, aboutHint?: unknown) => {
    await open({ about }).Post.create('p', { title: 'garden plants', aboutHint })
    return provider.get('Post', 'p')
  }

  it('takes the first type of a union that has a match, not the best score', async () => {
    const post = await create('<~Tag|Topic', 'plants')
    expect(post).toMatchObject({ about: 'tag-1', about$matchedType: 'Tag', about$score: 0.8 })
    expect(post).not.toHaveProperty('about$fallbackUsed')
  })

  it('goes on to the next type if the first has no match', async () => {
    await provider.update('Tag', 'tag-1', { score: 0.2 })
    expect(await create('<~Tag|Topic', 'plants')).toMatchObject({
      about: 'topic-1',
      about$matchedType: 'Topic',
      about$fallbackUsed: true,
    })
  })

  it('searches a list for each of its hints and takes each record once', async () => {
    expect(await create(['<~Tag|Topic'], ['plants', 'herbs'])).toMatchObject({
      about: ['topic-1', 'tag-1'],
      about$matchedTypes: ['Topic', 'Tag'],
      about$scores: [0.9, 0.8],
    })
  })

  it('stays empty without a hint or a prompt', async () => {
    expect((await create('<~Tag'))!['about']).toBeUndefined()
  })

  describe('without semantic search', () => {
    beforeEach(withoutSemanticSearch)

    it('uses text search', async () => {
      const post = await create('<~Tag|Topic', 'stones')
      expect(post).toMatchObject({ about: 'topic-2', about$matchedType: 'Topic' })
      expect(post).not.toHaveProperty('about$score')
    })

    it('uses text search for each hint of a list', async () => {
      expect(await create(['<~Tag|Topic'], ['stones', 'plants'])).toMatchObject({
        about: ['topic-2', 'tag-1', 'topic-1'],
      })
    })

    it('creates nothing if no text matches', async () => {
      expect((await create('<~Tag', 'rivers'))!['about']).toBeUndefined()
      expect(await provider.list('Tag')).toHaveLength(1)
    })

    it('rejects if the search fails', async () => {
      const failing = new Proxy(provider, {
        get: (target, key) =>
          key === 'search'
            ? async () => Promise.reject(new Error('connection lost'))
            : Reflect.get(target, key),
      })
      provider = failing
      await expect(create('<~Tag', 'plants')).rejects.toThrow('connection lost')
    })
  })
})

describe('~> without semantic search', () => {
  beforeEach(async () => {
    await provider.create('Tag', 'tag-1', { name: 'an about page' })
    await provider.create('Topic', 'topic-1', { name: 'garden plants' })
    withoutSemanticSearch()
  })

  const create = async (about: unknown, aboutHint?: unknown) => {
    await open({ about }).Post.create('p', { title: 'Hello', aboutHint })
    return provider.get('Post', 'p')
  }

  it.each([
    ['required', '~>Tag|Topic', 'topic-1', { about$matchedType: 'Topic' }],
    ['optional', '~>Tag|Topic?', 'topic-1', { about$matchedType: 'Topic' }],
    ['list', ['~>Tag|Topic'], ['topic-1'], { about$matchedTypes: ['Topic'] }],
  ])('finds the record that contains the hint: %s', async (_, about, expected, matched) => {
    const post = await create(about, 'plants')
    expect(post).toMatchObject({ about: expected, ...matched })
    expect(post).not.toHaveProperty('about$score')
    expect(await provider.list('Tag')).toHaveLength(1)
    const [edge] = await provider.list('Edge')
    expect(edge).toMatchObject({ toId: 'topic-1', to: 'Topic' })
  })

  it.each([
    ['required', '~>Tag'],
    ['optional', '~>Tag?'],
    ['list', ['~>Tag']],
  ])('creates a record if none contains the hint: %s', async (_, about) => {
    await create(about, 'rivers')
    expect(await provider.list('Tag')).toHaveLength(2)
  })

  it('does not search for the name of the field', async () => {
    expect((await create('~>Tag?'))!['about']).not.toBe('tag-1')
  })
})

describe('a list in which several hints find the same record has it once', () => {
  const schema = { about: ['~>Tag|Topic'] as [string] }
  const input = { title: 'Hello', aboutHint: ['plants', 'rivers', 'herbs', 'plants'] }
  beforeEach(async () => {
    const search = provider as unknown as { semanticSearch: (...args: unknown[]) => unknown }
    const found: Record<string, string> = { plants: 'Tag', herbs: 'Topic' }
    search.semanticSearch = async (type, query) =>
      found[query as string] === type ? [{ $id: 'same', $score: 0.9 }] : []
    // The two have the same id, and are different records
    await provider.create('Tag', 'same', { name: 'plants' })
    await provider.create('Topic', 'same', { name: 'herbs' })
  })

  it('through create()', async () => {
    await open(schema).Post.create('p', input)
    const post = await provider.get('Post', 'p')
    expect(post).toMatchObject({
      about: ['same', expect.not.stringMatching(/^same$/), 'same'],
      about$matchedTypes: ['Tag', 'Tag', 'Topic'],
    })
  })

  it('through draft() and resolve()', async () => {
    const { Post } = open(schema)
    const seen: string[] = []
    const post = await Post.resolve(await Post.draft(input), {
      onResolved: (_, id) => void seen.push(id),
    })
    expect(post['about']).toEqual(['same', expect.not.stringMatching(/^same$/), 'same'])
    expect(seen).toEqual(post['about'])
  })

  it('through createEntityOperations()', async () => {
    setProvider(provider)
    const parsed = parseSchema({
      Post: { title: 'string', ...schema },
      Tag: { name: 'string' },
      Topic: { name: 'string' },
    })
    const posts = createEntityOperations<DynamicData>('Post', parsed.entities.get('Post')!, parsed)
    await posts.create('p', { title: 'Hello', aboutHint: ['plants', 'plants', 'herbs'] })
    expect(await provider.get('Post', 'p')).toMatchObject({ about: ['same', 'same'] })
  })
})

it('createEntityOperations() does not change the record that a ~> reference finds', async () => {
  await provider.create('Tag', 'tag-1', { name: 'plants', score: 0.9 })
  const before = await provider.get('Tag', 'tag-1')
  setProvider(provider)
  const schema = parseSchema({ Post: { title: 'string', about: '~>Tag' }, Tag: { name: 'string' } })
  await createEntityOperations<DynamicData>('Post', schema.entities.get('Post')!, schema).create(
    'p',
    { title: 'Hello', aboutHint: 'plants' }
  )
  expect(await provider.get('Post', 'p')).toMatchObject({ about: 'tag-1' })
  expect(await provider.get('Tag', 'tag-1')).toEqual(before)
})
