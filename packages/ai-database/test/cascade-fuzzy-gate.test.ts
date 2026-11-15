/**
 * Cascade-time `~>` routes through the findOrCreate gate.
 *
 * Before this, `~>` behaved like `->` during a cascade: a Product generated
 * under a Vendor minted a fresh Vendor for its `~>Vendor` field even when that
 * Vendor already existed. Now every `~>` resolution — direct create or cascade —
 * runs the same gate, with all three outcomes honoured:
 *
 * - find (link): the field points at the existing record; nothing is minted
 * - create (mint): nothing near, so the generated candidate is persisted
 * - escalate (quarantine): the best match sits in the marginal band; nothing is
 *   minted, the field stays unresolved, and the escalation is listed
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { DB, setProvider, createMemoryProvider } from '../src/index.js'
import { configureAIGeneration } from '../src/schema/cascade.js'

vi.mock('ai-functions', () => ({ generateObject: vi.fn() }))

/** What the mocked generator returns, per type. */
let generatedByType: Record<string, Record<string, unknown>> = {}

/**
 * Deterministic keyword embedder: one dimension per keyword plus a constant so
 * no vector is all zeros. 'Stripe' vs 'Stripe Payments' scores ~0.70; 'Stripe'
 * vs 'Adyen' scores ~0.01.
 */
const keywordEmbedder = {
  async embedTexts(texts: string[]) {
    return {
      embeddings: texts.map((t) => {
        const s = t.toLowerCase()
        return [
          s.includes('stripe') ? 1 : 0,
          s.includes('payments') ? 1 : 0,
          s.includes('adyen') ? 1 : 0,
          0.1,
        ]
      }),
    }
  },
  cosineSimilarity(a: number[], b: number[]) {
    const dot = a.reduce((sum, x, i) => sum + x * b[i]!, 0)
    const norm = (v: number[]) => Math.sqrt(v.reduce((sum, x) => sum + x * x, 0))
    return dot / (norm(a) * norm(b))
  },
}

function schema(vendorMeta: Record<string, unknown> = {}) {
  return {
    Vendor: {
      ...vendorMeta,
      name: 'string',
      description: 'string',
      products: ['What APIs does this vendor offer? ->Product'],
    },
    Product: {
      name: 'string',
      description: 'string',
      vendor: 'Who makes this product? ~>Vendor',
    },
  }
}

describe('cascade-time ~> routes through the findOrCreate gate', () => {
  let provider: ReturnType<typeof createMemoryProvider>

  beforeEach(async () => {
    provider = createMemoryProvider({ embeddingProvider: keywordEmbedder })
    setProvider(provider)
    configureAIGeneration({ enabled: true })
    const aiFunctions = await import('ai-functions')
    const mock = aiFunctions.generateObject as unknown as ReturnType<typeof vi.fn>
    mock.mockReset()
    mock.mockImplementation(async ({ prompt }: { prompt: string }) => {
      const type = /Generate a (\w+) entity/.exec(prompt)?.[1] ?? ''
      return { object: { ...(generatedByType[type] ?? {}) } }
    })
  })

  afterEach(() => {
    configureAIGeneration({ enabled: true })
    generatedByType = {}
  })

  it('find: links the existing vendor instead of minting a duplicate', async () => {
    generatedByType = {
      Product: { name: 'Payments API', description: 'Accept card payments' },
      Vendor: { name: 'Stripe', description: 'A vendor' },
    }
    const { db } = DB(schema())

    const stripe = await db.Vendor.create(
      { name: 'Stripe', description: 'Online money movement' },
      { cascade: true, maxDepth: 2 }
    )

    const vendors = await provider.list('Vendor')
    expect(vendors).toHaveLength(1)
    const products = await provider.list('Product')
    expect(products).toHaveLength(1)
    expect(products[0]!['vendor']).toBe(stripe.$id)
  })

  it('create: mints when nothing near exists', async () => {
    generatedByType = {
      Product: { name: 'Checkout', description: 'Hosted checkout' },
      Vendor: { name: 'Adyen', description: 'A vendor' },
    }
    const { db } = DB(schema())

    const stripe = await db.Vendor.create(
      { name: 'Stripe', description: 'Online money movement' },
      { cascade: true, maxDepth: 2 }
    )

    const vendors = await provider.list('Vendor')
    expect(vendors).toHaveLength(2)
    const adyen = vendors.find((v) => v['name'] === 'Adyen')
    expect(adyen).toBeDefined()
    const products = await provider.list('Product')
    expect(products[0]!['vendor']).toBe(adyen!['$id'])
    expect(products[0]!['vendor']).not.toBe(stripe.$id)
  })

  it('escalate: does not mint, leaves the field unresolved, and lists the escalation', async () => {
    generatedByType = {
      Product: { name: 'Billing', description: 'Recurring billing' },
      Vendor: { name: 'Stripe Payments', description: 'A vendor' },
    }
    // Marginal band: a best match scoring in [0.5, 0.75) escalates.
    const { db, escalations } = DB(schema({ $judgeFloor: 0.5 }))

    await db.Vendor.create(
      { name: 'Stripe', description: 'Online money movement' },
      { cascade: true, maxDepth: 2 }
    )

    const vendors = await provider.list('Vendor')
    expect(vendors).toHaveLength(1)
    const products = await provider.list('Product')
    expect(products).toHaveLength(1)
    expect(products[0]!['vendor']).toBeUndefined()

    const listed = await escalations.list()
    expect(listed).toHaveLength(1)
    expect(listed[0]).toMatchObject({
      noun: 'Vendor',
      operator: '~>',
      fromType: 'Product',
      fromId: products[0]!['$id'],
      field: 'vendor',
      text: 'Stripe Payments',
      status: 'open',
    })
    expect(listed[0]!.candidates[0]).toMatchObject({ id: vendors[0]!['$id'] })
    expect(listed[0]!.mechanism).toBe('adjudicator-unavailable')
  })

  it('escalate on direct create: a marginal ~> match is not minted either', async () => {
    const { db, escalations } = DB(schema({ $judgeFloor: 0.5 }))
    await db.Vendor.create({ name: 'Stripe', description: 'Online money movement' })

    const product = await db.Product.create({
      name: 'Billing',
      description: 'Recurring billing',
      vendorHint: 'Stripe Payments',
    })

    expect(await provider.list('Vendor')).toHaveLength(1)
    const raw = await provider.get('Product', product.$id)
    expect(raw!['vendor']).toBeUndefined()
    const listed = await escalations.list()
    expect(listed).toHaveLength(1)
    expect(listed[0]).toMatchObject({ noun: 'Vendor', field: 'vendor', text: 'Stripe Payments' })
  })

  it('no $judgeFloor keeps the single-cutoff behaviour: below threshold mints', async () => {
    generatedByType = {
      Product: { name: 'Billing', description: 'Recurring billing' },
      Vendor: { name: 'Stripe Payments', description: 'A vendor' },
    }
    const { db, escalations } = DB(schema())

    await db.Vendor.create(
      { name: 'Stripe', description: 'Online money movement' },
      { cascade: true, maxDepth: 2 }
    )

    expect(await provider.list('Vendor')).toHaveLength(2)
    expect(await escalations.list()).toHaveLength(0)
  })
})
