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

  it('can be no text, or very long', async () => {
    // A key like this makes JSON.stringify() use more stack for each level
    const deep = '{"1":'.repeat(100_000) + '1' + '}'.repeat(100_000)
    const long = 'x'.repeat(1_000)
    const types = ['{"toString":1}', '{"toString":1}', '[1]', 'null', deep]
    const lines = [...types, `"${long}1"`, `"${long}2"`].map((type) => `{"type":${type}}`)
    const { skipped } = await importJSONL(createMemoryProvider(), lines.join('\n'))
    expect(skipped).toEqual({
      '{"toString":1}': 2,
      '[1]': 1,
      null: 1,
      'a deeply nested value': 1,
      // Equal after the cut
      [`${'x'.repeat(200)}…`]: 2,
    })
    for (const line of lines) {
      const refused = importJSONL(createMemoryProvider(), line, { strict: true })
      const error: Error = await refused.then(() => Error('accepted')).catch((error) => error)
      expect(error.message).toMatch(/^Line 1 has the type ".*", which this version/)
      expect(error.message.length).toBeLessThan(350)
    }
  })

  it('stop a strict import of a stream where they are', async () => {
    let read = 0
    let closed = false
    async function* many() {
      try {
        while (read < 100) yield ++read === 3 ? later : thing(`n${read}`)
      } finally {
        closed = true
      }
    }
    const provider = createMemoryProvider()
    await expect(importJSONL(provider, many(), { strict: true })).rejects.toThrow('Line 3')
    expect([read, closed]).toEqual([3, true])
    expect(await ids(provider)).toEqual([])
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

/** Records that no provider can store, and what the error says */
const incomplete: [type: string, data: unknown, message: string][] = [
  ['noun', {}, 'noun has no name'],
  ['noun', { name: { toString: 1 } }, 'noun has no name'],
  ['verb', { name: '' }, 'verb has no name'],
  ['thing', { id: 'b', data: {} }, 'thing has no noun'],
  ['thing', { id: 'b', noun: 'Post' }, 'thing has no data'],
  ['thing', { id: '', noun: 'Post', data: {} }, 'thing has no id'],
  ['thing', { id: 5, noun: 'Post', data: {} }, 'thing has no id'],
  ['action', { subject: 'a' }, 'action has no verb'],
  ['action', { verb: 'write', subject: 5 }, 'subject of the action is not an ID'],
  ['action', { verb: 'write', object: {} }, 'object of the action is not an ID'],
]

describe('a record that lacks a field', () => {
  it.each(incomplete)('is refused by a strict import: %s %j', async (type, data, message) => {
    const jsonl = `${thing('a')}\n${JSON.stringify({ type, data })}`
    for (const from of [jsonl, stream(jsonl)]) {
      const provider = createMemoryProvider()
      await expect(importJSONL(provider, from, { strict: true })).rejects.toMatchObject({
        name: 'ValidationError',
        message: `Line 2: the ${message}`,
      })
      expect(await ids(provider)).toEqual([])
    }
  })

  it('may be a thing without an id, which gets a new one', async () => {
    const provider = createMemoryProvider()
    const line = '{"type":"thing","data":{"noun":"Post","data":{}}}'
    await importJSONL(provider, line, { strict: true })
    expect(await ids(provider)).toHaveLength(1)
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

  it('can be in an object, which counts as one', async () => {
    const { r2, key } = await setup({ later: { a: {}, b: {} }, empty: {}, nothing: null })
    const provider = createMemoryProvider()
    await expect(
      restoreSnapshot(provider, r2, 'shop', undefined, { strict: true })
    ).rejects.toThrow(`${key} has records of the type "later"`)
    expect(await ids(provider)).toEqual([])
    expect((await restoreSnapshot(provider, r2, 'shop')).skipped).toEqual({ later: 1 })
  })

  it('are possible in a newer version, which strict refuses', async () => {
    const { r2, key } = await setup({ version: 2 })
    const provider = createMemoryProvider()
    await expect(
      restoreSnapshot(provider, r2, 'shop', undefined, { strict: true })
    ).rejects.toThrow(`${key} has version 2, which this version of digital-objects does not know`)
    expect(await ids(provider)).toEqual([])
    expect(await restoreSnapshot(provider, r2, 'shop')).toEqual({
      nouns: 0,
      verbs: 0,
      things: 1,
      actions: 1,
      newerVersion: 2,
    })
    expect(await ids(provider)).toEqual(['a'])
    const known = await setup({})
    expect(await restoreSnapshot(provider, known.r2, 'shop')).not.toHaveProperty('newerVersion')
  })

  it.each(incomplete)(
    'or lacks a field, which strict refuses: %s %j',
    async (type, data, message) => {
      const { r2, key } = await setup({ [`${type}s`]: [data] })
      const provider = createMemoryProvider()
      await expect(
        restoreSnapshot(provider, r2, 'shop', undefined, { strict: true })
      ).rejects.toThrow(`Record 1 of "${type}s" in ${key}: the ${message}`)
      expect(await ids(provider)).toEqual([])
      expect(await provider.listActions()).toEqual([])
    }
  )

  it.each(['nouns', 'verbs', 'things', 'actions'])(
    'are all refused if the snapshot has no %s, strict or not',
    async (list) => {
      const { r2, key } = await setup({ [list]: undefined })
      for (const strict of [true, false]) {
        const provider = createMemoryProvider()
        await expect(restoreSnapshot(provider, r2, 'shop', undefined, { strict })).rejects.toThrow(
          `${key} has no list of ${list}`
        )
        expect(await ids(provider)).toEqual([])
      }
    }
  )

  it('are not reported if there are none', async () => {
    const { r2 } = await setup({})
    const strict = { strict: true }
    const stats = await restoreSnapshot(createMemoryProvider(), r2, 'shop', undefined, strict)
    expect(stats).toEqual({ nouns: 0, verbs: 0, things: 1, actions: 1 })
    expect(stats).not.toHaveProperty('skipped')
  })
})
