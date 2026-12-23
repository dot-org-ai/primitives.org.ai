/** Replacing things on real SQLite Durable Objects, by method and by route. */
import { env, runInDurableObject } from 'cloudflare:test'
import { describe, expect, it, vi } from 'vitest'
import { NSClient } from '../src/ns-client.js'
import type { NS } from '../src/ns-exports.js'
import type { DigitalObjectsProvider } from '../src/types.js'
import { replacesSafely } from './replacing.suite.js'

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    NS: DurableObjectNamespace
  }
}

/** A new object, in which SQLite itself refuses any row that mentions 'poison' */
async function open() {
  const stub = env.NS.get(env.NS.newUniqueId())
  await runInDurableObject(stub, async (ns, { storage }) => {
    await (ns as unknown as NS).listNouns()
    for (const event of ['INSERT', 'UPDATE'])
      storage.sql.exec(
        `CREATE TRIGGER refuse_${event} BEFORE ${event} ON things WHEN NEW.data LIKE '%poison%'
         BEGIN SELECT RAISE(ABORT, 'poisoned'); END`
      )
  })
  return stub
}

describe('NS methods', () => {
  replacesSafely(async () => {
    const stub = await open()
    return (work) => runInDurableObject(stub, (ns) => work(ns as unknown as NS))
  })

  it('never sets updatedAt before createdAt', async () => {
    await runInDurableObject(await open(), async (instance) => {
      const ns = instance as unknown as NS
      const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000)
      try {
        // The second creation time is just after the first, so ahead of the clock
        await ns.create('Post', {}, 'one')
        await ns.delete('one')
        const { createdAt } = await ns.create('Post', {}, 'one')
        expect(+createdAt).toBe(1_001)

        const [many] = await ns.updateMany([{ id: 'one', data: { n: 1 } }])
        for (const updated of [await ns.update('one', { n: 2 }), many!, await ns.get('one')])
          expect(+updated!.updatedAt).toBe(1_001)

        clock.mockReturnValue(2_000)
        expect(+(await ns.update('one', { n: 3 })).updatedAt).toBe(2_000)
      } finally {
        clock.mockRestore()
      }
    })
  })
})

describe('NS routes', () => {
  const client = (stub: DurableObjectStub, sent: string[] = []): DigitalObjectsProvider =>
    new NSClient({
      baseUrl: 'https://ns.test',
      fetch: ((url: string, init?: RequestInit) => {
        sent.push(init?.method ?? 'GET')
        return stub.fetch(url, init)
      }) as never,
    })

  replacesSafely(async () => {
    const things = client(await open())
    return (work) => work(things)
  })

  it('tells an NS without the route apart, which has changed nothing', async () => {
    const stub = await open()
    const old = new NSClient({
      baseUrl: 'https://ns.test',
      // The answer of NS itself to a route that it does not have
      fetch: ((url: string, init?: RequestInit) =>
        stub.fetch(
          init?.method === 'PUT' ? url.replace('/things/', '/none/') : url,
          init
        )) as never,
    })
    await old.create('Code', { name: 'f' }, 'f')
    await old.perform('call', undefined, 'f')
    const before = [await old.get('f'), await old.listActions()]
    await expect(old.put('Human', { name: 'f' }, 'f')).rejects.toMatchObject({
      name: 'UnsupportedError',
      code: 'UNSUPPORTED',
    })
    expect([await old.get('f'), await old.listActions()]).toEqual(before)
    expect(await old.list('Human')).toEqual([])
  })

  it('refuses an empty id', async () => {
    const things = client(await open())
    await expect(things.put!('Post', {}, '')).rejects.toMatchObject({ statusCode: 400 })
    expect(await things.list('Post')).toEqual([])
  })

  it('replaces in one request', async () => {
    const sent: string[] = []
    const things = client(await open(), sent)
    await things.create('Post', { title: 'old' }, 'a/b')
    sent.length = 0
    await things.put!('Post', { title: 'new' }, 'a/b')
    expect(sent).toEqual(['PUT'])
    expect((await things.get('a/b'))?.data).toEqual({ title: 'new' })
  })
})
