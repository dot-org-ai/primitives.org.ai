import { describe, expect, it, vi } from 'vitest'
import { ValidationError } from '../src/errors.js'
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

it('names what a provider stored under an id of its own, and keeps it', async () => {
  const store = new MemoryProvider()
  await store.create('Team', '11', { name: 'Original' })
  const { provider: outer, undo } = recordWrites(counting(store))
  const { provider } = recordWrites(outer)
  const { $id } = await provider.create('Team', undefined, {})
  await provider.create('Team', generateId(provider), {})
  expect($id).toBe('1')
  // An id of the provider can be part of another id, which does not make that new
  await expect(provider.create('Team', '11', {})).rejects.toThrow('already exists')

  const { message } = await undo(new Error('disk full'))
  expect(message).toBe('disk full. Could not undo: Team/2, Team/1')
  expect((await store.list('Team')).map((row) => row['$id'])).toEqual(['11', '1', '2'])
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
    // The premise: a tag got the same number
    expect(create).toHaveBeenCalledWith('Tag', '1', expect.anything())
    expect(error.message).toMatch(/already exists.*\. Could not undo: Tag\/1$/)
    expect(await store.list('Tag')).toHaveLength(1)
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
      'disk full. Could not undo: the previous values of Company/1, Tag/1'
    )
    expect(await store.list('Tag')).toHaveLength(1)
    expect(await store.get('Company', '1')).toMatchObject({ name: 'New' })
    expect(await store.related('Company', '1', 'employs')).toHaveLength(1)
  })
}

it('tells a type and an id apart, whatever they contain', async () => {
  const key = (type: string, id: string) => JSON.stringify([type, id])
  const records = new Map([[key('A', 'B/1'), { $id: 'B/1', name: 'Original' }]])
  const { provider, undo } = recordWrites({
    get: async (type, id) => records.get(key(type, id)) ?? null,
    create: async () => ({ $id: '1' }),
    async update(type, id, data) {
      const row = { ...records.get(key(type, id))!, ...data }
      records.set(key(type, id), row)
      return row
    },
  } as Partial<DBProvider> as DBProvider)
  await provider.create('A/B', undefined, {})
  await provider.update('A', 'B/1', { name: 'New' })
  expect((await undo(new Error('disk full'))).message).toBe('disk full. Could not undo: A/B/1')
  expect(records.get(key('A', 'B/1'))).toEqual({ $id: 'B/1', name: 'Original' })
})

/** The other things that a provider can do with the id that it is given */
function changing(store: MemoryProvider, undoCreate: boolean, create: DBProvider['create']) {
  return new Proxy<DBProvider>(store, {
    get(target, key) {
      if (key === 'create') return create
      if (key === 'undoCreate') {
        // One that trusts its caller
        return undoCreate
          ? async (type: string, id: string) => void (await store.delete(type, id))
          : undefined
      }
      const value: unknown = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

for (const undoCreate of [true, false]) {
  const how = undoCreate ? 'with undoCreate()' : 'without undoCreate()'

  it.each([
    ['of the same millisecond', () => new Date().toISOString()],
    ['rounded up to a second', () => new Date(Math.ceil(Date.now() / 1000) * 1000).toISOString()],
    ['of an hour ago', () => new Date(Date.now() - 3_600_000).toISOString()],
    ['missing', () => undefined],
  ])(`keeps a record that the provider had, with a createdAt %s, ${how}`, async (_, createdAt) => {
    const store = new MemoryProvider()
    await store.create('Tag', 'red', { name: 'Red' })
    await store.create('Person', 'ann', {})
    await store.relate('Tag', 'red', 'likes', 'Person', 'ann')
    // As an upsert by name does
    const provider = changing(store, undoCreate, async () => ({
      ...(await store.get('Tag', 'red')),
      createdAt: createdAt(),
    }))
    const { provider: outer, undo } = recordWrites(provider)
    await recordWrites(outer).provider.create('Tag', undefined, { name: 'Red' })
    const { message } = await undo(new Error('disk full'))
    expect(message).toBe('disk full. Could not undo: Tag/red')
    expect(await store.get('Tag', 'red')).toMatchObject({ name: 'Red' })
    expect(await store.related('Tag', 'red', 'likes')).toHaveLength(1)
  })

  it(`keeps what two create() calls at once were both given, ${how}`, async () => {
    const store = new MemoryProvider()
    await store.create('Person', 'ann', {})
    let tag: Promise<Record<string, unknown>> | undefined
    const provider = changing(store, undoCreate, (type, id, data) =>
      type === 'Tag' ? (tag ??= store.create('Tag', 'red', data)) : store.create(type, id, data)
    )
    const calls = [recordWrites(provider), recordWrites(provider)]
    const posts = await Promise.all(
      calls.map(async ({ provider: recorded }, n) => {
        const [post] = await Promise.all([
          n === 0 ? recorded.create('Post', 'chosen', {}) : recorded.create('Post', undefined, {}),
          recorded.create('Tag', undefined, { name: 'Red' }),
        ])
        return post['$id'] as string
      })
    )
    for (const [n, { provider: recorded }] of calls.entries()) {
      await recorded.relate('Post', posts[n]!, 'tag', 'Tag', 'red')
      await recorded.relate('Tag', 'red', 'likes', 'Person', 'ann')
      await recorded.update('Tag', 'red', { color: '#f00' })
    }
    const { message } = await calls[0]!.undo(new Error('disk full'))
    const names = message.split('. Could not undo: ')[1]!.split(', ')
    // Without undoCreate(), a chosen id is never removed
    expect(names.sort()).toEqual(
      [
        ...(undoCreate ? [] : ['Post/chosen']),
        'Tag/red',
        'Tag/red.likes',
        'the previous values of Tag/red',
      ].sort()
    )
    // The other call keeps everything
    expect(await store.get('Tag', 'red')).toMatchObject({ name: 'Red', color: '#f00' })
    expect(await store.related('Tag', 'red', 'likes')).toHaveLength(1)
    expect(await store.related('Post', posts[1]!, 'tag')).toHaveLength(1)
    // And the relation of the record that the first call made is gone
    expect(await store.related('Post', 'chosen', 'tag')).toEqual([])
  })

  it(`keeps and names a record whose id came back in another spelling, ${how}`, async () => {
    const store = new MemoryProvider()
    const provider = changing(store, undoCreate, (type, id, data) =>
      store.create(type, id!.toUpperCase(), data)
    )
    const { provider: recorded, undo } = recordWrites(provider)
    const { $id } = await recorded.create('Tag', undefined, {})
    expect($id).toMatch(/^[0-9A-F-]{36}$/)
    const { message } = await undo(new Error('disk full'))
    expect(message).toBe(`disk full. Could not undo: Tag/${$id}`)
    expect(await store.list('Tag')).toHaveLength(1)
  })

  it(`does not take a record for new because its id contains the given one, ${how}`, async () => {
    const store = new MemoryProvider()
    await store.create('Person', 'ann', {})
    const provider = changing(store, undoCreate, (type, id, data) =>
      store.create(type, `t_${id}`, data)
    )
    const { provider: recorded, undo } = recordWrites(provider)
    const id = (await recorded.create('Tag', undefined, { name: 'Red' }))['$id'] as string
    // Both fail, and another caller writes the same after that
    vi.spyOn(store, 'update').mockRejectedValueOnce(new Error('timeout'))
    await expect(recorded.update('Tag', id, { color: '#f00' })).rejects.toThrow('timeout')
    await store.update('Tag', id, { color: '#f00' })
    vi.spyOn(store, 'relate').mockRejectedValueOnce(new Error('timeout'))
    await expect(recorded.relate('Tag', id, 'likes', 'Person', 'ann')).rejects.toThrow('timeout')
    await store.relate('Tag', id, 'likes', 'Person', 'ann')

    const { message } = await undo(new Error('disk full'))
    expect(message).toBe(
      `disk full. Could not undo: Tag/${id}.likes, the previous values of Tag/${id}, Tag/${id}`
    )
    expect(await store.get('Tag', id)).toMatchObject({ color: '#f00' })
    expect(await store.related('Tag', id, 'likes')).toHaveLength(1)
  })

  it(`does not name a record that it removes, given twice in one creation, ${how}`, async () => {
    const store = new MemoryProvider()
    const provider = changing(store, undoCreate, async (type, id, data) => {
      // As an upsert by name does
      const [existing] = await store.list(type)
      return existing ?? store.create(type, id, data)
    })
    const { provider: outer, undo } = recordWrites(provider)
    const first = await outer.create('Tag', undefined, { name: 'Red' })
    const nested = recordWrites(outer)
    expect(await nested.provider.create('Tag', undefined, { name: 'Red' })).toEqual(first)
    // The record belongs to the outer creation, which goes on
    expect((await nested.undo(new Error('nested'))).message).toBe('nested')
    expect(await store.list('Tag')).toHaveLength(1)
    await outer.create('Tag', undefined, { name: 'Red' })
    await outer.update('Tag', first['$id'] as string, { name: 'Blue' })
    expect((await undo(new Error('disk full'))).message).toBe('disk full')
    expect(await store.list('Tag')).toEqual([])
  })

  it(`names a record that came back after its first creation was undone, ${how}`, async () => {
    const store = new MemoryProvider()
    let tag: Record<string, unknown> | undefined
    const provider = changing(store, undoCreate, async (type, id, data) => {
      tag ??= await store.create(type, id, data)
      return (
        (await store.get(type, tag['$id'] as string)) ??
        store.create(type, tag['$id'] as string, data)
      )
    })
    const { provider: outer, undo } = recordWrites(provider)
    const nested = recordWrites(outer)
    const { $id } = await nested.provider.create('Tag', undefined, {})
    await nested.undo(new Error('nested'))
    await outer.create('Tag', undefined, {})
    expect((await undo(new Error('disk full'))).message).toBe(
      `disk full. Could not undo: Tag/${$id}`
    )
    expect(await store.list('Tag')).toHaveLength(1)
  })
}

describe('a relation that is refused with a ValidationError', () => {
  /** A listener that refuses every relation, which the store has by then */
  async function refusing() {
    const store = new MemoryProvider()
    for (const id of ['ann', 'bob']) await store.create('Person', id, {})
    store.on('Relation.created', () => {
      throw new ValidationError('not allowed', 'Input', 'relation', 'likes')
    })
    return { store, ...recordWrites(store) }
  }

  it('is taken back if it was stored for a new record', async () => {
    const { store, provider, undo } = await refusing()
    const { $id } = await provider.create('Tag', undefined, {})
    const relating = provider.relate('Person', 'ann', 'likes', 'Tag', $id as string)
    await expect(relating).rejects.toThrow('not allowed')
    expect(await store.hasRelation('Person', 'ann', 'likes', 'Tag', $id as string)).toBe(true)
    expect((await undo(new Error('not allowed'))).message).toBe('not allowed')
    expect(await store.hasRelation('Person', 'ann', 'likes', 'Tag', $id as string)).toBe(false)
  })

  it('is named if it was stored between records that were there before', async () => {
    const { store, provider, undo } = await refusing()
    const relating = provider.relate('Person', 'ann', 'likes', 'Person', 'bob')
    await expect(relating).rejects.toThrow('not allowed')
    expect((await undo(new Error('not allowed'))).message).toBe(
      'not allowed. Could not undo: Person/ann.likes'
    )
    expect(await store.related('Person', 'ann', 'likes')).toHaveLength(1)
  })

  it.each([true, false])(
    'is not named if nothing was stored, with hasRelation(): %s',
    async (has) => {
      const store = new MemoryProvider()
      if (!has) Object.assign(store, { hasRelation: undefined })
      const { provider, undo } = recordWrites(store)
      const { $id } = await provider.create('Tag', undefined, {})
      for (const [relation, metadata] of [
        ['no spaces', undefined],
        ['likes', JSON.parse('{"__proto__":{}}')],
      ]) {
        const relating = provider.relate('Tag', $id as string, relation, 'Tag', 'other', metadata)
        await expect(relating).rejects.toBeInstanceOf(ValidationError)
      }
      expect((await undo(new Error('refused'))).message).toBe('refused')
    }
  )

  it('keeps its own error if the store cannot say whether it was stored', async () => {
    const { store, provider, undo } = await refusing()
    const { $id } = await provider.create('Tag', undefined, {})
    vi.spyOn(store, 'hasRelation').mockRejectedValue(new Error('offline'))
    const relating = provider.relate('Tag', $id as string, 'likes', 'Person', 'ann')
    await expect(relating).rejects.toThrow('not allowed')
    expect((await undo(new Error('not allowed'))).message).toContain(`Tag/${$id}.likes`)
  })
})
