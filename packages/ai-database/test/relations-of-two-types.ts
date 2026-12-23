/** What a provider does with relations if it can hold two records with the same id, of two types */
import { expect } from 'vitest'
import type { ClickHouseProvider } from '../src/ch-adapter.js'
import type { DBProvider } from '../src/schema/provider.js'
import type { DBProviderSVO } from '../src/db-provider-port.js'
import { writeRelations } from '../src/schema/entity-operations.js'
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

/** delete() takes the relations of the record, and not those of another type with the same id */
export async function deletesOnlyItsRelations(store: DBProvider): Promise<void> {
  const related = async (type: string, id: string) =>
    (await store.related(type, id, 'has')).map((row) => `${row['$type']}/${row['$id']}`).sort()

  for (const type of ['Company', 'Person', 'Team']) await store.create(type, '1', { name: type })
  await store.create('Company', '2', {})
  await store.relate('Company', '2', 'has', 'Person', '1')
  await store.relate('Company', '2', 'has', 'Team', '1')
  await store.relate('Person', '1', 'has', 'Team', '1')
  await store.relate('Team', '1', 'has', 'Company', '2')
  await store.relate('Team', '1', 'has', 'Person', '1')

  expect(await store.delete('Person', '1')).toBe(true)
  expect(await related('Company', '2')).toEqual(['Team/1'])
  expect(await related('Team', '1')).toEqual(['Company/2'])

  // Nothing of the deleted record comes back with a new one
  await store.create('Person', '1', {})
  expect(await related('Company', '2')).toEqual(['Team/1'])
  expect(await related('Team', '1')).toEqual(['Company/2'])
  expect(await related('Person', '1')).toEqual([])
}

/** An action without types belongs to every record with the id, so it goes with the last one */
export async function deletesActionsWithTheLastRecord(
  store: DBProvider & Pick<DBProviderSVO, 'queryActions' | 'recordAction'>
): Promise<void> {
  const verbs = async () => (await store.queryActions()).map(({ verb }) => verb).sort()
  await store.create('Person', '1', {})
  await store.create('Team', '1', {})
  await store.recordAction({ verb: 'approve', subject: '1' })
  await store.recordAction({ verb: 'review', object: '1' })
  await store.relate('Person', '1', 'has', 'Team', '1')
  // A union can name a type that has no record with the id
  await store.relate('Job', 'j', 'main', 'Skill', '1')

  await store.delete('Person', '1')
  expect(await verbs()).toEqual(['approve', 'main', 'review'])
  await store.delete('Team', '1')
  expect(await verbs()).toEqual([])
}

/** vectorSearch() scores a record by its own vector, not by that of another type with the same id */
export async function searchesVectorsOfTheType(store: ClickHouseProvider): Promise<void> {
  await store.create('Person', '1', {})
  await store.create('Team', '1', {})
  await store.upsertEmbedding('Person', '1', [1, 0])
  await store.upsertEmbedding('Team', '1', [0, 1])

  const hits = await store.vectorSearch('Person', [0, 1])
  expect(hits.map(({ entity, score }) => [entity.$type, score])).toEqual([['Person', 0]])
}

/** Every relation of a `~>` field has one Edge, also if two targets have the same id */
export async function keepsOneEdgePerRelation(store: DBProvider): Promise<void> {
  const edges = async () =>
    (await store.list('Edge')).map((edge) => `${edge['$id']} to ${edge['to']}`).sort()
  const { db } = dynamicDB(
    { Job: { needs: ['~>Skill|Tool'] }, Skill: { name: 'string' }, Tool: { name: 'string' } },
    { provider: store, aiGeneration: { enabled: false } }
  )
  await store.create('Skill', 'x', { name: 'one' })
  await store.create('Tool', 'x', { name: 'two' })

  await db.Job.create('j', { needsHint: ['one', 'two'] })
  const both = ['Job-needs-j-x to Skill', 'Job-needs-j-x-Tool to Tool']
  expect(await edges()).toEqual(both)
  // The Edges outlive the record. A new one finds them, whatever the order of its targets.
  await store.delete('Job', 'j')
  await db.Job.create('j', { needsHint: ['two', 'one'] })
  expect(await edges()).toEqual(both)

  // Edges from before: the second target had none
  await store.delete('Job', 'j')
  await store.delete('Edge', 'Job-needs-j-x-Tool')
  await db.Job.create('j', { needsHint: ['two', 'one'] })
  expect(await edges()).toEqual(both)

  // An Edge that names the wrong type of a union is still that of the relation
  const wrong = { from: 'Job', name: 'needs', to: 'Skill', fromId: 'k', toId: 'y' }
  await store.create('Edge', 'Job-needs-k-y', wrong)
  await store.create('Tool', 'y', { name: 'three' })
  await db.Job.create('k', { needsHint: ['three'] })
  expect(await edges()).toEqual([...both, 'Job-needs-k-y to Skill'])

  // The id of a target can look like an id with a type
  await store.create('Skill', 'x-Tool', { name: 'four' })
  await store.delete('Job', 'j')
  await db.Job.create('j', { needsHint: ['one', 'two', 'four'] })
  expect(await edges()).toEqual([
    ...[both[0], 'Job-needs-j-x-Tool to Tool', 'Job-needs-j-x-Tool-Skill to Skill'],
    'Job-needs-k-y to Skill',
  ])

  // Undo leaves none behind
  const { provider, undo } = recordWrites(store)
  const before = await edges()
  const targets = ['Skill', 'Tool'].map((targetType) => ({
    ...{ fieldName: 'needs', targetType, targetId: 'x' },
  }))
  await writeRelations(provider, 'Job', 'l', [], targets, '_')
  expect(await edges()).toHaveLength(before.length + 2)
  await undo(new Error('disk full'))
  expect(await edges()).toEqual(before)
}
