/**
 * Tests for ai-functions generateObject integration
 *
 * Verifies that ai-database uses generateObject from ai-functions
 * for AI-powered entity field generation instead of placeholder values.
 *
 * The deterministic model in ./utils/fixture-model.ts answers in place of ai-functions, and each
 * answer repeats the prompt, so the tests check both what was stored and what the model was told.
 *
 * @packageDocumentation
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { DB, setProvider, createMemoryProvider, configureAIGeneration } from '../src/index.js'
import { FIXTURE_MARK, callsFor, expectGenerated, generateObject } from './utils/fixture-model.js'
import { dynamicDB, type DynamicEntity } from './utils/dynamic-db.js'

vi.mock('ai-functions', () => import('./utils/fixture-model.js'))

describe('ai-functions Generation Integration', () => {
  beforeEach(() => {
    setProvider(createMemoryProvider())
    configureAIGeneration({ enabled: true, model: 'sonnet' })
    generateObject.mockClear()
  })

  describe('Forward Exact (->) with generateObject', () => {
    it('should generate forward exact fields with AI', async () => {
      const { db } = dynamicDB({
        Startup: {
          name: 'string',
          idea: 'What problem does this solve? ->Idea',
        },
        Idea: { problem: 'string', solution: 'string' },
      })

      const startup = await db.Startup.create({ name: 'DevFlow' })
      const idea = (await startup.idea) as DynamicEntity

      // Verify the Idea was generated with proper structure
      expect(idea).toBeDefined()
      expect(idea.$type).toBe('Idea')
      expect(idea.$id).toBeTruthy()

      // AI-generated fields should be non-empty strings
      expect(idea['problem']).toContain(FIXTURE_MARK)
      expect(idea['solution']).toContain(FIXTURE_MARK)
      expectGenerated(idea, 'Idea')
    }, 30000)

    it('should pass target entity schema to AI generation', async () => {
      const { db } = dynamicDB({
        Startup: {
          name: 'string',
          idea: 'Generate a startup idea ->Idea',
        },
        Idea: { problem: 'string', solution: 'string' },
      })

      const startup = await db.Startup.create({ name: 'TechCorp' })
      const idea = (await startup.idea) as DynamicEntity

      // Verify generated entity has correct structure matching schema
      expect(idea.$type).toBe('Idea')
      expect('problem' in idea).toBe(true)
      expect('solution' in idea).toBe(true)
      expect(idea['problem']).toContain(FIXTURE_MARK)
      expect(idea['solution']).toContain(FIXTURE_MARK)
      expectGenerated(idea, 'Idea')
    }, 30000)

    it('should use AI-generated values for entity creation', async () => {
      const { db } = dynamicDB({
        Startup: {
          name: 'string',
          idea: 'What problem? ->Idea',
        },
        Idea: { problem: 'string', solution: 'string' },
      })

      const startup = await db.Startup.create({ name: 'AIStartup' })
      const idea = (await startup.idea) as DynamicEntity

      // The generated values should be meaningful strings (not placeholders)
      expect(idea['problem']).toBeTruthy()
      expect(idea['solution']).toBeTruthy()

      // AI-generated content should have substance (more than just field names)
      expect((idea['problem'] as string).length).toBeGreaterThan(5)
      expect((idea['solution'] as string).length).toBeGreaterThan(5)
    }, 30000)

    it('should generate entities for minimal arrow syntax', async () => {
      const { db } = dynamicDB({
        Startup: {
          name: 'string',
          idea: '->Idea',
        },
        Idea: { description: 'string' },
      })

      const startup = await db.Startup.create({ name: 'TestCo' })
      const idea = (await startup.idea) as DynamicEntity

      // Even with minimal prompt, should generate valid entity
      expect(idea).toBeDefined()
      expect(idea.$type).toBe('Idea')
      expect(idea['description']).toContain(FIXTURE_MARK)
      expectGenerated(idea, 'Idea')
    }, 30000)
  })

  describe('Context-aware generation', () => {
    it('should include parent entity data in generation context', async () => {
      const { db } = dynamicDB({
        Company: {
          name: 'string',
          industry: 'string',
          product: 'What product suits this company? ->Product',
        },
        Product: { name: 'string', description: 'string' },
      })

      const company = await db.Company.create({ name: 'HealthTech', industry: 'Healthcare' })
      const product = (await company.product) as DynamicEntity

      // Product should be generated with proper structure
      expect(product).toBeDefined()
      expect(product.$type).toBe('Product')
      expect(product['name']).toContain(FIXTURE_MARK)
      expect(product['description']).toContain(FIXTURE_MARK)
      expectGenerated(product, 'Product')
      expect(callsFor('Product')[0]?.prompt).toContain('What product suits this company?')
      expect(callsFor('Product')[0]?.prompt).toContain('HealthTech')
      expect(callsFor('Product')[0]?.prompt).toContain('Healthcare')

      // The AI should incorporate parent context (healthcare/healthtech theme)
      // We can't assert exact content, but we can verify non-empty meaningful output
    }, 30000)

    it('should include $instructions in generation context', async () => {
      const { db } = dynamicDB({
        Startup: {
          $instructions: 'This is a B2B SaaS startup targeting enterprise customers',
          name: 'string',
          pitch: 'Generate a pitch ->Pitch',
        },
        Pitch: { headline: 'string', value_prop: 'string' },
      })

      const startup = await db.Startup.create({ name: 'EnterpriseCo' })
      const pitch = (await startup.pitch) as DynamicEntity

      // Pitch should be generated with proper structure
      expect(pitch).toBeDefined()
      expect(pitch.$type).toBe('Pitch')
      expect(pitch['headline']).toContain(FIXTURE_MARK)
      expect(pitch['value_prop']).toContain(FIXTURE_MARK)
      expectGenerated(pitch, 'Pitch')
      expect(callsFor('Pitch')[0]?.prompt).toContain(
        'This is a B2B SaaS startup targeting enterprise customers'
      )

      // AI should generate meaningful content influenced by $instructions
    }, 30000)
  })

  describe('Prompt field generation', () => {
    // NOTE: Direct prompt fields (e.g., description: 'Write a description')
    // are not supported in the current schema parser. AI generation for
    // non-relationship fields is handled via $instructions context.
    // This test verifies that pattern works through forward exact relations.

    it('should use $instructions context for generation', async () => {
      const { db } = dynamicDB({
        Product: {
          $instructions: 'This is a premium B2B SaaS product',
          name: 'string',
          details: '->ProductDetails',
        },
        ProductDetails: { headline: 'string', content: 'string' },
      })

      const product = await db.Product.create({ name: 'SuperWidget' })
      const details = (await product.details) as DynamicEntity

      // ProductDetails should be generated with AI
      expect(details).toBeDefined()
      expect(details.$type).toBe('ProductDetails')
      expect(details['headline']).toContain(FIXTURE_MARK)
      expect(details['content']).toContain(FIXTURE_MARK)
      expectGenerated(details, 'ProductDetails')
      expect(callsFor('ProductDetails')[0]?.prompt).toContain('This is a premium B2B SaaS product')
    }, 30000)
  })

  describe('Value provided behavior', () => {
    it('should not generate AI content when value is provided', async () => {
      const { db } = DB({
        Startup: {
          name: 'string',
          idea: 'What problem? ->Idea',
        },
        Idea: { problem: 'string', solution: 'string' },
      })

      // Create an idea manually first
      const existingIdea = await db.Idea.create({
        problem: 'Manual problem text',
        solution: 'Manual solution text',
      })

      // Create startup with the existing idea
      const startup = await db.Startup.create({
        name: 'ManualCo',
        idea: existingIdea.$id,
      })

      const idea = (await startup.idea) as DynamicEntity

      // The manually created values should be preserved
      expect(idea['problem']).toBe('Manual problem text')
      expect(idea['solution']).toBe('Manual solution text')
      expect(generateObject).not.toHaveBeenCalled()
    }, 30000)
  })

  describe('Complex schema generation', () => {
    it('should generate entities with multiple AI-generated fields', async () => {
      const { db } = dynamicDB({
        Company: {
          name: 'string',
          profile: 'Generate a company profile ->Profile',
        },
        Profile: {
          mission: 'string',
          vision: 'string',
          values: 'string',
          tagline: 'string',
        },
      })

      const company = await db.Company.create({ name: 'InnovateTech' })
      const profile = (await company.profile) as DynamicEntity

      // All fields should be generated with proper types
      expect(profile.$type).toBe('Profile')
      expect(profile['mission']).toContain(FIXTURE_MARK)
      expect(profile['vision']).toContain(FIXTURE_MARK)
      expect(profile['values']).toContain(FIXTURE_MARK)
      expect(profile['tagline']).toContain(FIXTURE_MARK)
      expectGenerated(profile, 'Profile')

      // All fields should have content
    }, 30000)
  })
})
