/**
 * Cascade Test: Startup Builder Schema
 *
 * Tests cascade generation using a simplified version of the startup-builder schema.
 * This validates the cascade flow: Task -> Problem -> Solution -> HeadlessSaaS -> ICP
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { DB, setProvider, createMemoryProvider, configureAIGeneration } from '../src/index.js'
import { FIXTURE_MARK, callsFor, expectGenerated, generateObject } from './utils/fixture-model.js'
import { dynamicDB, type DynamicEntity } from './utils/dynamic-db.js'

vi.mock('ai-functions', () => import('./utils/fixture-model.js'))

describe('Startup Cascade', () => {
  beforeEach(() => {
    // Use in-memory provider for tests
    setProvider(createMemoryProvider())
    // The fixture model answers in place of ai-functions
    configureAIGeneration({ enabled: true, model: 'sonnet' })
    generateObject.mockClear()
  })

  describe('Schema Definition', () => {
    it('should define a startup cascade schema', () => {
      const { db } = DB({
        Task: {
          title: 'string',
          digital: 'Digital | Physical | Hybrid',
          problems: ['->Problem'],
        },
        Problem: {
          task: '<-Task',
          description: 'string',
          painLevel: 'Low | Medium | High | Critical',
          solutions: ['->Solution'],
        },
        Solution: {
          problem: '<-Problem',
          description: 'string',
          approach: 'Automation | Augmentation | Optimization | Elimination',
          headlessSaaS: '->HeadlessSaaS',
        },
        HeadlessSaaS: {
          solution: '<-Solution',
          existingSaaS: 'string',
          agentNeeds: ['string'],
          icps: ['->ICP'],
        },
        ICP: {
          product: '<-HeadlessSaaS',
          as: 'string',
          at: 'string',
          to: 'string',
        },
      })

      expect(db).toBeTruthy()
      expect(db.Task).toBeTruthy()
      expect(db.Problem).toBeTruthy()
      expect(db.Solution).toBeTruthy()
      expect(db.HeadlessSaaS).toBeTruthy()
      expect(db.ICP).toBeTruthy()
    })
  })

  describe('Single Entity Creation', () => {
    it('should create a Task without cascade', async () => {
      const { db } = DB({
        Task: {
          title: 'string',
          digital: 'Digital | Physical | Hybrid',
        },
      })

      const task = await db.Task.create({
        title: 'Customer Relationship Management',
        digital: 'Digital',
      })

      expect(task).toBeTruthy()
      expect(task.title).toBe('Customer Relationship Management')
      expect(task.digital).toBe('Digital')
    })

    it('should create a Problem with backward reference', async () => {
      const { db } = dynamicDB({
        Task: {
          title: 'string',
          problems: ['<-Problem'],
        },
        Problem: {
          task: '->Task',
          description: 'string',
          painLevel: 'Low | Medium | High | Critical',
        },
      })

      const task = await db.Task.create({ title: 'CRM Tasks' })
      const problem = await db.Problem.create({
        task: task.$id,
        description: 'Manual data entry is time consuming',
        painLevel: 'High',
      })

      expect(problem).toBeTruthy()
      // The task field should reference the task's ID
      // Forward refs are wrapped in thenable proxies, so use String() or await
      const resolvedTask = (await problem.task) as DynamicEntity
      expect(resolvedTask.$id).toBe(task.$id)
    })
  })

  describe('Cascade Generation', () => {
    it('should cascade from Task to Problems', async () => {
      const { db } = dynamicDB({
        Task: {
          $instructions: 'This is a task in a business context',
          title: 'string',
          problems: ['Identify 2 problems with this task ->Problem'],
        },
        Problem: {
          task: '<-Task',
          description: 'What is the problem?',
          painLevel: 'Low | Medium | High | Critical',
        },
      })

      const task = await db.Task.create(
        { title: 'Invoice Processing' },
        { cascade: true, maxDepth: 1 }
      )

      expect(task).toBeTruthy()
      expect(task.title).toBe('Invoice Processing')

      // Check that problems were generated
      const problems = await db.Problem.list()
      expect(problems.length).toBeGreaterThan(0)
      for (const problem of problems) {
        expect(problem.description).toContain(FIXTURE_MARK)
        expect(problem.description).toContain('What is the problem?')
        expect(problem.painLevel).toBe('Low')
        expectGenerated(problem, 'Problem')
      }

      const [call] = callsFor('Problem')
      expect(call?.prompt).toContain('Identify 2 problems with this task')
      expect(call?.prompt).toContain('This is a task in a business context')
      expect(call?.prompt).toContain('Invoice Processing')
    }, 120000)

    it('should cascade through multiple levels', async () => {
      const { db } = dynamicDB({
        Task: {
          title: 'string',
          problems: ['->Problem'],
        },
        Problem: {
          task: '<-Task',
          description: 'string',
          solutions: ['->Solution'],
        },
        Solution: {
          problem: '<-Problem',
          name: 'string',
          approach: 'Automation | Augmentation',
        },
      })

      const task = await db.Task.create(
        { title: 'Data Entry' },
        {
          cascade: true,
          maxDepth: 2,
        }
      )

      expect(task).toBeTruthy()

      // Check cascade created entities
      const problems = await db.Problem.list()
      const solutions = await db.Solution.list()

      expect(problems.length).toBeGreaterThan(0)
      expect(solutions.length).toBeGreaterThan(0)
      expect(problems[0]!.description).toContain(FIXTURE_MARK)
      expectGenerated(problems[0], 'Problem')
      expect(solutions[0]!.name).toContain(FIXTURE_MARK)
      expect(solutions[0]!.approach).toBe('Automation')
      expectGenerated(solutions[0], 'Solution')
    }, 60000)
  })

  describe('Full Startup Cascade', () => {
    it('should run full cascade from Task to ICP', async () => {
      const { db } = dynamicDB({
        Task: {
          $instructions: 'A business task that could be improved with software',
          title: 'string',
          digital: 'Digital | Physical | Hybrid',
          problems: ['What problems exist? ->Problem'],
        },
        Problem: {
          $instructions: 'A specific pain point that costs time or money',
          task: '<-Task',
          description: 'What is the problem?',
          painLevel: 'Low | Medium | High | Critical',
          frequency: 'Rare | Occasional | Frequent | Constant',
          solutions: ['How could this be solved? ->Solution'],
        },
        Solution: {
          $instructions: 'A potential solution approach',
          problem: '<-Problem',
          name: 'string',
          description: 'How does this solution work?',
          approach: 'Automation | Augmentation | Optimization | Elimination',
          headlessSaaS: '->HeadlessSaaS',
        },
        HeadlessSaaS: {
          $instructions: 'An agent-first SaaS product (APIs not UIs)',
          solution: '<-Solution',
          existingSaaS: 'What human SaaS does this replace?',
          differentiator: 'Why is agent-first better?',
          agentNeeds: ['What do AI agents need that humans dont?'],
          icps: ['Who would buy this? ->ICP'],
        },
        ICP: {
          $instructions: 'An Ideal Customer Profile',
          product: '<-HeadlessSaaS',
          as: 'Who are they? (role)',
          at: 'Where do they work? (company type)',
          to: 'What goal are they trying to achieve?',
          sentence: 'As {as} at {at}, I want to {to}',
        },
      })

      const task = await db.Task.create(
        {
          title: 'Customer Support Ticket Routing',
          digital: 'Digital',
        },
        {
          cascade: true,
          maxDepth: 4,
        }
      )

      // Verify entities were created
      const tasks = await db.Task.list()
      const problems = await db.Problem.list()
      const solutions = await db.Solution.list()
      const products = await db.HeadlessSaaS.list()
      const icps = await db.ICP.list()

      expect(task).toBeTruthy()
      expect(tasks.length).toBeGreaterThan(0)
      expect(problems.length).toBeGreaterThan(0)
      expect(solutions.length).toBeGreaterThan(0)
      expect(products.length).toBeGreaterThan(0)
      expect(icps.length).toBeGreaterThan(0)

      // Every record below the root holds what the model answered
      const generated = {
        Problem: problems,
        Solution: solutions,
        HeadlessSaaS: products,
        ICP: icps,
      }
      for (const [type, records] of Object.entries(generated)) {
        for (const record of records) expectGenerated(record, type)
      }
      expect(problems[0]!.description).toContain(FIXTURE_MARK)
      expect(solutions[0]!.description).toContain(FIXTURE_MARK)
      expect(products[0]!.existingSaaS).toContain(FIXTURE_MARK)
      expect(icps[0]!.as).toContain(FIXTURE_MARK)
    }, 120000)
  })
})
