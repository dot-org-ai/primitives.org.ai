import { describe, expect, it } from 'vitest'
import { createMemoryProvider } from '../src/memory-provider.js'
import {
  createSnapshot,
  importFromR2,
  importJSONL,
  restoreSnapshot,
  type SnapshotBucket,
} from '../src/r2-persistence.js'

const thing = (id: string) =>
  JSON.stringify({ type: 'thing', data: { id, noun: 'Post', data: { id } } })
const later = '{"type":"later","data":{"secret":1}}'
const text = [thing('a'), later, '', '{"type":"other"}', thing('b'), later].join('\n')

async function* stream(jsonl: string) {
  yield* jsonl.split('\n')
}

function bucket(stored: Record<string, string> = {}) {
  const r2 = {
    put: async (key: string, value: string) => void (stored[key] = value),
    get: async (key: string) =>
      key in stored
        ? { json: async () => JSON.parse(stored[key]!), text: async () => stored[key] }
        : null,
    list: async () => ({ objects: [], truncated: false }),
  }
  return { stored, r2: r2 as unknown as SnapshotBucket }
}

const ids = async (provider: ReturnType<typeof createMemoryProvider>) =>
  (await provider.list('Post')).map(({ id }) => id).sort()

describe('lines of an unknown type', () => {
  const sources: [string, (jsonl: string) => Parameters<typeof importJSONL>[1]][] = [
    ['a text', (jsonl) => jsonl],
    ['a stream', stream],
  ]

  it.each(sources)('are skipped and reported from %s', async (_, from) => {
    const provider = createMemoryProvider()
    expect(await importJSONL(provider, from(text))).toEqual({
      nouns: 0,
      verbs: 0,
      things: 2,
      actions: 0,
      skipped: { later: 2, other: 1 },
    })
    expect(await ids(provider)).toEqual(['a', 'b'])
  })

  it.each(sources)('are refused from %s if strict, before anything is written', async (_, from) => {
    const provider = createMemoryProvider()
    const strict = { strict: true }
    await expect(importJSONL(provider, from(text), strict)).rejects.toMatchObject({
      name: 'ValidationError',
      message: expect.stringMatching(/^Line 2 has the type "later", which this version/),
    })
    for (const [bad, message] of [
      ['oops', 'Line 2 is not valid JSON'],
      ['null', 'Line 2 is not a record'],
    ])
      await expect(importJSONL(provider, from(`${thing('a')}\n${bad}`), strict)).rejects.toThrow(
        message
      )
    expect(await ids(provider)).toEqual([])

    const good = `${thing('a')}\n\n${thing('b')}`
    const stats = await importJSONL(provider, from(good), strict)
    expect(stats).toEqual({ nouns: 0, verbs: 0, things: 2, actions: 0 })
    expect(stats).not.toHaveProperty('skipped')
    expect(await ids(provider)).toEqual(['a', 'b'])
  })

  it('can have any name, or none', async () => {
    const lines = ['{"type":"__proto__"}', '{"type":"constructor"}', '{"version":2}', '{"type":5}']
    const { skipped } = await importJSONL(createMemoryProvider(), lines.join('\n'))
    // A number as a key comes first
    expect(Object.entries(skipped!)).toEqual([
      ['5', 1],
      ['__proto__', 1],
      ['constructor', 1],
      ['undefined', 1],
    ])
  })

  it('are treated the same in a file on R2', async () => {
    const { r2 } = bucket({ backup: text })
    const provider = createMemoryProvider()
    await expect(importFromR2(provider, r2, 'backup', { strict: true })).rejects.toThrow('Line 2')
    expect(await ids(provider)).toEqual([])
    expect(await importFromR2(provider, r2, 'backup')).toMatchObject({
      skipped: { later: 2, other: 1 },
    })
  })
})

describe('records of an unknown type in a snapshot', () => {
  async function setup(more: object) {
    const source = createMemoryProvider()
    await source.create('Post', {}, 'a')
    await source.perform('write', 'a')
    const { r2, stored } = bucket()
    const { key } = await createSnapshot(source, r2, 'shop')
    stored[key] = JSON.stringify({ ...JSON.parse(stored[key]!), ...more })
    return { r2, key }
  }

  it('are skipped and reported, or refused before anything is written', async () => {
    const { r2, key } = await setup({ later: [{}, {}], empty: [], comment: 'not a list' })
    const provider = createMemoryProvider()
    await expect(
      restoreSnapshot(provider, r2, 'shop', undefined, { strict: true })
    ).rejects.toMatchObject({
      name: 'ValidationError',
      message: expect.stringContaining(`${key} has records of the type "later"`),
    })
    expect(await ids(provider)).toEqual([])
    expect(await restoreSnapshot(provider, r2, 'shop')).toEqual({
      nouns: 0,
      verbs: 0,
      things: 1,
      actions: 1,
      skipped: { later: 2 },
    })
    expect(await ids(provider)).toEqual(['a'])
  })

  it('are not reported if there are none', async () => {
    const { r2 } = await setup({})
    const strict = { strict: true }
    const stats = await restoreSnapshot(createMemoryProvider(), r2, 'shop', undefined, strict)
    expect(stats).toEqual({ nouns: 0, verbs: 0, things: 1, actions: 1 })
    expect(stats).not.toHaveProperty('skipped')
  })
})
