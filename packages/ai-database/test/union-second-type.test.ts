import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryProvider, parseSchema, setProvider } from '../src/index.js'
import { buildNLQueryContext } from '../src/schema/nl-query.js'
import { dynamicDB } from './utils/dynamic-db.js'

vi.mock('ai-functions', () => import('./utils/fixture-model.js'))

describe('every type of a union counts, not only the first', () => {
  let store: ReturnType<typeof createMemoryProvider>
  beforeEach(() => setProvider((store = createMemoryProvider())))

  it.each(['Company', 'Person'] as const)('a generated child gets a %s as parent', async (type) => {
    const { db } = dynamicDB({
      Person: { name: 'string', notes: ['->Note'] },
      Company: { name: 'string', notes: ['->Note'] },
      Note: { text: 'string', about: '<-Person|Company' },
    })
    // The id alone does not say which one it is
    for (const other of ['Company', 'Person']) await store.create(other, 'x', { name: other })
    await store.delete(type, 'x')
    await db[type].create('x', { name: type }, { cascade: true, maxDepth: 1 })

    const [note] = await store.list('Note')
    expect(note).toMatchObject({ about: 'x', about$matchedType: type })
    const read = await db.Note.get(note!['$id'] as string)
    expect(await read!['about']).toMatchObject({ $type: type, name: type })
  })

  it('a question in natural language names them', () => {
    const schema = parseSchema({
      Deal: { owner: '->Person|Company', readers: ['->Person|Company'] },
      Person: { name: 'string' },
      Company: { name: 'string' },
    })
    expect(buildNLQueryContext(schema).types[0]!.relationships).toEqual([
      { name: 'owner', to: 'Person|Company', cardinality: 'one' },
      { name: 'readers', to: 'Person|Company', cardinality: 'many' },
    ])
  })

  it('the schema has an Edge for each', async () => {
    const { db } = dynamicDB({
      Deal: { owner: '->Person|Company' },
      Note: { about: '<-Person|Company' },
      Person: { name: 'string' },
      Company: { name: 'string' },
    })
    const edges = db.Edge
    expect(await edges.find({ to: 'Company' })).toMatchObject([
      { $id: 'Deal:owner:Company', from: 'Deal', name: 'owner' },
    ])
    // The first keeps the id that it had
    expect(await edges.get('Deal:owner')).toMatchObject({ to: 'Person' })
    expect(await edges.get('Deal:owner:Company')).toMatchObject({ to: 'Company' })
    expect(await edges.find({ to: 'Note' })).toMatchObject([
      { $id: 'Person:about', from: 'Person' },
      { $id: 'Company:about:Note', from: 'Company' },
    ])
  })
})
