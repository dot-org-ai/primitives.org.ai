/**
 * Tests for decide() - Decision making primitive
 *
 * The decide() function provides structured decision-making with criteria
 * evaluation, confidence scoring, and optional human approval. Unlike
 * ai-functions.decide() which is an LLM-as-judge comparison, this function
 * provides comprehensive decision analysis.
 *
 * The tests that use real AI calls via the Cloudflare AI Gateway are skipped
 * if AI_GATEWAY_URL is not configured.
 */

import { describe, it, expect, vi } from 'vitest'
import type * as AiFunctions from 'ai-functions/generate'
import { generateObject } from 'ai-functions/generate'
import { decide } from '../src/index.js'
import type {
  Worker,
  WorkerDispatcher,
  WorkerDecideInput,
  WorkerDecideOutput,
  RoleTarget,
} from '../src/types.js'
import { hasGateway } from './support/live.js'

// The real function, unless a test gives it an answer
vi.mock('ai-functions/generate', async (importOriginal) => {
  const original = await importOriginal<typeof AiFunctions>()
  return { ...original, generateObject: vi.fn(original.generateObject) }
})

describe('decide() - Decision Making Primitive', () => {
  describe('Unit Tests (no AI)', () => {
    it('should be exported from index', () => {
      expect(decide).toBeDefined()
      expect(typeof decide).toBe('function')
    })

    it('should have yesNo method', () => {
      expect(decide.yesNo).toBeDefined()
      expect(typeof decide.yesNo).toBe('function')
    })

    it('should have prioritize method', () => {
      expect(decide.prioritize).toBeDefined()
      expect(typeof decide.prioritize).toBe('function')
    })

    it('should have withApproval method', () => {
      expect(decide.withApproval).toBeDefined()
      expect(typeof decide.withApproval).toBe('function')
    })
  })

  describe.skipIf(!hasGateway)('Integration Tests (with AI) - Basic Decisions', () => {
    it('should make a decision from options', async () => {
      const decision = await decide({
        options: ['Option A', 'Option B', 'Option C'],
        context: 'Choose the best option for a simple test',
      })

      expect(decision).toBeDefined()
      expect(decision.choice).toBeDefined()
      expect(['Option A', 'Option B', 'Option C']).toContain(decision.choice)
      expect(decision.reasoning).toBeDefined()
      expect(typeof decision.reasoning).toBe('string')
      expect(decision.confidence).toBeDefined()
      expect(typeof decision.confidence).toBe('number')
      expect(decision.confidence).toBeGreaterThanOrEqual(0)
      expect(decision.confidence).toBeLessThanOrEqual(1)
    })

    it('should include alternatives in decision', async () => {
      const decision = await decide({
        options: ['React', 'Vue', 'Svelte'],
        context: 'Choose a frontend framework for a small project',
      })

      expect(decision).toBeDefined()
      expect(decision.alternatives).toBeDefined()
      expect(Array.isArray(decision.alternatives)).toBe(true)
    })

    it('should support criteria evaluation', async () => {
      const decision = await decide({
        options: ['PostgreSQL', 'MongoDB', 'Redis'],
        context: 'Choose a database for an e-commerce application',
        criteria: ['ACID compliance', 'Scalability', 'Ease of use', 'Community support'],
      })

      expect(decision).toBeDefined()
      expect(decision.choice).toBeDefined()
      expect(decision.reasoning).toBeDefined()
      // Reasoning should mention criteria
      expect(decision.reasoning.length).toBeGreaterThan(10)
    })

    it('should handle object options', async () => {
      const decision = await decide({
        options: [
          { id: 'plan-a', name: 'Basic Plan', price: 10 },
          { id: 'plan-b', name: 'Pro Plan', price: 25 },
          { id: 'plan-c', name: 'Enterprise Plan', price: 100 },
        ],
        context: 'Choose the best plan for a startup with limited budget',
      })

      expect(decision).toBeDefined()
      expect(decision.choice).toBeDefined()
    })

    it('should respect includeReasoning option', async () => {
      const decision = await decide({
        options: ['Yes', 'No'],
        context: 'Should we proceed?',
        includeReasoning: true,
      })

      expect(decision.reasoning).toBeDefined()
      expect(decision.reasoning.length).toBeGreaterThan(0)
    })

    it('should handle complex context object', async () => {
      const decision = await decide({
        options: ['Approve', 'Reject', 'Request more info'],
        context: {
          requestType: 'Budget increase',
          amount: 50000,
          department: 'Engineering',
          justification: 'Need to hire additional developer',
          currentBudget: 200000,
          utilizationRate: 0.95,
        },
      })

      expect(decision).toBeDefined()
      expect(decision.choice).toBeDefined()
    })
  })

  describe.skipIf(!hasGateway)('Integration Tests (with AI) - Yes/No Decisions', () => {
    it('should make binary decision', async () => {
      const decision = await decide.yesNo(
        'Should we deploy on Friday?',
        'The deploy is a minor bug fix with good test coverage'
      )

      expect(decision).toBeDefined()
      expect(['yes', 'no']).toContain(decision.choice)
      expect(decision.reasoning).toBeDefined()
      expect(decision.confidence).toBeDefined()
    })

    it('should handle context object in yesNo', async () => {
      const decision = await decide.yesNo('Should we approve this expense?', {
        amount: 500,
        category: 'Software',
        policy: 'Software expenses under $1000 are auto-approved',
      })

      expect(decision).toBeDefined()
      expect(['yes', 'no']).toContain(decision.choice)
    })

    it('should provide confidence score for yesNo', async () => {
      const decision = await decide.yesNo('Is this a valid email format: test@example.com?')

      expect(decision.confidence).toBeGreaterThan(0)
    })
  })

  describe.skipIf(!hasGateway)('Integration Tests (with AI) - Prioritization', () => {
    it('should prioritize items', async () => {
      const prioritized = await decide.prioritize(
        ['Feature A', 'Bug Fix B', 'Tech Debt C', 'Feature D'],
        'Sprint planning for a 2-week sprint'
      )

      expect(prioritized).toBeDefined()
      expect(Array.isArray(prioritized)).toBe(true)
      expect(prioritized.length).toBe(4)

      prioritized.forEach((item) => {
        expect(item.choice).toBeDefined()
        expect(item.rank).toBeDefined()
        expect(typeof item.rank).toBe('number')
        expect(item.reasoning).toBeDefined()
        expect(item.confidence).toBeDefined()
      })
    })

    it('should prioritize with criteria', async () => {
      const prioritized = await decide.prioritize(
        ['Task 1', 'Task 2', 'Task 3'],
        'Project backlog',
        ['User impact', 'Urgency', 'Effort required']
      )

      expect(prioritized).toBeDefined()
      expect(prioritized.length).toBe(3)

      // All items should have a rank
      const ranks = prioritized.map((p) => p.rank)
      expect(ranks.every((r) => typeof r === 'number')).toBe(true)
    })

    it('should prioritize object items', async () => {
      const items = [
        { id: 1, name: 'Critical bug', severity: 'high' },
        { id: 2, name: 'New feature', severity: 'low' },
        { id: 3, name: 'Performance fix', severity: 'medium' },
      ]

      const prioritized = await decide.prioritize(items, 'Bug triage session')

      expect(prioritized).toBeDefined()
      expect(prioritized.length).toBe(3)
    })
  })

  describe.skipIf(!hasGateway)('Integration Tests (with AI) - Decision Quality', () => {
    it('should provide meaningful reasoning', async () => {
      const decision = await decide({
        options: ['AWS', 'GCP', 'Azure'],
        context: 'Choosing a cloud provider for a machine learning startup',
        criteria: ['ML services', 'Pricing', 'Documentation', 'Support'],
      })

      expect(decision.reasoning).toBeDefined()
      expect(decision.reasoning.length).toBeGreaterThan(50)
      // Reasoning should be substantive
    })

    it('should score alternatives', async () => {
      const decision = await decide({
        options: ['TypeScript', 'Python', 'Go', 'Rust'],
        context: 'Choosing a language for a CLI tool',
      })

      if (decision.alternatives && decision.alternatives.length > 0) {
        decision.alternatives.forEach((alt) => {
          expect(alt.option).toBeDefined()
          expect(typeof alt.score).toBe('number')
        })
      }
    })

    it('should normalize confidence to 0-1 range', async () => {
      const decision = await decide({
        options: ['A', 'B'],
        context: 'Simple choice',
      })

      expect(decision.confidence).toBeGreaterThanOrEqual(0)
      expect(decision.confidence).toBeLessThanOrEqual(1)
    })
  })

  describe('The choice', () => {
    const plans = [
      { id: 'a', price: 10, tags: ['x'] },
      { id: 'b', price: 25, since: new Date(0) },
    ]

    it('is the option that the model gives the number of, also an object', async () => {
      const object = {
        choiceIndex: 1,
        reasoning: 'Better',
        confidence: 0.9,
        alternatives: [
          { index: 0, score: 40 },
          { index: 7, score: 90 },
        ],
      }
      vi.mocked(generateObject).mockResolvedValueOnce({ object } as never)
      const decision = await decide({ options: plans })
      expect(decision.choice).toBe(plans[1])
      expect(decision.alternatives).toEqual([{ option: plans[0], score: 40 }])
      expect(decision.alternatives?.[0]?.option).toBe(plans[0])
    })

    it.each([2, -1, 0.5, NaN, null, undefined, '1', 'length', 'map', 'constructor', '__proto__'])(
      'is refused when the model gives the number %s',
      async (choiceIndex) => {
        const object = { choiceIndex, reasoning: 'Better', confidence: 0.9, alternatives: [] }
        vi.mocked(generateObject).mockResolvedValueOnce({ object } as never)
        await expect(decide({ options: ['A', 'B'] })).rejects.toThrow(/chose none of the options/)
      }
    )

    const deciding = (decision: unknown): Worker => ({
      id: 'w',
      name: 'W',
      type: 'agent',
      status: 'available',
      contacts: {},
      dispatch: {
        ask: async () => ({ answer: 'noop' as never }),
        decide: async () => ({ decision: decision as never }),
      },
    })

    it.each<[string, unknown[], unknown, unknown]>([
      ['the option', plans, plans[1], plans[1]],
      ['a copy', plans, { tags: ['x'], price: 10, id: 'a' }, plans[0]],
      ['a copy that went through JSON', plans, JSON.parse(JSON.stringify(plans[1])), plans[1]],
      ['the text of an object', plans, JSON.stringify(plans[1]), plans[1]],
      ['the text of a number', [1, 2], '2', 2],
      ['a text', ['A', 'B'], 'B', 'B'],
    ])(
      'is the option itself when a worker answers with %s',
      async (_n, options, answer, option) => {
        expect((await decide(deciding(answer), { options })).choice).toBe(option)
      }
    )

    it('has a confidence only if the worker gave one', async () => {
      const worker = deciding('A')
      expect(await decide(worker, { options: ['A', 'B'] })).toEqual({
        choice: 'A',
        reasoning: '',
        alternatives: [],
      })
      const given = { decision: 'A', confidence: 0.6, reasoning: 'Cheaper' } as never
      worker.dispatch!.decide = async () => given
      expect(await decide(worker, { options: ['A', 'B'] })).toMatchObject({
        confidence: 0.6,
        reasoning: 'Cheaper',
      })
    })

    it.each<[unknown[], unknown]>([
      [['A', 'B'], 'C'],
      [['A', 'B'], undefined],
      [['A', 'B'], 'length'],
      [plans, { id: 'b' }],
      [plans, '[object Object]'],
    ])('is refused when a worker, asked for %j, answers with %j', async (options, answer) => {
      await expect(decide(deciding(answer), { options })).rejects.toThrow(
        /'w' chose none of the options/
      )
    })
  })

  describe('Decision with Approval', () => {
    it('should have withApproval method that requires approver', async () => {
      // Just verify the signature - actual approval routing is tested in approve.test.ts
      expect(typeof decide.withApproval).toBe('function')
    })
  })

  // ==========================================================================
  // PRD aip-2q19 — Worker dispatch port (Agent / Person / Role) for `decide`
  // ==========================================================================
  describe('Worker dispatch port (PRD aip-2q19)', () => {
    it('routes through a Worker dispatcher when present (Agent filler)', async () => {
      const dispatcherDecide = vi
        .fn<(input: WorkerDecideInput<string>) => Promise<WorkerDecideOutput<string>>>()
        .mockResolvedValue({ decision: 'A' })
      const dispatcher: WorkerDispatcher = {
        ask: async () => ({ answer: 'noop' }),
        decide: dispatcherDecide,
      }
      const worker: Worker = {
        id: 'agent_decider',
        name: 'Decider',
        type: 'agent',
        status: 'available',
        contacts: {},
        dispatch: dispatcher,
      }

      const result = await decide(worker, { options: ['A', 'B', 'C'] })

      expect(dispatcherDecide).toHaveBeenCalledOnce()
      expect(dispatcherDecide).toHaveBeenCalledWith({ options: ['A', 'B', 'C'] })
      expect(result.choice).toBe('A')
    })

    it('forwards context to the dispatcher input', async () => {
      const dispatcherDecide = vi
        .fn<(input: WorkerDecideInput<string>) => Promise<WorkerDecideOutput<string>>>()
        .mockResolvedValue({ decision: 'X' })
      const dispatcher: WorkerDispatcher = {
        ask: async () => ({ answer: 'noop' }),
        decide: dispatcherDecide,
      }
      const worker: Worker = {
        id: 'w',
        name: 'W',
        type: 'agent',
        status: 'available',
        contacts: {},
        dispatch: dispatcher,
      }

      await decide(worker, { options: ['X', 'Y'], context: 'pick the safer one' })

      expect(dispatcherDecide).toHaveBeenCalledWith({
        options: ['X', 'Y'],
        context: 'pick the safer one',
      })
    })

    it('resolves a Role target to its filler before dispatching', async () => {
      const dispatcher: WorkerDispatcher = {
        ask: async () => ({ answer: 'noop' }),
        decide: async () => ({ decision: 'B' }),
      }
      const filler: Worker = {
        id: 'person_priya',
        name: 'Priya',
        type: 'human',
        status: 'available',
        contacts: {},
        dispatch: dispatcher,
      }
      const resolveWorker = vi.fn().mockResolvedValue(filler)
      const role: RoleTarget = {
        $type: 'Role',
        name: 'CEO',
        resolveWorker,
      }

      const result = await decide(role, { options: ['A', 'B'] })

      expect(resolveWorker).toHaveBeenCalledOnce()
      expect(result.choice).toBe('B')
    })

    it('falls back to LLM path when dispatcher has no decide method', async () => {
      const answer = { reasoning: 'B is cheaper', confidence: 0.8 }
      const object = { ...answer, choiceIndex: 1, alternatives: [{ index: 0, score: 40 }] }
      vi.mocked(generateObject)
        .mockClear()
        .mockResolvedValueOnce({ object } as never)
      const ask = vi.fn(async () => ({ answer: 'noop' }))
      const dispatcher: WorkerDispatcher = { ask }
      const worker: Worker = {
        id: 'w',
        name: 'W',
        type: 'agent',
        status: 'available',
        contacts: {},
        dispatch: dispatcher,
      }

      const result = await decide(worker, { options: ['A', 'B'], context: 'Pick a supplier' })

      const alternatives = [{ option: 'A', score: 40 }]
      expect(result).toEqual({ ...answer, choice: 'B', alternatives })
      expect(generateObject).toHaveBeenCalledOnce()
      const { prompt } = vi.mocked(generateObject).mock.calls[0]![0]
      expect(prompt).toContain('Pick a supplier')
      expect(prompt).toMatch(/Options:\n.*"A"\n.*"B"\n/)
      expect(ask).not.toHaveBeenCalled()
    })
  })
})
