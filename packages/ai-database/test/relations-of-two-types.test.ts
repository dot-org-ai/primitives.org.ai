import { describe, expect, it, vi } from 'vitest'
import { createDigitalObjectsProvider, createMemoryProvider } from '../src/index.js'
import { createRDBAdapter } from '../src/rdb-provider-adapter.js'
import { writeRelations } from '../src/schema/entity-operations.js'
import {
  acceptsTheWrongType,
  deletesOnlyItsRelations,
  findsTheEdgeOfALongId,
  followsAChangedMatch,
  followsAChangedReference,
  keepsOneEdgePerRelation,
  keepsTheTypeOfAGivenId,
  keepsTheTypesOfAResolvedList,
  keepsTheTypesOnUpdate,
  refusesAnObjectAsId,
  storesTheTypeOfAGivenId,
  tellsTypesApart,
  updatesFromACopy,
  writesEdgesOfLongIds,
} from './relations-of-two-types.js'
import { dynamicDB } from './utils/dynamic-db.js'
import { rdbBackends } from './utils/rdb-backends.js'

it('MemoryProvider tells the types of relations apart', () =>
  tellsTypesApart(createMemoryProvider()))

it('MemoryProvider deletes only the relations of the record', () =>
  deletesOnlyItsRelations(createMemoryProvider()))

it('MemoryProvider keeps one Edge per relation', () =>
  keepsOneEdgePerRelation(createMemoryProvider()))

it('MemoryProvider keeps the type of a given id', () =>
  keepsTheTypeOfAGivenId(createMemoryProvider()))

it('MemoryProvider keeps the types of a resolved list', () =>
  keepsTheTypesOfAResolvedList(createMemoryProvider()))

it('MemoryProvider refuses an object as an id', () => refusesAnObjectAsId(createMemoryProvider()))

it('MemoryProvider stores the type of a given id', () =>
  storesTheTypeOfAGivenId(createMemoryProvider()))

it('MemoryProvider accepts the wrong type of a union', () =>
  acceptsTheWrongType(createMemoryProvider()))

it('the digital-objects provider accepts the wrong type of a union', async () => {
  const provider = createDigitalObjectsProvider()
  // related() filters by the type of the target here
  const related = provider.related.bind(provider)
  provider.related = (_type, id, verb) => related('Tool', id, verb)
  await acceptsTheWrongType(provider)
})

it('the digital-objects provider finds the Edge of a long id', () =>
  findsTheEdgeOfALongId(createDigitalObjectsProvider()))

it.each([
  updatesFromACopy,
  followsAChangedMatch,
  followsAChangedReference,
  keepsTheTypesOnUpdate,
  updatesFromACopy,
  writesEdgesOfLongIds,
])('MemoryProvider %o', (check) => check(createMemoryProvider()))

it('looks up the types of a long list in parallel, with a limit', async () => {
  const store = createMemoryProvider()
  const ids = Array.from({ length: 100 }, (_, i) => `t${i}`)
  for (const id of ids) await store.create('Tool', id, {})
  const get = store.get.bind(store)
  let running = 0
  let most = 0
  let count = 0
  store.get = async (type, id) => {
    if (type === 'Skill' || type === 'Tool') count++
    most = Math.max(most, ++running)
    await new Promise((resolve) => setTimeout(resolve, 1))
    running--
    return get(type, id)
  }
  const { db } = dynamicDB(
    { Job: { needs: ['~>Skill|Tool'] }, Exact: { needs: ['->Skill|Tool'] }, Skill: {}, Tool: {} },
    { provider: store, aiGeneration: { enabled: false } }
  )
  const needs = [...ids, ...ids]
  for (const write of [
    () => db.Job.create({ needs }),
    () => db.Exact.create({ needs }),
    () => db.Job.upsert('l', { needs }),
  ]) {
    most = count = 0
    await write()
    expect(most).toBeGreaterThan(5)
    expect(most).toBeLessThanOrEqual(20)
    // Each id once for each type
    expect(count).toBe(200)
  }
})

it('reads nothing more for a union that did not change', async () => {
  const store = createMemoryProvider()
  await store.create('Tool', 't', {})
  const { db } = dynamicDB(
    { Job: { title: 'string', main: '~>Skill|Tool?' }, Skill: {}, Tool: {} },
    { provider: store, aiGeneration: { enabled: false } }
  )
  await db.Job.create('j', { title: 'a', main: 't' })
  const reads: string[] = []
  const get = store.get.bind(store)
  store.get = (type, id) => {
    reads.push(`${type}/${id}`)
    return get(type, id)
  }
  await db.Job.update('j', { title: 'b' })
  expect(reads).toEqual([])
  await (await db.Job.get('j'))!['main']
  expect(reads).toEqual(['Job/j', 'Tool/t'])
})

describe.each(rdbBackends)('RDB ($name)', ({ create }) => {
  it('accepts the wrong type of a union', () => acceptsTheWrongType(createRDBAdapter(create())))
  it('stores the type of a given id', () => storesTheTypeOfAGivenId(createRDBAdapter(create())))
  it('follows a changed reference', () => followsAChangedReference(createRDBAdapter(create())))
  it('follows a changed match', () => followsAChangedMatch(createRDBAdapter(create())))
  it('writes Edges of long ids', () => writesEdgesOfLongIds(createRDBAdapter(create())))
  it('finds the Edge of a long id', () => findsTheEdgeOfALongId(createRDBAdapter(create())))
  it('updates from a copy', () => updatesFromACopy(createRDBAdapter(create())))
})

it('looks for an Edge of an earlier version only if its id is long', async () => {
  const store = createMemoryProvider()
  const get = vi.spyOn(store, 'get')
  for (const targetId of ['short', 's'.repeat(500)]) {
    const relation = { fieldName: 'needs', targetType: 'Skill', targetId }
    await writeRelations(store, 'Job', 'job', [], [relation, relation], '_')
  }
  // This store refuses the long id, which does not fail the creation
  expect(get.mock.calls).toEqual([['Edge', `Job_needs_job_${'s'.repeat(500)}`]])
  expect(await store.list('Edge')).toHaveLength(2)
})
