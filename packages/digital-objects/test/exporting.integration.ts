/** Exports of real SQLite Durable Objects, by method and by route. */
import { env, runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { NSClient } from '../src/ns-client.js'
import type { NS } from '../src/ns-exports.js'
import type { DigitalObjectsProvider } from '../src/types.js'
import { exportJSONL } from '../src/r2-persistence.js'
import { exportsEverything } from './exporting.suite.js'

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    NS: DurableObjectNamespace
  }
}

const open = () => env.NS.get(env.NS.newUniqueId())
const client = (stub: DurableObjectStub) =>
  new NSClient({
    baseUrl: 'https://ns.test',
    fetch: ((url: string, init?: RequestInit) => stub.fetch(url, init)) as typeof fetch,
  })

describe('find() of NS', () => {
  it('refuses an answer that no RPC call can carry, instead of cutting it short', async () => {
    await runInDurableObject(open(), async (instance) => {
      const ns = instance as unknown as NS
      for (let n = 0; n < 14; n++) await ns.create('Post', { text: 'x'.repeat(1_000_000) })
      await expect(ns.find('Post', {})).rejects.toThrow('Too much')
    })
  })

  it('has no such limit for NSClient, which reads pages', async () => {
    const ns = client(open())
    for (let n = 0; n < 14; n++) await ns.create('Post', { text: 'x'.repeat(1_000_000) })
    expect(await ns.find('Post', {})).toHaveLength(14)
  })
})

describe('NS methods', () =>
  exportsEverything(() => {
    const stub = open()
    return (work) =>
      runInDurableObject(stub, (ns) => work(ns as unknown as NS as DigitalObjectsProvider))
  }))

describe('NS routes', () => {
  exportsEverything(() => (work) => work(client(open())))

  it('refuse another kind or position', async () => {
    const stub = open()
    for (const path of ['nouns', 'things?after=x', 'things?after=-1', 'actions?after=1.5'])
      expect((await stub.fetch(`https://ns.test/export/${path}`)).status, path).toBe(400)
  })

  it('export large things in pages that one answer can carry', async () => {
    const ns = client(open())
    for (let n = 0; n < 12; n++) await ns.create('Post', { text: 'x'.repeat(1_000_000) })
    const { items, next } = await ns.exportPage('things')
    expect(items.length).toBeLessThan(8)
    expect(next).toBeDefined()
    expect((await exportJSONL(ns)).split('\n')).toHaveLength(12)
  })

  it('say so when the NS is too old, instead of leaving records out', async () => {
    const old = new NSClient({
      baseUrl: 'https://ns.test',
      fetch: async (url) =>
        String(url).includes('/export/')
          ? Response.json({ message: 'Endpoint not found' }, { status: 404 })
          : Response.json([]),
    })
    const error = await exportJSONL(old).catch((e: unknown) => e)
    expect(error).toMatchObject({
      code: 'UNSUPPORTED',
      message: expect.stringContaining('Update the NS Worker'),
    })
  })
})
