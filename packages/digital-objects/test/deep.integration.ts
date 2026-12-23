/** Data that is nested more deeply than SQLite reads: it is stored, and every query copes with it */
import { env, runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { createMemoryProvider } from '../src/memory-provider.js'
import { NSClient } from '../src/ns-client.js'
import type { NS } from '../src/ns-exports.js'
import {
  appendWAL,
  createSnapshot,
  exportJSONL,
  importJSONL,
  replayWAL,
  restoreSnapshot,
  type WALEntry,
} from '../src/r2-persistence.js'
import type { DigitalObjectsProvider, ListOptions, Thing } from '../src/types.js'

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    NS: DurableObjectNamespace
    BACKUPS: R2Bucket
  }
}

const open = () => env.NS.get(env.NS.newUniqueId())
const client = (stub = open()) =>
  new NSClient({
    baseUrl: 'https://ns.test',
    fetch: ((url: string, init?: RequestInit) => stub.fetch(url, init)) as typeof fetch,
  })

function nested(levels: number): unknown {
  let value: unknown = 1
  for (let i = 0; i < levels; i++) value = [value]
  return value
}
const DEEP = nested(1100)

type Run = (work: (provider: DigitalObjectsProvider) => Promise<void>) => Promise<void>
const ways: [string, Run][] = [
  ['NS', (work) => runInDurableObject(open(), (ns) => work(ns as unknown as NS))],
  ['NSClient', (work) => work(client())],
]

const VALUES = [1, 2, 10, -1.5, true, false, null, 'a', 'B', 'é', '', undefined, [1], { x: 1 }]
const wide = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`w${i}`, i]))

/** Records with every value, of which some are too deep, some long without being deep */
async function fill(provider: DigitalObjectsProvider) {
  for (const [i, n] of [...VALUES, ...VALUES, ...VALUES].entries()) {
    const extra = [{}, { tree: DEEP }, { text: 'é'.repeat(2001) }, { tree: DEEP, ...wide }, wide]
    const data = { ...(n !== undefined && { n }), i: i % 5, ...extra[i % 5] }
    await provider.create(i % 4 ? 'Tree' : 'Other', data, `t${i}`)
  }
}

/** What an answer holds. Comparing the data itself would need as many levels of the stack. */
const shown = (things: Thing<unknown>[]) => things.map(({ id, data }) => id + JSON.stringify(data))

describe.each(ways)('data with more than 1,000 levels in %s', (way, run) => {
  it(
    'is found, sorted and exported as by the memory provider',
    () =>
      run(async (provider) => {
        const memory = createMemoryProvider()
        await fill(memory)
        await fill(provider)
        const same = async (name: string, ask: (p: DigitalObjectsProvider) => Promise<Thing[]>) =>
          expect(shown(await ask(provider)), name).toEqual(shown(await ask(memory)))

        const filters: Record<string, unknown>[] = [
          {},
          ...VALUES.filter((v) => typeof v !== 'object' || v === null).map((n) => ({ n })),
          { i: 1 },
          { i: 1, n: 1 },
          { tree: undefined },
          { ...wide, i: 3 },
          { ...wide, w39: 0 },
          { ['x'.repeat(300)]: undefined, i: 3 },
        ]
        const pages: ListOptions[] = [{}, { limit: 3 }, { limit: 4, offset: 2 }, { offset: 100 }]
        const orders: ListOptions[] = [
          {},
          { orderBy: 'n' },
          { orderBy: 'n', order: 'desc' },
          { orderBy: 'tree' },
          { orderBy: 'missing', order: 'desc' },
        ]
        // HTTP runs the same queries, so a part of them is enough there
        const step = way === 'NS' ? 1 : 7
        let count = 0
        for (const where of filters)
          for (const page of pages)
            for (const order of orders) {
              if (count++ % step) continue
              const options = { where, ...page, ...order }
              const name = JSON.stringify(options).slice(0, 200)
              await same(name, (p) => p.list('Tree', options))
              await same(`a ${name}`, (p) => p.search('A', options))
              await same(`é ${name}`, (p) => p.search('É', { ...options, noun: 'Tree' }))
            }
        for (const where of filters) {
          await same('find', (p) => p.find('Tree', where))
          for (const filter of [
            { noun: 'Tree', where },
            { where, query: '[1' },
          ])
            await same(
              'export',
              async (p) => (await p.exportPage!('things', undefined, filter)).items
            )
        }
        await same('get', async (p) => [(await p.get('t1'))!])
      }),
    60_000
  )

  it('is changed, replaced, linked and deleted', () =>
    run(async (provider) => {
      await provider.create('Tree', { n: 1 }, 'plain')
      const data = { n: 2, tree: DEEP }
      await provider.create('Tree', data, 'made')
      await provider.put('Tree', data, 'put')
      await provider.createMany('Tree', [{ n: 3 }, data])
      await provider.update('put', { n: 5 })
      await provider.updateMany([{ id: 'made', data: { n: 6 } }])
      const numbers = async () =>
        (await provider.list<{ n: number }>('Tree', { orderBy: 'n' })).map(({ data }) => data.n)
      expect(await numbers()).toEqual([1, 2, 3, 5, 6])
      expect(JSON.stringify((await provider.get('put'))!.data)).toBe(
        JSON.stringify({ n: 5, tree: DEEP })
      )

      await provider.perform('grew', 'plain', 'put', { tree: DEEP })
      expect((await provider.related('plain')).map(({ id }) => id)).toEqual(['put'])
      expect(JSON.stringify((await provider.listActions())[0]!.data)).toBe(
        JSON.stringify({ tree: DEEP })
      )

      await provider.update('put', { tree: null })
      expect(await provider.find('Tree', { tree: null })).toHaveLength(1)
      expect(await provider.delete('made')).toBe(true)
      expect(await numbers()).toEqual([1, 2, 3, 5])
    }))

  it('can have as many levels as fit into a record', () =>
    run(async (provider) => {
      const ids = (things: Thing[]) => things.map(({ id }) => id)
      const deepest = { n: 2, tree: nested(100_000) }
      await provider.create('Tree', deepest, 'deep')
      // JSON.stringify() needs stack for each level of whatever it writes together with such a key
      await provider.create('Tree', { n: 1, 1: 'one' }, 'plain')
      await provider.perform('grew', 'plain', 'deep', deepest)
      for (const orderBy of ['n', 'tree'])
        expect(ids(await provider.list('Tree', { orderBy })).sort()).toEqual(['deep', 'plain'])
      expect(ids(await provider.find('Tree', { n: 2 }))).toEqual(['deep'])
      expect(ids(await provider.search('one'))).toEqual(['plain'])

      const { key } = await createSnapshot(provider, env.BACKUPS, crypto.randomUUID())
      const copies = [client(), client(), client()] as const
      await restoreSnapshot(copies[0], env.BACKUPS, 'any', key)
      await importJSONL(copies[1], await exportJSONL(provider))
      const log = crypto.randomUUID()
      const data = {
        type: 'create',
        noun: 'Tree',
        id: 'deep',
        data: deepest,
        timestamp: 1,
      } as const
      await appendWAL(env.BACKUPS, log, data)
      await replayWAL(copies[2], env.BACKUPS, log)
      for (const copy of copies)
        expect(JSON.stringify((await copy.get('deep'))!.data)).toBe(JSON.stringify(deepest))
      expect(await copies[0].listActions()).toHaveLength(1)
    }))

  it('is refused if it needs more stack than there is, and nothing else fails', () =>
    run(async (provider) => {
      await provider.create('Tree', { n: 1 }, 'plain')
      // Such a key keeps JSON.stringify() from its way without a limit
      const data = { n: 2, tree: nested(200_000), 1: 'one' }
      for (const write of [
        () => provider.create('Tree', data, 'deep'),
        () => provider.put('Tree', data, 'plain'),
        () => provider.createMany('Tree', [{ n: 3 }, data]),
        () => provider.update('plain', data),
        () => provider.updateMany([{ id: 'plain', data }]),
        () => provider.perform('grew', 'plain', 'deep', data),
        () => provider.performMany([{ verb: 'grew', data }]),
      ])
        await expect(write()).rejects.toThrow()
      expect((await provider.list('Tree')).map(({ data }) => data)).toEqual([{ n: 1 }])
      expect(await provider.listActions()).toEqual([])

      // What is accepted close to the limit can be read
      let [stored, refused] = [1000, 200_000]
      while (refused - stored > 1) {
        const levels = Math.floor((stored + refused) / 2)
        await provider.put('Tree', { ...data, tree: nested(levels) }, 'deep').then(
          () => (stored = levels),
          () => (refused = levels)
        )
      }
      expect(stored).toBeGreaterThan(3000)
      for (const orderBy of ['n', 'tree'])
        expect(await provider.list('Tree', { orderBy })).toHaveLength(2)
      await createSnapshot(provider, env.BACKUPS, crypto.randomUUID())
    }))

  it('is restored from a snapshot, with everything after it', () =>
    run(async (provider) => {
      const source = createMemoryProvider()
      await source.defineNoun({ name: 'Tree' })
      await fill(source)
      await source.perform('grew', 't1', 't2', { tree: DEEP })
      await source.perform('cut', 't3', 't4')
      const { key } = await createSnapshot(source, env.BACKUPS, crypto.randomUUID())
      await restoreSnapshot(provider, env.BACKUPS, 'any', key)
      const all = async (p: DigitalObjectsProvider) => shown((await p.exportPage!('things')).items)
      expect(await all(provider)).toEqual(await all(source))
      expect((await provider.listActions()).map(({ verb }) => verb)).toEqual(['grew', 'cut'])

      const copy = client()
      await importJSONL(copy, await exportJSONL(provider))
      expect(await all(copy)).toEqual(await all(source))
    }))

  it.each<[string, WALEntry[], unknown]>([
    ['stays', [], { n: 1, tree: DEEP }],
    [
      'changes in another field',
      [{ type: 'update', id: 'deep', data: { n: 2 }, timestamp: 3 }],
      { n: 2, tree: DEEP },
    ],
    [
      'is repaired',
      [{ type: 'update', id: 'deep', data: { tree: 1 }, timestamp: 3 }],
      { n: 1, tree: 1 },
    ],
    [
      'is replaced',
      [{ type: 'create', noun: 'Tree', id: 'deep', data: { n: 3 }, timestamp: 3 }],
      { n: 3 },
    ],
    ['is deleted', [{ type: 'delete', id: 'deep', timestamp: 3 }], undefined],
  ])('is replayed from a WAL in which it %s later', (_, later, expected) =>
    run(async (provider) => {
      const log = crypto.randomUUID()
      const entries: WALEntry[] = [
        { type: 'create', noun: 'Tree', id: 'before', data: { n: 0 }, timestamp: 1 },
        { type: 'create', noun: 'Tree', id: 'deep', data: { n: 1, tree: DEEP }, timestamp: 2 },
        { type: 'perform', id: 'a', verb: 'grew', data: { tree: DEEP }, timestamp: 2 },
        ...later,
        { type: 'create', noun: 'Tree', id: 'after', data: { n: 9 }, timestamp: 4 },
        { type: 'perform', id: 'b', verb: 'cut', timestamp: 4 },
      ]
      for (const entry of entries) await appendWAL(env.BACKUPS, log, entry)
      expect(await replayWAL(provider, env.BACKUPS, log)).toBe(entries.length)
      const deep = await provider.get('deep')
      expect(JSON.stringify(deep?.data)).toBe(JSON.stringify(expected))
      expect(await provider.find('Tree', { n: 0 })).toHaveLength(1)
      expect(await provider.find('Tree', { n: 9 })).toHaveLength(1)
      expect((await provider.listActions()).map(({ verb }) => verb)).toEqual(['grew', 'cut'])
    })
  )
})

describe.each(ways)('a record that is too large for %s', (_, run) => {
  const large = 'x'.repeat(9_000_000)

  it('is named when a snapshot, a WAL or an import holds it', () =>
    run(async (provider) => {
      const source = createMemoryProvider()
      await source.create('Text', { text: 'fits' }, 'small')
      await source.create('Text', { text: large }, 'big')
      const { key } = await createSnapshot(source, env.BACKUPS, crypto.randomUUID())
      await expect(restoreSnapshot(provider, env.BACKUPS, 'any', key)).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringMatching(/^Thing "big" of snapshots\/.*too large/),
      })
      expect(await provider.get('small')).toMatchObject({ data: { text: 'fits' } })
      await expect(importJSONL(provider, await exportJSONL(source))).rejects.toThrow(
        /^Line \d+, thing "big": .*too large/
      )

      const actions = createMemoryProvider()
      const { id } = await actions.perform('wrote', 'a', 'b', { text: large })
      const other = await createSnapshot(actions, env.BACKUPS, crypto.randomUUID())
      await expect(restoreSnapshot(provider, env.BACKUPS, 'any', other.key)).rejects.toThrow(
        new RegExp(`^Action "${id}" of .*too large`)
      )

      for (const entry of [
        { type: 'create', noun: 'Text', id: 'big', data: { text: large } },
        { type: 'update', id: 'small', data: { text: large } },
        { type: 'perform', id: 'act', verb: 'wrote', data: { text: large } },
      ]) {
        const log = crypto.randomUUID()
        await appendWAL(env.BACKUPS, log, { ...entry, timestamp: 1 } as WALEntry)
        await expect(replayWAL(provider, env.BACKUPS, log)).rejects.toThrow(
          new RegExp(`^WAL entry wal/${log}/.* of "${entry.id}": .*too large`)
        )
      }
      expect(await provider.get('small')).toMatchObject({ data: { text: 'fits' } })
    }))
})
