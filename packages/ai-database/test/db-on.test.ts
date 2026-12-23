import { afterEach, describe, expect, it, vi } from 'vitest'
import { DB, setProvider } from '../src/index.js'
import { setLogger } from '../src/logger.js'
import { createMemoryProvider } from '../src/memory-provider.js'
import { recordWrites } from '../src/schema/recorded-writes.js'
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

  it('takes names with digits', async () => {
    const { db } = DB({ Post2: { title: 'string' } }, { provider: createMemoryProvider() })
    const heard: string[] = []
    for (const pattern of ['Post2.created', 'Post2.*', '*.created', 'Post2:step_1', '*.v2']) {
      db.on(pattern, ({ event }) => void heard.push(`${pattern} ${event}`))
    }
    await db.Post2.create('p', { title: 'a' })
    expect(heard).toEqual(
      ['Post2.created', 'Post2.*', '*.created'].map((pattern) => `${pattern} Post2.created`)
    )
    // A digit is no start of a name
    for (const pattern of ['2Post.created', 'Post.2', '*.2']) {
      expect(() => db.on(pattern, () => {})).toThrow('Invalid pattern')
    }
  })

  it('warns when the store of setProvider() comes after a handler', async () => {
    const warn = vi.fn()
    setLogger({ debug() {}, info() {}, warn, error() {} } as never)
    const { db } = DB(schema)
    db.on('draft', () => {})
    // The handler of a DB() with its own store is right
    DB(schema, { provider: async () => createMemoryProvider() }).db.on('Post.created', () => {})
    setProvider(createMemoryProvider())
    setProvider(null)
    expect(warn).not.toHaveBeenCalled()

    db.on('Post.created', () => {})
    setProvider(createMemoryProvider())
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]!.join(' ')).toContain('Call setProvider() before')
    db.on('Post.created', () => {})
    setProvider(null)
    setProvider(createMemoryProvider())
    expect(warn).toHaveBeenCalledTimes(1)
  })

  // As content/database/events.mdx says
  it('takes the record of create() back if a handler throws, unless it has an id of yours', async () => {
    const provider = createMemoryProvider()
    const { db } = DB(schema, { provider })
    db.on('Post.created', () => {
      throw new Error('no mail')
    })
    await expect(db.Post.create({ title: 'a' })).rejects.toThrow('no mail')
    expect(await provider.list('Post')).toEqual([])
    const kept = 'no mail. Could not undo: Post/p'
    await expect(db.Post.create('p', { title: 'a' })).rejects.toThrow(kept)
    expect(await provider.get('Post', 'p')).toMatchObject({ title: 'a' })
    await expect(db.set('Post', 'q', { title: 'a' })).rejects.toThrow('no mail')
    expect(await provider.get('Post', 'q')).toMatchObject({ title: 'a' })
  })

  it('names no record that is gone if the handler also throws for the deletion', async () => {
    for (const pattern of ['Post.*', '*']) {
      const provider = createMemoryProvider()
      const { db } = DB(schema, { provider })
      db.on(pattern, () => {
        throw new Error('no mail')
      })
      await expect(db.Post.create({ title: 'a' })).rejects.toThrow(/: no mail$/)
      expect(await provider.list('Post')).toEqual([])
    }
    // A record that was created without an error, and is taken back for that of a later one
    const provider = createMemoryProvider()
    provider.on('Post.deleted', () => {
      throw new Error('no mail')
    })
    const { provider: recorded, undo } = recordWrites(provider)
    await recorded.create('Post', 'p', { title: 'a' })
    expect((await undo(new Error('disk full'))).message).toBe('disk full')
    expect(await provider.get('Post', 'p')).toBeNull()
  })

  it('deletes the relations of a record also if a handler of its deletion throws', async () => {
    const provider = createMemoryProvider()
    await provider.create('Post', 'p', {})
    await provider.create('Tag', 't', {})
    await provider.relate('Post', 'p', 'tags', 'Tag', 't')
    const stop = provider.on('Post.deleted', () => {
      throw new Error('no mail')
    })
    await expect(provider.delete('Post', 'p')).rejects.toThrow('no mail')
    stop()
    await provider.create('Post', 'p', {})
    expect(await provider.related('Post', 'p', 'tags')).toEqual([])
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
