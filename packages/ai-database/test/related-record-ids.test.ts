/**
 * Related record IDs in generation templates.
 *
 * Whether a value is a reference is declared by the schema. The shape of the
 * ID must not matter, and a declared scalar must never be followed.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { dynamicDB, type DynamicData } from './utils/dynamic-db.js'
import { createMemoryProvider } from '../src/memory-provider.js'

const generate = vi.hoisted(() => vi.fn())
vi.mock('ai-functions', () => ({ generateObject: generate }))

beforeEach(() => {
  generate.mockReset()
  generate.mockResolvedValue({ object: { tagline: 'generated' } })
})

function online<T extends Record<string, DynamicData>>(schema: T) {
  return dynamicDB(schema, {
    provider: createMemoryProvider(),
    aiGeneration: { model: 'mock-model', enabled: true },
  }).db
}

/** The resolved $instructions are the first line of the model prompt. */
function instructionsSent() {
  expect(generate).toHaveBeenCalledTimes(1)
  return (generate.mock.calls[0]![0] as { prompt: string }).prompt.split('\n')[0]
}

const ids = [
  { brandId: 'brand', industryId: 'retail' },
  { brandId: 'brand-1', industryId: 'retail-1' },
  { brandId: '6f9619ff-8b86-4d01-b42d-00cf4fc964ff', industryId: 'retail_1' },
]

describe.each(ids)('related IDs $brandId and $industryId', ({ brandId, industryId }) => {
  describe.each([
    ['without $context', {}],
    ['with $context', { $context: ['Brand', 'Brand.industry'] }],
  ])('%s', (_, context) => {
    const schema = (instructions: string) => ({
      Product: {
        ...context,
        $instructions: instructions,
        name: 'string',
        industry: 'string?',
        brand: '->Brand',
        tagline: 'Write a tagline',
      },
      Brand: { name: 'string', industry: '->Industry' },
      Industry: { name: 'string' },
    })

    async function promptFor(instructions: string, data: Record<string, unknown> = {}) {
      const db = online(schema(instructions))
      await db.Industry.create(industryId, { name: 'Retail' })
      await db.Brand.create(brandId, { name: 'Acme', industry: industryId })
      await db.Product.create('p1', { name: 'Mug', brand: brandId, ...data })
      return instructionsSent()
    }

    it('resolves the related record and its own relations', async () => {
      expect(await promptFor('{name} by {brand.name} in {brand.industry.name}')).toBe(
        'Mug by Acme in Retail'
      )
    })

    it('renders a bare relation as its ID', async () => {
      expect(await promptFor('Brand {brand}')).toBe(`Brand ${brandId}`)
    })

    it('keeps a scalar that shares its name with a nested relation', async () => {
      expect(await promptFor('{industry} / {brand.industry.name}', { industry: 'Ceramics' })).toBe(
        'Ceramics / Retail'
      )
    })
  })

  it('does not follow a scalar whose value and name match a record', async () => {
    const db = online({
      Product: { $instructions: 'Label {brand}', brand: 'string', tagline: 'Write a tagline' },
      Brand: { name: 'string' },
    })
    await db.Brand.create(brandId, { name: 'Acme' })
    await db.Product.create('p1', { brand: brandId })
    expect(instructionsSent()).toBe(`Label ${brandId}`)
  })

  it('resolves a relation to any declared union member', async () => {
    const db = online({
      Product: {
        $instructions: 'Made by {maker.name}',
        maker: '->Person|Brand',
        tagline: 'Write a tagline',
      },
      Person: { name: 'string' },
      Brand: { name: 'string' },
    })
    await db.Brand.create(brandId, { name: 'Acme' })
    await db.Product.create('p1', { maker: brandId })
    expect(instructionsSent()).toBe('Made by Acme')
  })
})

it('keeps the ID when the related record does not exist', async () => {
  const db = online({
    Product: { $instructions: 'By {brand}', brand: '->Brand', tagline: 'Write a tagline' },
    Brand: { name: 'string' },
  })
  await db.Product.create('p1', { brand: 'missing' })
  expect(instructionsSent()).toBe('By missing')
})
