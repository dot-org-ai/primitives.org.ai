import { expect, it } from 'vitest'
import { MemoryProvider } from '../src/memory-provider.js'
import type { DBProvider } from '../src/schema/provider.js'
import { generateId, recordWrites } from '../src/schema/recorded-writes.js'

/** A store that makes predictable ids, replaces a record with the same id and has no undoCreate() */
function careless(ids: string[]): DBProvider {
  const store = new MemoryProvider()
  return {
    get: (type, id) => store.get(type, id),
    delete: (type, id) => store.delete(type, id),
    async create(type: string, id: string | undefined, data: Record<string, unknown>) {
      if (id) await store.delete(type, id)
      return store.create(type, id ?? ids.shift(), data)
    },
  } as DBProvider
}

it('does not take an id for new because it contains an id that the provider made', async () => {
  const store = careless(['customers-of-2026-north'])
  await store.create('Team', 'customers-of-2026-north-east', { name: 'Original' })

  const { provider } = recordWrites(store)
  await provider.create('Team', undefined, {})
  await expect(provider.create('Team', 'customers-of-2026-north-east', {})).rejects.toThrow(
    /already exists/
  )
  expect(await store.get('Team', 'customers-of-2026-north-east')).toMatchObject({
    name: 'Original',
  })
})

it('takes back records with a generated id, an id built from one, or an id of the provider', async () => {
  const store = careless(['short'])
  const { provider, undo } = recordWrites(store)
  const id = generateId(provider)
  const ids = [id, `Team_${id}_ann`, 'short']
  await provider.create('Team', id, {})
  await provider.create('Team', `Team_${id}_ann`, {})
  await provider.create('Team', undefined, {})

  expect((await undo(new Error('disk full'))).message).toBe('disk full')
  expect(await Promise.all(ids.map((each) => store.get('Team', each)))).toEqual([null, null, null])
})
