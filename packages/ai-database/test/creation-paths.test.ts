/**
 * Compares the two public ways to create a record, on random schemas and inputs:
 * `DB(schema).Type.create()` and `createEntityOperations(type, entity, schema).create()`.
 *
 * Each run records what is stored and related, what the model is asked, and what is thrown. The
 * table at the end lists every kind of difference with the number of runs that show it. A
 * difference that is not in the table is new: fix it, or decide on it and add it.
 *
 * Set CREATION_PATHS_RECORD to a file name to write what the DB() path did in each run. Compare
 * two such files to see what a change does to that path.
 */

import { writeFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  DB,
  configureAIGeneration,
  createEntityOperations,
  createMemoryProvider,
  parseSchema,
  setProvider,
  type DatabaseSchema,
} from '../src/index.js'
import type { DBProvider } from '../src/schema/provider.js'
import { generateObject } from './utils/fixture-model.js'

vi.mock('ai-functions', () => import('./utils/fixture-model.js'))

const RUNS = 400

type Row = Record<string, unknown>

// =============================================================================
// Random schemas and inputs
// =============================================================================

/** mulberry32: the same seed gives the same run on every machine */
function random(seed: number) {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    chance: (p: number) => next() < p,
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!,
  }
}
type Random = ReturnType<typeof random>

const SCALARS = {
  text: 'string',
  maybe: 'string?',
  count: 'number',
  flag: 'boolean',
  tags: ['string'],
  summary: 'Write a summary',
  note: 'Write a note?',
} as const

/** Types refer to later ones only, except where a run asks for a cycle */
const TYPES = ['Root', 'Middle', 'Leaf', 'Other'] as const
const WORDS = ['red', 'green', 'blue', 'amber'] as const
const EXISTING = ['Middle', 'Leaf', 'Other'] as const

interface Creation {
  schema: Record<string, Record<string, unknown>>
  input: Row
}

interface Run extends Creation {
  generation: boolean
  search: 'semantic' | 'text'
}

function reference(r: Random, operator: string, targets: readonly string[]) {
  const prompt = r.chance(0.4) ? 'Which red one? ' : ''
  const first = r.pick(targets)
  const second = targets.find((type) => type !== first)
  const union = second && r.chance(0.25) ? `${first}|${second}` : first
  const definition = `${prompt}${operator}${union}`
  const shape = r.pick(['one', 'optional', 'list'])
  return shape === 'list' ? [definition] : shape === 'optional' ? `${definition}?` : definition
}

function randomRun(seed: number): Creation {
  const r = random(seed)
  const schema: Run['schema'] = {}
  for (const [index, type] of TYPES.entries()) {
    const fields: Record<string, unknown> = { name: 'string' }
    for (const [name, definition] of Object.entries(SCALARS)) {
      if (r.chance(0.3)) fields[name] = definition
    }
    if (r.chance(0.2)) fields['$instructions'] = `Instructions of ${type}`
    if (r.chance(0.15)) fields['$fuzzyThreshold'] = 0.4
    const later = TYPES.slice(index + 1)
    if (later.length > 0) {
      if (r.chance(0.5)) fields['exact'] = reference(r, '->', later)
      if (r.chance(0.5)) fields['fuzzy'] = reference(r, '~>', later)
      if (r.chance(0.5)) fields['ground'] = reference(r, '<~', later)
    }
    if (index > 0 && r.chance(0.3)) fields['back'] = `<-${TYPES[index - 1]}`
    schema[type] = fields
  }
  if (r.chance(0.05)) schema['Leaf']!['cycle'] = '->Middle'

  const input: Row = { name: `root ${r.pick(WORDS)}` }
  for (const [name, definition] of Object.entries(schema['Root']!)) {
    if (name.startsWith('$') || name === 'name') continue
    const list = Array.isArray(definition)
    if (name in SCALARS) {
      if (r.chance(0.5)) {
        const value = name === 'count' ? 7 : name === 'flag' ? true : `given ${name}`
        input[name] = list ? [value] : value
      }
      continue
    }
    const target = String(list ? definition[0] : definition).match(/[>~](\w+)/)![1]!
    if (r.chance(0.25)) {
      const id = `${target}-${r.pick(WORDS)}`
      input[name] = list ? [id] : id
    } else if (r.chance(0.5)) {
      const hints = [r.pick(WORDS), `${r.pick(WORDS)} leaf`, 'unlike the rest']
      input[`${name}Hint`] = list && r.chance(0.5) ? hints : r.pick(hints)
    }
  }
  return { schema, input }
}

// =============================================================================
// One creation, recorded
// =============================================================================

interface Recording {
  error?: string
  root?: Row
  /** Every record by `Type/id` */
  records: Map<string, Row>
  relations: string[]
  asked: string[]
}

/** Scores a record by the share of the query's words that it contains */
const overlap = (query: string, row: Row) => {
  const words = query.toLowerCase().split(/\s+/)
  const text = JSON.stringify(row).toLowerCase()
  return words.filter((word) => text.includes(word)).length / words.length
}

async function store(search: Run['search']) {
  const provider = createMemoryProvider() as unknown as DBProvider & Record<string, unknown>
  for (const type of EXISTING) {
    for (const word of WORDS) {
      // The first type has no green record, so that a union has to go on to the second
      if (type === 'Middle' && word === 'green') continue
      await provider.create(type, `${type}-${word}`, { name: `${word} ${type.toLowerCase()}` })
    }
  }
  const semanticSearch = async (
    type: string,
    query: string,
    { minScore = 0, limit = 10 }: { minScore?: number; limit?: number } = {}
  ) =>
    (await provider.list(type))
      .map((row): Row & { $score: number } => ({ ...row, $score: overlap(query, row) }))
      .filter((row) => row.$score >= minScore)
      .sort((a, b) => b.$score - a.$score)
      .slice(0, limit)
  if (search === 'semantic') return Object.assign(provider, { semanticSearch })
  return new Proxy(provider, {
    has: (target, key) => key !== 'semanticSearch' && key in target,
    get: (target, key) => (key === 'semanticSearch' ? undefined : Reflect.get(target, key)),
  })
}

async function record(run: Run, path: 'DB' | 'standalone'): Promise<Recording> {
  const provider = await store(run.search)
  setProvider(provider)
  generateObject.mockClear()
  configureAIGeneration({ enabled: run.generation })

  const relations: string[] = []
  const relate = provider.relate.bind(provider)
  provider.relate = async (...args) => {
    const [from, fromId, name, to, toId, metadata] = args
    relations.push(`${from}/${fromId} ${name} ${to}/${toId} ${JSON.stringify(metadata ?? {})}`)
    return relate(...args)
  }

  const schema = structuredClone(run.schema) as DatabaseSchema
  let error: string | undefined
  try {
    if (path === 'DB') {
      const db = DB(schema).db as unknown as Record<
        string,
        { create(id: string, data: Row): unknown }
      >
      await db['Root']!.create('root', structuredClone(run.input))
    } else {
      const parsed = parseSchema(schema)
      const operations = createEntityOperations<Row>('Root', parsed.entities.get('Root')!, parsed)
      await operations.create('root', structuredClone(run.input))
    }
  } catch (thrown) {
    error = thrown instanceof Error ? `${thrown.name}: ${thrown.message}` : String(thrown)
  }

  const records = new Map<string, Row>()
  for (const type of TYPES) {
    for (const row of await provider.list(type, { limit: 1000 })) {
      const { createdAt: _created, updatedAt: _updated, $type: _type, ...fields } = row
      records.set(`${type}/${String(row['$id'])}`, fields)
    }
  }
  const root = records.get('Root/root')
  return {
    ...(error !== undefined && { error }),
    ...(root && { root }),
    records,
    relations,
    asked: generateObject.mock.calls.map(([call]) => JSON.stringify(call)),
  }
}

// =============================================================================
// Differences
// =============================================================================

const isExisting = (id: string) => /^\w+-(red|green|blue|amber)$/.test(id)

/** `->`, `->?` or `[->]`, and `union` if the definition names several types */
function kindOf(definition: unknown): string {
  const list = Array.isArray(definition)
  const text = String(list ? definition[0] : definition)
  const operator = text.match(/->|~>|<~|<-/)?.[0]
  if (!operator) return list ? '[string]' : text
  const optional = text.endsWith('?') ? '?' : ''
  const kind = list ? `[${operator}]` : `${operator}${optional}`
  return text.includes('|') ? `${kind} union` : kind
}

/** Replaces the random ids, which name records that only one of the recordings has */
const withoutIds = (text: string) =>
  text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'new')

const describeIds = (value: unknown): string =>
  value == null
    ? 'nothing'
    : [value]
        .flat()
        .map((id) => (isExisting(String(id)) ? 'existing' : 'new'))
        .join('+') || 'empty'

function differences(run: Run, a: Recording, b: Recording): Set<string> {
  const found = new Set<string>()
  if (a.error !== b.error) {
    found.add(`error | ${withoutIds(a.error ?? 'none')} | ${withoutIds(b.error ?? 'none')}`)
    return found
  }

  const compare = (type: string, left: Row, right: Row, where: string) => {
    const schema = run.schema[type]!
    const names = new Set([...Object.keys(left), ...Object.keys(right)])
    for (const name of names) {
      const l = left[name]
      const r = right[name]
      const [field, metadata] = name.startsWith('$') ? ['', name] : name.split('$')
      const definition = schema[field!]
      const kind = definition === undefined ? 'extra field' : kindOf(definition)
      if (metadata || !/->|~>|<~|<-/.test(kind)) {
        if (withoutIds(JSON.stringify(l) ?? '') === withoutIds(JSON.stringify(r) ?? '')) continue
        const what = l === undefined ? 'standalone only' : r === undefined ? 'DB only' : 'differs'
        const key = metadata ? `${field && `${kind} `}$${metadata.replace(/^\$/, '')}` : kind
        found.add(`${where} | ${key} | ${what}`)
        continue
      }
      const [ids, otherIds] = [describeIds(l), describeIds(r)]
      if (ids !== otherIds) {
        found.add(`${where} | ${kind} | ${ids} | ${otherIds}`)
        continue
      }
      for (const [index, id] of [l].flat().entries()) {
        const otherId = [r].flat()[index]
        if (isExisting(String(id))) {
          if (id !== otherId) found.add(`${where} | ${kind} | another existing record`)
          continue
        }
        const of = (recording: Recording, key: unknown) =>
          TYPES.map((target) => [target, recording.records.get(`${target}/${key}`)] as const).find(
            ([, row]) => row
          )
        const [child, otherChild] = [of(a, id), of(b, otherId)]
        if (!child || !otherChild || child[0] === 'Root') continue
        if (child[0] !== otherChild[0]) found.add(`${where} | ${kind} | another type`)
        else compare(child[0], child[1]!, otherChild[1]!, `created by ${kind.split(' ')[0]}`)
      }
    }
  }
  if (a.root && b.root) compare('Root', a.root, b.root, 'root')

  for (const type of EXISTING) {
    for (const word of WORDS) {
      const key = `${type}/${type}-${word}`
      if (JSON.stringify(a.records.get(key)) !== JSON.stringify(b.records.get(key))) {
        found.add('existing record | changed')
      }
    }
  }
  if (found.size === 0) {
    const same = (l: string[], r: string[]) =>
      JSON.stringify(l.map(withoutIds).sort()) === JSON.stringify(r.map(withoutIds).sort())
    if (a.records.size !== b.records.size) found.add('number of records')
    if (!same(a.relations, b.relations)) found.add('relations')
    if (!same(a.asked, b.asked)) found.add('model calls')
  }
  return found
}

const VARIANTS = [
  { generation: false, search: 'semantic' },
  { generation: false, search: 'text' },
  { generation: true, search: 'semantic' },
  { generation: true, search: 'text' },
] as const

beforeEach(() => configureAIGeneration({ enabled: true }))
afterEach(() => configureAIGeneration({ enabled: true }))

it('creates the same through both paths, apart from the known differences', async () => {
  const recordings: unknown[] = []
  const counts = new Map<string, number[]>()
  const count = (key: string, variant: number) => {
    const row = counts.get(key) ?? VARIANTS.map(() => 0)
    row[variant]!++
    counts.set(key, row)
  }
  for (const [variant, settings] of VARIANTS.entries()) {
    for (let seed = 1; seed <= RUNS; seed++) {
      const run = { ...randomRun(seed), ...settings }
      const db = await record(run, 'DB')
      const standalone = await record(run, 'standalone')
      recordings.push({ seed, run, ...db, records: Object.fromEntries(db.records) })
      const found = differences(run, db, standalone)
      if (found.size === 0) count(' no difference', variant)
      for (const key of found) count(key, variant)
    }
  }
  const file = process.env['CREATION_PATHS_RECORD']
  if (file) writeFileSync(file, withoutIds(JSON.stringify(recordings, null, 1)))

  // The four counts are for generation off with semantic and with text search, then for the model
  const table = [...counts].sort().map(([key, row]) => `${key} | ${row.join(' ')}`)
  expect(table).toMatchInlineSnapshot(`
    [
      " no difference | 62 64 79 83",
      "created by -> | $generated | DB only | 15 16 0 0",
      "created by -> | $generatedBy | DB only | 15 16 0 0",
      "created by -> | $matchedType | standalone only | 5 0 6 0",
      "created by -> | $placeholderFields | differs | 46 48 0 0",
      "created by -> | $similarity | standalone only | 5 0 6 0",
      "created by -> | $sourceField | DB only | 15 16 0 0",
      "created by -> | <- | nothing | new | 6 6 6 6",
      "created by -> | Write a note? | differs | 18 20 19 20",
      "created by -> | Write a note? | standalone only | 1 1 0 0",
      "created by -> | Write a summary | differs | 21 22 22 22",
      "created by -> | Write a summary | standalone only | 2 2 0 0",
      "created by -> | [string] | differs | 19 19 19 18",
      "created by -> | boolean | DB only | 19 19 0 0",
      "created by -> | number | DB only | 19 20 0 0",
      "created by -> | string | differs | 71 74 69 71",
      "created by -> | string? | differs | 1 1 17 18",
      "created by -> | string? | standalone only | 17 18 0 0",
      "created by <~ | Write a note? | differs | 1 0 1 0",
      "created by <~ | string | differs | 1 0 2 0",
      "created by <~? | <- | nothing | new | 0 0 1 0",
      "created by <~? | [string] | differs | 0 0 1 0",
      "created by <~? | string | differs | 0 0 2 0",
      "created by [<~] | $generated | DB only | 1 0 0 0",
      "created by [<~] | $generatedBy | DB only | 1 0 0 0",
      "created by [<~] | $placeholderFields | differs | 1 0 0 0",
      "created by [<~] | $sourceField | DB only | 1 0 0 0",
      "created by [<~] | Write a summary | differs | 1 0 1 0",
      "created by [<~] | number | DB only | 1 0 0 0",
      "created by [<~] | string | differs | 1 0 1 0",
      "created by [~>] | $matchedType | standalone only | 3 0 1 0",
      "created by [~>] | $placeholderFields | differs | 6 11 0 0",
      "created by [~>] | $similarity | standalone only | 3 0 1 0",
      "created by [~>] | $sourceField | differs | 0 0 1 0",
      "created by [~>] | Write a note? | differs | 0 0 2 0",
      "created by [~>] | Write a note? | standalone only | 3 5 0 0",
      "created by [~>] | Write a summary | differs | 0 0 2 1",
      "created by [~>] | Write a summary | standalone only | 5 9 0 0",
      "created by [~>] | [string] | differs | 5 6 1 2",
      "created by [~>] | string | differs | 11 18 4 3",
      "created by [~>] | string? | differs | 5 9 1 0",
      "created by ~> | $matchedType | standalone only | 3 0 4 0",
      "created by ~> | $placeholderFields | differs | 24 36 0 0",
      "created by ~> | $similarity | standalone only | 3 0 4 0",
      "created by ~> | $sourceField | differs | 1 0 1 0",
      "created by ~> | <- | nothing | new | 7 9 7 9",
      "created by ~> | Write a note? | differs | 12 16 12 16",
      "created by ~> | Write a summary | differs | 8 15 7 15",
      "created by ~> | [string] | differs | 11 18 11 18",
      "created by ~> | boolean | DB only | 9 12 0 0",
      "created by ~> | number | DB only | 9 15 0 0",
      "created by ~> | string | differs | 38 57 37 57",
      "created by ~> | string? | differs | 0 0 11 19",
      "created by ~> | string? | standalone only | 12 19 0 0",
      "error | TypeError: query.toLowerCase is not a function | none | 20 0 20 0",
      "error | none | ValidationError: validate Leaf: Validation failed for Leaf.cycle: the required references Leaf.cycle -> Middle.exact -> Leaf form a cycle, so a record would need another one without end. Pass an existing record, or make one of the references optional | 1 0 1 0",
      "existing record | changed | 26 0 28 0",
      "relations | 14 15 11 12",
      "root | $instructions | DB only | 85 89 85 89",
      "root | -> $autoGenerated | DB only | 43 45 43 45",
      "root | -> union $autoGenerated | DB only | 17 17 17 17",
      "root | -> union $matchedType | DB only | 23 23 23 23",
      "root | ->? union $matchedType | DB only | 4 4 4 4",
      "root | <~ $matchedType | standalone only | 13 11 15 12",
      "root | <~ $score | standalone only | 13 0 15 0",
      "root | <~ $textFallback | standalone only | 0 11 0 12",
      "root | <~ union $matchedType | standalone only | 0 4 0 4",
      "root | <~ union $searchOrder | DB only | 3 0 3 0",
      "root | <~ union $textFallback | standalone only | 0 4 0 4",
      "root | <~ union | nothing | existing | 0 3 0 4",
      "root | <~ union | nothing | new | 0 1 0 0",
      "root | <~ | nothing | existing | 2 10 2 10",
      "root | <~ | nothing | new | 0 1 1 2",
      "root | <~? $matchedType | standalone only | 9 9 9 9",
      "root | <~? $score | standalone only | 9 0 9 0",
      "root | <~? $textFallback | standalone only | 0 9 0 9",
      "root | <~? union $fallbackUsed | standalone only | 1 0 0 0",
      "root | <~? union $matchedType | DB only | 1 0 0 0",
      "root | <~? union $matchedType | differs | 1 0 0 0",
      "root | <~? union $matchedType | standalone only | 0 5 1 7",
      "root | <~? union $score | DB only | 1 0 0 0",
      "root | <~? union $score | standalone only | 0 0 1 0",
      "root | <~? union $searchOrder | DB only | 5 0 6 0",
      "root | <~? union $textFallback | standalone only | 0 5 0 7",
      "root | <~? union | new | existing | 1 0 0 0",
      "root | <~? union | new | nothing | 1 0 0 0",
      "root | <~? union | nothing | existing | 0 5 0 4",
      "root | <~? union | nothing | new | 0 0 1 3",
      "root | <~? | nothing | existing | 0 9 0 9",
      "root | Write a note? | differs | 68 74 56 59",
      "root | Write a summary | differs | 56 60 53 54",
      "root | [->] union $matchedTypes | DB only | 5 6 5 6",
      "root | [->] union | nothing | empty | 7 7 7 7",
      "root | [->] union | nothing | new+new+new | 3 4 3 4",
      "root | [->] union | nothing | new | 6 6 6 6",
      "root | [->] | nothing | empty | 16 16 16 16",
      "root | [->] | nothing | new+new+new | 6 7 6 7",
      "root | [->] | nothing | new | 14 15 14 15",
      "root | [<~] $searchedTypes | standalone only | 4 3 4 3",
      "root | [<~] $textFallback | standalone only | 0 3 0 3",
      "root | [<~] union $fallbackUsed | DB only | 1 0 1 0",
      "root | [<~] union $fallbackUsed | standalone only | 1 0 1 0",
      "root | [<~] union $matchedTypes | DB only | 3 0 3 0",
      "root | [<~] union $scores | DB only | 3 0 3 0",
      "root | [<~] union $searchOrder | DB only | 3 0 3 0",
      "root | [<~] union $searchedTypes | standalone only | 4 3 4 3",
      "root | [<~] union $textFallback | standalone only | 0 3 0 3",
      "root | [<~] union | nothing | existing+existing | 0 1 0 1",
      "root | [<~] union | nothing | existing | 0 1 0 1",
      "root | [<~] union | nothing | new | 1 1 1 1",
      "root | [<~] | new | nothing | 0 0 1 0",
      "root | [<~] | nothing | existing | 0 3 0 3",
      "root | [<~] | nothing | new | 1 0 1 0",
      "root | [string] | differs | 9 8 0 0",
      "root | [~>] $matchedType | standalone only | 13 0 13 0",
      "root | [~>] $matchedTypes | DB only | 18 18 18 18",
      "root | [~>] | empty | new | 9 9 9 9",
      "root | [~>] | existing+existing+new | existing+new+new | 1 0 0 0",
      "root | [~>] | new | existing | 1 0 1 0",
      "root | [~>] | new+existing+new | existing+existing+new | 1 0 1 0",
      "root | [~>] | new+new+new | new+existing+new | 0 0 1 0",
      "root | string | differs | 8 8 0 0",
      "root | string? | differs | 6 5 0 0",
      "root | ~> $autoGenerated | DB only | 40 43 40 43",
      "root | ~> $matched | DB only | 13 0 14 0",
      "root | ~> $score | DB only | 13 0 14 0",
      "root | ~> union $autoGenerated | DB only | 14 14 14 14",
      "root | ~> union $matched | DB only | 7 0 6 0",
      "root | ~> union $matchedType | DB only | 1 0 0 0",
      "root | ~> union $matchedType | standalone only | 0 0 1 0",
      "root | ~> union $score | DB only | 7 0 6 0",
      "root | ~> union | existing | new | 1 0 0 0",
      "root | ~> | existing | new | 0 0 1 0",
      "root | ~>? $matched | DB only | 11 0 11 0",
      "root | ~>? $matchedType | DB only | 42 46 42 46",
      "root | ~>? $score | DB only | 11 0 11 0",
      "root | ~>? union $matched | DB only | 6 0 6 0",
      "root | ~>? union $matchedType | DB only | 10 10 10 10",
      "root | ~>? union $score | DB only | 6 0 6 0",
      "root | ~>? union | existing | nothing | 5 0 5 0",
      "root | ~>? union | new | nothing | 5 10 5 10",
      "root | ~>? | existing | nothing | 11 0 11 0",
      "root | ~>? | new | nothing | 31 46 31 46",
    ]
  `)
}, 60_000)
