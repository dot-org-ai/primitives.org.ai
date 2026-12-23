/** Types only: what create() and upsert() ask for, what they return, and db.Noun, db.Verb and db.Edge */
import { describe, expect, expectTypeOf, it } from 'vitest'
import { DB, type DatabaseSchema } from '../src/index.js'
import { createMemoryProvider } from '../src/memory-provider.js'

const provider = createMemoryProvider()
// A list has its own `as`, because `as const` makes it readonly, which DB() does not take
const schema = {
  Post: {
    title: 'string' as const,
    words: 'number?' as const,
    kind: 'news | story' as const,
    summary: 'One sentence about the post' as const,
    author: '->Author' as const,
    editor: '->Author?' as const,
    topic: '~>Topic' as const,
    team: 'Team.posts' as const,
    tags: ['string'] as ['string'],
    likes: ['~>Author'] as ['~>Author'],
  },
  Author: { name: 'string' as const, posts: ['<-Post.author'] as ['<-Post.author'] },
  Topic: { name: 'string' as const },
  Team: { name: 'string' as const, posts: ['Post.team'] as ['Post.team'] },
}
const exact = () => DB(schema, { provider }).db
const wide = () => DB({ Post: { title: 'string', words: 'number?' } }, { provider }).db
const dynamic = () => DB<DatabaseSchema>({ Post: { title: 'string' } }, { provider }).db
const post = { title: 'a', kind: 'news', tags: ['x'] } as const

// Only the types count here, so none of these functions runs
const types = (_: () => Promise<unknown>) => {}

describe('create()', () => {
  it('asks for no optional field, and for none that it generates or loads', () => {
    types(async () => {
      const db = exact()
      await db.Post.create({ ...post, tags: ['x'] })
      await db.Post.create('p', { ...post, tags: ['x'] })
      await db.Post.upsert('p', { ...post, tags: ['x'] })
      await db.Author.create({ name: 'Ann' })
      await wide().Post.create({ title: 'a' })
      await dynamic()['Post']!.create({ title: 'a' })
      await db.Post.create({ ...post, tags: [], topicHint: 'news', likesHint: ['a', 'b'] })
      await wide().Post.create({ title: 'a', wordsHint: 'b' })
      // @ts-expect-error the title is required
      await db.Post.create({ kind: 'news', tags: [] })
      // @ts-expect-error no such field
      await db.Author.create({ name: 'Ann', nmae: 'Ann' })
      // @ts-expect-error no object
      await wide().Post.create('a text')
      // @ts-expect-error not a number
      await db.Post.create({ ...post, tags: [], words: 'many' })
      // @ts-expect-error not one of the values
      await db.Post.create({ ...post, tags: [], kind: 'poem' })
    })
  })

  it('takes an id or a record for a reference, and null or undefined for an optional field', () => {
    types(async () => {
      const db = exact()
      const ann = await db.Author.create({ name: 'Ann' })
      const ids = { author: 'ann', editor: 'ann', topic: 'news', team: 'red', likes: ['ann'] }
      await db.Post.create({ ...post, tags: [], ...ids })
      await db.Post.create({ ...post, tags: [], author: ann, likes: [ann, 'bob'] })
      await db.Post.create({ ...post, tags: [], editor: null, words: undefined })
      await db.Post.update('p', { author: 'bob', editor: null })
      // A copy of a record
      const { $id: _id, $type: _type, ...copy } = (await db.Post.get('p'))!
      await db.Post.create(copy)
    })
  })

  it('gives a record with an id, and a draft only for draftOnly', () => {
    types(async () => {
      const db = exact()
      const created = await db.Post.create({ ...post, tags: [] })
      expectTypeOf(created.$id).toEqualTypeOf<string>()
      expectTypeOf(created.title).toEqualTypeOf<string>()
      expectTypeOf(created.$errors?.[0]?.field).toEqualTypeOf<string | undefined>()
      expectTypeOf((await db.Post.create('p', { ...post, tags: [] }, {})).$id).toBeString()
      expectTypeOf((await wide().Post.create({ title: 'a' })).$id).toBeString()
      expectTypeOf((await dynamic()['Post']!.create({ title: 'a' })).$id).toBeString()
      const draft = await db.Post.create({ ...post, tags: [] }, { draftOnly: true })
      expectTypeOf(draft.$phase).toEqualTypeOf<'draft'>()
      const draftOnly = Math.random() > 0.5
      const either = await db.Post.create({ ...post, tags: [] }, { draftOnly })
      if ('$phase' in either) expectTypeOf(either.$refs).not.toBeNever()
    })
  })
})

it('db.Noun, db.Verb and db.Edge have types', async () => {
  const db = exact()
  const noun = await db.Noun.get('Post')
  expectTypeOf(noun!.singular).toEqualTypeOf<string>()
  expect(noun).toMatchObject({
    $id: 'Post',
    $type: 'Noun',
    name: 'Post',
    singular: 'post',
    plural: 'posts',
  })

  const edges = await db.Edge.find({ to: 'Author' })
  expectTypeOf(edges[0]!.cardinality).toBeString()
  expect(edges.map(({ from, name }) => `${from}.${name}`)).toContain('Post.author')

  const edge = { $id: 'Post:author', $type: 'Edge', from: 'Post', to: 'Author' }
  expect(await db.Edge.get('Post:author')).toMatchObject(edge)

  const verb = await db.Verb.get('create')
  expectTypeOf(verb!.activity).toEqualTypeOf<string | undefined>()
  expect(verb?.activity).toBe('creating')
  expect((await db.Verb.list()).length).toBeGreaterThan(3)

  types(async () => {
    // @ts-expect-error they come from the schema
    await db.Noun.create({ name: 'A' })
    await dynamic()['Noun']!.get('Post')
    await wide().Edge.list({ where: { direction: 'forward' } })
  })
})

/** What compiled before these types changed */
it('code that is there still compiles', () => {
  types(async () => {
    const db = exact()
    const full = {
      ...{ title: 'a', words: 1, kind: 'news' as const, summary: 'b', tags: ['x'] },
      ...(await db.Post.get('p').then((p) => {
        const { author, editor, topic, team, likes } = p!
        return { author, editor, topic, team, likes }
      })),
    }
    const made = await db.Post.create(full)
    if ('$phase' in made) void made.$phase
    const id = made.$id as string
    await db.Post.upsert(id, full)
    await db.Post.update(id, { title: 'b', words: 2 })
    await db.Post.find({ title: 'b' })
    const loose = DB<DatabaseSchema>({ Post: { title: 'string' } }, { provider })
    await loose.db['Post']!.create({ title: 'a', other: 1 })
    await loose['Post']!.update('p', { other: null })
    await loose.db['Edge']!.list()
    await loose.db['Noun']!.list()
    // A cast to any record
    void (db as Record<string, unknown>)
    void (DB({ Post: { title: 'string' } } as const, { provider }).db as Record<string, unknown>)
    void (loose.db as Record<string, unknown>)
    const rows: Record<string, unknown>[] = await loose.db['Noun']!.list()
    const edges: Record<string, unknown>[] = await loose.db['Edge']!.list()
    const verbs: Record<string, unknown>[] = await loose.db['Verb']!.list()
    const noun: Record<string, unknown> | null = await loose.db['Noun']!.get('Post')
    const verb = (await db.Verb.get('create')) as Record<string, unknown>
    void [verbs, noun, verb, (await db.Edge.list()) as Record<string, unknown>[]]
    rows.concat(edges).map((e: Record<string, unknown>) => e['name'])
    ;(await loose.db['Edge']!.list()).map((e: Record<string, unknown>) => e['from'])
    ;(await db.Noun.list()).map((e: Record<string, unknown>) => e['name'])
    const generic = async <T extends DatabaseSchema>(given: T) => DB(given).db.get('Post/p')
    await generic(schema)
  })
})
