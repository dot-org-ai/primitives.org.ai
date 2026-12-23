import { expect, it, vi } from 'vitest'
import { MemoryProvider } from '../src/memory-provider.js'
import type { DBProvider } from '../src/schema/provider.js'
import { generateId, recordWrites } from '../src/schema/recorded-writes.js'
import { dynamicDB } from './utils/dynamic-db.js'

/** A store that replaces a record with the same id and has no undoCreate() */
function careless(): DBProvider {
  const store = new MemoryProvider()
  return {
    get: (type, id) => store.get(type, id),
    delete: (type, id) => store.delete(type, id),
    async create(type: string, id: string | undefined, data: Record<string, unknown>) {
      if (id) await store.delete(type, id)
      return store.create(type, id, data)
    },
  } as DBProvider
}

it('takes back records with a generated id, an id built from one, or no id', async () => {
  const store = careless()
  const { provider, undo } = recordWrites(store)
  const id = generateId(provider)
  await provider.create('Team', id, {})
  await provider.create('Team', `Team_${id}_ann`, {})
  const { $id } = await provider.create('Team', undefined, {})
  const ids = [id, `Team_${id}_ann`, $id as string]

  expect((await undo(new Error('disk full'))).message).toBe('disk full')
  expect(await Promise.all(ids.map((each) => store.get('Team', each)))).toEqual([null, null, null])
})

/** A store that ignores the id it is given, and counts instead */
function counting(store: MemoryProvider): DBProvider {
  let count = 0
  return {
    get: (type, id) => store.get(type, id),
    delete: (type, id) => store.delete(type, id),
    related: (...args) => store.related(...args),
    relate: (...args) => store.relate(...args),
    unrelate: (...args) => store.unrelate(...args),
    create: (type, _id, data) => store.create(type, String(++count), data),
  } as DBProvider
}

it('takes back what a provider stored under an id of its own', async () => {
  const store = new MemoryProvider()
  await store.create('Team', '11', { name: 'Original' })
  const { provider: outer, undo } = recordWrites(counting(store))
  const { provider } = recordWrites(outer)
  const { $id } = await provider.create('Team', undefined, {})
  await provider.create('Team', generateId(provider), {})
  expect($id).toBe('1')
  // An id of the provider can be part of another id, which does not make that new
  await expect(provider.create('Team', '11', {})).rejects.toThrow('already exists')

  expect((await undo(new Error('disk full'))).message).toBe('disk full')
  expect((await store.list('Team')).map((row) => row['$id'])).toEqual(['11'])
})

it('names a record with a chosen id by the id that the provider gave it', async () => {
  const store = new MemoryProvider()
  const { provider, undo } = recordWrites(counting(store))
  await provider.create('Team', 'chosen', {})
  const { message } = await undo(new Error('disk full'))
  expect(message).toBe('disk full. Could not undo: Team/1')
  expect(await store.get('Team', '1')).not.toBeNull()
})

/** A store that numbers the records of each type, unless the caller chose an id */
function numbering(store: MemoryProvider, undoCreate: boolean): DBProvider {
  const counts = new Map<string, number>()
  return new Proxy(store, {
    get(target, key) {
      if (key === 'create') {
        return (type: string, id: string | undefined, data: Record<string, unknown>) => {
          if (id && id.length < 36) return store.create(type, id, data)
          const count = (counts.get(type) ?? 0) + 1
          counts.set(type, count)
          return store.create(type, String(count), data)
        }
      }
      if (key === 'undoCreate' && !undoCreate) return undefined
      const value: unknown = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

for (const undoCreate of [true, false]) {
  const how = undoCreate ? 'with undoCreate()' : 'without undoCreate()'

  it.each(['~>Tag', '->Tag'])(`keeps a record with the number of a new %s, ${how}`, async (tag) => {
    const store = new MemoryProvider()
    await store.create('Person', 'ann', { name: 'Ann' })
    await store.create('Company', '1', { name: 'Original' })
    await store.relate('Company', '1', 'employs', 'Person', 'ann')
    const { db } = dynamicDB(
      { Company: { name: 'string', tag }, Tag: { name: 'string' }, Person: { name: 'string' } },
      { provider: numbering(store, undoCreate), aiGeneration: { enabled: false } }
    )
    const create = vi.spyOn(store, 'create')
    const error: Error = await db.Company.create('1', { name: 'Again' }).then(
      () => expect.unreachable(),
      (e) => e
    )
    expect(error.message).toMatch(/already exists/)
    expect(error.message).not.toContain('Could not undo')
    // The premise: a tag got the same number, and is taken back
    expect(create).toHaveBeenCalledWith('Tag', '1', expect.anything())
    expect(await store.list('Tag')).toEqual([])
    expect(await store.get('Company', '1')).toMatchObject({ name: 'Original' })
    expect(await store.related('Company', '1', 'employs')).toMatchObject([{ $id: 'ann' }])
  })

  it(`does not take a relation or an update for its own because of a number, ${how}`, async () => {
    const store = new MemoryProvider()
    await store.create('Person', '1', { name: 'Ann' })
    await store.create('Company', '1', { name: 'Original' })
    await store.relate('Company', '1', 'employs', 'Person', '1')
    const { provider, undo } = recordWrites(numbering(store, undoCreate))
    expect(await provider.create('Tag', undefined, {})).toMatchObject({ $id: '1' })
    await provider.relate('Company', '1', 'employs', 'Person', '1')
    vi.spyOn(store, 'update').mockRejectedValueOnce(new Error('timeout'))
    await expect(provider.update('Company', '1', { name: 'New' })).rejects.toThrow('timeout')
    await store.update('Company', '1', { name: 'New' })
    expect((await undo(new Error('disk full'))).message).toBe(
      'disk full. Could not undo: the previous values of Company/1'
    )
    expect(await store.list('Tag')).toEqual([])
    expect(await store.get('Company', '1')).toMatchObject({ name: 'New' })
    expect(await store.related('Company', '1', 'employs')).toHaveLength(1)
  })
}

it('tells a type and an id apart, whatever they contain', async () => {
  const records = new Map([['["A","B/1"]', { $id: 'B/1', $type: 'A', createdAt: new Date(0) }]])
  const key = (type: string, id: string) => JSON.stringify([type, id])
  const { provider, undo } = recordWrites({
    get: async (type, id) => records.get(key(type, id)) ?? null,
    delete: async (type, id) => records.delete(key(type, id)),
    async create(type, id) {
      const row = { $id: id === 'B/1' ? id : '1', $type: type, createdAt: new Date() }
      if (records.has(key(type, row.$id))) throw new Error('already exists')
      records.set(key(type, row.$id), row)
      return row
    },
  } as Partial<DBProvider> as DBProvider)
  await provider.create('A/B', undefined, {})
  await expect(provider.create('A', 'B/1', {})).rejects.toThrow('already exists')
  expect((await undo(new Error('disk full'))).message).toBe('disk full')
  expect([...records.keys()]).toEqual(['["A","B/1"]'])
})

const HOUR = 3_600_000
const at = (offset: number) => new Date(Date.now() + offset).toISOString()

/** What a provider returns as createdAt, and whether that proves that it made the record just now */
const dates: Array<[string, () => unknown, boolean]> = [
  ['now', () => at(0), true],
  ['now, as a Date', () => new Date(), true],
  ['now, in milliseconds', () => Date.now(), true],
  ['missing', () => undefined, false],
  ['null', () => null, false],
  ['not a date', () => 'yesterday', false],
  ['an invalid Date', () => new Date(NaN), false],
  ['an object', () => ({}), false],
  ['older', () => at(-HOUR), false],
  ['a little older', () => at(-50), false],
  ['of a clock that is ahead', () => at(HOUR), false],
]

for (const undoCreate of [true, false]) {
  it.each(dates)(
    `an id of the provider with a createdAt that is %s, ${
      undoCreate ? 'with' : 'without'
    } undoCreate()`,
    async (_, createdAt, isProof) => {
      const store = new MemoryProvider()
      await store.create('Tag', 'red', { name: 'Red' })
      await store.create('Person', 'ann', {})
      await store.relate('Tag', 'red', 'likes', 'Person', 'ann')
      // As an upsert by name does, it answers with the record that it has
      const upserting = new Proxy(store, {
        get(target, key) {
          if (key === 'create') {
            return async () => ({ $id: 'red', $type: 'Tag', name: 'Red', createdAt: createdAt() })
          }
          if (key === 'undoCreate') {
            return undoCreate
              ? async (type: string, id: string) => void (await store.delete(type, id))
              : undefined
          }
          const value: unknown = Reflect.get(target, key)
          return typeof value === 'function' ? value.bind(target) : value
        },
      })
      const { provider: outer, undo } = recordWrites(upserting)
      const { provider } = recordWrites(outer)
      await provider.create('Tag', undefined, { name: 'Red' })
      const { message } = await undo(new Error('disk full'))
      expect(message).toBe(isProof ? 'disk full' : 'disk full. Could not undo: Tag/red')
      expect((await store.get('Tag', 'red')) === null).toBe(isProof)
      if (!isProof) expect(await store.related('Tag', 'red', 'likes')).toHaveLength(1)
    }
  )
}

it('needs no createdAt from a provider that stores the given id', async () => {
  const ids = new Set<string>()
  const { provider, undo } = recordWrites({
    get: async (_type, id) => (ids.has(id) ? { $id: id } : null),
    delete: async (_type, id) => ids.delete(id),
    create: async (type, id) => {
      ids.add(id!)
      return { $id: id, $type: type }
    },
  } as Partial<DBProvider> as DBProvider)
  await provider.create('Tag', undefined, {})
  expect((await undo(new Error('disk full'))).message).toBe('disk full')
  expect(ids.size).toBe(0)
})
