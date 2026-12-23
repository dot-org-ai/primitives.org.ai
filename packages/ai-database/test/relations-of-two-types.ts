/** What a provider does with relations if it can hold two records with the same id, of two types */
import { expect } from 'vitest'
import type { ClickHouseProvider } from '../src/ch-adapter.js'
import type { DBProvider } from '../src/schema/provider.js'
import type { DBProviderSVO } from '../src/db-provider-port.js'
import { createEntityOperations, writeRelations } from '../src/schema/entity-operations.js'
import { generateId, recordWrites } from '../src/schema/recorded-writes.js'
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

/** unrelate() deletes the relation that hasRelation() finds, also with the wrong type of a union */
export async function unrelatesWithTheWrongType(store: DBProvider): Promise<void> {
  await store.create('Job', 'j', {})
  for (const id of ['s', 't']) await store.create('Tool', id, {})
  for (const id of ['s', 't']) await store.relate('Job', 'j', 'main', 'Tool', id)
  await store.unrelate('Job', 'j', 'main', 'Skill', 't')
  expect(await relatedTo(store, 'j', 'main')).toEqual(['Tool/s'])
  expect(await store.hasRelation?.('Job', 'j', 'main', 'Tool', 't')).not.toBe(true)
}

/** For providers that can hold two records with the same id: unrelate() keeps that of the other */
export async function unrelatesOnlyTheType(store: DBProvider): Promise<void> {
  await store.create('Job', 'j', {})
  for (const type of ['Skill', 'Tool']) await store.create(type, 't', {})
  await store.relate('Job', 'j', 'main', 'Tool', 't')
  await store.unrelate('Job', 'j', 'main', 'Skill', 't')
  expect(await relatedTo(store, 'j', 'main')).toEqual(['Tool/t'])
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
  const both = ['Job-needs-j-x to Skill', '_Job-needs-1-j-Tool-x to Tool']
  expect(await edges()).toEqual(both)
  // The Edges outlive the record. A new one finds them, whatever the order of its targets.
  await store.delete('Job', 'j')
  await db.Job.create('j', { needsHint: ['two', 'one'] })
  expect(await edges()).toEqual(both)

  // Edges from before: the second target had none
  await store.delete('Job', 'j')
  await store.delete('Edge', '_Job-needs-1-j-Tool-x')
  await db.Job.create('j', { needsHint: ['two', 'one'] })
  expect(await edges()).toEqual(both)

  // An Edge that names the wrong type of a union is still that of the relation
  const wrong = { from: 'Job', name: 'needs', to: 'Skill', fromId: 'k', toId: 'y' }
  await store.create('Edge', 'Job-needs-k-y', wrong)
  await store.create('Tool', 'y', { name: 'three' })
  await db.Job.create('k', { needsHint: ['three'] })
  expect(await edges()).toEqual([both[0], 'Job-needs-k-y to Skill', both[1]])

  // The id of a target can look like an id with a type, whatever comes first
  await store.create('Skill', 'x-Tool', { name: 'four' })
  for (const [id, ...needsHint] of [
    ['l', 'four', 'one', 'two'],
    ['m', 'one', 'two', 'four'],
    ['n', 'two', 'four', 'one'],
  ]) {
    await db.Job.create(id!, { needsHint })
    const own = (await store.list('Edge')).filter((edge) => edge['fromId'] === id)
    expect(own.map((edge) => `${edge['to']}/${edge['toId']}`).sort()).toEqual([
      ...['Skill/x', 'Skill/x-Tool', 'Tool/x'],
    ])
  }

  // Parts of an id can hold the separator too
  const link = (type: string, id: string, fieldName: string, targetId: string) =>
    writeRelations(store, type, id, [], [{ fieldName, targetType: 'Skill', targetId }], '_')
  const count = (await edges()).length
  await link('Job', 'a', 'main_needs', 'x')
  await link('Job_main', 'a', 'needs', 'x')
  await link('Job', 'a_b', 'main', 'c')
  await link('Job', 'a', 'main', 'b_c')
  expect(await edges()).toHaveLength(count + 4)

  // Undo leaves none behind
  const { provider, undo } = recordWrites(store)
  const before = await edges()
  const targets = ['Skill', 'Tool'].map((targetType) => ({
    ...{ fieldName: 'needs', targetType, targetId: 'x' },
  }))
  await writeRelations(provider, 'Job', 'o', [], targets, '_')
  expect(await edges()).toHaveLength(before.length + 2)
  await undo(new Error('disk full'))
  expect(await edges()).toEqual(before)
}

const jobs = (store: DBProvider) =>
  dynamicDB(
    {
      Job: { main: '~>Skill|Tool?', needs: ['~>Skill|Tool'] },
      Skill: { name: 'string' },
      Tool: { name: 'string' },
    },
    { provider: store, aiGeneration: { enabled: false } }
  ).db

const relatedTo = async (store: DBProvider, id: string, verb: string) =>
  (await store.related('Job', id, verb)).map((row) => `${row['$type']}/${row['$id']}`).sort()

/** create() stores which type of a union has the record with a given id */
export async function storesTheTypeOfAGivenId(store: DBProvider): Promise<void> {
  const db = jobs(store)
  await store.create('Tool', 't', { name: 'Saw' })
  await db.Job.create('j', { main: 't', needs: ['t', 'later'] })
  const job = await store.get('Job', 'j')
  expect(job).toMatchObject({ main$matchedType: 'Tool', needs$matchedTypes: ['Tool', null] })
  const edges = (await store.list('Edge')).map((edge) => `${edge['name']} ${edge['to']}`)
  expect(edges.sort()).toEqual(['main Tool', 'needs Skill', 'needs Tool'])
  expect(await relatedTo(store, 'j', 'main')).toEqual(['Tool/t'])

  // No record has the id yet, so the type stays open
  await db.Job.create('k', { main: 'later' })
  expect(await store.get('Job', 'k')).not.toHaveProperty('main$matchedType')
  await store.create('Tool', 'later', { name: 'Axe' })
  expect(await (await db.Job.get('k'))!['main']).toMatchObject({ $type: 'Tool', name: 'Axe' })
}

/** For providers that can hold two records with the same id, of two types */
export async function keepsTheTypeOfAGivenId(store: DBProvider): Promise<void> {
  const db = jobs(store)
  const main = async (id: string) => (await (await db.Job.get(id))!['main']) as unknown
  await store.create('Tool', 't', { name: 'Saw' })
  await db.Job.create('j', { main: 't', needs: ['t'] })

  // A record of the first type that comes later does not take the relation over
  await store.create('Skill', 't', { name: 'Sawing' })
  expect(await relatedTo(store, 'j', 'main')).toEqual(['Tool/t'])
  expect(await relatedTo(store, 'j', 'needs')).toEqual(['Tool/t'])
  expect(await main('j')).toMatchObject({ name: 'Saw' })

  // Both have the id: the first type of the union, unless the caller names one
  await db.Job.create('first', { main: 't' })
  expect(await relatedTo(store, 'first', 'main')).toEqual(['Skill/t'])
  await db.Job.create('named', { main: 't', main$matchedType: 'Tool' })
  expect(await relatedTo(store, 'named', 'main')).toEqual(['Tool/t'])

  // The relation goes with the record, and does not show one of an unrelated type
  await store.create('Team', 't', {})
  await store.delete('Skill', 't')
  await store.delete('Tool', 't')
  expect(await relatedTo(store, 'j', 'main')).toEqual([])
  expect(await relatedTo(store, 'first', 'main')).toEqual([])
}

/** Relations from before name the first type of a union, whatever type the record has */
export async function findsRelationsWithTheWrongType(store: DBProvider): Promise<void> {
  await store.create('Tool', 't', { name: 'Saw' })
  await store.create('Job', 'j', {})
  await store.relate('Job', 'j', 'main', 'Skill', 't')
  const { provider, undo } = recordWrites(store)
  await provider.relate('Job', 'j', 'main', 'Tool', 't')
  expect(await relatedTo(store, 'j', 'main')).toEqual(['Tool/t'])
  // It was there before, so it stays
  await undo(new Error('disk full'))
  expect(await relatedTo(store, 'j', 'main')).toEqual(['Tool/t'])
  await store.unrelate('Job', 'j', 'main', 'Tool', 't')
  expect(await relatedTo(store, 'j', 'main')).toEqual([])
}

/** A list that is resolved first keeps the type that each hint found */
export async function keepsTheTypesOfAResolvedList(store: DBProvider): Promise<void> {
  const db = jobs(store)
  await store.create('Skill', 'x', { name: 'one' })
  await store.create('Tool', 'x', { name: 'two' })
  const draft = await db.Job.draft({ needsHint: ['two', 'one'] })
  const { needs, needs$matchedTypes } = await db.Job.resolve(draft)
  expect(needs$matchedTypes).toEqual(['Tool', 'Skill'])
  await db.Job.create('j', { needs, needs$matchedTypes })
  expect(await relatedTo(store, 'j', 'needs')).toEqual(['Skill/x', 'Tool/x'])

  // createEntityOperations() creates through resolve()
  const schema = db.$schema
  const operations = createEntityOperations<Record<string, unknown>>(
    'Job',
    schema.entities.get('Job')!,
    schema
  )
  await operations.create('k', { needsHint: ['two', 'one'] })
  expect(await relatedTo(store, 'k', 'needs')).toEqual(['Skill/x', 'Tool/x'])
}

/** An object in place of an id is refused as such, also where a creation looks for the relation */
export async function refusesAnObjectAsId(store: DBProvider): Promise<void> {
  const id = { id: 'x' } as unknown as string
  const { provider } = recordWrites(store)
  const wrong: Array<Parameters<DBProvider['relate']>> = [
    ['Job', 'j', 'main', 'Tool', id],
    ['Job', id, 'main', 'Tool', 't'],
  ]
  for (const [fromType, fromId, relation, toType, toId] of wrong) {
    const ends = [fromType, fromId, relation, toType, toId] as const
    const error = expect.objectContaining({
      name: 'ValidationError',
      message: expect.stringContaining('must be a string'),
    })
    await expect(provider.relate(...ends)).rejects.toEqual(error)
    await expect(store.hasRelation!(...ends)).rejects.toEqual(error)
  }

  // Nothing was stored, so undo has nothing to report
  const { db } = dynamicDB(
    { Job: { needs: ['~>Skill'] }, Skill: { name: 'string' } },
    { provider: store, aiGeneration: { enabled: false } }
  )
  const failure = await db.Job.create({ needs: [id] }).catch((error: Error) => error.message)
  expect(failure).toContain('must be a string')
  expect(failure).not.toContain('Could not undo')
}

/** Another id in a field of a union has another type. `->` and `~>` store it in the same way. */
async function followsAChange(store: DBProvider, operator: '->' | '~>'): Promise<void> {
  for (const [id, name] of Object.entries({ sql: 'SQL', java: 'Java' })) {
    await store.create('Skill', id, { name })
  }
  await store.create('Tool', 'saw', { name: 'Saw' })

  const { db } = dynamicDB(
    {
      Job: { main: `${operator}Skill|Tool?`, needs: [`${operator}Skill|Tool`] },
      Skill: { name: 'string' },
      Tool: { name: 'string' },
    },
    { provider: store, aiGeneration: { enabled: false } }
  )
  const jobs = db.Job
  const id = 'j'
  /** What a read gives, and the types that are stored */
  const read = async () => {
    const job = (await jobs.get(id))!
    const main = (await job['main']) as { name: string } | null
    const needs = (await job['needs']) as Array<{ name: string }>
    const row = (await store.get('Job', id))!
    return [main?.name, needs.map(({ name }) => name), row['main$matchedType'] ?? null].concat([
      (row['needs$matchedTypes'] as string[] | null) ?? null,
    ])
  }

  await jobs.create(id, { main: 'sql', needs: ['sql'] })
  expect(await read()).toEqual(['SQL', ['SQL'], 'Skill', ['Skill']])
  for (const write of ['update', 'upsert'] as const) {
    await jobs[write](id, { main: 'saw', needs: ['saw', 'sql'] })
    expect(await read()).toEqual(['Saw', ['Saw', 'SQL'], 'Tool', ['Tool', 'Skill']])
    // Another order, and then a shorter list
    await jobs[write](id, { needs: ['sql', 'java', 'saw'] })
    expect(await read()).toEqual([
      'Saw',
      ['SQL', 'Java', 'Saw'],
      'Tool',
      ['Skill', 'Skill', 'Tool'],
    ])
    await jobs[write](id, { needs: ['saw'] })
    expect(await read()).toEqual(['Saw', ['Saw'], 'Tool', ['Tool']])
    // Other fields leave them as they are
    await jobs[write](id, { title: 'Carpenter' })
    expect(await read()).toEqual(['Saw', ['Saw'], 'Tool', ['Tool']])
    await jobs[write](id, { main: null, needs: [] })
    expect(await read()).toEqual([undefined, [], null, []])
    await jobs[write](id, { main: 'sql', needs: ['sql'] })
    expect(await read()).toEqual(['SQL', ['SQL'], 'Skill', ['Skill']])
  }

  // No record has the id yet, so the type stays open
  await jobs.update(id, { main: 'later', needs: ['saw', 'later'] })
  expect(await read()).toEqual([undefined, ['Saw'], null, ['Tool', null]])
  await store.create('Tool', 'later', { name: 'Axe' })
  expect((await read()).slice(0, 2)).toEqual(['Axe', ['Saw', 'Axe']])

  // A row from before, whose stored types did not follow the ids. A list with another number of
  // types reads correctly. Otherwise the ids, given once more, correct it.
  await store.update('Job', id, {
    ...{ main: 'saw', main$matchedType: 'Skill' },
    ...{ needs: ['saw', 'sql'], needs$matchedTypes: ['Skill'] },
  })
  expect((await read())[1]).toEqual(['Saw', 'SQL'])
  await jobs.update(id, { main: 'saw', needs: ['saw', 'sql'] })
  expect(await read()).toEqual(['Saw', ['Saw', 'SQL'], 'Tool', ['Tool', 'Skill']])

  // upsert() that creates the record
  await jobs.upsert('new', { main: 'saw', needs: ['saw', 'sql'] })
  expect(await store.get('Job', 'new')).toMatchObject({
    ...{ main$matchedType: 'Tool', needs$matchedTypes: ['Tool', 'Skill'] },
  })
}

export const followsAChangedReference = (store: DBProvider) => followsAChange(store, '->')
export const followsAChangedMatch = (store: DBProvider) => followsAChange(store, '~>')

/** `{ ...record, field: id }` is the usual way to change a record, and holds the types from before */
export async function updatesFromACopy(store: DBProvider): Promise<void> {
  await store.create('Skill', 'sql', { name: 'SQL' })
  await store.create('Tool', 'saw', { name: 'Saw' })
  const { db } = dynamicDB(
    {
      Team: { name: 'string', jobs: ['<-Job.team'] },
      Job: {
        ...{ title: 'string', team: '->Team?', none: '->Team?' },
        ...{ main: '~>Skill|Tool?', exact: '->Skill|Tool?' },
        ...{ needs: ['~>Skill|Tool'], uses: ['->Skill|Tool'] },
      },
      Skill: { name: 'string' },
      Tool: { name: 'string' },
    },
    { provider: store, aiGeneration: { enabled: false } }
  )
  await store.create('Team', 'red', { name: 'Red' })
  const both = ['sql', 'saw']
  const first = { team: 'red', main: 'sql', exact: 'sql', needs: ['sql'], uses: both }
  const schema = db.$schema
  const standalone = createEntityOperations<Record<string, unknown>>(
    'Job',
    schema.entities.get('Job')!,
    schema
  )

  for (const [id, jobs] of [
    ['j', db.Job],
    ['k', standalone],
  ] as const) {
    await db.Job.create(id, { title: 'a', ...first })
    const change = async (data: Record<string, unknown>, write: 'update' | 'upsert' = 'update') => {
      const job = (await jobs.get(id)) as Record<string, unknown>
      await jobs[write](id, { ...job, ...data })
      return store.get('Job', id)
    }
    const types = {
      ...{ main$matchedType: 'Skill', exact$matchedType: 'Skill' },
      ...{ needs$matchedTypes: ['Skill'], uses$matchedTypes: ['Skill', 'Tool'] },
    }
    // References that did not change stay as they are, and one that is not set stays so
    const row = await change({ title: 'b' })
    expect(row).toMatchObject({ title: 'b', ...first, ...types })
    expect(row!['none'] ?? null).toBeNull()

    expect(await change({ main: 'saw' })).toMatchObject({
      ...{ ...first, ...types, main: 'saw', main$matchedType: 'Tool' },
    })
    expect(await change({ exact: 'saw', needs: ['saw', 'sql'] }, 'upsert')).toMatchObject({
      ...{ exact: 'saw', exact$matchedType: 'Tool' },
      ...{ needs: ['saw', 'sql'], needs$matchedTypes: ['Tool', 'Skill'] },
    })
    // Of the same length, in another order, and shorter
    expect(await change({ needs: both, uses: ['saw'] })).toMatchObject({
      ...{ needs$matchedTypes: ['Skill', 'Tool'], uses$matchedTypes: ['Tool'] },
    })
    const job = (await db.Job.get(id))!
    const needs = [...(job['needs'] as unknown[])].reverse()
    expect(await change({ needs })).toMatchObject({
      ...{ needs: ['saw', 'sql'], needs$matchedTypes: ['Tool', 'Skill'] },
    })
    expect(((await job['main']) as { name: string }).name).toBe('Saw')

    // No record has the id, so the type that was passed stays. One that differs always counts.
    expect(await change({ main: 'later' })).toMatchObject({ main$matchedType: 'Tool' })
    expect(await change({ main: 'later', main$matchedType: 'Skill' })).toMatchObject({
      main$matchedType: 'Skill',
    })
    expect(await change({ main: null })).toMatchObject({ main: null, main$matchedType: null })
  }

  // The jobs of a team are not stored in it
  await db.Team.update('red', { ...(await db.Team.get('red'))!, name: 'Blue' })
  const team = (await store.get('Team', 'red'))!
  expect(team).toMatchObject({ name: 'Blue' })
  expect(team).not.toHaveProperty('jobs')
}

/** For providers that can hold two records with the same id, of two types */
export async function keepsTheTypesOnUpdate(store: DBProvider): Promise<void> {
  const db = jobs(store)
  await store.create('Skill', 'x', { name: 'one' })
  await store.create('Tool', 'x', { name: 'two' })
  await store.create('Skill', 'y', { name: 'three' })
  const types = async () => {
    const row = (await store.get('Job', 'j'))!
    return [row['main$matchedType'], row['needs$matchedTypes']]
  }
  await db.Job.create('j', {
    ...{ main: 'x', main$matchedType: 'Tool' },
    ...{ needs: ['x', 'x'], needs$matchedTypes: ['Tool', 'Skill'] },
  })
  // An id that was there before keeps its type
  await db.Job.update('j', { main: 'x', needs: ['y', 'x', 'x'] })
  expect(await types()).toEqual(['Tool', ['Skill', 'Tool', 'Skill']])
  // A new one gets the first type of the union, unless the caller names one
  await db.Job.update('j', { main: 'y', needs: ['y'] })
  await db.Job.update('j', { main: 'x', needs: ['x'] })
  expect(await types()).toEqual(['Skill', ['Skill']])
  await db.Job.update('j', { main: 'x', main$matchedType: 'Tool' })
  await db.Job.update('j', { needs: ['x'], needs$matchedTypes: ['Tool'] })
  expect(await types()).toEqual(['Tool', ['Tool']])

  // The stored type can be meant for a new id too, so a record of that type wins
  await store.create('Tool', 'y', { name: 'four' })
  await db.Job.update('j', { ...(await db.Job.get('j'))!, main: 'y', needs: ['y'] })
  expect(await types()).toEqual(['Tool', ['Tool']])
}

/** The id of an Edge is built from those of both records, and can be longer than an id may be */
export async function writesEdgesOfLongIds(store: DBProvider): Promise<void> {
  const db = jobs(store)
  const targets = ['a', 'b'].map((end) => 's'.repeat(499) + end)
  for (const id of targets) await store.create('Skill', id, { name: id.slice(-1) })
  const edges = async () =>
    (await store.list('Edge'))
      .filter((edge) => edge['name'] === 'needs')
      .map((edge) => String(edge['toId']).slice(-1))
      .sort()
  const job = await db.Job.create({ needs: targets })
  expect(await edges()).toEqual(['a', 'b'])
  await store.delete('Job', job.$id)
  await db.Job.create(job.$id, { needs: targets })
  expect(await edges()).toEqual(['a', 'b'])

  const { provider, undo } = recordWrites(store)
  const relations = targets.map((targetId) => ({
    ...{ fieldName: 'needs', targetType: 'Skill', targetId },
  }))
  await writeRelations(provider, 'Job', generateId(provider), [], relations, '_')
  expect(await edges()).toHaveLength(4)
  expect((await undo(new Error('disk full'))).message).toBe('disk full')
  expect(await edges()).toHaveLength(2)
}

/** Earlier versions stored an Edge under its long id, in the stores that accept one */
export async function findsTheEdgeOfALongId(store: DBProvider): Promise<void> {
  const long = 's'.repeat(500)
  await store.create('Skill', long, {})
  for (const id of ['old-', 'old_', 'other-', 'other_']) await store.create('Job', id, {})
  const edgesOf = async (id: string) =>
    (await store.list('Edge')).filter((edge) => edge['fromId'] === id).map(({ $id }) => $id)
  const write = (id: string, separator: '-' | '_') => {
    const relation = { fieldName: 'needs', targetType: 'Skill', targetId: long }
    return writeRelations(store, 'Job', id, [], [relation], separator)
  }
  for (const separator of ['-', '_'] as const) {
    const id = `old${separator}`
    const edgeId = ['Job', 'needs', id, long].join(separator)
    const edge = { from: 'Job', name: 'needs', to: 'Skill', fromId: id, toId: long }
    await store.create('Edge', edgeId, edge)
    await write(id, separator)
    expect(await edgesOf(id)).toEqual([edgeId])
    // The long id can belong to the Edge of another relation
    const other = `other${separator}`
    const taken = ['Job', 'needs', other, long].join(separator)
    await store.create('Edge', taken, { ...edge, name: 'main', fromId: other })
    for (let i = 0; i < 2; i++) await write(other, separator)
    expect(await edgesOf(other)).toHaveLength(2)
  }
}
