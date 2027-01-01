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
 * What `~>` and `<~` of every provider must link without semantic search: a record with a name equal
 * to the hint, or with any declared text equal to it if its type has no name, and no other.
 */
export async function linksEqualText(
  withSearch: DBProvider,
  createMany: (type: string, rows: Rows) => Promise<unknown> = async (type, rows) => {
    // The order counts within a few, not within many. One by one, those take most of the time
    const size = rows.length < 100 ? 1 : 50
    for (let start = 0; start < rows.length; start += size) {
      const part = rows.slice(start, start + size)
      await Promise.all(part.map(({ id, data }) => withSearch.create(type, id, data)))
    }
  }
) {
  const provider = withoutSemanticSearch(withSearch)
  const { db } = dynamicDB(
    {
      Country: { name: 'string', note: 'string?', population: 'number?' },
      Skill: { name: 'string', notes: 'What is it good for?', tags: ['string?'] },
      Cat: { name: 'string' },
      Book: { title: 'What is it called?', label: 'string?', topic: 'string' },
      Note: { name: ['string?'], text: 'string', about: 'string?' },
      Trip: {
        to: '~>Country?',
        required: '~>Country',
        via: ['~>Country'],
        seen: '<~Country',
        list: ['<~Country|Skill'],
      },
      Job: { skill: '~>Skill?', any: '~>Skill|Country?', known: '<~Skill|Country' },
      Article: { cat: 'Cat ~>Cat?' },
      Shelf: {
        any: '~>Book|Note?',
        known: '<~Book|Note',
        all: ['<~Book|Note'],
        some: ['~>Book|Note'],
      },
    },
    { provider, aiGeneration: { enabled: false } }
  )
  // Longer than a pattern can be in SQLite, and than what is searched for
  const long = `united 100%_ ${'states of '.repeat(20)}`.trim()
  // Two UTF-16 units each, after one, so that a cut at an even length is within a character
  const han = '\u{20bb7}'.repeat(120)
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
    { id: 'kelvin', data: { name: '300 \u212a' } },
    { id: 'long', data: { name: long.toUpperCase() } },
    { id: 'han', data: { name: `a${han}` } },
  ])
  // So that the next one is younger
  await new Promise((resolve) => setTimeout(resolve, 5))
  await createMany('Country', [{ id: 'aa', data: { name: 'India' } }])
  await createMany('Skill', [
    { id: 'mysql', data: { name: 'MySQL', notes: 'Not suited for Finance', tags: ['SQL'] } },
    { id: 'go', data: { name: 'Go', notes: 'servers', extra: 'SQL', $sourceField: 'Finance' } },
  ])

  const links = async (
    type: 'Trip' | 'Job' | 'Article' | 'Shelf',
    field: string,
    hint?: unknown
  ) => {
    const { $id } = await db[type].create({ [`${field}Hint`]: hint })
    return (await provider.get(type, $id))![field]
  }
  const known = new Set([
    'io',
    'in',
    'ax',
    'gr',
    'jp',
    'quoted',
    'aa',
    'kelvin',
    'long',
    'han',
    'mysql',
    'go',
  ])
  const isNew = (id: unknown) =>
    typeof id === 'string' && !known.has(id) && !/^a\d+$/.test(id) && id.length > 0

  // The older of the two, although both are far behind a thousand names that start with the hint.
  // The adapter of digital-objects does not give the age by itself, so there the id decides.
  const hasAge = (await provider.get('Country', 'in'))!['createdAt'] !== undefined
  const both = hasAge ? ['in', 'aa'] : ['aa', 'in']
  const [india] = both
  expect(await links('Trip', 'to', 'India')).toBe(india)
  expect(await links('Trip', 'required', 'india')).toBe(india)
  expect(await links('Trip', 'seen', '  India ')).toBe(india)
  expect(await links('Trip', 'via', ['India', 'British Indian Ocean Territory'])).toEqual([
    india,
    'io',
  ])
  expect(await links('Trip', 'list', ['Go', 'India'])).toEqual(['go', ...both])

  for (const [hint, id] of [
    ['\u00c5LAND', 'ax'],
    ['\u03b5\u03bb\u03bb\u03ac\u03b4\u03b1', 'gr'],
    ['\u65e5\u672c', 'jp'],
    ['the "land"\nof \\ 100%_', 'quoted'],
    ['300 k', 'kelvin'],
    [long, 'long'],
    [`A${han}`, 'han'],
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

  // Only the name counts if there is one, whatever the other texts and types of a union say
  expect(await links('Job', 'any', 'India')).toBe(india)
  expect(await links('Job', 'known', 'India')).toBe(india)
  await createMany('Skill', [
    { id: 'nabob', data: { name: 'x', notes: 'india' } },
    { id: 'excel', data: { name: 'Excel', notes: 'Finance' } },
  ])
  expect(await links('Job', 'any', 'India')).toBe(india)
  expect(await links('Job', 'known', 'India')).toBe(india)
  expect(await links('Trip', 'list', 'India')).toEqual(both)
  expect(await links('Job', 'known', 'Finance')).toBeUndefined()
  await createMany('Skill', [{ id: 'finance', data: { name: 'Finance', notes: 'money' } }])
  expect(await links('Job', 'skill', 'Finance')).toBe('finance')
  expect(await links('Job', 'known', 'finance')).toBe('finance')
  expect(await links('Trip', 'list', ['Finance'])).toEqual(['finance'])

  // If several types have an equal name, the first one of the union
  await createMany('Skill', [{ id: 'skill-india', data: { name: 'India', notes: 'x' } }])
  expect(await links('Job', 'any', 'India')).toBe('skill-india')
  expect(await links('Job', 'known', 'India')).toBe('skill-india')
  expect(await links('Trip', 'list', 'India')).toEqual([...both, 'skill-india'])

  // `title` and `label` are names too. A list called `name` is not, so all texts of a Note count
  await createMany('Book', [
    { id: 'emma', data: { title: 'Emma', topic: 'Rivers' } },
    { id: 'b2', data: { title: 'B2', label: 'Atlas', topic: 'Emma' } },
  ])
  await createMany('Note', [{ id: 'note', data: { name: ['Emma'], text: 'x', about: 'Rivers' } }])
  for (const field of ['any', 'known']) {
    expect(await links('Shelf', field, 'emma')).toBe('emma')
    expect(await links('Shelf', field, 'atlas')).toBe('b2')
    expect(await links('Shelf', field, 'rivers')).toBe('note')
  }
  for (const field of ['all', 'some']) {
    expect(await links('Shelf', field, ['Emma', 'Rivers'])).toEqual(['emma', 'note'])
  }

  // The prompt of the field, `Cat`, is not looked for
  await createMany('Cat', [{ id: 'cat', data: { name: 'Cat' } }])
  const cats = [await links('Article', 'cat'), await links('Article', 'cat')]
  expect(new Set(['cat', ...cats]).size).toBe(3)
}
