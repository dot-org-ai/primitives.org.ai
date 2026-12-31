/** What NS keeps of a verb, on real SQLite Durable Objects. */
import { env, runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { MemoryProvider } from '../src/memory-provider.js'
import { NSClient } from '../src/ns-client.js'
import { NS } from '../src/ns.js'
import {
  appendWAL,
  createSnapshot,
  exportJSONL,
  importJSONL,
  replayWAL,
  restoreSnapshot,
} from '../src/r2-persistence.js'
import type { DigitalObjectsProvider, Verb, VerbDefinition } from '../src/types.js'

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    NS: DurableObjectNamespace
    BACKUPS: R2Bucket
  }
}

const open = () => env.NS.get(env.NS.newUniqueId())
/** Runs `work` with a function that gives an instance as after a restart: it knows only storage */
const inStorage = (
  stub: DurableObjectStub,
  work: (start: () => NS, sql: SqlStorage) => Promise<void>
) => runInDurableObject(stub, (_, state) => work(() => new NS(state, env), state.storage.sql))
const client = (stub: DurableObjectStub) =>
  new NSClient({
    baseUrl: 'https://ns.test',
    fetch: ((url: string, init?: RequestInit) => stub.fetch(url, init)) as typeof fetch,
  })

const send: VerbDefinition = {
  name: 'send',
  reverseAt: 'dispatchedAt',
  reverseIn: 'dispatchedIn',
  inverse: 'recall',
  description: 'Send it',
  frame: { subject: 'Person', object: 'Letter', recipient: 'any', manner: ['fast', 'slow'] },
  source: 'apqc',
  canonical: true,
}
const plain = { source: 'domain', canonical: false }
const without = ({ createdAt: _, ...verb }: Verb) => JSON.parse(JSON.stringify(verb))

describe('a verb', () => {
  it('is the same after a restart, by name and in the list', async () => {
    const stub = open()
    await inStorage(stub, async (start) => {
      const first = start()
      const defined = [await first.defineVerb(send), await first.defineVerb({ name: 'read' })]
      expect(defined[0]).toMatchObject(send)
      expect(await start().getVerb('send')).toEqual(defined[0])
      expect(await start().getVerb('read')).toEqual(defined[1])
      expect(defined[1]).toMatchObject(plain)
      expect(await start().listVerbs()).toEqual(expect.arrayContaining(defined))
    })
    expect(without((await client(stub).getVerb('send'))!)).toMatchObject(send)
  })

  it('is kept whole by the routes, which refuse a wrong frame, source or flag', async () => {
    const stub = open()
    await client(stub).defineVerb(send)
    await inStorage(stub, async (start) => {
      expect(await start().getVerb('send')).toMatchObject(send)
    })
    for (const wrong of [
      { frame: { object: 'Letter' } },
      { frame: { subject: 'any', manner: 'fast' } },
      { source: 'elsewhere' },
      { canonical: 'yes' },
    ])
      await expect(
        client(stub).defineVerb({ name: 'bad', ...wrong } as never),
        JSON.stringify(wrong)
      ).rejects.toThrow('validation')
    expect(await client(stub).getVerb('bad')).toBeNull()
  })
})

describe('an object of an earlier version', () => {
  const insert = (sql: SqlStorage, name: string) =>
    sql.exec(
      `INSERT OR REPLACE INTO verbs
       (name, action, act, activity, event, reverse_by, reverse_at, reverse_in, inverse, description, created_at)
       VALUES (?, 'a', 'b', 'c', 'd', 'e', 'f', 'g', NULL, NULL, 5)`,
      name
    )

  it('gets the new columns, keeps its verbs, and still works if that version comes back', async () => {
    await inStorage(open(), async (start, sql) => {
      sql.exec(`CREATE TABLE verbs (
        name TEXT PRIMARY KEY, action TEXT NOT NULL, act TEXT NOT NULL, activity TEXT NOT NULL,
        event TEXT NOT NULL, reverse_by TEXT, reverse_at TEXT, reverse_in TEXT, inverse TEXT,
        description TEXT, created_at INTEGER NOT NULL)`)
      insert(sql, 'old')
      const old = (await start().getVerb('old'))!
      expect(without(old)).toEqual({
        name: 'old',
        action: 'a',
        act: 'b',
        activity: 'c',
        event: 'd',
        reverseBy: 'e',
        reverseAt: 'f',
        reverseIn: 'g',
      })
      expect(old.createdAt).toEqual(new Date(5))
      await start().defineVerb(send)
      expect(await start().getVerb('send')).toMatchObject(send)

      insert(sql, 'send')
      const replaced = (await start().getVerb('send'))!
      expect([replaced.action, replaced.frame, replaced.source]).toEqual([
        'a',
        undefined,
        undefined,
      ])
    })
  })
})

describe('a backup', () => {
  const targets: [string, () => DigitalObjectsProvider][] = [
    ['memory', () => new MemoryProvider()],
    ['NS over its routes', () => client(open())],
  ]
  it.each(targets)('gives the whole verb back to %s', async (_, target) => {
    const source = client(open())
    await source.defineNoun({ name: 'Letter' })
    await source.defineVerb(send)
    await source.defineVerb({ name: 'read' })
    const expected = (await source.listVerbs()).map(without)
    const ns = crypto.randomUUID()
    await createSnapshot(source, env.BACKUPS, ns)
    const data = (await source.getVerb('send'))!
    await appendWAL(env.BACKUPS, `${ns}/wal`, { type: 'defineVerb', data, timestamp: 1 })

    const imported = target()
    await importJSONL(imported, await exportJSONL(source))
    expect((await imported.listVerbs()).map(without)).toEqual(expected)
    const restored = target()
    await restoreSnapshot(restored, env.BACKUPS, ns)
    expect((await restored.listVerbs()).map(without)).toEqual(expected)
    const replayed = target()
    await replayWAL(replayed, env.BACKUPS, `${ns}/wal`)
    expect(without((await replayed.getVerb('send'))!)).toEqual(
      expected.find((v) => v.name === 'send')
    )
  })

  it.each(targets)(
    'of an earlier version, with null for what is absent, goes to %s',
    async (_, target) => {
      const verb = { name: 'read', inverse: null, description: null, createdAt: new Date() }
      const noun = { name: 'Letter', description: null, createdAt: new Date() }
      const provider = target()
      const lines = [
        { type: 'noun', data: noun },
        { type: 'verb', data: verb },
      ]
      await importJSONL(provider, lines.map((line) => JSON.stringify(line)).join('\n'))
      expect(await provider.getVerb('read')).toMatchObject({ event: 'read', ...plain })
      expect(await provider.getNoun('Letter')).toMatchObject({ singular: 'letter' })
    }
  )
})
