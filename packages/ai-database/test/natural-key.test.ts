/**
 * Declared natural keys make record ids deterministic.
 *
 * A type declares `$key` (one field, or several in order); its record id is
 * then derived from the type and the key values (`vendor_stripe-com`), so a
 * rerun finds the same record instead of minting another. Types that declare
 * no key keep their existing ids (random in the schema path, a content hash in
 * the orchestrator). Find-or-create's exact tier matches on the same key.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  DB,
  setProvider,
  createMemoryProvider,
  configureAIGeneration,
  setValueGenerator,
  resetValueGenerator,
} from '../src/index.js'
import type { ValueGenerator } from '../src/index.js'
import { generateCascade } from '../src/cascade-orchestrator.js'
import { deriveKeyedId, keyedId } from '../src/natural-key.js'

vi.mock('ai-functions', () => ({ generateObject: vi.fn() }))

describe('keyedId / deriveKeyedId', () => {
  it('derives a readable id from the type and the key values', () => {
    expect(keyedId('Vendor', ['stripe.com'])).toBe('vendor_stripe-com')
    expect(keyedId('Product', ['vendor_stripe-com', 'Payment Links'])).toBe(
      'product_vendor-stripe-com_payment-links'
    )
  })

  it('normalises case and whitespace', () => {
    expect(deriveKeyedId('Vendor', 'domain', { domain: ' Stripe.COM ' })).toBe('vendor_stripe-com')
  })

  it('returns null when no key is declared or a key value is missing', () => {
    expect(deriveKeyedId('Vendor', undefined, { domain: 'stripe.com' })).toBeNull()
    expect(deriveKeyedId('Product', ['vendor', 'slug'], { slug: 'links' })).toBeNull()
    expect(deriveKeyedId('Vendor', 'domain', { domain: '  ' })).toBeNull()
  })
})

/** Bag-of-words embedder with plain cosine ('Stripe, Inc.' vs 'Stripe stripe.com' ~0.63). */
const bagOfWords = {
  async embedTexts(texts: string[]) {
    return {
      embeddings: texts.map((t) => {
        const v = new Array(64).fill(0)
        for (const w of t.toLowerCase().split(/\W+/).filter(Boolean)) {
          let h = 0
          for (const c of w) h = (h * 31 + c.charCodeAt(0)) % 64
          v[h] += 1
        }
        return v
      }),
    }
  },
  cosineSimilarity(a: number[], b: number[]) {
    const dot = a.reduce((sum, x, i) => sum + x * b[i]!, 0)
    const norm = (v: number[]) => Math.sqrt(v.reduce((sum, x) => sum + x * x, 0))
    return norm(a) && norm(b) ? dot / (norm(a) * norm(b)) : 0
  },
}

describe('schema path: $key', () => {
  let provider: ReturnType<typeof createMemoryProvider>

  beforeEach(() => {
    provider = createMemoryProvider({ embeddingProvider: bagOfWords })
    setProvider(provider)
    configureAIGeneration({ enabled: false })
  })

  afterEach(() => {
    configureAIGeneration({ enabled: true })
    resetValueGenerator()
  })

  it('same input twice yields one record', async () => {
    const { db } = DB({ Vendor: { $key: 'domain', name: 'string', domain: 'string' } })

    const first = await db.Vendor.create({ name: 'Stripe', domain: 'stripe.com' })
    const second = await db.Vendor.create({ name: 'Stripe', domain: 'stripe.com' })

    expect(first.$id).toBe('vendor_stripe-com')
    expect(second.$id).toBe(first.$id)
    expect(await provider.list('Vendor')).toHaveLength(1)
  })

  it('a different key yields two records', async () => {
    const { db } = DB({ Vendor: { $key: 'domain', name: 'string', domain: 'string' } })

    await db.Vendor.create({ name: 'Stripe', domain: 'stripe.com' })
    await db.Vendor.create({ name: 'Stripe', domain: 'stripe.dev' })

    expect(await provider.list('Vendor')).toHaveLength(2)
  })

  it('a type with no key behaves as before: every create mints', async () => {
    const { db } = DB({ Vendor: { name: 'string', domain: 'string' } })

    const first = await db.Vendor.create({ name: 'Stripe', domain: 'stripe.com' })
    const second = await db.Vendor.create({ name: 'Stripe', domain: 'stripe.com' })

    expect(second.$id).not.toBe(first.$id)
    expect(first.$id).not.toContain('vendor_')
    expect(await provider.list('Vendor')).toHaveLength(2)
  })

  it('rerunning a cascade mints nothing new (multi-field child key)', async () => {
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
    setValueGenerator(stub)
    const schema = {
      Vendor: {
        $key: 'domain',
        name: 'string',
        domain: 'string',
        products: ['What APIs does this vendor offer? ->Product'],
      },
      Product: { $key: ['vendor', 'slug'], name: 'string', slug: 'string', vendor: '<-Vendor' },
    }

    const run = async () => {
      const { db } = DB(schema)
      return db.Vendor.create({ name: 'Stripe', domain: 'stripe.com' }, { cascade: true })
    }
    await run()
    const ids = (await provider.list('Product')).map((p) => p['$id']).sort()
    expect(ids).toEqual(['product_vendor-stripe-com_billing', 'product_vendor-stripe-com_payments'])

    await run()

    expect(await provider.list('Vendor')).toHaveLength(1)
    expect((await provider.list('Product')).map((p) => p['$id']).sort()).toEqual(ids)
  })

  it('cascade ~> links by key even when the proposed name differs', async () => {
    setValueGenerator({
      async generate(request) {
        if (request.type === 'Vendor' && request.fieldName === 'name')
          return { value: 'Stripe, Inc.' }
        if (request.type === 'Vendor' && request.fieldName === 'domain')
          return { value: 'stripe.com' }
        return { value: `stub:${request.type}.${request.fieldName}` }
      },
      async generateItems() {
        return [{ name: 'Checkout' }]
      },
    })
    const { db } = DB({
      Vendor: { $key: 'domain', name: 'string', domain: 'string', offers: ['Offers ->Offer'] },
      Offer: { name: 'string', seller: 'Who sells this? ~>Vendor' },
    })
    const stripe = await db.Vendor.create(
      { name: 'Stripe', domain: 'stripe.com' },
      { cascade: true }
    )

    const offers = await provider.list('Offer')
    expect(offers).toHaveLength(1)
    expect(offers[0]!['seller']).toBe(stripe.$id)
    expect(await provider.list('Vendor')).toHaveLength(1)
  })

  it("findOrCreate's exact tier matches on the declared key", async () => {
    const { db } = DB({ Vendor: { $key: 'domain', name: 'string', domain: 'string' } })
    const stripe = await db.Vendor.create({ name: 'Stripe', domain: 'stripe.com' })

    const result = await db.Vendor.findOrCreate({
      text: 'Stripe, Inc.',
      data: { name: 'Stripe, Inc.', domain: 'stripe.com' },
    })

    expect(result.decision).toBe('linked')
    expect(result.thing?.$id).toBe(stripe.$id)
    expect(result.mechanism).toBe('exact')
  })
})

describe('orchestrator: keys', () => {
  /** Same customer email every run; the rest of the content changes per run. */
  function generator(run: number) {
    return async (input: { noun: string; siblingIndex?: number }) =>
      input.noun === 'Customer'
        ? { email: 'ada@example.com', name: 'Ada', note: `run ${run}` }
        : { sku: `sku-${input.siblingIndex}`, note: `run ${run}` }
  }

  it('same key twice yields one record, even when other content differs', async () => {
    const adapter = createMemoryProvider()
    const spec = {
      rootNoun: 'Customer',
      children: [{ noun: 'Order', count: 2, verb: 'placedBy' }],
      keys: { Customer: 'email', Order: ['sku'] },
    }

    const r1 = await generateCascade({ ...spec, adapter, generator: generator(1) })
    const r2 = await generateCascade({ ...spec, adapter, generator: generator(2) })

    expect(r1.root.$id).toBe('customer_ada-example-com')
    expect(r2.root.$id).toBe(r1.root.$id)
    expect(await adapter.list('Customer')).toHaveLength(1)
    expect(await adapter.list('Order')).toHaveLength(2)
  })

  it('a different key yields two records', async () => {
    const adapter = createMemoryProvider()
    const keys = { Customer: 'email' }
    await generateCascade({ rootNoun: 'Customer', adapter, keys, generator: generator(1) })
    await generateCascade({
      rootNoun: 'Customer',
      adapter,
      keys,
      generator: async () => ({ email: 'grace@example.com', name: 'Grace' }),
    })

    expect(await adapter.list('Customer')).toHaveLength(2)
  })

  it('with no key, ids stay content hashes: changed content mints again', async () => {
    const adapter = createMemoryProvider()
    const r1 = await generateCascade({ rootNoun: 'Customer', adapter, generator: generator(1) })
    const r2 = await generateCascade({ rootNoun: 'Customer', adapter, generator: generator(2) })

    expect(r1.root.$id).not.toBe(r2.root.$id)
    expect(r1.root.$id).toMatch(/^customer-customer-[0-9a-f]{16}$/)
    expect(await adapter.list('Customer')).toHaveLength(2)
  })
})
