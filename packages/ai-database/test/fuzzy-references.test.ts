/**
 * Which existing record a fuzzy reference finds: `~>` in each of its forms, and `<~`.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { dynamicDB, type DynamicData } from './utils/dynamic-db.js'
import { createMemoryProvider } from '../src/memory-provider.js'
import type { DBProvider } from '../src/schema/provider.js'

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
