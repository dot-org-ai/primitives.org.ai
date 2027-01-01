/** What search() and an export with a query find, on every provider. */
import { expect, it } from 'vitest'
import type { DigitalObjectsProvider, ThingSearchOptions } from '../src/types.js'

const LONG = 'An unusually long title that nobody would ever type into a box, twice'

/** A query, texts that contain it, and texts that do not */
const CASES: Record<string, [query: string, found: string[], other: string[]]> = {
  'a query of 49 bytes': [LONG.slice(0, 49), [LONG], [LONG.slice(0, 48)]],
  'a query of 5,000 characters': ['x'.repeat(5000), ['x'.repeat(5001)], ['x'.repeat(4999)]],
  'wildcards in a long query': [`100%_${LONG}`, [`100%_${LONG}`], [`100 and ${LONG}`]],
  'a percent sign': ['100%', ['100% wool'], ['100 wool']],
  'an underscore': ['a_b', ['a_b'], ['axb']],
  'a star and brackets': ['*[a-z]?', ['*[a-z]?'], ['abc', '*b?']],
  // The text of a backslash and of a quote in JSON has a backslash before it
  'a backslash': ['\\', ['C:\\temp', 'say "hi"'], ['temp']],
  'all of these together': ['%_%\\', ['a%_%\\b'], ['a%_%b', 'xxx\\b']],
  'other case': ['mIxEd', ['MiXeD', 'mixed'], ['mix ed']],
  'other case beyond ASCII': ['\u00c9COLE', ['\u00e9cole', '\u00c9cole'], ['ecole']],
  'text in lower case beyond ASCII': ['stra\u00dfe', ['STRA\u1e9eE', 'Stra\u00dfe'], ['strasse']],
  'a capital sigma': ['\u03a3', ['\u03c3', '\u0391\u03a3\u0391'], ['\u03c2']],
  // The Kelvin sign becomes a plain k
  'an ASCII letter for a sign that becomes it': ['kelvin', ['\u212aelvin', 'KELVIN'], ['elvin']],
  'an emoji': ['\u{1F600}', ['so \u{1F600}'], ['\u{1F601}']],
  'half of an emoji': ['\ud83d', ['so \u{1F600}'], ['\ufffd', 'plain']],
  'an empty query': ['', ['anything', '\u00e9'], []],
}

export function searches(
  run: (work: (provider: DigitalObjectsProvider) => Promise<void>) => Promise<void>,
  { url = false } = {}
) {
  const newNoun = () => `Text${crypto.randomUUID().slice(0, 8)}`

  for (const [name, [query, found, other]] of Object.entries(CASES)) {
    // A URL cannot carry it
    if (url && !query.isWellFormed()) continue
    it(`finds ${name}`, () =>
      run(async (provider) => {
        const noun = newNoun()
        for (const text of [...other, ...found]) await provider.create(noun, { text })
        const texts = (things: { data: unknown }[]) =>
          things.map(({ data }) => (data as { text: string }).text)
        expect(texts(await provider.search(query, { noun }))).toEqual(found)
        expect(texts(await provider.search(query, { noun, orderBy: 'none' }))).toEqual(found)
        const page = await provider.exportPage('things', undefined, { noun, query })
        expect(texts(page.items)).toEqual(found)
      }))
  }

  it('applies the conditions, the order, the offset and the limit to what it finds', () =>
    run(async (provider) => {
      const noun = newNoun()
      const things = Array.from({ length: 60 }, (_, i) => ({
        // Half of the texts have a letter beyond ASCII, and a third do not match
        text: `${i % 2 ? '\u00c9' : 'e'} ${i % 3 ? LONG : 'short'}`,
        n: (i * 7) % 60,
        even: i % 2 === 0,
      }))
      for (const data of things) await provider.create(noun, data)
      await provider.create(newNoun(), things[1])
      const numbers = async (options: ThingSearchOptions) =>
        (await provider.search<{ n: number }>(LONG, { noun, ...options })).map(({ data }) => data.n)
      const found = things.filter((_, i) => i % 3).map(({ n }) => n)
      const sorted = [...found].sort((a, b) => a - b)

      expect(await numbers({})).toEqual(found)
      expect(await numbers({ limit: 5 })).toEqual(found.slice(0, 5))
      expect(await numbers({ limit: 5, offset: 7 })).toEqual(found.slice(7, 12))
      expect(await numbers({ offset: 38 })).toEqual(found.slice(38))
      expect(await numbers({ limit: 0 })).toEqual([])
      expect(await numbers({ orderBy: 'n' })).toEqual(sorted)
      for (const limit of [1, 3, 5])
        expect(await numbers({ orderBy: 'n', limit, offset: 2 })).toEqual(
          sorted.slice(2, 2 + limit)
        )
      expect(await numbers({ orderBy: 'n', order: 'desc', limit: 4 })).toEqual(
        [...sorted].reverse().slice(0, 4)
      )
      // Equal ones stay in the order of creation
      expect(await numbers({ orderBy: 'even', limit: 3 })).toEqual(
        things
          .filter(({ even }, i) => !even && i % 3)
          .map(({ n }) => n)
          .slice(0, 3)
      )
      expect(await numbers({ where: { even: true } })).toEqual(
        things.filter(({ even }, i) => even && i % 3).map(({ n }) => n)
      )
    }))
}
