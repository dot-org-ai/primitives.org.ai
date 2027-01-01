/**
 * Every write rejects the keys `__proto__`, `constructor` and `prototype`, however deep they are.
 *
 * test/worker/prototype-keys.test.ts does the same for DatabaseDO.
 */
import { describe, expect, it, vi } from 'vitest'
import { CascadeWriteStrategy, buildPgCommitBatchSql } from '../src/cascade-write-strategy.js'
import { createClickHouseProvider } from '../src/ch-adapter.js'
import { createDigitalObjectsProvider } from '../src/digital-objects-provider.js'
import { createDOSqliteAdapter } from '../src/do-sqlite-adapter.js'
import { ClickHouseDurableProvider } from '../src/durable-clickhouse.js'
import { createDurableProvider } from '../src/durable.js'
import { createMemoryProvider } from '../src/memory-provider.js'
import { createPostgresProvider } from '../src/pg-adapter.js'
import { createRDBAdapter } from '../src/rdb-provider-adapter.js'
import { createEventBridge } from '../src/eventbridge.js'
import { mapSeedDataToRecords, parseDelimitedData } from '../src/schema/seed.js'
import { DB, setProvider } from '../src/schema.js'
import { recordWrites } from '../src/schema/recorded-writes.js'
import type { DBProvider } from '../src/schema/provider.js'
import { validateEntityData } from '../src/validation.js'

type Data = Record<string, unknown>
const denied = /key "(__proto__|constructor|prototype)" (is not allowed|cannot hold)/

/** JSON.parse creates `__proto__` as a key of its own, as a request body does */
const hostile = [
  '{"__proto__":"text"}',
  '{"a":[{"__proto__":null}]}',
  ...['__proto__', 'constructor', 'prototype'].flatMap((key) => [
    `{"${key}":{"admin":true}}`,
    `{"${key}":[]}`,
    `{"a":{"b":{"${key}":{}}}}`,
    `{"a":[1,[{"${key}":{"a":1}}]]}`,
  ]),
].map((json) => JSON.parse(json) as Data)

/** Legitimate, and stays so */
const harmless: Data[] = [
  { role: 'constructor', keys: ['__proto__', 'prototype'], constructors: 1, proto: {} },
  { constructor: 'Ferrari', prototype: 3, races: [{ constructor: null, prototype: false }] },
  { when: new Date(0), nested: { list: [{ name: 'prototype' }] } },
]

async function rejectsHostile(
  write: (data: Data) => unknown,
  calls?: { mock: { calls: unknown[] } }
) {
  const before = calls?.mock.calls.length
  for (const data of hostile) {
    await expect((async () => write(data))(), JSON.stringify(data)).rejects.toThrow(denied)
  }
  expect(calls?.mock.calls.length).toBe(before)
  for (const data of harmless) await write(data)
}

describe('validateEntityData', () => {
  it('checks what toJSON() returns, which is what a database stores', () => {
    const bad = JSON.parse('{"a":{"__proto__":{"admin":true}}}') as Data
    for (const data of [
      { toJSON: () => bad },
      { nested: [{ toJSON: () => bad }] },
      { nested: { toJSON: () => ({ again: { toJSON: () => bad } }) } },
    ]) {
      expect(() => validateEntityData(data)).toThrow(denied)
    }
    const self: Data = { title: 'fine', toJSON: () => self }
    const copy: Data = { title: 'fine', toJSON: () => ({ ...copy }) }
    for (const data of [self, copy, { when: new Date(NaN) }, { toJSON: () => undefined }]) {
      expect(() => validateEntityData(data)).not.toThrow()
    }
  })

  it('rejects prototype keys at any level, and in a Map or Set', () => {
    for (const data of [
      ...hostile,
      { map: new Map([['a', hostile[0]]]) },
      { set: new Set([hostile[0]]) },
    ]) {
      expect(() => validateEntityData(data)).toThrow(denied)
    }
  })

  it('accepts the words as values, and inherited members', () => {
    class Team {
      name = 'constructor'
    }
    for (const data of [...harmless, new Team(), { team: new Team() }, Object.create(null)]) {
      expect(() => validateEntityData(data)).not.toThrow()
    }
  })

  it('accepts a key set to undefined, so that update() can remove one stored earlier', () => {
    expect(() => validateEntityData({ constructor: undefined })).not.toThrow()
  })

  it('answers quickly for deep, cyclic and repeated input', () => {
    let deep: Data = {}
    for (let n = 0; n < 200_000; n++) deep = { deep }
    const cyclic: Data = {}
    Object.assign(cyclic, { left: cyclic, right: [cyclic, cyclic] })
    for (const data of [deep, cyclic]) {
      expect(() => validateEntityData(data)).toThrow('nested too deep')
    }
    // 2^90 paths to 90 objects
    let shared: Data = {}
    for (let n = 0; n < 90; n++) shared = { left: shared, right: shared }
    expect(() => validateEntityData(shared)).not.toThrow()
    expect(() => validateEntityData({ shared, hostile: hostile[2] })).toThrow(denied)
  })
})

describe('Prototype keys are rejected', () => {
  let id = 0
  const next = () => `e${++id}`

  async function rejectsHostileEntities(
    provider: DBProvider,
    calls?: { mock: { calls: unknown[] } }
  ) {
    await rejectsHostile((data) => provider.create('User', next(), data), calls)
    await provider.create('User', 'known', { name: 'Known' })
    // The providers over a server read before they update, so count no calls here
    await rejectsHostile((data) => provider.update('User', 'known', data))
  }

  it('by the memory provider', async () => {
    const provider = createMemoryProvider()
    await rejectsHostileEntities(provider)
    const relate = (data: Data) => provider.relate('User', 'known', 'knows', 'User', 'known', data)
    await rejectsHostile(relate)
    await rejectsHostile((data) => provider.emit('User.seen', data))
    for (const field of ['objectData', 'resultData', 'actorData', 'meta']) {
      await rejectsHostile((data) =>
        provider.emit({ event: 'User.seen', actor: 'a', [field]: data } as never)
      )
    }
    await rejectsHostile((data) => provider.createAction({ action: 'send', objectData: data }))
    await rejectsHostile((data) => provider.createAction({ type: 'send', data }))
    const action = await provider.createAction({ action: 'send' })
    await rejectsHostile((data) => provider.updateAction(action.id, { result: data }))
    await rejectsHostile((data) =>
      provider.updateAction(action.id, 'when' in data || 'role' in data ? {} : data)
    )
    await rejectsHostile((content) =>
      provider.setArtifact('User/known', 'text', { content, sourceHash: 'h' })
    )
    await rejectsHostile((metadata) =>
      provider.setArtifact('User/known', 'text', { content: '', sourceHash: 'h', metadata })
    )
  })

  it('by a transaction when it is called, not when it commits', async () => {
    const provider = createMemoryProvider()
    await provider.create('User', 'known', {})
    const transaction = await provider.beginTransaction()
    await rejectsHostile((data) => transaction.create('User', next(), data))
    await rejectsHostile((data) => transaction.update('User', 'known', data))
    await rejectsHostile((data) =>
      transaction.relate('User', 'known', 'knows', 'User', 'known', data)
    )
    await transaction.commit()
  })

  it('by cyclic events without ending in a loop', async () => {
    const cyclic: Data = {}
    cyclic['self'] = cyclic
    await expect(createMemoryProvider().emit('User.seen', cyclic)).resolves.toBeDefined()
  })

  for (const [name, open] of Object.entries({
    Postgres: () => {
      const send = vi.fn(async (sql: string) =>
        sql.startsWith('SELECT') ? [{ data: {} }] : [{ id: 'x' }]
      )
      return { send, provider: createPostgresProvider({ executor: send }) }
    },
    ClickHouse: () => {
      const send = vi.fn(async (sql: string) =>
        sql.startsWith('SELECT data') ? JSON.stringify({ data: [{ data: '{}' }] }) : ''
      )
      return { send, provider: createClickHouseProvider({ fetcher: send }) }
    },
  })) {
    it(`by the ${name} provider before it sends anything`, async () => {
      const { send, provider } = open()
      await rejectsHostile((data) => provider.create('User', undefined, data), send)
      await rejectsHostile((data) => provider.update('User', 'known', data))
      await rejectsHostile((data) => provider.relate('User', 'a', 'knows', 'User', 'b', data), send)
      await rejectsHostile((data) => provider.recordAction({ verb: 'send', data }), send)
      await rejectsHostile((roles) => provider.recordAction({ verb: 'send', roles } as never), send)
      await rejectsHostile((frame) => provider.defineVerb({ name: 'send', frame } as never), send)
      const good = { id: 'good', type: 'User', data: {} }
      await rejectsHostile(
        (data) => provider.commitBatch({ things: [good, { ...good, data }] }),
        send
      )
      for (const field of ['data', 'roles']) {
        const batch = (data: Data) => ({ things: [good], actions: [{ verb: 'v', [field]: data }] })
        await rejectsHostile((data) => provider.commitBatch(batch(data) as never), send)
      }
    })
  }

  it('by a cascade batch before its first chunk is written', async () => {
    const commitBatch = vi.fn(async () => ({ thingsInserted: 0, actionsInserted: 0 }))
    const adapter = { ...createMemoryProvider(), commitBatch } as unknown as DBProvider
    const strategy = new CascadeWriteStrategy({ adapter, sharding: 'unsharded', maxBatchSize: 1 })
    const things = (data: Data) => [
      { id: 'a', type: 'User', data: {} },
      { id: 'b', type: 'User', data },
    ]
    await rejectsHostile(
      (data) => strategy.writeBatch(strategy.pickShard({}), { things: things(data) }),
      commitBatch
    )
    await rejectsHostile((data) =>
      buildPgCommitBatchSql({
        schema: 's',
        namespace: 'n',
        now: '',
        things: things(data),
        actions: [],
      })
    )
  })

  it('by the Durable Object adapter before it sends anything', async () => {
    const row = { id: 'known', type: 'User', data: {}, created_at: '', updated_at: '' }
    const fetch = vi.fn(async () => Response.json(row))
    const namespace = { idFromName: () => ({}), get: () => ({ fetch }) }
    const provider = createDOSqliteAdapter({ namespace, defaultCascadeId: 'c' } as never)
    await rejectsHostile((data) => provider.create('User', 'known', data), fetch)
    await rejectsHostile((data) => provider.update('User', 'known', data), fetch)
    await rejectsHostile((data) => provider.relate('User', 'a', 'knows', 'User', 'b', data), fetch)
    await rejectsHostile((data) => provider.recordAction({ verb: 'send', data }), fetch)
  })

  it('by the RDB adapter before it calls RDB', async () => {
    const write = vi.fn(async () => ({ id: 'known', type: 'User' }))
    const provider = createRDBAdapter({ create: write, update: write, relate: write } as never)
    await rejectsHostile((data) => provider.create('User', 'known', data), write)
    await rejectsHostile((data) => provider.update('User', 'known', data), write)
    await rejectsHostile((data) => provider.relate('User', 'a', 'knows', 'User', 'b', data), write)
  })

  it('by the ClickHouse durable provider before it sends anything', async () => {
    const insert = vi.fn(async () => {})
    const executor = { insert, command: vi.fn(), query: vi.fn(async () => [{ status: 'pending' }]) }
    const provider = new ClickHouseDurableProvider({ executor, autoRecover: false } as never)
    const action = { id: 'a', method: 'ai.generate', priority: 'batch' as const }
    await rejectsHostile((data) => provider.createAction({ ...action, args: [data] }), insert)
    await rejectsHostile((meta) => provider.createAction({ ...action, meta }), insert)
    await rejectsHostile((result) => provider.updateAction('a', { result }), insert)
  })

  it('by the digital-objects provider', async () => {
    await rejectsHostileEntities(createDigitalObjectsProvider())
  })

  it('by the durable provider before it calls the owner', async () => {
    const owner = vi.fn(() => {
      throw new Error('reached the owner')
    })
    const provider = createDurableProvider({
      client: { owner, query: vi.fn() } as never,
      scope: { tenant: 't', env: 'e', ns: 'n', branch: 'b', variant: 'v' },
      route: () => 'owner',
    })
    for (const data of hostile) {
      await expect(provider.create('User', 'known', data as never)).rejects.toThrow(denied)
      await expect(provider.update('User', 'known', data as never)).rejects.toThrow(denied)
      await expect(provider.mutate({ type: 'User', id: 'known', data } as never)).rejects.toThrow(
        denied
      )
    }
    expect(owner).not.toHaveBeenCalled()
    await expect(provider.create('User', 'known', { role: 'constructor' })).rejects.toThrow(
      'reached the owner'
    )
  })

  it('by the event bridge before it sends any event of a batch', async () => {
    const queue = { send: vi.fn(async () => {}), sendBatch: vi.fn(async () => {}) }
    const bridge = createEventBridge()
    bridge.configure({ queue } as never)
    const event = (data: Data) => ({ event: 'User.seen', source: 's', data } as never)
    await rejectsHostile((data) => bridge.publish(event(data)), queue.send)
    await rejectsHostile((data) => bridge.publishBatch([event({}), event(data)]), queue.sendBatch)
  })

  it('by a seed import, which builds the records itself', async () => {
    const rows = parseDelimitedData('id,__proto__,constructor\n1,a,Ferrari')
    const seed = (field: string, column: string) =>
      mapSeedDataToRecords(rows, {
        url: '',
        idColumn: 'id',
        fieldMappings: new Map([[field, column]]),
      })
    expect(() => validateEntityData(seed('__proto__', 'constructor')[0])).toThrow(denied)
    expect(seed('constructor', 'constructor')).toEqual([{ $id: '1', constructor: 'Ferrari' }])
    // A column may have such a name, and one that is absent is not an inherited member
    expect(seed('team', 'constructor')).toEqual([{ $id: '1', team: 'Ferrari' }])
    expect(seed('team', '__proto__')).toEqual([{ $id: '1', team: 'a' }])
    expect(seed('team', 'toString')).toEqual([{ $id: '1' }])
  })

  it('by DB() when it creates, updates, upserts and sets', async () => {
    setProvider(createMemoryProvider())
    const { db } = DB({ User: { name: 'string' } })
    const user = await db.User.create('known', { name: 'Known' } as never)
    expect(user).toBeDefined()
    await rejectsHostile((data) => db.User.create(next(), { name: 'n', ...data } as never))
    await rejectsHostile((data) => db.User.update('known', data as never))
    await rejectsHostile((data) => db.User.upsert('known', data as never))
    await rejectsHostile((data) => db.set('User', 'known', data))
  })
})

describe('A value with such a key that was stored earlier', () => {
  for (const [name, open] of Object.entries({
    memory: createMemoryProvider,
    'digital-objects': createDigitalObjectsProvider,
  })) {
    /** Changes the stored object after it was checked, as if it were stored before the check */
    async function openWithOldValue() {
      const provider = open()
      const old: Data = { version: 1 }
      await provider.create('Part', 'p', { old, count: 1 })
      Object.assign(old, { constructor: { by: 'Ann' } })
      expect(await provider.get('Part', 'p')).toMatchObject({ old: { constructor: { by: 'Ann' } } })
      return provider
    }

    it(`does not stop an update of another field in the ${name} provider`, async () => {
      const provider = await openWithOldValue()
      expect(await provider.update('Part', 'p', { count: 2 })).toMatchObject({ count: 2 })
    })

    it(`comes back when a write to the ${name} provider is undone`, async () => {
      const provider = await openWithOldValue()
      const { provider: recorded, undo } = recordWrites(provider)
      await recorded.update('Part', 'p', { old: null, count: 2 })
      expect((await undo(new Error('disk full'))).message).toBe('disk full')
      const part = await provider.get('Part', 'p')
      expect(part).toMatchObject({ old: { version: 1, constructor: { by: 'Ann' } }, count: 1 })
      await expect(provider.update('Part', 'p', { old: part!['old'] })).rejects.toThrow(denied)
    })
  }

  it('comes back when one undo is inside another', async () => {
    const provider = createMemoryProvider()
    const old: Data = {}
    await provider.create('Part', 'p', { old })
    Object.assign(old, { constructor: {} })
    const { provider: outer, undo } = recordWrites(provider)
    const { provider: inner, undo: undoInner } = recordWrites(outer)
    await inner.update('Part', 'p', { old: 1 })
    expect((await undoInner(new Error('inner'))).message).toBe('inner')
    expect((await undo(new Error('outer'))).message).toBe('outer')
    expect((await provider.get('Part', 'p'))!['old']).toBe(old)
  })
})
