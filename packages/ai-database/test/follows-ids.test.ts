import { describe, expect, it } from 'vitest'
import { createDigitalObjectsProvider, createMemoryProvider } from '../src/index.js'
import type { DBProvider } from '../src/schema/provider.js'
import { followsIds, followsTheTypeOfAnId, openPosts } from './follows-ids.suite.js'

describe.each<[string, () => DBProvider]>([
  ['memory', () => createMemoryProvider()],
  ['digital-objects', () => createDigitalObjectsProvider()],
])('the %s provider', (_name, open) => {
  it.each(followsIds)('%s', (_check, check) => check(async () => open()))
})

it('a relation follows the type of the same id', () => followsTheTypeOfAnId(createMemoryProvider()))

it('an update without a reference reads nothing more', async () => {
  const store = createMemoryProvider() as DBProvider
  const { posts } = await openPosts(store, 'DB')
  await posts.create('p', { title: 'P', readers: ['ada'] })
  const calls: string[] = []
  for (const name of ['get', 'related', 'relate', 'unrelate', 'update'] as const) {
    const method = store[name].bind(store) as (...args: unknown[]) => Promise<never>
    store[name] = (...args: unknown[]) => (calls.push(name), method(...args))
  }
  await posts.update('p', { title: 'Q' })
  expect(calls).toEqual(['update'])
  calls.length = 0
  // The usual copy of a record: it reads the ids from before, and that is all
  await posts.update('p', { title: 'R', readers: ['ada'] })
  expect(calls).toEqual(['get', 'update'])
})

it('two updates at the same time can leave the relation of the earlier one', async () => {
  const store = createMemoryProvider() as DBProvider
  const { posts, related } = await openPosts(store, 'DB')
  await posts.create('p', { title: 'P', readers: ['ada'] })
  await Promise.all([
    posts.update('p', { readers: ['bob'] }),
    posts.update('p', { readers: ['cy'] }),
  ])
  const [reader] = (await store.get('Post', 'p'))!['readers'] as string[]
  // Never the one from before, and always that of the record
  expect(await related('p', 'readers')).not.toContain('Author/ada')
  expect(await related('p', 'readers')).toContain(`Author/${reader}`)
})
