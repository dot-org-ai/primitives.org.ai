/**
 * Postgres: declared keys and indexed fields are real indexes.
 *
 * The storage benchmark (apis.directory bench/RESULTS.md) found that the
 * generic things-and-relationships layout reads every row of a type for a
 * filter on a data field: listing by `kind` took about 700 ms at 10,000x, and
 * find-by-key went through `list()` and a filter in code. These tests run the
 * adapter against a real Postgres (PGlite, in process) and assert on the rows
 * each query reads, measured on its plan, not on wall time:
 *
 * - find-by-key (and so upsert) is one index probe, whatever the record's id
 * - an equality filter on a declared field reads only the matching rows
 * - relationships are read from either end by relation without a filter step
 * - an existing generic table migrates: the key column is added and
 *   backfilled, and keys minted twice are reported, not silently merged
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { DB } from '../src/index.js'
import { PostgresProvider, bootstrapSchema, migrateGenericSchema } from '../src/pg-adapter.js'
import type { TypeIndexSpec } from '../src/store-indexes.js'
import {
  createPglite,
  measuredPgExecutor,
  pgliteExecutor,
  rowsRead,
  type PgliteLike,
  type MeasuredExecutor,
} from './helpers/rows-read.js'

vi.mock('ai-functions', () => ({ generateObject: vi.fn() }))

const PRODUCTS = 3000
const VENDORS = 30
const KINDS = 30
const NOUNS = 10

const SPECS: TypeIndexSpec[] = [
  { type: 'Vendor', key: ['domain'] },
  { type: 'Product', key: ['vendor', 'slug'], index: ['kind', 'vendor'] },
]

describe('Postgres: declared keys and indexed fields are real indexes (PGlite)', () => {
  let db: PgliteLike
  let m: MeasuredExecutor
  let pg: PostgresProvider

  beforeAll(async () => {
    db = await createPglite()
    m = measuredPgExecutor(db)
    await bootstrapSchema(m.executor, { withVector: false })
    pg = new PostgresProvider({ executor: m.executor, namespace: 'bench' })
    await pg.declareIndexes(SPECS)

    // Ids are not the keyed ids: the key column, not the id, carries identity.
    const things = [
      ...Array.from({ length: VENDORS }, (_, v) => ({
        type: 'Vendor',
        id: `vendor-${v}`,
        data: { name: `Vendor ${v}`, domain: `v${v}.com` },
      })),
      ...Array.from({ length: PRODUCTS }, (_, i) => ({
        type: 'Product',
        id: `p-${i}`,
        data: {
          name: `Product ${i}`,
          vendor: `v${i % VENDORS}.com`,
          slug: `s-${i}`,
          kind: `k${i % KINDS}`,
        },
      })),
      ...Array.from({ length: NOUNS }, (_, n) => ({
        type: 'Noun',
        id: `noun-${n}`,
        data: { name: `Noun ${n}` },
      })),
    ]
    for (let i = 0; i < things.length; i += 500) {
      await pg.commitBatch({ things: things.slice(i, i + 500) })
    }
    const actions = Array.from({ length: PRODUCTS }, (_, i) => [
      {
        verb: 'madeBy',
        subject: `p-${i}`,
        object: `vendor-${i % VENDORS}`,
        status: 'completed' as const,
      },
      {
        verb: 'actsOn',
        subject: `p-${i}`,
        object: `noun-${i % NOUNS}`,
        status: 'completed' as const,
      },
      // Many rows point at noun-0 by another relation: an index on (object)
      // alone would read them all and filter.
      { verb: 'mentions', subject: `p-${i}`, object: 'noun-0', status: 'completed' as const },
    ]).flat()
    for (let i = 0; i < actions.length; i += 500) {
      await pg.commitBatch({ actions: actions.slice(i, i + 500) })
    }
    await db.exec('ANALYZE')
  }, 60_000)

  afterAll(async () => {
    await db?.close()
  })

  it('finds by key with one index probe, whatever the id', async () => {
    // Before: the only way to find by a data field was to read the type and
    // filter in code (list(where) or find-or-create's name tier).
    const before = await rowsRead(
      db,
      `SELECT id, data FROM aidb.things WHERE ns = $1 AND type = $2 ORDER BY id`,
      ['bench', 'Product']
    )
    expect(before).toBeGreaterThanOrEqual(PRODUCTS)

    m.reset()
    const found = await pg.findByKey('Product', { slug: 's-1234', vendor: 'v4.com' })
    expect(found?.$id).toBe('p-1234')
    expect(m.rowsRead()).toBeLessThanOrEqual(1)

    // The normalised key itself works too, and folds case and punctuation.
    m.reset()
    expect((await pg.findByKey('Product', 'V4.COM_S 1234'))?.$id).toBe('p-1234')
    expect(m.rowsRead()).toBeLessThanOrEqual(1)
    expect(await pg.findByKey('Product', { vendor: 'v4.com', slug: 'nope' })).toBeNull()
  })

  it('a second record with the same key is the first one: find, never a duplicate', async () => {
    m.reset()
    const again = await pg.create('Product', 'some-other-id', {
      name: 'Product 1234, again',
      vendor: 'V4.com',
      slug: 'S-1234',
      kind: 'k4',
    })
    expect(again.$id).toBe('p-1234')
    expect(again['name']).toBe('Product 1234')
    // Upsert by key: the conflict check and the read back are index probes.
    expect(m.rowsRead()).toBeLessThanOrEqual(2)
    expect(await pg.get('Product', 'some-other-id')).toBeNull()
  })

  it('an equality filter on an indexed field reads only the matching rows', async () => {
    const matches = PRODUCTS / KINDS
    const before = await rowsRead(
      db,
      `SELECT id, data FROM aidb.things WHERE ns = $1 AND type = $2 ORDER BY id LIMIT 1000`,
      ['bench', 'Product']
    )
    expect(before).toBeGreaterThanOrEqual(1000)

    m.reset()
    const rows = await pg.list('Product', { where: { kind: 'k7' } })
    // Every match, not only those among the first 1,000 ids (the filter used
    // to run after the LIMIT).
    expect(rows).toHaveLength(matches)
    expect(rows.every((r) => r['kind'] === 'k7')).toBe(true)
    expect(m.rowsRead()).toBe(matches)

    // Two indexed fields together, and a non-indexed field filtered in SQL too.
    m.reset()
    const both = await pg.list('Product', { where: { kind: 'k7', vendor: 'v7.com' } })
    expect(both.map((r) => r.$id).sort()).toEqual(
      Array.from({ length: PRODUCTS }, (_, i) => i)
        .filter((i) => i % KINDS === 7 && i % VENDORS === 7)
        .map((i) => `p-${i}`)
        .sort()
    )
    expect(m.rowsRead()).toBeLessThanOrEqual(matches)
  })

  it('reads relationships from either end by relation, with no filter step', async () => {
    const perNoun = PRODUCTS / NOUNS
    m.reset()
    const actsOn = await pg.queryActions({ object: 'noun-0', verb: 'actsOn', limit: 10_000 })
    expect(actsOn).toHaveLength(perNoun)
    // Without the relation in the index, the 3,000 'mentions' rows on noun-0
    // are read and thrown away.
    expect(m.rowsRead()).toBe(perNoun)

    m.reset()
    const vendor = await pg.related('Product', 'p-5', 'madeBy')
    expect(vendor.map((v) => v.$id)).toEqual(['vendor-5'])
    expect(m.rowsRead()).toBeLessThanOrEqual(2)
  })

  it('migrates an existing generic table: adds the key column, backfills it, reports keys minted twice', async () => {
    const legacy = pgliteExecutor(db)
    // The pre-key layout, as bootstrapSchema created it before this change.
    await db.exec(`CREATE SCHEMA legacy;
      CREATE TABLE legacy.things (ns text NOT NULL, id text NOT NULL, type text NOT NULL,
        data jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(), CONSTRAINT things_pk PRIMARY KEY (ns, id));
      CREATE TABLE legacy.actions (ns text NOT NULL, id text NOT NULL, verb text NOT NULL, subject text,
        object text, roles jsonb NOT NULL DEFAULT '{}'::jsonb, data jsonb NOT NULL DEFAULT '{}'::jsonb,
        status text NOT NULL DEFAULT 'pending', created_at timestamptz NOT NULL DEFAULT now(),
        completed_at timestamptz, CONSTRAINT actions_pk PRIMARY KEY (ns, id));
      CREATE TABLE legacy.verbs (name text PRIMARY KEY, data jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now());`)
    const rows: Array<[string, string, Record<string, unknown>]> = [
      ['noun_emailaddress', 'Noun', { id: 'EmailAddress', name: 'Email address' }],
      // The same key minted twice by two batches, with different ids.
      ['Contact', 'Noun', { id: 'Contact', name: 'Contact' }],
      ['contact-2', 'Noun', { id: 'contact', name: 'Contact (batch 2)' }],
      ['noun_contact', 'Noun', { id: 'CONTACT', name: 'Contact (batch 3)' }],
      ['orphan', 'Noun', { name: 'No key value' }],
    ]
    for (const [id, type, data] of rows) {
      await legacy(
        `INSERT INTO legacy.things (ns, id, type, data) VALUES ('default', $1, $2, $3::jsonb)`,
        [id, type, JSON.stringify(data)]
      )
    }

    const report = await migrateGenericSchema(legacy, {
      schema: 'legacy',
      specs: [{ type: 'Noun', key: ['id'] }],
    })
    expect(report.types['Noun']).toEqual({
      keyed: 2,
      missingKey: ['default:orphan'],
      // The row whose id is the keyed id holds the key; the others are listed to merge.
      duplicates: [
        { key: 'contact', keptId: 'noun_contact', duplicateIds: ['Contact', 'contact-2'] },
      ],
    })

    const after = new PostgresProvider({ executor: legacy, schema: 'legacy' })
    await after.declareIndexes([{ type: 'Noun', key: ['id'] }])
    expect((await after.findByKey('Noun', { id: 'emailAddress' }))?.$id).toBe('noun_emailaddress')
    // Five rows are a seq scan to the planner; with seq scans off, the probe must use the new index.
    await db.exec('SET enable_seqscan = off')
    expect(
      await rowsRead(db, `SELECT id FROM legacy.things WHERE ns = $1 AND type = $2 AND key = $3`, [
        'default',
        'Noun',
        'contact',
      ])
    ).toBe(1)
    await db.exec('RESET enable_seqscan')
    // Running it again changes nothing.
    const again = await migrateGenericSchema(legacy, {
      schema: 'legacy',
      specs: [{ type: 'Noun', key: ['id'] }],
    })
    expect(again.types['Noun']?.keyed).toBe(0)
  })
})

describe("DB() gives an indexed store its schema's $key and $index", () => {
  it('creates the field indexes, keys every write, and finds a record written under another id', async () => {
    const db = await createPglite()
    const executor = pgliteExecutor(db)
    await bootstrapSchema(executor, { withVector: false })
    const provider = new PostgresProvider({ executor })
    // Written before the schema declared its key: an explicit PascalCase id.
    await provider.create('Term', 'EmailAddress', {
      id: 'EmailAddress',
      name: 'Email address',
      kind: 'identifier',
    })
    await migrateGenericSchema(executor, { specs: [{ type: 'Term', key: ['id'] }] })

    const { db: typed } = DB(
      {
        Term: { $key: 'id', $index: ['kind'], id: 'string', name: 'string', kind: 'string' },
      },
      { provider }
    )
    // Same key, other spelling: found, not minted.
    const again = await typed.Term.create({ id: 'emailAddress', name: 'Email', kind: 'identifier' })
    expect(again.$id).toBe('EmailAddress')
    const created = await typed.Term.create({
      id: 'PhoneNumber',
      name: 'Phone number',
      kind: 'identifier',
    })
    expect(created.$id).toBe('term_phonenumber')
    expect(
      (await typed.Term.list({ where: { kind: 'identifier' } })).map((n) => n.$id).sort()
    ).toEqual(['EmailAddress', 'term_phonenumber'])

    const indexes = await executor(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'aidb' ORDER BY indexname`
    )
    const names = indexes.map((r) => String(r['indexname']))
    expect(names).toContain('things_key_uq')
    expect(names.some((n) => n.startsWith('things_f_kind_'))).toBe(true)
    expect(names).toContain('actions_object_verb_idx')
    await db.close()
  })
})
