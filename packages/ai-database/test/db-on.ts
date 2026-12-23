/** What db.on() hears from a store that has events, and how the others refuse */
import { expect, vi } from 'vitest'
import { DB, isCapabilityNotSupportedError } from '../src/index.js'
import type { DBProvider } from '../src/schema/provider.js'

const schema = { Post: { title: 'string' } } as const

export async function hearsRecords(provider: DBProvider): Promise<void> {
  const { db, events } = DB(schema, { provider })
  const heard: string[] = []
  const say = (name: string) => (event: unknown) => {
    const { event: type, object } = event as { event: string; object?: string }
    heard.push(`${name} ${type} ${object}`)
  }
  const stop = db.on('Post.created', say('on'))
  events.on('Post.created', say('events'))
  db.on('*.updated', say('any'))
  db.on('Post.deleted', say('on'))
  await db.Post.create('p', { title: 'a' })
  await db.Post.update('p', { title: 'b' })
  await vi.waitFor(() => expect(heard).toHaveLength(3))
  stop()
  await new Promise((resolve) => setTimeout(resolve, 20))
  await db.Post.create('q', { title: 'a' })
  await db.Post.delete('p')
  await vi.waitFor(() => expect(heard).toHaveLength(5))
  expect(heard.sort()).toEqual([
    'any Post.updated Post/p',
    'events Post.created Post/p',
    'events Post.created Post/q',
    'on Post.created Post/p',
    'on Post.deleted Post/p',
  ])
}

export function refusesHandlers(provider: DBProvider): void {
  const { db, events } = DB(schema, { provider })
  for (const api of [db, events]) {
    let error: unknown
    try {
      api.on('Post.created', () => {})
    } catch (thrown) {
      error = thrown
    }
    expect(isCapabilityNotSupportedError(error)).toBe(true)
    expect(String(error)).toContain("on('Post.created')")
  }
  // These come from DB() and not from the store
  expect(db.on('draft', () => {})).toBeTypeOf('function')
  expect(db.on('resolve', () => {})).toBeTypeOf('function')
}
