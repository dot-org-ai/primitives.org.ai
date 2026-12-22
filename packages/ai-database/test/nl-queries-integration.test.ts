/**
 * TDD Tests for Natural Language Queries with LLM Integration
 *
 * A scripted model answers in place of ai-functions, so each test fixes the plan and checks which
 * records it selects and what the model was told. How well a live model plans is not tested here.
 *
 * @packageDocumentation
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  DB,
  setProvider,
  createMemoryProvider,
  setNLQueryGenerator,
  configureAIGeneration,
} from '../src/index.js'
import { createDefaultNLQueryGenerator } from '../src/schema/nl-query-generator.js'
import type { NLQueryGenerator, NLQueryContext, NLQueryPlan } from '../src/index.js'
import { dynamicDB } from './utils/dynamic-db.js'

const generateObject = vi.hoisted(() => vi.fn())
vi.mock('ai-functions', () => ({ generateObject }))

/** Make the model answer with this plan */
function planned(plan: Record<string, unknown>) {
  generateObject.mockResolvedValueOnce({ object: { confidence: 0.92, ...plan } })
}

/** The one call the query made */
function modelCall(): { model: string; prompt: string } {
  expect(generateObject).toHaveBeenCalledTimes(1)
  return generateObject.mock.calls[0]![0]
}

const WEEK_AGO = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()

const names = (result: { results: unknown[] }) =>
  result.results.map((record) => (record as { name: string }).name).sort()

// NL queries with LLM integration tests - template literal syntax implemented
describe('Natural Language Queries with LLM Integration', () => {
  beforeEach(() => {
    setProvider(createMemoryProvider())
    generateObject.mockReset()
    // Reset NL query generator before each test
    setNLQueryGenerator(null as unknown as NLQueryGenerator)
  })

  const schema = {
    Lead: {
      name: 'string',
      score: 'number',
      status: 'string',
      createdAt: 'datetime?',
    },
    Order: {
      total: 'number',
      status: 'string',
      customer: 'string',
      createdAt: 'datetime?',
    },
  } as const

  describe('NL queries convert to filter operations via LLM', () => {
    it('should convert "high scoring leads" to filter operations', async () => {
      configureAIGeneration({ enabled: true, model: 'sonnet' })

      setNLQueryGenerator(createDefaultNLQueryGenerator())

      const { db } = dynamicDB(schema)

      // Seed test data
      await db.Lead.create({ name: 'Alice', score: 95, status: 'active' })
      await db.Lead.create({ name: 'Bob', score: 45, status: 'active' })
      await db.Lead.create({ name: 'Charlie', score: 80, status: 'closed' })

      planned({
        types: ['Lead'],
        filters: { score: { $gt: 70 } },
        interpretation: 'Leads above 70',
      })
      const result = await db.Lead`who are the high scoring leads?`

      expect(names(result)).toEqual(['Alice', 'Charlie'])
      expect(result.interpretation).toBe('Leads above 70')
      expect(result.confidence).toBe(0.92)
      expect(modelCall().prompt).toContain('Query: "who are the high scoring leads?"')
    })

    it('should convert status filter queries to filter operations', async () => {
      configureAIGeneration({ enabled: true, model: 'sonnet' })

      setNLQueryGenerator(createDefaultNLQueryGenerator())

      const { db } = dynamicDB(schema)

      await db.Lead.create({ name: 'Active Lead', score: 50, status: 'active' })
      await db.Lead.create({ name: 'Closed Lead', score: 60, status: 'closed' })

      planned({ types: ['lead'], filters: { status: 'active' }, interpretation: 'Active leads' })
      const result = await db.Lead`which leads are still active?`

      expect(names(result)).toEqual(['Active Lead'])
      expect(result.confidence).toBe(0.92)
      expect(modelCall().prompt).toContain('Query: "which leads are still active?"')
    })

    it('should convert numeric comparison queries', async () => {
      configureAIGeneration({ enabled: true, model: 'sonnet' })

      setNLQueryGenerator(createDefaultNLQueryGenerator())

      const { db } = dynamicDB(schema)

      await db.Order.create({ total: 1000, status: 'completed', customer: 'A' })
      await db.Order.create({ total: 5000, status: 'completed', customer: 'B' })
      await db.Order.create({ total: 3000, status: 'pending', customer: 'C' })

      planned({
        types: ['Order'],
        filters: { total: { $gt: 2000 } },
        interpretation: 'Large orders',
      })
      const result = await db.Order`orders over $2000`

      expect(result.results.map((order) => (order as { total: number }).total).sort()).toEqual([
        3000, 5000,
      ])
      expect(result.confidence).toBe(0.92)
      expect(modelCall().prompt).toContain('Query: "orders over $2000"')
    })
  })

  describe('Schema context provided to LLM for accurate queries', () => {
    it('should provide complete schema context to the LLM', async () => {
      let capturedContext: NLQueryContext | null = null

      const contextCapturingGenerator: NLQueryGenerator = async (
        prompt: string,
        context: NLQueryContext
      ): Promise<NLQueryPlan> => {
        capturedContext = context
        return {
          types: ['Lead'],
          interpretation: prompt,
          confidence: 0.9,
        }
      }

      setNLQueryGenerator(contextCapturingGenerator)

      const { db } = DB(schema)
      await db.Lead`show all leads`

      // Verify context includes schema information
      expect(capturedContext).not.toBeNull()
      expect(capturedContext!.types).toBeDefined()
      expect(capturedContext!.types.length).toBeGreaterThan(0)

      // Check Lead type is included with all fields
      const leadType = capturedContext!.types.find((t) => t.name === 'Lead')
      expect(leadType).toBeDefined()
      expect(leadType!.fields).toContain('name')
      expect(leadType!.fields).toContain('score')
      expect(leadType!.fields).toContain('status')
      expect(leadType!.fields).toContain('createdAt')

      // Check Order type is also included
      const orderType = capturedContext!.types.find((t) => t.name === 'Order')
      expect(orderType).toBeDefined()
      expect(orderType!.fields).toContain('total')
    })

    it('should include singular and plural forms in context', async () => {
      let capturedContext: NLQueryContext | null = null

      const contextCapturingGenerator: NLQueryGenerator = async (
        prompt: string,
        context: NLQueryContext
      ): Promise<NLQueryPlan> => {
        capturedContext = context
        return {
          types: ['Lead'],
          interpretation: prompt,
          confidence: 0.9,
        }
      }

      setNLQueryGenerator(contextCapturingGenerator)

      const { db } = DB(schema)
      await db.Lead`find leads`

      const leadType = capturedContext!.types.find((t) => t.name === 'Lead')
      expect(leadType!.singular).toBe('lead')
      expect(leadType!.plural).toBe('leads')
    })

    it('should include target type when using entity template', async () => {
      let capturedContext: NLQueryContext | null = null

      const contextCapturingGenerator: NLQueryGenerator = async (
        prompt: string,
        context: NLQueryContext
      ): Promise<NLQueryPlan> => {
        capturedContext = context
        return {
          types: [context.targetType || 'Lead'],
          interpretation: prompt,
          confidence: 0.9,
        }
      }

      setNLQueryGenerator(contextCapturingGenerator)

      const { db } = DB(schema)
      await db.Order`pending orders`

      expect(capturedContext!.targetType).toBe('Order')
    })

    it('should include relationships in context', async () => {
      const relationalSchema = {
        Lead: {
          name: 'string',
          company: '->Company',
        },
        Company: {
          name: 'string',
        },
      } as const

      let capturedContext: NLQueryContext | null = null

      const contextCapturingGenerator: NLQueryGenerator = async (
        prompt: string,
        context: NLQueryContext
      ): Promise<NLQueryPlan> => {
        capturedContext = context
        return {
          types: ['Lead'],
          interpretation: prompt,
          confidence: 0.9,
        }
      }

      setNLQueryGenerator(contextCapturingGenerator)

      const { db } = DB(relationalSchema)
      await db.Lead`leads with their companies`

      const leadType = capturedContext!.types.find((t) => t.name === 'Lead')
      expect(leadType!.relationships).toBeDefined()
      expect(leadType!.relationships.length).toBeGreaterThan(0)
      expect(leadType!.relationships[0]).toMatchObject({
        name: 'company',
        to: 'Company',
        cardinality: 'one',
      })
    })
  })

  describe('Temporal queries work (this week, this year, etc.)', () => {
    it('should handle "this week" temporal queries', async () => {
      configureAIGeneration({ enabled: true, model: 'sonnet' })

      setNLQueryGenerator(createDefaultNLQueryGenerator())

      const { db } = dynamicDB(schema)

      // The provider stamps createdAt itself, so the older lead is stored on an older date
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2020-01-01') })
      await db.Lead.create({ name: 'Old Lead', score: 60, status: 'active' })
      vi.useRealTimers()
      await db.Lead.create({ name: 'Recent Lead', score: 50, status: 'active' })

      planned({
        types: ['Lead'],
        filters: { createdAt: { $gte: WEEK_AGO } },
        interpretation: 'Recent',
      })
      const result = await db.Lead`leads created this week`

      expect(names(result)).toEqual(['Recent Lead'])
      expect(result.confidence).toBe(0.92)
      expect(modelCall().prompt).toContain('Query: "leads created this week"')
    })

    describe('with a timeRange in the plan', () => {
      const lead = { status: 'active', score: 1 }

      beforeEach(async () => {
        configureAIGeneration({ enabled: true, model: 'sonnet' })
        setNLQueryGenerator(createDefaultNLQueryGenerator())
        const { db } = dynamicDB(schema)
        vi.useFakeTimers({ toFake: ['Date'] })
        for (const year of [2020, 2021, 2022]) {
          vi.setSystemTime(new Date(`${year}-06-01`))
          await db.Lead.create({ name: String(year), ...lead })
        }
        vi.useRealTimers()
      })

      it.each([
        [{ since: '2021-06-01T00:00:00Z' }, ['2021', '2022']],
        [{ until: '2021-06-01T00:00:00Z' }, ['2020', '2021']],
        [{ since: '2021-01-01T00:00:00Z', until: '2021-12-31T23:59:59Z' }, ['2021']],
      ])('selects records created within %j', async (timeRange, expected) => {
        planned({ types: ['Lead'], timeRange, interpretation: 'In range' })
        const result = await DB(schema).db.Lead`leads from then`

        expect(names(result)).toEqual(expected)
        expect(JSON.parse((result as { query: string }).query)).toHaveProperty('timeRange')
      })

      it('combines it with filters', async () => {
        planned({
          types: ['Lead'],
          filters: { name: { $ne: '2022' } },
          timeRange: { since: '2021-01-01T00:00:00Z' },
          interpretation: 'In range',
        })
        expect(names(await DB(schema).db.Lead`leads from then`)).toEqual(['2021'])
      })

      it('rejects a date it cannot read', async () => {
        planned({ types: ['Lead'], timeRange: { since: 'last week' }, interpretation: 'Recent' })
        await expect(DB(schema).db.Lead`leads from last week`).rejects.toThrow(
          'The model returned an invalid date in timeRange: last week'
        )
      })

      it('rejects when the records have no creation time', async () => {
        const provider = createMemoryProvider()
        provider.list = async () => [{ $id: 'a', $type: 'Lead', name: 'a' }]
        setProvider(provider)
        planned({
          types: ['Lead'],
          timeRange: { since: '2021-01-01T00:00:00Z' },
          interpretation: 'In range',
        })
        await expect(DB(schema).db.Lead`leads from then`).rejects.toThrow(
          'Cannot apply a time range to Lead: 1 of 1 records lack createdAt (a)'
        )
      })

      it('rejects instead of leaving out the records without a creation time', async () => {
        const provider = createMemoryProvider()
        const createdAt = '2021-06-01T00:00:00Z'
        provider.list = async () =>
          [{ createdAt }, {}, { createdAt: null }, {}, {}, {}, {}].map((data, n) => ({
            $id: `lead-${n}`,
            ...data,
          }))
        setProvider(provider)
        const plan = { types: ['Lead'], interpretation: 'In range' }
        planned({ ...plan, timeRange: { since: '2021-01-01T00:00:00Z' } })
        await expect(DB(schema).db.Lead`leads from then`).rejects.toThrow(
          'Cannot apply a time range to Lead: 6 of 7 records lack createdAt (lead-1, lead-2, lead-3, lead-4, lead-5, ...)'
        )
      })
    })

    it('should handle "this year" temporal queries', async () => {
      configureAIGeneration({ enabled: true, model: 'sonnet' })

      setNLQueryGenerator(createDefaultNLQueryGenerator())

      const { db } = DB(schema)

      await db.Order.create({
        total: 1000,
        status: 'completed',
        customer: 'A',
        createdAt: new Date(),
      })

      planned({
        types: ['Order'],
        filters: { createdAt: { $gte: WEEK_AGO } },
        interpretation: 'Recent',
      })
      const result = await db.Order`orders from this year`

      expect(result.results).toHaveLength(1)
      expect(result.confidence).toBe(0.92)
      expect(modelCall().prompt).toContain('Query: "orders from this year"')
    })

    it('should handle "last month" temporal queries', async () => {
      configureAIGeneration({ enabled: true, model: 'sonnet' })

      setNLQueryGenerator(createDefaultNLQueryGenerator())

      const { db } = dynamicDB(schema)
      await db.Lead.create({ name: 'Test', score: 50, status: 'active' })

      planned({
        types: ['Lead'],
        filters: { createdAt: { $lt: '2020-02-01' } },
        interpretation: 'Older',
      })
      const result = await db.Lead`leads from last month`

      expect(result.results).toEqual([])
      expect(result.confidence).toBe(0.92)
      expect(modelCall().prompt).toContain('Query: "leads from last month"')
    })
  })

  describe('Fallback to text search when no NL generator is set', () => {
    it('should use keyword search when no NL generator is set', async () => {
      // Ensure no generator is set
      setNLQueryGenerator(null as unknown as NLQueryGenerator)

      const { db } = dynamicDB(schema)

      await db.Lead.create({ name: 'Enterprise Lead', score: 90, status: 'active' })
      await db.Lead.create({ name: 'Startup Lead', score: 60, status: 'active' })

      const result = await db.Lead`enterprise`

      // Should still return results using keyword search
      expect(result.results).toBeDefined()
      expect(result.confidence).toBe(0.5) // Low confidence for fallback
      expect(result.explanation).toContain('Fallback')
    })

    it('should return all results for "show all" queries in fallback mode', async () => {
      setNLQueryGenerator(null as unknown as NLQueryGenerator)

      const { db } = dynamicDB(schema)

      await db.Lead.create({ name: 'Lead 1', score: 50, status: 'active' })
      await db.Lead.create({ name: 'Lead 2', score: 60, status: 'closed' })
      await db.Lead.create({ name: 'Lead 3', score: 70, status: 'active' })

      const result = await db.Lead`show all leads`

      expect(result.results).toHaveLength(3)
      expect(result.explanation).toContain('Fallback')
    })

    it('should handle empty query in fallback mode', async () => {
      setNLQueryGenerator(null as unknown as NLQueryGenerator)

      const { db } = dynamicDB(schema)

      await db.Lead.create({ name: 'Test Lead', score: 50, status: 'active' })

      const result = await db.Lead``

      expect(result.results).toBeDefined()
      expect(Array.isArray(result.results)).toBe(true)
    })

    it('should reject when the generator fails', async () => {
      const failingGenerator: NLQueryGenerator = async (
        _prompt: string,
        _context: NLQueryContext
      ): Promise<NLQueryPlan> => {
        throw new Error('AI service unavailable')
      }

      setNLQueryGenerator(failingGenerator)

      const { db } = dynamicDB(schema)
      await db.Lead.create({ name: 'Test', score: 50, status: 'active' })

      await expect(db.Lead`find leads`).rejects.toThrow('AI service unavailable')
    })
  })

  describe('Default NL query generator auto-configuration', () => {
    it('should auto-configure NL generator when AI generation is enabled', async () => {
      configureAIGeneration({ enabled: true, model: 'sonnet' })

      setNLQueryGenerator(createDefaultNLQueryGenerator())

      const { db } = dynamicDB(schema)
      await db.Lead.create({ name: 'Active', score: 50, status: 'active' })

      planned({ types: ['Lead'], filters: { status: 'active' }, interpretation: 'Active leads' })
      const result = await db.Lead`active leads`

      expect(names(result)).toEqual(['Active'])
      expect(result.confidence).toBe(0.92)
      expect(modelCall().prompt).toContain('Query: "active leads"')
    })

    it('should use configured model for NL queries', async () => {
      configureAIGeneration({ enabled: true, model: 'opus' })

      setNLQueryGenerator(createDefaultNLQueryGenerator())

      const { db } = dynamicDB(schema)
      await db.Lead.create({ name: 'Test', score: 50, status: 'active' })

      planned({ types: [], interpretation: 'Everything' })
      const result = await db.Lead`any query`

      expect(modelCall().model).toBe('opus')
      // Without a usable type in the plan, the queried type is used
      expect(names(result)).toEqual(['Test'])
      expect(result.confidence).toBe(0.92)
    })
  })

  describe('Model call', () => {
    it('should call the model with schema and prompt', async () => {
      configureAIGeneration({ enabled: true, model: 'sonnet' })

      setNLQueryGenerator(createDefaultNLQueryGenerator())

      const { db } = dynamicDB(schema)
      await db.Lead.create({ name: 'High Value', score: 95, status: 'active' })
      await db.Lead.create({ name: 'Low Value', score: 25, status: 'active' })

      planned({ types: ['Lead'], filters: { score: { $gte: 90 } }, interpretation: 'Top leads' })
      const result = await db.Lead`find high value leads`

      expect(names(result)).toEqual(['High Value'])
      expect(modelCall().prompt).toContain('Query: "find high value leads"')
      expect(result.confidence).toBe(0.92)
    })

    it('should include schema context in prompt to LLM', async () => {
      configureAIGeneration({ enabled: true, model: 'sonnet' })

      setNLQueryGenerator(createDefaultNLQueryGenerator())

      const { db } = dynamicDB(schema)
      await db.Lead.create({ name: 'Active Lead', score: 75, status: 'active' })

      planned({ types: ['Lead'], filters: { status: 'active' }, interpretation: 'Active leads' })
      const result = await db.Lead`active leads`

      const { prompt } = modelCall()
      expect(prompt).toContain('- Lead (lead/leads): Fields: [name, score, status, createdAt]')
      expect(prompt).toContain(
        '- Order (order/orders): Fields: [total, status, customer, createdAt]'
      )
      expect(prompt).toContain('targeting the "Lead" type')
      expect(names(result)).toEqual(['Active Lead'])
      expect(result.confidence).toBe(0.92)
    })
  })
})
