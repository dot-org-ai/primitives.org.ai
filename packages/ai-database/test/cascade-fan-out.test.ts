/**
 * An array relationship field creates as many children as the generator returns.
 *
 * Before this, `['List 5 topics ->Topic']` created exactly one Topic. Now the
 * cascade asks the generator for the field's children (an injected generator's
 * `generateItems`, else one built-in list call) and creates one child per seed:
 * zero, one or several, and the same again one level down.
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
import type { ValueGenerator, ItemsRequest } from '../src/index.js'

vi.mock('ai-functions', () => ({ generateObject: vi.fn() }))

/** Children to return per `<parentType>.<field>`. */
let itemsByField: Record<string, Array<Record<string, unknown>>> = {}
const itemRequests: ItemsRequest[] = []

const stub: ValueGenerator = {
  async generate(request) {
    return { value: `stub:${request.type}.${request.fieldName}` }
  },
  async generateItems(request) {
    itemRequests.push(request)
    return itemsByField[`${request.type}.${request.fieldName}`] ?? []
  },
}

/** Bag-of-words embedder with plain cosine: unrelated names score 0. */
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

const vendorSchema = {
  Vendor: { name: 'string', products: ['What APIs does this vendor offer? ->Product'] },
  Product: { name: 'string', description: 'string' },
}

describe('array -> fan-out', () => {
  let provider: ReturnType<typeof createMemoryProvider>
  let generateObject: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    provider = createMemoryProvider({ embeddingProvider: bagOfWords })
    setProvider(provider)
    configureAIGeneration({ enabled: true })
    const aiFunctions = await import('ai-functions')
    generateObject = aiFunctions.generateObject as unknown as ReturnType<typeof vi.fn>
    generateObject.mockReset()
    generateObject.mockRejectedValue(new Error('the LLM must not be called'))
    itemsByField = {}
    itemRequests.length = 0
    setValueGenerator(stub)
  })

  afterEach(() => {
    resetValueGenerator()
  })

  it('creates several children, one per seed, keeping the seed fields', async () => {
    itemsByField['Vendor.products'] = [
      { name: 'Payments' },
      { name: 'Billing' },
      { name: 'Connect', description: 'Marketplace payouts' },
    ]
    const { db } = DB(vendorSchema)

    const vendor = await db.Vendor.create({ name: 'Stripe' }, { cascade: true, maxDepth: 2 })

    const products = await provider.list('Product')
    expect(products.map((p) => p['name']).sort()).toEqual(['Billing', 'Connect', 'Payments'])
    const connect = products.find((p) => p['name'] === 'Connect')!
    expect(connect['description']).toBe('Marketplace payouts')
    // Fields a seed leaves out are filled by the generator.
    const billing = products.find((p) => p['name'] === 'Billing')!
    expect(billing['description']).toBe('stub:Product.description')

    const raw = await provider.get('Vendor', vendor.$id)
    expect(raw!['products']).toHaveLength(3)
    const related = await provider.related('Vendor', vendor.$id, 'products')
    expect(related).toHaveLength(3)
  })

  it('creates exactly one child when the generator returns one', async () => {
    itemsByField['Vendor.products'] = [{ name: 'Payments' }]
    const { db } = DB(vendorSchema)

    await db.Vendor.create({ name: 'Stripe' }, { cascade: true, maxDepth: 2 })

    expect(await provider.list('Product')).toHaveLength(1)
  })

  it('creates no children when the generator returns none', async () => {
    itemsByField['Vendor.products'] = []
    const { db } = DB(vendorSchema)

    await db.Vendor.create({ name: 'Stripe' }, { cascade: true, maxDepth: 2 })

    expect(await provider.list('Product')).toHaveLength(0)
  })

  it('fans out one level down: each child gets its own children', async () => {
    itemsByField['Vendor.products'] = [{ name: 'Payments' }, { name: 'Billing' }]
    itemsByField['Product.features'] = [{ name: 'A' }, { name: 'B' }, { name: 'C' }]
    const { db } = DB({
      Vendor: { name: 'string', products: ['What APIs does this vendor offer? ->Product'] },
      Product: { name: 'string', features: ['What can it do? ->Feature'] },
      Feature: { name: 'string' },
    })

    await db.Vendor.create({ name: 'Stripe' }, { cascade: true, maxDepth: 3 })

    const products = await provider.list('Product')
    expect(products).toHaveLength(2)
    expect(await provider.list('Feature')).toHaveLength(6)
    for (const p of products) expect(p['features']).toHaveLength(3)
  })

  it('tells the generator what it is listing', async () => {
    itemsByField['Vendor.products'] = [{ name: 'Payments' }]
    const { db } = DB(vendorSchema)

    await db.Vendor.create({ name: 'Stripe' }, { cascade: true, maxDepth: 2 })

    expect(itemRequests[0]).toMatchObject({
      fieldName: 'products',
      type: 'Vendor',
      relatedType: 'Product',
      prompt: 'What APIs does this vendor offer?',
      fields: ['name', 'description'],
    })
    expect(itemRequests[0]!.parentData['name']).toBe('Stripe')
  })

  it('a generator without generateItems keeps the single-child behaviour', async () => {
    setValueGenerator({ generate: stub.generate })
    const { db } = DB(vendorSchema)

    await db.Vendor.create({ name: 'Stripe' }, { cascade: true, maxDepth: 2 })

    expect(await provider.list('Product')).toHaveLength(1)
  })

  it('array ~> runs each seed through the gate: one links, one mints', async () => {
    itemsByField['Product.competitors'] = [{ name: 'Adyen' }, { name: 'Braintree' }]
    const { db } = DB({
      Product: { name: 'string', competitors: ['Who competes with it? ~>Vendor'] },
      Vendor: { name: 'string' },
    })
    const adyen = await db.Vendor.create({ name: 'Adyen' })

    const product = await db.Product.create({ name: 'Payments' }, { cascade: true, maxDepth: 2 })

    const vendors = await provider.list('Vendor')
    expect(vendors.map((v) => v['name']).sort()).toEqual(['Adyen', 'Braintree'])
    const raw = await provider.get('Product', product.$id)
    expect(raw!['competitors']).toHaveLength(2)
    expect(raw!['competitors']).toContain(adyen.$id)
  })

  it('the built-in LLM path asks once for the list and creates every item', async () => {
    resetValueGenerator()
    generateObject.mockReset()
    generateObject.mockImplementation(async ({ schema }: { schema: Record<string, unknown> }) => {
      if ('items' in schema) {
        return { object: { items: [1, 2, 3, 4].map((n) => ({ name: `P${n}`, description: 'd' })) } }
      }
      return { object: {} }
    })
    const { db } = DB(vendorSchema)

    await db.Vendor.create({ name: 'Stripe' }, { cascade: true, maxDepth: 2 })

    const products = await provider.list('Product')
    expect(products.map((p) => p['name']).sort()).toEqual(['P1', 'P2', 'P3', 'P4'])
    // One list call; no extra per-child call when the seed covers every field.
    expect(generateObject).toHaveBeenCalledTimes(1)
  })
})
