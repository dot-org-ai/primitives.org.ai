import { env, runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { MemoryProvider } from '../src/memory-provider.js'
import { NSClient } from '../src/ns-client.js'
import type { NS } from '../src/ns-exports.js'
import { appendWAL, replayWAL } from '../src/r2-persistence.js'
import { removesFields } from './removing.suite.js'

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    NS: DurableObjectNamespace
    BACKUPS: R2Bucket
  }
}

/** With `old`, the NS sees no names of removed fields, like one of an earlier version */
function open(old = false) {
  const ns = { old }
  const stub = env.NS.get(env.NS.newUniqueId())
  const requests: string[] = []
  const fetch = ((url: string, init: RequestInit = {}) => {
    requests.push(`${init.method ?? 'GET'} ${new URL(url).pathname}`)
    const drop = (key: string, value: unknown) => (key === 'remove' ? undefined : value)
    const body =
      ns.old && typeof init.body === 'string'
        ? JSON.stringify(JSON.parse(init.body), drop)
        : init.body
    return stub.fetch(url, { ...init, ...(body && { body }) })
  }) as typeof globalThis.fetch
  return { client: new NSClient({ baseUrl: 'https://ns.test', fetch }), requests, ns }
}

describe('NS', () =>
  removesFields((work) =>
    runInDurableObject(env.NS.get(env.NS.newUniqueId()), (ns) => work(ns as unknown as NS))
  ))

describe('NSClient', () => {
  removesFields((work) => work(open().client))

  it('needs one request', async () => {
    const { client, requests } = open()
    await client.create('Person', { a: 1, b: 2 }, 'ann')
    requests.length = 0
    await client.update('ann', { a: undefined })
    expect(requests).toEqual(['PATCH /things/ann'])
  })

  it('says so when an earlier NS keeps the field', async () => {
    const { client, requests } = open(true)
    await client.create('Person', { ssn: 'secret', a: 1 }, 'ann')
    const message = /ann.*still has.*ssn.*Update the NS Worker/s
    requests.length = 0
    await expect(client.update('ann', { ssn: undefined, a: 2 })).rejects.toThrow(message)
    const updates = [{ id: 'ann', data: { ssn: undefined } }]
    await expect(client.updateMany(updates)).rejects.toThrow(message)
    expect(requests).toHaveLength(2)
    // Nothing to remove, so nothing is wrong
    const updated = await client.update<object>('ann', { never: undefined, a: 3 })
    expect(updated.data).toEqual({ ssn: 'secret', a: 3 })
  })

  it('refuses names that are no text', async () => {
    const stub = env.NS.get(env.NS.newUniqueId())
    const body = JSON.stringify({ data: {}, remove: [1] })
    const response = await stub.fetch('https://ns.test/things/ann', { method: 'PATCH', body })
    expect(response.status).toBe(400)
  })
})

describe('the WAL', () => {
  it('keeps the names of removed fields', async () => {
    const ns = crypto.randomUUID()
    const timestamp = 1
    const data = { ssn: undefined, a: 2 }
    const create = { type: 'create', noun: 'Person', id: 'ann', data: { ssn: 'secret' } } as const
    await appendWAL(env.BACKUPS, ns, { ...create, timestamp })
    await appendWAL(env.BACKUPS, ns, { type: 'update', id: 'ann', data, timestamp })
    const target = new MemoryProvider()
    await replayWAL(target, env.BACKUPS, ns)
    expect((await target.get('ann'))!.data).toEqual({ a: 2 })
  })

  it('stops at an earlier NS, and finishes when repeated after its update', async () => {
    const log = crypto.randomUUID()
    const append = (entry: Record<string, unknown>) =>
      appendWAL(env.BACKUPS, log, { ...entry, timestamp: 1 } as never)
    await append({ type: 'create', noun: 'Person', id: 'ann', data: { ssn: 'secret' } })
    await append({ type: 'update', id: 'ann', data: { ssn: undefined, a: 2 } })
    await append({ type: 'create', noun: 'Person', id: 'bo', data: {} })
    const { client, ns } = open(true)
    await expect(replayWAL(client, env.BACKUPS, log)).rejects.toMatchObject({ statusCode: 501 })
    expect(await client.get('bo')).toBeNull()
    ns.old = false
    await replayWAL(client, env.BACKUPS, log)
    expect((await client.get('ann'))!.data).toEqual({ a: 2 })
    expect(await client.get('bo')).not.toBeNull()
  })
})
