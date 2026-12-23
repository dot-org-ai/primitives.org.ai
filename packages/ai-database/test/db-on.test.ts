import { afterEach, describe, expect, it, vi } from 'vitest'
import { DB, setProvider } from '../src/index.js'
import { setLogger } from '../src/logger.js'
import { createMemoryProvider } from '../src/memory-provider.js'
import type { DBProvider } from '../src/schema/provider.js'
import { DatabaseServiceCore } from '../src/worker.js'
import { createWorkerProvider } from '../src/worker/db-provider.js'
import { hearsRecords, refusesHandlers } from './db-on.js'

const schema = { Post: { title: 'string' } } as const

/** A store that has only the methods of DBProvider, like Postgres, ClickHouse and DO SQLite */
function plainStore(): DBProvider {
  const store = createMemoryProvider()
  const names = ['get', 'list', 'search', 'create', 'update', 'delete', 'related', 'relate']
  return Object.fromEntries(
    [...names, 'unrelate'].map((name) => [
      name,
      (store as unknown as Record<string, () => void>)[name]!.bind(store),
    ])
  ) as never
}

describe('db.on()', () => {
  afterEach(() => {
    setProvider(null)
    setLogger(null)
  })

  it('hears the records of the memory store', () => hearsRecords(createMemoryProvider()))

  it('hears the records of a service', () =>
    hearsRecords(createWorkerProvider(new DatabaseServiceCore({ namespace: 'on' }) as never)))

  it('refuses a store without events', () => refusesHandlers(plainStore()))

  it('refuses the store of setProvider() too', () => {
    setProvider(plainStore())
    expect(() => DB(schema).db.on('Post.created', () => {})).toThrow('no events')
  })

  it('refuses a pattern that is no text', () => {
    const { db } = DB(schema, { provider: createMemoryProvider() })
    expect(() => db.on(5 as never, () => {})).toThrow('Invalid pattern')
  })

  it('logs an error when the store comes later and has no events, or fails', async () => {
    const error = vi.fn()
    setLogger({ debug() {}, info() {}, warn() {}, error } as never)
    DB(schema, { provider: async () => plainStore() }).db.on('Post.created', () => {})
    DB(schema, { provider: () => Promise.reject(new Error('offline')) }).events.on('*', () => {})
    await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(2))
    const text = error.mock.calls.map((call) => call.map(String).join(' ')).join('\n')
    expect(text).toContain('no events')
    expect(text).toContain('offline')
  })

  it('does not subscribe after it was stopped', async () => {
    const provider = createMemoryProvider()
    const { db } = DB(schema, { provider: async () => provider })
    const heard = vi.fn()
    db.on('Post.created', heard)()
    await db.Post.create('p', { title: 'a' })
    expect(heard).not.toHaveBeenCalled()
  })
})
