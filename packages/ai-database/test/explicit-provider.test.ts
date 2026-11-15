/**
 * `DB(schema, { provider })`: the passed provider is the one every operation
 * uses, not the global one. Before the fix, create / get / list / cascade went
 * to the global provider (setProvider / DATABASE_URL) and the passed one only
 * served a few DB-level helpers.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtemp, readFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DB, setProvider, createMemoryProvider, createTsvProvider } from '../src/index.js'

const schema = {
  Vendor: {
    $key: 'domain',
    name: 'string',
    domain: 'string',
  },
  Product: {
    $key: ['vendor', 'slug'],
    name: 'string',
    slug: 'string',
    vendor: '<-Vendor',
  },
} as const

describe('DB(schema, { provider })', () => {
  let global: ReturnType<typeof createMemoryProvider>

  beforeEach(() => {
    global = createMemoryProvider({ mockEmbeddings: false })
    setProvider(global)
  })

  it('create, get, list, update and delete use the passed provider', async () => {
    const own = createMemoryProvider({ mockEmbeddings: false })
    const { db } = DB(schema, { provider: own })

    const v = await db.Vendor.create({ name: 'Stripe', domain: 'stripe.com' })
    expect(v.$id).toBe('vendor_stripe-com')
    expect(await own.get('Vendor', 'vendor_stripe-com')).not.toBeNull()
    expect(await global.list('Vendor')).toHaveLength(0)

    expect((await db.Vendor.get('vendor_stripe-com'))?.name).toBe('Stripe')
    expect(await db.Vendor.list()).toHaveLength(1)

    await db.Vendor.update('vendor_stripe-com', { name: 'Stripe, Inc.' })
    expect((await own.get('Vendor', 'vendor_stripe-com'))?.['name']).toBe('Stripe, Inc.')

    await db.Vendor.delete('vendor_stripe-com')
    expect(await own.list('Vendor')).toHaveLength(0)
  })

  it('a provider factory (sync or async) is used too', async () => {
    const own = createMemoryProvider({ mockEmbeddings: false })
    const { db } = DB(schema, { provider: async () => own })
    await db.Vendor.create({ name: 'WorkOS', domain: 'workos.com' })
    expect(await own.list('Vendor')).toHaveLength(1)
    expect(await global.list('Vendor')).toHaveLength(0)
  })

  it('two DBs with different providers do not see each other', async () => {
    const a = createMemoryProvider({ mockEmbeddings: false })
    const b = createMemoryProvider({ mockEmbeddings: false })
    const dbA = DB(schema, { provider: a }).db
    const dbB = DB(schema, { provider: b }).db
    await dbA.Vendor.create({ name: 'Stripe', domain: 'stripe.com' })
    expect(await dbA.Vendor.list()).toHaveLength(1)
    expect(await dbB.Vendor.list()).toHaveLength(0)
  })

  it('without a provider option, the global provider is used as before', async () => {
    const { db } = DB(schema)
    await db.Vendor.create({ name: 'Stripe', domain: 'stripe.com' })
    expect(await global.list('Vendor')).toHaveLength(1)
  })

  it('wires the TSV store: records land in its files', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'aidb-explicit-'))
    const tsv = createTsvProvider({ dir, schema, timestamps: false })
    const { db } = DB(schema, { provider: tsv })

    const v = await db.Vendor.create({ name: 'Stripe', domain: 'stripe.com' })
    await db.Product.create({ name: 'Billing', slug: 'billing', vendor: v.$id })

    expect((await readdir(dir)).sort()).toEqual(['Product.tsv', 'Vendor.tsv'])
    const vendors = await readFile(join(dir, 'Vendor.tsv'), 'utf8')
    expect(vendors).toBe('id\tname\tdomain\nvendor_stripe-com\tStripe\tstripe.com\n')
    expect(await global.list('Vendor')).toHaveLength(0)
    expect((await db.Product.list()).map((p) => p.$id)).toEqual(['product_vendor-stripe-com_billing'])
  })
})
