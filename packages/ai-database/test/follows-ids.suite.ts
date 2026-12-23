/** The relations and Edges after update() and upsert(), on every provider */
import { expect } from 'vitest'
import type { DBProvider } from '../src/schema/provider.js'
import { createEntityOperations, parseSchema, type DatabaseSchema } from '../src/index.js'
import { bindProvider } from '../src/schema/provider.js'
import { dynamicDB } from './utils/dynamic-db.js'

type Row = Record<string, unknown>
interface Operations {
  create(id: string, data: Row): Promise<unknown>
  update(id: string, data: Row): Promise<unknown>
  upsert(id: string, data: Row): Promise<unknown>
}

const schema: DatabaseSchema = {
  Post: {
    title: 'string',
    author: '->Author?',
    owner: '->Author|Team?',
    topic: '~>Topic?',
    readers: ['->Author'],
    about: ['~>Topic|Team'],
  },
  Author: { name: 'string' },
  Team: { name: 'string' },
  Topic: { name: 'string' },
}
const FIELDS = ['author', 'owner', 'topic', 'readers', 'about']

/** The operations of DB() and of createEntityOperations(), and what the provider has */
export async function openPosts(store: DBProvider, path: 'DB' | 'standalone') {
  for (const id of ['ada', 'bob', 'cy']) await store.create('Author', id, { name: id })
  await store.create('Team', 'core', { name: 'core' })
  for (const id of ['math', 'art']) await store.create('Topic', id, { name: id })
  const { db } = dynamicDB(schema, { provider: store, aiGeneration: { enabled: false } })
  const parsed = parseSchema(schema)
  bindProvider(parsed, async () => store)
  const posts = (path === 'DB'
    ? db['Post']
    : createEntityOperations('Post', parsed.entities.get('Post')!, parsed)) as unknown as Operations
  const related = async (id: string, field: string) =>
    (await store.related('Post', id, field)).map((row) => `${row['$type']}/${row['$id']}`).sort()
  const edges = async (id: string) =>
    (await store.list('Edge'))
      .filter((edge) => edge['fromId'] === id)
      .map((edge) => `${edge['name']} ${edge['to']}/${edge['toId']}`)
      .sort()
  const all = async (id: string) => {
    const found: Record<string, string[]> = { edges: await edges(id) }
    for (const field of FIELDS) found[field] = await related(id, field)
    return found
  }
  return { posts, related, edges, all }
}

const relationsFollow = (path: 'DB' | 'standalone') => async (store: DBProvider) => {
  const { posts, all } = await openPosts(store, path)
  // DB() writes none for a single `->`
  const single = (target: string) => (path === 'DB' ? [] : [target])
  const first = { author: 'ada', owner: 'ada', topic: 'math', readers: ['ada', 'bob'] }
  const before = {
    author: single('Author/ada'),
    owner: single('Author/ada'),
    topic: ['Topic/math'],
    readers: ['Author/ada', 'Author/bob'],
    about: ['Team/core', 'Topic/math'],
    edges: ['about Team/core', 'about Topic/math', 'topic Topic/math'],
  }
  const second = { author: 'bob', owner: 'core', topic: 'art', readers: ['cy', 'bob'] }
  const after = {
    author: single('Author/bob'),
    owner: single('Team/core'),
    topic: ['Topic/art'],
    readers: ['Author/bob', 'Author/cy'],
    about: ['Topic/art', 'Topic/math'],
    edges: ['about Topic/art', 'about Topic/math', 'topic Topic/art'],
  }
  await posts.create('p', { title: 'P', ...first, about: ['math', 'core'] })
  expect(await all('p')).toEqual(before)
  for (const write of ['update', 'upsert'] as const) {
    await posts[write]('p', { ...second, about: ['math', 'art'] })
    expect(await all('p')).toEqual(after)
    await posts[write]('p', { title: 'Q' })
    expect(await all('p')).toEqual(after)
    await posts[write]('p', { ...first, about: ['core', 'math'] })
    expect(await all('p')).toEqual(before)
  }
  await posts.update('p', { author: null, owner: null, topic: null, readers: [], about: [] })
  const nothing = { author: [], owner: [], topic: [], readers: [], about: [], edges: [] }
  expect(await all('p')).toEqual(nothing)
  // upsert() that makes the record
  await posts.upsert('new', { title: 'N', ...first, about: ['math', 'core'] })
  expect(await all('new')).toEqual(before)
}

async function keepsOtherRelations(store: DBProvider): Promise<void> {
  const { posts, related } = await openPosts(store, 'DB')
  await posts.create('p', { title: 'P', readers: ['ada'] })
  await store.relate('Post', 'p', 'readers', 'Author', 'cy')
  await store.relate('Post', 'p', 'author', 'Author', 'ada')
  await posts.update('p', { readers: ['bob'] })
  expect(await related('p', 'readers')).toEqual(['Author/bob', 'Author/cy'])
  // One that is there already stays as it is, and one that the field had goes
  await posts.update('p', { readers: ['cy'] })
  expect(await related('p', 'readers')).toEqual(['Author/cy'])
  await posts.update('p', { readers: [] })
  expect(await related('p', 'readers')).toEqual([])
  // The field never had it
  await posts.update('p', { author: 'bob' })
  expect(await related('p', 'author')).toEqual(['Author/ada'])
  // A single one that exists follows
  await store.relate('Post', 'p', 'author', 'Author', 'bob')
  await posts.update('p', { author: 'cy' })
  expect(await related('p', 'author')).toEqual(['Author/ada', 'Author/cy'])
}

async function skipsTargetsWithoutARecord(store: DBProvider): Promise<void> {
  const { posts, all } = await openPosts(store, 'standalone')
  await posts.create('p', { title: 'P' })
  await posts.update('p', {
    ...{ author: 'none', topic: 'none', readers: ['none', 'ada'], about: ['none', 'art'] },
  })
  expect(await all('p')).toEqual({
    ...{ author: [], owner: [], topic: [], readers: ['Author/ada'], about: ['Topic/art'] },
    edges: ['about Topic/art'],
  })
}

async function createsWithoutTheTarget(store: DBProvider): Promise<void> {
  const { posts, related } = await openPosts(store, 'standalone')
  await posts.create('p', { title: 'P', author: 'later' })
  expect(await store.get('Post', 'p')).toMatchObject({ author: 'later' })
  expect(await related('p', 'author')).toEqual([])
}

/** Every write of an update fails once, before it is stored or after */
async function takesARelationBack(open: () => Promise<DBProvider>): Promise<void> {
  const change = { author: 'bob', topic: 'art', readers: ['bob'], about: ['art'], title: 'Q' }
  const writes = ['update', 'relate', 'unrelate', 'create', 'delete'] as const
  for (const isStored of [false, true]) {
    for (let failing = 1; ; failing++) {
      const real = await open()
      let count = Infinity
      const store = new Proxy(real, {
        get(target, key) {
          const value: unknown = Reflect.get(target, key, target)
          if (typeof value !== 'function') return value
          return async (...args: unknown[]) => {
            const fails = (writes as readonly unknown[]).includes(key) && --count === 0
            if (fails && !isStored) throw new Error('disk full')
            const result: unknown = await value.apply(target, args)
            if (fails) throw new Error('disk full')
            return result
          }
        },
      })
      const { posts, all } = await openPosts(store, 'standalone')
      await posts.create('p', {
        ...{ title: 'P', author: 'ada', topic: 'math', readers: ['ada'], about: ['math'] },
      })
      const [before, row] = [await all('p'), await real.get('Post', 'p')]
      count = failing
      const error = await posts.update('p', change).then(
        () => undefined,
        (error: Error) => error
      )
      if (!error) {
        // The update, four relations each way, and two Edges each way
        expect(failing).toBe(14)
        break
      }
      expect(error.message).toContain('disk full')
      count = Infinity
      const label = `write ${failing}, ${isStored ? 'stored' : 'not stored'}: ${error.message}`
      if (error.message.includes('Could not undo')) {
        // If it was stored all the same, another caller could have written it
        expect(isStored, label).toBe(true)
        expect(error.message.split('Could not undo: ')[1], label).toMatch(
          /^(Edge\/\S+|the previous values of Post\/p)$/
        )
        continue
      }
      expect(await all('p'), label).toEqual(before)
      const { updatedAt: _a, ...now } = (await real.get('Post', 'p'))!
      const { updatedAt: _b, ...then } = row!
      expect(now, label).toEqual(then)
    }
  }
}

/** For the memory provider and ClickHouse. The others refuse an id that another type has. */
export async function followsTheTypeOfAnId(store: DBProvider): Promise<void> {
  const { posts, all } = await openPosts(store, 'standalone')
  await store.create('Topic', 'same', { name: 'topic' })
  await store.create('Team', 'same', { name: 'team' })
  const write = (...types: string[]) => ({
    about: types.map(() => 'same'),
    about$matchedTypes: types,
  })
  const related = async () => {
    const { about, edges } = await all('p')
    return { about, edges }
  }
  const expected = (...types: string[]) => ({
    about: types.map((type) => `${type}/same`),
    edges: types.map((type) => `about ${type}/same`),
  })
  await posts.create('p', { title: 'P', ...write('Topic') })
  expect(await related()).toEqual(expected('Topic'))
  await posts.update('p', write('Team'))
  expect(await related()).toEqual(expected('Team'))
  await posts.update('p', write('Topic', 'Team'))
  expect(await related()).toEqual(expected('Team', 'Topic'))
  await posts.update('p', write('Topic'))
  expect(await related()).toEqual(expected('Topic'))
}

type Open = () => Promise<DBProvider>
const once = (check: (store: DBProvider) => Promise<void>) => async (open: Open) =>
  check(await open())

/** Each needs a store without records */
export const followsIds: [name: string, check: (open: Open) => Promise<void>][] = [
  ['relations follow the ids with DB()', once(relationsFollow('DB'))],
  ['relations follow the ids with createEntityOperations()', once(relationsFollow('standalone'))],
  ['a relation from relate() stays', once(keepsOtherRelations)],
  ['no relation is written without the target', once(skipsTargetsWithoutARecord)],
  ['create() takes the id of a later record', once(createsWithoutTheTarget)],
  ['an update takes its writes back if one fails', takesARelationBack],
]
