/** What a provider does with relations if it can hold two records with the same id, of two types */
import { expect } from 'vitest'
import type { DBProvider } from '../src/schema/provider.js'
import { recordWrites } from '../src/schema/recorded-writes.js'
import { dynamicDB } from './utils/dynamic-db.js'

export async function tellsTypesApart(store: DBProvider): Promise<void> {
  const related = async (type: string, id: string, verb: string) =>
    (await store.related(type, id, verb)).map((row) => `${row['$type']}/${row['$id']}`).sort()

  for (const type of ['Company', 'Person', 'Team']) await store.create(type, '1', { name: type })
  await store.relate('Company', '1', 'has', 'Person', '1')
  expect(await related('Company', '1', 'has')).toEqual(['Person/1'])

  // To a record of another type with the same id. Undo takes back only that.
  const write = recordWrites(store)
  await write.provider.relate('Company', '1', 'has', 'Team', '1')
  expect(await related('Company', '1', 'has')).toEqual(['Person/1', 'Team/1'])
  expect((await write.undo(new Error('disk full'))).message).toBe('disk full')
  expect(await related('Company', '1', 'has')).toEqual(['Person/1'])

  // From a record of another type with the same id
  const other = recordWrites(store)
  await other.provider.relate('Team', '1', 'has', 'Person', '1')
  expect(await related('Team', '1', 'has')).toEqual(['Person/1'])
  await store.unrelate('Company', '1', 'has', 'Person', '1')
  expect(await related('Company', '1', 'has')).toEqual([])
  expect(await related('Team', '1', 'has')).toEqual(['Person/1'])
  await other.undo(new Error('disk full'))
  expect(await related('Team', '1', 'has')).toEqual([])

  // Through create(), with a union
  await store.create('Skill', 'x', { name: 'one' })
  await store.create('Tool', 'x', { name: 'two' })
  const { db } = dynamicDB(
    { Job: { needs: ['~>Skill|Tool'] }, Skill: { name: 'string' }, Tool: { name: 'string' } },
    { provider: store, aiGeneration: { enabled: false } }
  )
  await db.Job.create('j', { needsHint: ['one', 'two'] })
  expect(await related('Job', 'j', 'needs')).toEqual(['Skill/x', 'Tool/x'])
}

/** create() names the first type of a union, also when the id is of a record of another type */
export async function acceptsTheWrongType(store: DBProvider): Promise<void> {
  const related = async () =>
    (await store.related('Job', 'j', 'main')).map((row) => `${row['$type']}/${row['$id']}`)
  await store.create('Job', 'j', {})
  await store.create('Tool', 't', {})
  await store.relate('Job', 'j', 'main', 'Tool', 't')
  const { provider, undo } = recordWrites(store)
  await provider.relate('Job', 'j', 'main', 'Skill', 't')
  expect(await related()).toEqual(['Tool/t'])
  await undo(new Error('disk full'))
  expect(await related()).toEqual(['Tool/t'])
}
