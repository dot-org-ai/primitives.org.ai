/**
 * Tests for Context Propagation via $instructions and $context
 *
 * Context propagation enables:
 * - Entity-level prompting with $instructions
 * - Template variable resolution for dynamic context
 * - Explicit context dependencies via $context
 *
 * @packageDocumentation
 */

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { dynamicDB, type DynamicData, type DynamicEntity } from './utils/dynamic-db.js'
import { getAIGenerationConfig } from '../src/schema.js'
import { createMemoryProvider } from '../src/memory-provider.js'

const generate = vi.hoisted(() => vi.fn())
vi.mock('ai-functions', () => ({ generateObject: generate }))
beforeEach(() => {
  generate.mockReset()
})

function offline<T extends Record<string, DynamicData>>(schema: T) {
  return dynamicDB(schema, { provider: createMemoryProvider(), aiGeneration: { enabled: false } })
}

it('isolates concurrent generation settings and propagates enabled model failures', async () => {
  const defaults = getAIGenerationConfig()
  const schema = {
    Product: {
      $instructions: 'Describe {name}',
      name: 'string',
      description: 'Describe this product',
    },
  }
  generate.mockResolvedValueOnce({ object: { description: 'output from configured model' } })
  const enabled = dynamicDB(schema, {
    provider: createMemoryProvider(),
    aiGeneration: { model: 'isolated-model', enabled: true },
  }).db
  const disabled = offline(schema).db
  const [live, local] = await Promise.all([
    enabled.Product.create({ name: 'Model input' }),
    disabled.Product.create({ name: 'Offline input' }),
  ])
  expect(live.description).toBe('output from configured model')
  expect(local.description).not.toBe(live.description)
  expect(generate).toHaveBeenCalledTimes(1)
  expect(generate).toHaveBeenCalledWith(
    expect.objectContaining({
      model: 'isolated-model',
      prompt: expect.stringContaining('Describe Model input'),
      schema: { description: 'Describe this product' },
    })
  )
  generate.mockRejectedValueOnce(new Error('model unavailable'))
  await expect(enabled.Product.create({ name: 'Retry' })).rejects.toThrow('model unavailable')
  expect(getAIGenerationConfig()).toEqual(defaults)
})

it.each([true, false])(
  'preserves supplied prompt fields with generation enabled = %s',
  async (enabled) => {
    const { db } = dynamicDB(
      {
        Product: {
          $instructions: 'Describe {name}',
          name: 'string',
          description: 'Describe this product',
        },
      },
      { provider: createMemoryProvider(), aiGeneration: { enabled } }
    )
    generate.mockResolvedValue({ object: { description: 'replacement' } })
    const product = await db.Product.create('p1', { name: 'Manual', description: 'Handwritten' })
    expect(product.description).toBe('Handwritten')
    expect(generate).not.toHaveBeenCalled()
  }
)

describe('Context Propagation via $instructions and $context', () => {
  afterEach(() => {
    expect(generate).not.toHaveBeenCalled()
  })
  describe('$instructions for entity-level prompting', () => {
    it('should use $instructions for entity-level prompting', async () => {
      const { db } = offline({
        Startup: {
          $instructions: 'This is a B2B SaaS startup targeting enterprise customers',
          idea: 'What problem does this solve? ->Idea',
        },
        Idea: { problem: 'string', solution: 'string' },
      })

      const startup = await db.Startup.create({ name: 'Acme' })
      const idea = (await startup.idea) as DynamicEntity
      expect((idea['problem'] as string).toLowerCase()).toMatch(/enterprise|business|company/i)
    })

    it('should apply $instructions to AI-generated fields', async () => {
      const { db } = offline({
        Product: {
          $instructions: 'This is a luxury product for high-end customers',
          name: 'string',
          description: 'Describe this product',
        },
      })

      const product = await db.Product.create({ name: 'Elite Watch' })
      expect((product.description as string).toLowerCase()).toMatch(
        /luxury|premium|exclusive|high-end|elegant/i
      )
    })

    it('should allow $instructions to influence generation context', async () => {
      const { db } = offline({
        Character: {
          $instructions: 'This character is from a medieval fantasy setting',
          name: 'string',
          backstory: 'What is their history?',
        },
      })

      const character = await db.Character.create({ name: 'Sir Aldric' })
      expect((character.backstory as string).toLowerCase()).toMatch(
        /king|knight|castle|sword|dragon|quest|kingdom/i
      )
    })
  })

  describe('Template variable resolution', () => {
    it('should resolve template variables in $instructions', async () => {
      const { db } = offline({
        Problem: {
          $instructions: `
            Identify problems for occupation: {task.occupation.title}
            in industry: {task.occupation.industry.name}
          `,
          task: '<-Task',
          description: 'string',
        },
        Task: { name: 'string', occupation: '->Occupation' },
        Occupation: { title: 'string', industry: '->Industry' },
        Industry: { name: 'string' },
      })

      const industry = await db.Industry.create({ name: 'Healthcare' })
      const occupation = await db.Occupation.create({ title: 'Nurse', industry: industry.$id })
      const task = await db.Task.create({ name: 'Documentation', occupation: occupation.$id })
      const problem = await db.Problem.create({ task: task.$id })

      expect((problem.description as string).toLowerCase()).toMatch(/nurse|healthcare|patient/i)
    })

    it('does not find keywords in the ids of records', async () => {
      const { db } = offline({
        Problem: {
          $instructions: 'Identify problems for occupation: {task.occupation.title}',
          task: '<-Task',
          description: 'string',
        },
        Task: { name: 'string', occupation: '->Occupation' },
        Occupation: { title: 'string' },
      })

      const occupation = await db.Occupation.create('8b2b1c5e-0b2b-4b2b-8b2b-1b2b3b2b5b2b', {
        title: 'Nurse',
      })
      const task = await db.Task.create('0b2b1c5e-0b2b-4b2b-8b2b-1b2b3b2b5b2b', {
        name: 'Documentation',
        occupation: occupation.$id,
      })
      const problem = await db.Problem.create({ task: task.$id })

      expect(problem.description).toMatch(/nurse/i)
    })

    it('should resolve nested template variables', async () => {
      const { db } = offline({
        Report: {
          $instructions: `
            Generate report for:
            Company: {project.company.name}
            Industry: {project.company.industry}
          `,
          project: '<-Project',
          summary: 'string',
        },
        Project: { name: 'string', company: '->Company' },
        Company: { name: 'string', industry: 'string' },
      })

      const company = await db.Company.create({ name: 'TechCorp', industry: 'Technology' })
      const project = await db.Project.create({ name: 'AI Initiative', company: company.$id })
      const report = await db.Report.create({ project: project.$id })

      expect((report.summary as string).toLowerCase()).toMatch(/techcorp|technology|tech/i)
    })

    it('should handle missing template variables gracefully', async () => {
      const { db } = offline({
        Note: {
          $instructions: 'Context: {optional.field}',
          content: 'string',
        },
      })

      // Should not throw when template variable cannot be resolved
      const note = await db.Note.create({ name: 'Test Note' })
      expect(note.content).toBeDefined()
    })
  })

  describe('Explicit $context dependencies', () => {
    it('should declare explicit context dependencies', async () => {
      const { db } = offline({
        Ad: {
          $context: ['Startup', 'ICP'],
          $instructions: 'Generate ad for {startup.name} targeting {icp.as}',
          startup: '<-Startup',
          headline: 'string (30 chars)',
        },
        Startup: { name: 'string', icp: '->ICP' },
        ICP: { as: 'string' },
      })

      const icp = await db.ICP.create({ as: 'Software Engineers' })
      const startup = await db.Startup.create({ name: 'CodeHelper', icp: icp.$id })
      const ad = await db.Ad.create({ startup: startup.$id })

      expect(ad.headline).toContain('CodeHelper')
      expect((ad.headline as string).length).toBeLessThanOrEqual(30)
      const custom = await db.Ad.create({ startup: startup.$id, headline: 'Custom headline' })
      expect(custom.headline).toBe('Custom headline')
    })

    it('should auto-resolve $context dependencies', async () => {
      const { db } = offline({
        Email: {
          $context: ['Customer', 'Product'],
          $instructions: 'Write email about {product.name} for {customer.name}',
          customer: '<-Customer',
          product: '->Product',
          subject: 'string',
          body: 'string',
        },
        Customer: { name: 'string' },
        Product: { name: 'string' },
      })

      const customer = await db.Customer.create({ name: 'John' })
      const product = await db.Product.create({ name: 'SuperWidget' })
      const email = await db.Email.create({
        customer: customer.$id,
        product: product.$id,
      })

      expect((email.subject as string).toLowerCase()).toMatch(/superwidget|john/i)
    })

    it('should support multiple context entities of the same type', async () => {
      const { db } = offline({
        Comparison: {
          $context: ['ProductA', 'ProductB'],
          $instructions: 'Compare {productA.name} with {productB.name}',
          productA: '->Product',
          productB: '->Product',
          analysis: 'string',
        },
        Product: { name: 'string', features: 'string' },
      })

      const productA = await db.Product.create({
        name: 'Widget Pro',
        features: 'Advanced features',
      })
      const productB = await db.Product.create({ name: 'Widget Lite', features: 'Basic features' })
      const comparison = await db.Comparison.create({
        productA: productA.$id,
        productB: productB.$id,
      })

      expect((comparison.analysis as string).toLowerCase()).toMatch(
        /widget pro|widget lite|compare|versus|vs/i
      )
    })
  })

  describe('Context propagation through relationships', () => {
    it('should propagate context through parent-child relationships', async () => {
      const { db } = offline({
        Campaign: {
          $instructions: 'Marketing campaign for tech startups',
          name: 'string',
          ads: ['->Ad'],
        },
        Ad: {
          $instructions: 'Inherit context from parent campaign',
          headline: 'string',
          copy: 'string',
        },
      })

      const campaign = await db.Campaign.create(
        { name: 'Tech Launch' },
        { cascade: true, maxDepth: 1 }
      )

      const ads = (await campaign.ads) as DynamicEntity[]
      expect(ads.length).toBeGreaterThan(0)
      expect((ads[0]!['copy'] as string).toLowerCase()).toMatch(/tech|startup|launch/i)
    })

    it('should merge $instructions from parent and child entities', async () => {
      const { db } = offline({
        Store: {
          $instructions: 'Luxury retail brand',
          name: 'string',
          products: ['->StoreProduct'],
        },
        StoreProduct: {
          $instructions: 'Focus on quality and craftsmanship',
          name: 'string',
          tagline: 'string',
        },
      })

      const store = await db.Store.create({ name: 'Luxe Boutique' }, { cascade: true, maxDepth: 1 })

      const products = (await store.products) as DynamicEntity[]
      expect(products.length).toBeGreaterThan(0)
      // Should reflect both luxury and quality instructions (broad pattern for AI-generated content)
      expect((products[0]!['tagline'] as string).toLowerCase()).toMatch(
        /luxury|quality|premium|craftsmanship|elegant|elegance|timeless|softness|exquisite|refined|opulen|indulg|discern|exclusiv|sophistic|finest|artisan|heritage|bespoke/i
      )
    })
  })
})
