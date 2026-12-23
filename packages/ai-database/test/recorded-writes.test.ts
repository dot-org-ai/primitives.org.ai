import { expect, it } from 'vitest'
import { MemoryProvider } from '../src/memory-provider.js'
import type { DBProvider } from '../src/schema/provider.js'
import { generateId, recordWrites } from '../src/schema/recorded-writes.js'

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
