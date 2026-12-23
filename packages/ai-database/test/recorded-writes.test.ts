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
