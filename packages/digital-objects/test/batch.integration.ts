/** NS batch operations on real SQLite Durable Objects, by method and by route. */
import { env, runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { NSClient } from '../src/ns-client.js'
import type { NS } from '../src/ns-exports.js'
import type { DigitalObjectsProvider, Thing } from '../src/types.js'

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    NS: DurableObjectNamespace
  }
}

type Run = (work: (ns: DigitalObjectsProvider) => Promise<void>) => Promise<void>

/** Call the methods inside the object. */
const byMethod = (stub: DurableObjectStub): Run => {
  return (work) => runInDurableObject(stub, (ns) => work(ns as unknown as NS))
}
/** Call the /batch routes from outside it. */
const byRoute = (stub: DurableObjectStub): Run => {
  const fetch = ((url: string, init?: RequestInit) => stub.fetch(url, init)) as never
  return (work) => work(new NSClient({ baseUrl: 'https://ns.test', fetch }))
}

/** Make SQLite itself refuse any row that mentions 'poison', part way through a batch. */
const poison = (stub: DurableObjectStub) =>
  runInDurableObject(stub, async (ns, { storage }) => {
    await (ns as unknown as NS).listNouns()
    for (const [name, event, row] of [
      ['a', 'INSERT ON things', 'NEW.data'],
      ['b', 'UPDATE ON things', 'NEW.data'],
      ['c', 'DELETE ON things', 'OLD.id'],
      ['d', 'INSERT ON actions', 'NEW.verb'],
    ])
      storage.sql.exec(
        `CREATE TRIGGER ${name} BEFORE ${event} WHEN ${row} LIKE '%poison%'
         BEGIN SELECT RAISE(ABORT, 'poisoned'); END`
      )
  })

const ids = (things: Thing<unknown>[]) => things.map(({ id }) => id).sort()

describe.each([
  ['methods', byMethod],
  ['routes', byRoute],
])('batch %s', (_, via) => {
  const open = () => env.NS.get(env.NS.newUniqueId())

  it('commit every row', async () => {
    await via(open())(async (ns) => {
      const made = await ns.createMany('Post', [{ n: 1 }, { n: 2 }, { n: 3 }])
      expect(ids(await ns.list('Post'))).toEqual(ids(made))
      const [one, two] = made.map(({ id }) => id) as [string, string]

      // A repeated ID builds on the update before it
      const updated = await ns.updateMany<Record<string, unknown>>([
        { id: one, data: { a: 1 } },
        { id: two, data: { b: 1 } },
        { id: one, data: { c: 1 } },
      ])
      expect(updated.map(({ data }) => data)).toEqual([
        { n: 1, a: 1 },
        { n: 2, b: 1 },
        { n: 1, a: 1, c: 1 },
      ])
      expect(await ns.get(one)).toMatchObject({ data: { n: 1, a: 1, c: 1 } })

      const actions = await ns.performMany([
        { verb: 'link', subject: one, object: two, data: { k: 1 } },
        { verb: 'publish' },
      ])
      expect(await ns.getAction(actions[0]!.id)).toMatchObject({ subject: one, data: { k: 1 } })
      expect(await ns.listActions()).toHaveLength(2)

      expect(await ns.deleteMany([one, 'missing', one])).toEqual([true, false, false])
      expect(await ns.list('Post')).toHaveLength(2)
    })
  })

  it('accept an empty batch', async () => {
    await via(open())(async (ns) => {
      expect(await ns.createMany('Post', [])).toEqual([])
      expect(await ns.updateMany([])).toEqual([])
      expect(await ns.deleteMany([])).toEqual([])
      expect(await ns.performMany([])).toEqual([])
    })
  })

  it('leave nothing behind when a later row fails', async () => {
    const stub = open()
    await poison(stub)
    await via(stub)(async (ns) => {
      await ns.create('Post', { title: 'Kept' }, 'one')
      await ns.create('Post', { title: 'Kept' }, 'poison')

      await expect(ns.createMany('Post', [{ n: 1 }, { n: 'poison' }, { n: 3 }])).rejects.toThrow()
      await expect(
        ns.updateMany([
          { id: 'one', data: { title: 'Lost' } },
          { id: 'one', data: { title: 'poison' } },
        ])
      ).rejects.toThrow()
      await expect(
        ns.updateMany([
          { id: 'one', data: { title: 'Lost' } },
          { id: 'missing', data: {} },
        ])
      ).rejects.toMatchObject({ statusCode: 404 })
      await expect(ns.deleteMany(['one', 'poison'])).rejects.toThrow()
      await expect(ns.performMany([{ verb: 'ok' }, { verb: 'poison' }])).rejects.toThrow()

      expect((await ns.list('Post')).map(({ id, data }) => [id, data]).sort()).toEqual([
        ['one', { title: 'Kept' }],
        ['poison', { title: 'Kept' }],
      ])
      expect(await ns.listActions()).toEqual([])
      // The object still accepts work afterwards
      expect(await ns.createMany('Post', [{ n: 1 }])).toHaveLength(1)
    })
  })
})
