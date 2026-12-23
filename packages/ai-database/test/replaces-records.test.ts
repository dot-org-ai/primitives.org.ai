import { expect, it, vi } from 'vitest'
import { DB } from '../src/index.js'
import { createMemoryProvider } from '../src/memory-provider.js'
import { createRDBAdapter } from '../src/rdb-provider-adapter.js'
import type { DBProvider } from '../src/schema/provider.js'
import { DatabaseServiceCore } from '../src/worker.js'
import { createWorkerProvider } from '../src/worker/db-provider.js'
import { replacesRecords } from './replaces-records.js'
import { rdbBackends } from './utils/rdb-backends.js'

it('db.set() replaces a record of the memory store', () => replacesRecords(createMemoryProvider()))

it('db.set() replaces a record of a service', () =>
  replacesRecords(createWorkerProvider(new DatabaseServiceCore({ namespace: 'set' }) as never)))

it.each(rdbBackends)('db.set() replaces a record of RDB ($name)', ({ create }) =>
  replacesRecords(createRDBAdapter(create()))
)

it('db.set() empties a field in a store that loses undefined', async () => {
  const store = createMemoryProvider()
  const update = store.update.bind(store)
  store.update = (type, id, data) => update(type, id, JSON.parse(JSON.stringify(data)))
  const { db } = DB({ Post: { title: 'string', draft: 'boolean?' } }, { provider: store })
  await db.set('Post', 'p', { title: 'a', draft: true })
  await db.set('Post', 'p', { title: 'b' })
  expect(await store.get('Post', 'p')).toMatchObject({ title: 'b', draft: null })

  // Nothing is left to empty, so the next one writes once
  const writes = vi.spyOn(store, 'update')
  await db.set('Post', 'p', { title: 'c' })
  expect(writes).toHaveBeenCalledTimes(1)
  expect(await store.get('Post', 'p')).toMatchObject({ title: 'c', draft: null })
})

it('db.set() replaces a record that another caller creates in between', async () => {
  const store = createMemoryProvider()
  const { db } = DB({ Post: { title: 'string', draft: 'boolean?' } }, { provider: store })
  const create = store.create.bind(store)
  store.create = async (type, id, data) => {
    await create(type, id, { title: 'other', draft: true })
    return create(type, id, data)
  }
  await db.set('Post', 'p', { title: 'mine' })
  const stored = await store.get('Post', 'p')
  expect(stored).toMatchObject({ title: 'mine' })
  expect(stored?.['draft'] ?? null).toBeNull()
})

it('db.set() emits one event', async () => {
  const store: DBProvider = createMemoryProvider()
  const { db } = DB({ Post: { title: 'string', draft: 'boolean?' } }, { provider: store })
  const heard: string[] = []
  db.on('Post.*', ({ event }) => void heard.push(event))
  await db.set('Post', 'p', { title: 'a', draft: true })
  await db.set('Post', 'p', { title: 'b' })
  expect(heard).toEqual(['Post.created', 'Post.updated'])
})
