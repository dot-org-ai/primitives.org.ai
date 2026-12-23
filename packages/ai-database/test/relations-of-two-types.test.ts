import { describe, it } from 'vitest'
import { createDigitalObjectsProvider, createMemoryProvider } from '../src/index.js'
import { createRDBAdapter } from '../src/rdb-provider-adapter.js'
import {
  acceptsTheWrongType,
  deletesOnlyItsRelations,
  keepsOneEdgePerRelation,
  keepsTheTypeOfAGivenId,
  keepsTheTypesOfAResolvedList,
  refusesAnObjectAsId,
  storesTheTypeOfAGivenId,
  tellsTypesApart,
} from './relations-of-two-types.js'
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

describe.each(rdbBackends)('RDB ($name)', ({ create }) => {
  it('accepts the wrong type of a union', () => acceptsTheWrongType(createRDBAdapter(create())))
  it('stores the type of a given id', () => storesTheTypeOfAGivenId(createRDBAdapter(create())))
})
