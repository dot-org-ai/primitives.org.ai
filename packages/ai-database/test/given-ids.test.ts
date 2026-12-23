import { beforeEach, describe, expect, it } from 'vitest'
import {
  DB,
  configureAIGeneration,
  createEntityOperations,
  createMemoryProvider,
  parseSchema,
  setProvider,
  type DatabaseSchema,
} from '../src/index.js'
import type { DBProvider } from '../src/schema/provider.js'

type Row = Record<string, unknown>

const schema: DatabaseSchema = {
  Post: {
    title: 'string',
    author: '->Author?',
    owner: '->Author|Team?',
    topic: '~>Topic?',
    about: '~>Topic|Team?',
    readers: ['->Author|Team'],
    related: ['~>Topic|Team'],
  },
  Author: { name: 'string' },
  Team: { name: 'string' },
  Topic: { name: 'string' },
}

let provider: DBProvider

beforeEach(async () => {
  configureAIGeneration({ enabled: false })
  provider = createMemoryProvider() as unknown as DBProvider
  setProvider(provider)
  await provider.create('Author', 'ada', { name: 'Ada' })
  await provider.create('Team', 'core', { name: 'Core' })
  await provider.create('Topic', 'math', { name: 'Math' })
  // Both types of `related` have this one
  for (const type of ['Topic', 'Team']) await provider.create(type, 'both', { name: 'Both' })
})

const operations = () => {
  const parsed = parseSchema(schema)
  return createEntityOperations<Row>('Post', parsed.entities.get('Post')!, parsed)
}
const create = async (data: Row) => {
  await operations().create('p', { title: 'T', ...data })
  return (await provider.get('Post', 'p'))!
}
const related = async (field: string) =>
  (await provider.related('Post', 'p', field)).map((row) => `${row['$type']}/${row['$id']}`)
const edges = async () =>
  (await provider.list('Edge')).map((edge) => [edge['name'], edge['to'], edge['toId']].join(' '))

describe('createEntityOperations().create() with given ids', () => {
  it('stores the type of the id of a union, also in a list', async () => {
    const row = await create({
      owner: 'core',
      about: 'core',
      readers: ['core', 'ada'],
      related: ['core', 'math'],
    })
    expect(row).toMatchObject({
      owner$matchedType: 'Team',
      about$matchedType: 'Team',
      readers$matchedTypes: ['Team', 'Author'],
      related$matchedTypes: ['Team', 'Topic'],
    })
  })

  it('writes the relations', async () => {
    await create({
      author: 'ada',
      owner: 'core',
      topic: 'math',
      about: 'core',
      readers: ['core', 'ada'],
      related: ['core', 'math'],
    })
    expect(await related('author')).toEqual(['Author/ada'])
    expect(await related('owner')).toEqual(['Team/core'])
    expect(await related('topic')).toEqual(['Topic/math'])
    expect(await related('about')).toEqual(['Team/core'])
    expect((await related('readers')).sort()).toEqual(['Author/ada', 'Team/core'])
    expect((await related('related')).sort()).toEqual(['Team/core', 'Topic/math'])
    expect((await edges()).sort()).toEqual([
      'about Team core',
      'related Team core',
      'related Topic math',
      'topic Topic math',
    ])
  })

  it('keeps the types that the caller names', async () => {
    const row = await create({ related: ['both', 'both'], related$matchedTypes: ['Team', 'Topic'] })
    expect(row['related$matchedTypes']).toEqual(['Team', 'Topic'])
    expect((await related('related')).sort()).toEqual(['Team/both', 'Topic/both'])
  })

  it('stores no type and no relation for the one id of a record that does not exist yet', async () => {
    const row = await create({ owner: 'later' })
    expect(row).toMatchObject({ owner: 'later' })
    expect(row).not.toHaveProperty('owner$matchedType')
    expect(await provider.related('Post', 'p', 'owner')).toEqual([])
  })

  it('stores the same types as DB()', async () => {
    const data = {
      topic: 'math',
      owner: 'core',
      about: 'both',
      readers: ['ada', 'none'],
      related: ['both', 'none'],
    }
    const { createdAt: _a, updatedAt: _b, ...row } = await create(data)
    const { db } = DB(schema)
    await (db as unknown as Record<string, { create(id: string, data: Row): Promise<Row> }>)[
      'Post'
    ]!.create('q', { title: 'T', ...data })
    const { createdAt: _c, updatedAt: _d, ...other } = (await provider.get('Post', 'q'))!
    expect({ ...row, $id: 'q' }).toEqual(other)
  })
})

it.each(['author', 'owner', 'topic', 'about', 'readers', 'related'])(
  'an empty text is no id for %s',
  async (field) => {
    const value = ['readers', 'related'].includes(field) ? ['ada', ''] : ''
    const { db } = DB(schema)
    const posts = db as unknown as Record<string, { create(id: string, data: Row): Promise<Row> }>
    for (const write of [
      create,
      (data: Row) => posts['Post']!.create('p', { title: 'T', ...data }),
    ]) {
      await expect(write({ [field]: value })).rejects.toThrow(`Input.${field}: `)
      expect(await provider.get('Post', 'p')).toBeNull()
    }
  }
)

it.each(['author', 'owner', 'topic', 'about', 'readers', 'related'])(
  'update() and upsert() refuse an empty text for %s too, unless it is stored',
  async (field) => {
    const isList = ['readers', 'related'].includes(field)
    const data = { [field]: isList ? ['ada', ''] : '' }
    const { db } = DB(schema)
    type Write = (id: string, data: Row) => Promise<unknown>
    const posts = (db as unknown as Record<string, Record<'update' | 'upsert', Write>>)['Post']!
    const standalone = operations() as unknown as typeof posts
    await provider.create('Post', 'p', { title: 'T' })
    await provider.create('Post', 'old', { title: 'T', ...data })
    for (const { update, upsert } of [posts, standalone]) {
      for (const [write, id] of [
        [update, 'p'],
        [upsert, 'p'],
        [upsert, 'new'],
      ] as const) {
        await expect(write(id, data)).rejects.toThrow(`Input.${field}: `)
      }
      expect(await provider.get('Post', 'p')).not.toHaveProperty(field)
      expect(await provider.get('Post', 'new')).toBeNull()
      // The copy of a record that an earlier version stored
      await update('old', { ...data, title: 'U' })
      expect(await provider.get('Post', 'old')).toMatchObject({ ...data, title: 'U' })
    }
  }
)

describe('createEntityOperations().update() with the id of a union', () => {
  it('stores the type of the new id, also in a list', async () => {
    await create({ owner: 'ada', related: ['math'] })
    await operations().update('p', { owner: 'core', related: ['core', 'math'] })
    expect(await provider.get('Post', 'p')).toMatchObject({
      owner$matchedType: 'Team',
      related$matchedTypes: ['Team', 'Topic'],
    })
  })
})
