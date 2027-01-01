/**
 * Tests for Cascade Generation via ->Type[] Triggers
 *
 * Cascade generation allows automatic recursive creation of related entities
 * through relationship fields (->Type[] arrays). This enables:
 * - Deep entity graph generation with a single create() call
 * - Controlled depth limits to prevent infinite recursion
 * - Progress tracking for long-running cascade operations
 *
 * @packageDocumentation
 */

import { describe, it, expect, vi } from 'vitest'
import { dynamicDB, type DynamicEntity } from './utils/dynamic-db.js'

vi.mock('ai-functions', () => import('./utils/fixture-model.js'))

// TODO: Advanced feature tests - needs investigation
describe('Cascade Generation via ->Type[] Triggers', () => {
  describe('Cascade through relationships', () => {
    it('should cascade generation through ->[] relationships', async () => {
      const { db } = dynamicDB({
        Task: {
          name: 'string',
          problems: ['What problems exist? ->Problem'],
        },
        Problem: {
          description: 'string',
          solutions: ['How to solve? ->Solution'],
        },
        Solution: {
          approach: 'string',
        },
      })

      const task = await db.Task.create({ name: 'Data Entry' }, { cascade: true, maxDepth: 3 })

      const problems = (await task.problems) as DynamicEntity[]
      expect(problems.length).toBeGreaterThan(0)

      const solutions = (await problems[0]!['solutions']) as DynamicEntity[]
      expect(solutions.length).toBeGreaterThan(0)
    })

    it('should cascade through multiple relationship levels', async () => {
      const { db } = dynamicDB({
        Company: {
          name: 'string',
          departments: ['What departments exist? ->Department'],
        },
        Department: {
          name: 'string',
          teams: ['What teams work here? ->Team'],
        },
        Team: {
          name: 'string',
          members: ['Who are the team members? ->Employee'],
        },
        Employee: {
          name: 'string',
          role: 'string',
        },
      })

      const company = await db.Company.create({ name: 'TechCorp' }, { cascade: true, maxDepth: 4 })

      const departments = (await company.departments) as DynamicEntity[]
      expect(departments.length).toBeGreaterThan(0)

      const teams = (await departments[0]!['teams']) as DynamicEntity[]
      expect(teams.length).toBeGreaterThan(0)

      const members = (await teams[0]!['members']) as DynamicEntity[]
      expect(members.length).toBeGreaterThan(0)
    })

    it('should handle mixed relationship types during cascade', async () => {
      const { db } = dynamicDB({
        Project: {
          name: 'string',
          lead: '->Person', // singular reference
          contributors: ['->Person'], // array reference
          milestones: ['What milestones? ->Milestone'],
        },
        Person: {
          name: 'string',
        },
        Milestone: {
          title: 'string',
          deliverables: ['What deliverables? ->Deliverable'],
        },
        Deliverable: {
          description: 'string',
        },
      })

      const project = await db.Project.create({ name: 'Launch v2' }, { cascade: true, maxDepth: 3 })

      // Singular reference should be created
      const lead = (await project.lead) as DynamicEntity
      expect(lead).toBeDefined()
      expect(lead.$type).toBe('Person')

      // Array references should be created
      const contributors = (await project.contributors) as DynamicEntity[]
      expect(contributors.length).toBeGreaterThan(0)

      // Nested cascade should work
      const milestones = (await project.milestones) as DynamicEntity[]
      expect(milestones.length).toBeGreaterThan(0)

      const deliverables = (await milestones[0]!['deliverables']) as DynamicEntity[]
      expect(deliverables.length).toBeGreaterThan(0)
    })
  })

  describe('Respect maxDepth', () => {
    it('should respect maxDepth limit', async () => {
      const { db } = dynamicDB({
        A: { bs: ['->B'] },
        B: { cs: ['->C'] },
        C: { ds: ['->D'] },
        D: { name: 'string' },
      })

      const a = await db.A.create({}, { cascade: true, maxDepth: 2 })

      const bs = (await a.bs) as DynamicEntity[]
      expect(bs.length).toBeGreaterThan(0)

      const cs = (await bs[0]!['cs']) as DynamicEntity[]
      expect(cs.length).toBeGreaterThan(0)

      const ds = (await cs[0]!['ds']) as DynamicEntity[]
      expect(ds.length).toBe(0) // D not generated (depth 3)
    })

    it('should stop at maxDepth=1 (only immediate children)', async () => {
      const { db } = dynamicDB({
        Parent: { children: ['->Child'] },
        Child: { grandchildren: ['->Grandchild'] },
        Grandchild: { name: 'string' },
      })

      const parent = await db.Parent.create({ name: 'Root' }, { cascade: true, maxDepth: 1 })

      const children = (await parent.children) as DynamicEntity[]
      expect(children.length).toBeGreaterThan(0)

      const grandchildren = (await children[0]!['grandchildren']) as string
      expect(grandchildren.length).toBe(0) // Not generated (depth 2)
    })

    it('should not cascade when maxDepth=0', async () => {
      const { db } = dynamicDB({
        Root: { items: ['->Item'] },
        Item: { name: 'string' },
      })

      const root = await db.Root.create({ name: 'Test' }, { cascade: true, maxDepth: 0 })

      const items = (await root.items) as DynamicEntity[]
      expect(items.length).toBe(0) // Not generated (depth 0)
    })

    it('should handle circular references with maxDepth', async () => {
      const { db } = dynamicDB({
        Node: {
          value: 'string',
          children: ['->Node'], // Self-referential
        },
      })

      const node = await db.Node.create({ value: 'root' }, { cascade: true, maxDepth: 3 })

      const level1 = (await node.children) as DynamicEntity[]
      expect(level1.length).toBeGreaterThan(0)

      const level2 = (await level1[0]!['children']) as DynamicEntity[]
      expect(level2.length).toBeGreaterThan(0)

      const level3 = (await level2[0]!['children']) as DynamicEntity[]
      expect(level3.length).toBeGreaterThan(0)

      const level4 = (await level3[0]!['children']) as DynamicEntity[]
      expect(level4.length).toBe(0) // Stopped at maxDepth
    })
  })

  describe('Progress tracking', () => {
    it('should provide cascade progress tracking', async () => {
      const { db } = dynamicDB({
        Industry: { occupations: ['->Occupation'] },
        Occupation: { tasks: ['->Task'] },
        Task: { name: 'string' },
      })

      const progress: any[] = []

      await db.Industry.create(
        { name: 'Software' },
        {
          cascade: true,
          maxDepth: 2,
          onProgress: (p) => progress.push(p),
        }
      )

      expect(progress.some((p) => p.phase === 'generating')).toBe(true)
      expect(progress.some((p) => p.currentType === 'Occupation')).toBe(true)
      expect(progress.find((p) => p.phase === 'complete')).toBeDefined()
    })

    it('should track depth in progress events', async () => {
      const { db } = dynamicDB({
        Level1: { level2s: ['->Level2'] },
        Level2: { level3s: ['->Level3'] },
        Level3: { name: 'string' },
      })

      const progress: any[] = []

      await db.Level1.create(
        {},
        {
          cascade: true,
          maxDepth: 3,
          onProgress: (p) => progress.push(p),
        }
      )

      const depths = progress.filter((p) => p.depth !== undefined).map((p) => p.depth)
      expect(depths).toContain(0)
      expect(depths).toContain(1)
      expect(depths).toContain(2)
    })

    it('should report entity count in progress', async () => {
      const { db } = dynamicDB({
        Container: { items: ['->Item'] },
        Item: { name: 'string' },
      })

      const progress: any[] = []

      await db.Container.create(
        { name: 'Box' },
        {
          cascade: true,
          maxDepth: 1,
          onProgress: (p) => progress.push(p),
        }
      )

      const completeEvent = progress.find((p) => p.phase === 'complete')
      expect(completeEvent).toBeDefined()
      expect(completeEvent.totalEntitiesCreated).toBeGreaterThan(1)
    })

    it('should track types being generated in progress', async () => {
      const { db } = dynamicDB({
        Order: {
          lineItems: ['->LineItem'],
          customer: '->Customer',
        },
        LineItem: { product: '->Product' },
        Product: { name: 'string' },
        Customer: { name: 'string' },
      })

      const typesGenerated: string[] = []

      await db.Order.create(
        {},
        {
          cascade: true,
          maxDepth: 2,
          onProgress: (p) => {
            if (p.currentType && !typesGenerated.includes(p.currentType)) {
              typesGenerated.push(p.currentType)
            }
          },
        }
      )

      expect(typesGenerated).toContain('LineItem')
      expect(typesGenerated).toContain('Customer')
      expect(typesGenerated).toContain('Product')
    })
  })

  describe('Cascade options', () => {
    it('should not cascade by default', async () => {
      const { db } = dynamicDB({
        Article: { comments: ['->Comment'] },
        Comment: { text: 'string' },
      })

      const article = await db.Article.create({ title: 'Test' })

      const comments = (await article.comments) as DynamicEntity[]
      expect(comments.length).toBe(0) // No cascade by default
    })

    it('should support cascade: false to explicitly disable', async () => {
      const { db } = dynamicDB({
        Post: { tags: ['->Tag'] },
        Tag: { name: 'string' },
      })

      const post = await db.Post.create({ title: 'Test' }, { cascade: false })

      const tags = (await post.tags) as DynamicEntity[]
      expect(tags.length).toBe(0)
    })

    it('should use default maxDepth when not specified', async () => {
      const { db } = dynamicDB({
        Root: { children: ['->Child'] },
        Child: { name: 'string' },
      })

      // cascade: true without maxDepth should use sensible default
      const root = await db.Root.create({ name: 'Test' }, { cascade: true })

      const children = (await root.children) as string
      expect(children.length).toBeGreaterThan(0)
    })

    it('should allow filtering which types to cascade', async () => {
      const { db } = dynamicDB({
        Store: {
          products: ['->Product'],
          employees: ['->Employee'],
        },
        Product: { name: 'string' },
        Employee: { name: 'string' },
      })

      const store = await db.Store.create(
        { name: 'MyStore' },
        {
          cascade: true,
          maxDepth: 1,
          cascadeTypes: ['Product'], // Only cascade Product
        }
      )

      const products = (await store.products) as DynamicEntity[]
      expect(products.length).toBeGreaterThan(0)

      const employees = (await store.employees) as DynamicEntity[]
      expect(employees.length).toBe(0) // Not cascaded
    })
  })

  describe('Error handling', () => {
    it('should handle cascade errors gracefully', async () => {
      const { db } = dynamicDB({
        Wrapper: { items: ['->Item'] },
        Item: { name: 'string' },
      })

      const errors: any[] = []

      const wrapper = await db.Wrapper.create(
        { name: 'Test' },
        {
          cascade: true,
          maxDepth: 1,
          onError: (err) => errors.push(err),
        }
      )

      // Even if there are errors, should return the entity
      expect(wrapper).toBeDefined()
      expect(wrapper.$type).toBe('Wrapper')
    })

    it('should support stopOnError option', async () => {
      const { db } = dynamicDB({
        Container: {
          a: ['->TypeA'],
          b: ['->TypeB'],
        },
        TypeA: { name: 'string' },
        TypeB: { name: 'string' },
      })

      const progress: any[] = []

      await db.Container.create(
        {},
        {
          cascade: true,
          maxDepth: 1,
          stopOnError: true,
          onProgress: (p) => progress.push(p),
        }
      )

      // Should still generate entities if no errors occur
      expect(progress.length).toBeGreaterThan(0)
    })
  })
})
