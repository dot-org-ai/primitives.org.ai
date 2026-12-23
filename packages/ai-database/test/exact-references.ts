import { expect } from 'vitest'
import type { DBProvider } from '../src/schema/provider.js'
import { dynamicDB } from './utils/dynamic-db.js'

/** The same records without semantic search, which leaves the text search of the provider */
export function withoutSemanticSearch(target: DBProvider): DBProvider {
  return new Proxy(target, {
    has: (_, key) => key !== 'semanticSearch' && key in target,
    get(_, key) {
      const value: unknown = key === 'semanticSearch' ? undefined : Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

type Rows = Array<{ id: string; data: Record<string, unknown> }>

/**
 * What `~>` and `<~` of every provider must link without semantic search: a record with a declared
 * text field equal to the hint, and no other.
 */
export async function linksEqualText(
  withSearch: DBProvider,
  createMany: (type: string, rows: Rows) => Promise<unknown> = async (type, rows) => {
    for (const { id, data } of rows) await withSearch.create(type, id, data)
  }
) {
  const provider = withoutSemanticSearch(withSearch)
  const { db } = dynamicDB(
    {
      Country: { name: 'string', note: 'string?', population: 'number?' },
      Skill: { name: 'string', notes: 'What is it good for?', tags: ['string?'] },
      Cat: { name: 'string' },
      Trip: {
        to: '~>Country?',
        required: '~>Country',
        via: ['~>Country'],
        seen: '<~Country',
        list: ['<~Country|Skill'],
      },
      Job: { skill: '~>Skill?', any: '~>Skill|Country?', known: '<~Skill|Country' },
      Article: { cat: 'Cat ~>Cat?' },
    },
    { provider, aiGeneration: { enabled: false } }
  )
  // Partial matches come first in every order: they are older, and the hint is at their start
  await createMany(
    'Country',
    Array.from({ length: 1050 }, (_, n) => ({
      id: `a${n}`,
      data: { name: `India ${n}`, $sourceField: 'to' },
    }))
  )
  await createMany('Country', [
    { id: 'io', data: { name: 'British Indian Ocean Territory' } },
    { id: 'in', data: { note: 'A long text that comes before the name', name: ' INDIA ' } },
    { id: 'ax', data: { name: 'A\u030aland' } },
    { id: 'gr', data: { name: '\u0395\u03bb\u03bb\u03ac\u03b4\u03b1', population: 10 } },
    { id: 'jp', data: { name: '\u65e5\u672c' } },
    { id: 'quoted', data: { name: 'The "Land"\nof \\ 100%_' } },
  ])
  // So that the next one is younger
  await new Promise((resolve) => setTimeout(resolve, 5))
  await createMany('Country', [{ id: 'aa', data: { name: 'India' } }])
  await createMany('Skill', [
    { id: 'mysql', data: { name: 'MySQL', notes: 'Not suited for Finance', tags: ['SQL'] } },
    { id: 'go', data: { name: 'Go', notes: 'servers', extra: 'SQL', $sourceField: 'Finance' } },
  ])

  const links = async (type: 'Trip' | 'Job' | 'Article', field: string, hint?: unknown) => {
    const { $id } = await db[type].create({ [`${field}Hint`]: hint })
    return (await provider.get(type, $id))![field]
  }
  const known = new Set(['io', 'in', 'ax', 'gr', 'jp', 'quoted', 'aa', 'mysql', 'go'])
  const isNew = (id: unknown) =>
    typeof id === 'string' && !known.has(id) && !/^a\d+$/.test(id) && id.length > 0

  // The older of the two, although both are far behind a thousand names that start with the hint
  expect(await links('Trip', 'to', 'India')).toBe('in')
  expect(await links('Trip', 'required', 'india')).toBe('in')
  expect(await links('Trip', 'seen', '  India ')).toBe('in')
  expect(await links('Trip', 'via', ['India', 'British Indian Ocean Territory'])).toEqual([
    'in',
    'io',
  ])
  expect(await links('Trip', 'list', ['Go', 'India'])).toEqual(['go', 'in', 'aa'])

  for (const [hint, id] of [
    ['\u00c5LAND', 'ax'],
    ['\u03b5\u03bb\u03bb\u03ac\u03b4\u03b1', 'gr'],
    ['\u65e5\u672c', 'jp'],
    ['the "land"\nof \\ 100%_', 'quoted'],
  ]) {
    expect(await links('Trip', 'seen', hint)).toBe(id)
  }

  // A part of a text, an item of a list, an undeclared field, a key, a number, and nothing
  for (const hint of [
    'SQL',
    'Finance',
    'name',
    'notes',
    '$sourceField',
    '10',
    10,
    ' ',
    '',
    undefined,
  ]) {
    expect(await links('Job', 'known', hint)).toBeUndefined()
    const id = await links('Job', 'skill', hint)
    expect(isNew(id), `${String(hint)} linked ${String(id)}`).toBe(true)
  }
  expect(isNew(await links('Trip', 'required', ' '))).toBe(true)
  expect(isNew(await links('Trip', 'required'))).toBe(true)
  expect(((await links('Trip', 'via', [' ', 'Atlantis'])) as unknown[]).map(isNew)).toEqual([
    true,
    true,
  ])
  expect(await links('Trip', 'list', [' ', 'Atlantis'])).toBeUndefined()

  // The first type of a union that has an equal text, whatever the others contain
  expect(await links('Job', 'any', 'India')).toBe('in')
  expect(await links('Job', 'known', 'India')).toBe('in')
  await createMany('Skill', [{ id: 'skill-india', data: { name: 'x', notes: 'india' } }])
  expect(await links('Job', 'any', 'India')).toBe('skill-india')
  expect(await links('Job', 'known', 'India')).toBe('skill-india')

  // The prompt of the field, `Cat`, is not looked for
  await createMany('Cat', [{ id: 'cat', data: { name: 'Cat' } }])
  const cats = [await links('Article', 'cat'), await links('Article', 'cat')]
  expect(new Set(['cat', ...cats]).size).toBe(3)
}
