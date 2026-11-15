/**
 * Declared natural keys on the Postgres and Durable Object SQLite adapters.
 *
 * A `$key` type's record id is derived from its key (natural-key.ts), so the
 * adapters' primary key is the unique index on the key. Before this:
 *
 * - Postgres: create() on an existing id did nothing and returned the
 *   caller's own payload, not the stored row, so concurrent writers each
 *   believed their version was written; and find-or-create's exact tier
 *   probed the name index with the keyed id, so it never hit
 * - DO SQLite: create() on an existing id threw (409), so a second writer of
 *   the same key failed instead of finding the record
 *
 * The DO suite runs the real DatabaseDO over node:sqlite. The Postgres suite
 * runs against a local Postgres through psql when AIDB_TEST_PG=1 (it creates
 * and drops its own database); the unit tests below run everywhere.
 */

import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from 'vitest'
import {
  DB,
  setProvider,
  configureAIGeneration,
  setValueGenerator,
  resetValueGenerator,
} from '../src/index.js'
import type { DBProvider, ValueGenerator } from '../src/index.js'
import { withNaturalKeys } from '../src/natural-key.js'
import { createLiveDBFindBackend } from '../src/find-or-create.js'
import { PostgresProvider, bootstrapSchema } from '../src/pg-adapter.js'
import type { PgExecutor } from '../src/pg-adapter.js'
import { DOSqliteAdapter } from '../src/do-sqlite-adapter.js'
import {
  psql,
  psqlExecutor,
  localPostgresAvailable,
  sqliteDurableObjectNamespace,
} from './helpers/local-stores.js'

vi.mock('ai-functions', () => ({ generateObject: vi.fn() }))

const VENDOR = { $key: 'domain', name: 'string', domain: 'string' }

const CASCADE_SCHEMA = {
  Vendor: {
    $key: 'domain',
    name: 'string',
    domain: 'string',
    products: ['What APIs does this vendor offer? ->Product'],
  },
  Product: { $key: ['vendor', 'slug'], name: 'string', slug: 'string', vendor: '<-Vendor' },
}

const stub: ValueGenerator = {
  async generate(request) {
    return { value: `stub:${request.type}.${request.fieldName}` }
  },
  async generateItems(request) {
    if (request.fieldName !== 'products') return []
    return [
      { name: 'Payments', slug: 'payments' },
      { name: 'Billing', slug: 'billing' },
    ]
  },
}

/** The four behaviours every adapter must show for a keyed type. */
function keyedSuite(makeProvider: () => Promise<DBProvider>) {
  let provider: DBProvider

  beforeEach(async () => {
    provider = await makeProvider()
    // Entity operations write through the global provider (DBOptions.provider
    // reaches only some paths), so install it globally as other suites do.
    setProvider(provider)
    configureAIGeneration({ enabled: false })
    setValueGenerator(stub)
  })
  afterEach(() => {
    configureAIGeneration({ enabled: true })
    resetValueGenerator()
  })

  const ids = async (type: string) =>
    (await provider.list(type)).map((r) => r['$id'] as string).sort()

  it('create twice yields one row', async () => {
    const { db } = DB({ Vendor: VENDOR })
    const first = await db.Vendor.create({ name: 'Stripe', domain: 'stripe.com' })
    const second = await db.Vendor.create({ name: 'Stripe', domain: 'Stripe.COM' })
    expect(first.$id).toBe('vendor_stripe-com')
    expect(second.$id).toBe(first.$id)
    expect(await ids('Vendor')).toEqual(['vendor_stripe-com'])
  })

  it("find-or-create's exact-key step hits", async () => {
    const { db } = DB({ Vendor: VENDOR })
    const stripe = await db.Vendor.create({ name: 'Stripe', domain: 'stripe.com' })
    const result = await db.Vendor.findOrCreate({
      text: 'Stripe, Inc.',
      data: { name: 'Stripe, Inc.', domain: 'stripe.com' },
    })
    expect(result.decision).toBe('linked')
    expect(result.mechanism).toBe('exact')
    expect(result.thing?.$id).toBe(stripe.$id)
    expect(await ids('Vendor')).toEqual(['vendor_stripe-com'])
  })

  it('a cascade rerun mints nothing', async () => {
    const run = async () => {
      const { db } = DB(CASCADE_SCHEMA)
      return db.Vendor.create({ name: 'Stripe', domain: 'stripe.com' }, { cascade: true })
    }
    await run()
    const products = await ids('Product')
    expect(products).toEqual([
      'product_vendor-stripe-com_billing',
      'product_vendor-stripe-com_payments',
    ])
    await run()
    expect(await ids('Vendor')).toEqual(['vendor_stripe-com'])
    expect(await ids('Product')).toEqual(products)
  })

  it('concurrent writers of one key write one row and all get it back', async () => {
    const keyed = withNaturalKeys(provider, (t) => (t === 'Vendor' ? 'domain' : undefined))
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        keyed.create('Vendor', undefined, { name: `Stripe ${i}`, domain: 'stripe.com' })
      )
    )
    expect(await ids('Vendor')).toEqual(['vendor_stripe-com'])
    const stored = (await provider.get('Vendor', 'vendor_stripe-com'))!['name']
    expect(new Set(results.map((r) => r['$id']))).toEqual(new Set(['vendor_stripe-com']))
    expect(results.map((r) => r['name'])).toEqual(results.map(() => stored))
  })
}

// =============================================================================
// Unit: no store needed
// =============================================================================

describe('live find backend: keyed exact tier', () => {
  it('probes the primary key for a keyed type before the name index', async () => {
    const get = vi.fn(async (_type: string, id: string) =>
      id === 'vendor_stripe-com' ? { $id: id, $type: 'Vendor', name: 'Stripe' } : null
    )
    const keyLookup = vi.fn(async () => null)
    const backend = createLiveDBFindBackend({
      adapter: {
        capabilities: {
          adapter: 'x',
          vectorSearch: { maxDimensions: 3, metrics: ['cosine'], implementation: 'native' },
          fullTextSearch: { implementation: 'tsvector', rankedScores: true, hasKeyLookup: true },
        },
        get,
        list: async () => [],
        create: async (_t, id, d) => ({ ...d, $id: id ?? 'x' }),
        vectorSearch: async () => [],
        fullTextSearch: async () => [],
        keyLookup,
      },
      embed: async () => [],
      keyOf: (t) => (t === 'Vendor' ? 'domain' : undefined),
    })
    expect(await backend.exactLookup('Vendor', 'vendor_stripe-com')).toBe('vendor_stripe-com')
    expect(keyLookup).not.toHaveBeenCalled()
    // An unkeyed type goes straight to the name index.
    await backend.exactLookup('Product', 'payments')
    expect(get).toHaveBeenCalledTimes(1)
    expect(keyLookup).toHaveBeenCalledWith('Product', 'payments')
  })
})

describe('PostgresProvider.create on an existing id', () => {
  /** Just enough of Postgres for insert-or-find. */
  function fakeExecutor(): PgExecutor {
    const rows = new Map<string, { type: string; data: string }>()
    return async (sql, params = []) => {
      if (/^\s*INSERT INTO \S+\.things/.test(sql)) {
        const [ns, id, type, data] = params as string[]
        if (rows.has(`${ns}:${id}`)) return []
        rows.set(`${ns}:${id}`, { type: type!, data: data! })
        return [{ id }]
      }
      if (/^\s*SELECT type, data FROM/.test(sql)) {
        const row = rows.get(`${params[0]}:${params[1]}`)
        return row ? [{ type: row.type, data: row.data }] : []
      }
      return []
    }
  }

  it('returns the stored row, not the caller payload', async () => {
    const pg = new PostgresProvider({ executor: fakeExecutor() })
    await pg.create('Vendor', 'vendor_stripe-com', { name: 'Stripe' })
    const again = await pg.create('Vendor', 'vendor_stripe-com', { name: 'Stripe, Inc.' })
    expect(again).toMatchObject({ $id: 'vendor_stripe-com', $type: 'Vendor', name: 'Stripe' })
  })

  it('refuses an id that belongs to another type', async () => {
    const pg = new PostgresProvider({ executor: fakeExecutor() })
    await pg.create('Vendor', 'shared-id', { name: 'Stripe' })
    await expect(pg.create('Product', 'shared-id', { name: 'Payments' })).rejects.toThrow(
      /already exists/
    )
  })
})

// =============================================================================
// DO SQLite: the real DatabaseDO over node:sqlite
// =============================================================================

describe('DO SQLite adapter (real DatabaseDO over node:sqlite)', () => {
  keyedSuite(
    async () =>
      new DOSqliteAdapter({
        namespace: await sqliteDurableObjectNamespace(),
        sharding: 'unsharded',
      })
  )
})

// =============================================================================
// Postgres: a local server through psql (opt-in)
// =============================================================================

const PG_ENABLED = process.env['AIDB_TEST_PG'] === '1'

describe.skipIf(!PG_ENABLED)('Postgres adapter (local server)', () => {
  const database = `aidb_test_${process.pid}`
  let executor: PgExecutor
  let namespaceSeq = 0

  beforeAll(async () => {
    if (!(await localPostgresAvailable())) throw new Error('AIDB_TEST_PG=1 but no local Postgres')
    await psql('postgres', `DROP DATABASE IF EXISTS ${database}`)
    await psql('postgres', `CREATE DATABASE ${database}`)
    executor = psqlExecutor(database)
    await bootstrapSchema(executor, { vectorDimensions: 3 })
  })

  afterAll(async () => {
    await psql('postgres', `DROP DATABASE IF EXISTS ${database}`)
  })

  it('the primary key is the unique index the keyed id relies on', async () => {
    const out = await psql(
      database,
      `SELECT indexdef FROM pg_indexes WHERE schemaname = 'aidb' AND indexname = 'things_pk'`
    )
    expect(out).toContain('UNIQUE INDEX things_pk ON aidb.things USING btree (ns, id)')
  })

  // A fresh namespace per test isolates the rows in one database.
  keyedSuite(async () => new PostgresProvider({ executor, namespace: `t${++namespaceSeq}` }))
})
