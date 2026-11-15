/**
 * With no embedding provider, similarity is not evidence.
 *
 * The deterministic mock embedding scores unrelated names around 0.98, so with
 * it as the silent default `~>` linked almost anything to anything. Now the
 * memory provider embeds nothing unless a provider is configured (or the mock
 * is explicitly requested), and find-or-create falls back to exact key and
 * normalised name, then creates or escalates by the gate's rules.
 *
 * The package's vitest config opts the rest of the suite into the mock
 * (AI_DATABASE_MOCK_EMBEDDINGS=1); these tests pass `mockEmbeddings: false`.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { DB, setProvider, createMemoryProvider } from '../src/index.js'
import { configureAIGeneration } from '../src/schema/cascade.js'
import { resetEmbeddingWarnings } from '../src/embedding.js'

vi.mock('ai-functions', () => ({ generateObject: vi.fn() }))

let generatedByType: Record<string, Record<string, unknown>> = {}

function schema() {
  return {
    Vendor: {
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

describe('no embedding provider: similarity is off', () => {
  let provider: ReturnType<typeof createMemoryProvider>
  let warn: ReturnType<typeof vi.spyOn>

  beforeEach(async () => {
    resetEmbeddingWarnings()
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    provider = createMemoryProvider({ mockEmbeddings: false })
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
    warn.mockRestore()
    generatedByType = {}
  })

  it('reports no embedding source and stores no vectors', async () => {
    expect(provider.embeddingStatus()).toEqual({ source: 'none' })
    await provider.create('Vendor', 'v1', { name: 'Stripe', description: 'Payments' })
    expect(await provider.getArtifact('Vendor/v1', 'embedding')).toBeNull()
  })

  it('semanticSearch returns nothing and warns once', async () => {
    await provider.create('Vendor', 'v1', { name: 'Stripe', description: 'Payments' })
    expect(await provider.semanticSearch('Vendor', 'Stripe')).toEqual([])
    expect(await provider.semanticSearch('Vendor', 'Adyen')).toEqual([])
    const messages = warn.mock.calls.map((c) => String(c[0]))
    const ours = messages.filter((m) => m.includes('no embedding provider is configured'))
    expect(ours).toHaveLength(1)
    expect(ours[0]).toContain('exact key and normalised name')
  })

  it('an unrelated proposal is created, not linked by mock similarity', async () => {
    generatedByType = {
      Product: { name: 'Checkout', description: 'Hosted checkout' },
      Vendor: { name: 'Adyen', description: 'A vendor' },
    }
    const { db } = DB(schema())
    await db.Vendor.create(
      { name: 'Stripe', description: 'Online money movement' },
      { cascade: true, maxDepth: 2 }
    )

    const vendors = await provider.list('Vendor')
    expect(vendors.map((v) => v['name']).sort()).toEqual(['Adyen', 'Stripe'])
  })

  it('the same name, normalised, still links', async () => {
    generatedByType = {
      Product: { name: 'Payments API', description: 'Accept card payments' },
      Vendor: { name: '  STRIPE ', description: 'A vendor' },
    }
    const { db } = DB(schema())
    const stripe = await db.Vendor.create(
      { name: 'Stripe', description: 'Online money movement' },
      { cascade: true, maxDepth: 2 }
    )

    expect(await provider.list('Vendor')).toHaveLength(1)
    const products = await provider.list('Product')
    expect(products[0]!['vendor']).toBe(stripe.$id)
  })

  it('a hint that equals an existing name links on direct create', async () => {
    const { db } = DB(schema())
    const stripe = await db.Vendor.create({ name: 'Stripe', description: 'Payments' })
    const product = await db.Product.create({
      name: 'Billing',
      description: 'Recurring billing',
      vendorHint: 'stripe',
    })
    expect(await provider.list('Vendor')).toHaveLength(1)
    expect((await provider.get('Product', product.$id))!['vendor']).toBe(stripe.$id)
  })

  it('the mock is used only when explicitly requested', async () => {
    const mocked = createMemoryProvider({ mockEmbeddings: true })
    expect(mocked.embeddingStatus().source).toBe('mock')
    await mocked.create('Vendor', 'v1', { name: 'Stripe', description: 'Payments' })
    expect(await mocked.getArtifact('Vendor/v1', 'embedding')).not.toBeNull()
  })

  it('a configured provider wins and reports its model and thresholds', () => {
    const configured = createMemoryProvider({
      mockEmbeddings: true,
      embeddingProvider: {
        model: 'test-model',
        thresholds: { find: 0.9, judgeFloor: 0.8 },
        async embedTexts(texts: string[]) {
          return { embeddings: texts.map(() => [1, 0]) }
        },
      },
    })
    expect(configured.embeddingStatus()).toEqual({
      source: 'provider',
      model: 'test-model',
      thresholds: { find: 0.9, judgeFloor: 0.8 },
    })
  })
})

describe('an uncalibrated real embedder escalates fuzzy matches', () => {
  it('a near proposal is queued, not linked or minted', async () => {
    const provider = createMemoryProvider({
      embeddingProvider: {
        model: 'uncalibrated-model',
        thresholds: null,
        async embedTexts(texts: string[]) {
          return {
            embeddings: texts.map((t) => {
              const s = t.toLowerCase()
              return [s.includes('stripe') ? 1 : 0, s.includes('payments') ? 1 : 0, 0.1]
            }),
          }
        },
      },
    })
    setProvider(provider)
    const { db, escalations } = DB(schema())
    await db.Vendor.create({ name: 'Stripe', description: 'Online money movement' })
    const product = await db.Product.create({
      name: 'Billing',
      description: 'Recurring billing',
      vendorHint: 'Stripe Payments',
    })

    expect(await provider.list('Vendor')).toHaveLength(1)
    expect((await provider.get('Product', product.$id))!['vendor']).toBeUndefined()
    const listed = await escalations.list()
    expect(listed).toHaveLength(1)
    expect(listed[0]!.mechanism).toBe('no-calibrated-band')
  })
})
