/** The type of a record that is given for a field of a union, if the other type has the same id */
import { beforeEach, describe, expect, it } from 'vitest'
import { createEntityOperations, createMemoryProvider, setProvider } from '../src/index.js'
import type { DBProvider } from '../src/schema/provider.js'
import { dynamicDB } from './utils/dynamic-db.js'

type Row = Record<string, unknown>
interface Writes {
  create(id: string, data: Row): Promise<unknown>
  update(id: string, data: Row): Promise<unknown>
  upsert(id: string, data: Row): Promise<unknown>
  get(id: string): Promise<Row | null>
}

let store: DBProvider

function open(name: string) {
  const { db } = dynamicDB(
    {
      Deal: {
        ...{ title: 'string?', owner: '->Person|Company?', about: '~>Person|Company?' },
        ...{ readers: ['->Person|Company'], likes: ['~>Person|Company'] },
      },
      ...{ Person: { name: 'string' }, Company: { name: 'string' } },
    },
    { provider: store, aiGeneration: { enabled: false } }
  )
  const entity = db.$schema.entities.get('Deal')!
  const deals = (name === 'DB()'
    ? db.Deal
    : createEntityOperations<Row>('Deal', entity, db.$schema)) as unknown as Writes
  return { db, deals }
}

const company = (id: string) => ({ $id: id, $type: 'Company' })
const person = (id: string) => ({ $id: id, $type: 'Person' })
const related = async (name: string) =>
  (await store.related('Deal', 'd', name)).map((row) => `${row['$type']}/${row['$id']}`).sort()
const stored = async () => (await store.get('Deal', 'd')) as Row

beforeEach(async () => {
  store = createMemoryProvider() as unknown as DBProvider
  setProvider(store)
  for (const id of ['x', 'y']) {
    await store.create('Person', id, { name: `Person ${id}` })
    await store.create('Company', id, { name: `Company ${id}` })
  }
})

describe.each(['DB()', 'createEntityOperations()'])(
  '%s takes the type of a given record',
  (name) => {
    const given = {
      ...{ owner: company('x'), about: company('x') },
      // An id alone has the first type that has it
      ...{ readers: [company('x'), person('y'), 'y'], likes: [person('x'), company('y')] },
    }
    const isRight = async () => {
      expect(await stored()).toMatchObject({
        ...{ owner: 'x', owner$matchedType: 'Company' },
        ...{ about: 'x', about$matchedType: 'Company' },
        ...{ readers: ['x', 'y', 'y'], readers$matchedTypes: ['Company', 'Person', 'Person'] },
        ...{ likes: ['x', 'y'], likes$matchedTypes: ['Person', 'Company'] },
      })
      expect(await related('about')).toEqual(['Company/x'])
      expect(await related('readers')).toEqual(['Company/x', 'Person/y'])
      expect(await related('likes')).toEqual(['Company/y', 'Person/x'])
    }

    it('in create()', async () => {
      await open(name).deals.create('d', given)
      await isRight()
    })

    it('in create() with a record that was read, awaited or not', async () => {
      const { db, deals } = open(name)
      const owner = await db.Company.get('x')
      await deals.create('d', { owner, readers: [owner] } as Row)
      expect(await stored()).toMatchObject({
        ...{ owner$matchedType: 'Company', readers$matchedTypes: ['Company'] },
      })
      const { owner: reference } = (await deals.get('d'))!
      await deals.create('e', { owner: reference, readers: [reference] })
      expect(await store.get('Deal', 'e')).toMatchObject({
        ...{ owner$matchedType: 'Company', readers$matchedTypes: ['Company'] },
      })
    })

    it('in update() and upsert()', async () => {
      const { deals } = open(name)
      for (const write of ['update', 'upsert'] as const) {
        await deals.upsert('d', {
          ...{ owner: person('x'), about: person('x') },
          ...{ readers: [person('x'), company('y')], likes: [person('x'), company('x')] },
        })
        await deals[write]('d', given)
        await isRight()
      }
    })

    it('in a changed copy, also if the types are the same as before', async () => {
      const { deals } = open(name)
      await deals.create('d', { owner: person('x'), likes: [person('x'), company('y')] })
      const copy = (await deals.get('d')) as Row
      await deals.update('d', {
        ...copy,
        ...{ owner: company('x'), likes: [person('y'), company('x')] },
      })
      expect(await stored()).toMatchObject({
        ...{ owner$matchedType: 'Company' },
        ...{ likes: ['y', 'x'], likes$matchedTypes: ['Person', 'Company'] },
      })
      expect(await related('likes')).toEqual(['Company/x', 'Person/y'])
    })

    it('by the id, if a draft is edited', async () => {
      const { deals } = open(name)
      const drafts = deals as unknown as { draft(data: Row): Promise<Row & { readers: string[] }> }
      const draft = await drafts.draft({ readers: [company('x'), 'y', company('z')] })
      draft.readers.shift()
      await deals.create('d', { readers: draft.readers })
      expect(await stored()).toMatchObject({
        ...{ readers: ['y', 'z'], readers$matchedTypes: ['Person', 'Company'] },
      })
    })

    it('also if there is no such record, and then without a relation', async () => {
      await store.create('Company', 'c', { name: 'C' })
      await open(name).deals.create('d', { owner: person('c'), readers: [person('c')] })
      expect(await stored()).toMatchObject({
        ...{ owner: 'c', owner$matchedType: 'Person', readers$matchedTypes: ['Person'] },
      })
      expect(await related('owner')).toEqual([])
      expect(await related('readers')).toEqual([])
    })

    it('but not a type that the union does not have', async () => {
      const { deals } = open(name)
      await deals.create('d', { owner: { $id: 'x', $type: 'Deal' } })
      expect(await stored()).toMatchObject({ owner: 'x', owner$matchedType: 'Person' })
    })
  }
)

it('db.set() takes the type of a given record', async () => {
  const { db } = open('DB()')
  await db.set('Deal', 'd', { owner: person('x'), likes: [person('x'), company('y')] })
  await db.set('Deal', 'd', { owner: company('x'), likes: [person('y'), company('x')] })
  expect(await stored()).toMatchObject({
    ...{ owner$matchedType: 'Company', likes$matchedTypes: ['Person', 'Company'] },
  })
})
