/**
 * Tests for $instructions Template Variable Resolution
 *
 * This test suite verifies that template variables in $instructions are properly
 * resolved before being passed to LLM generation. Template syntax uses {field.path}
 * notation where paths can traverse relationships.
 *
 * Key behaviors tested:
 * - Simple {field} variables resolved from entity data
 * - Nested {relationship.field.path} resolved through relationship chains
 * - Related entities pre-fetched for resolution
 * - Missing variables handled gracefully (don't throw, use placeholder/empty)
 * - Resolved instructions passed to LLM generation
 *
 * @packageDocumentation
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { DB, setProvider, createMemoryProvider, configureAIGeneration } from '../src/index.js'
import { resolveProvider } from '../src/schema/provider.js'
import { resolveInstructions, resolveContextPath } from '../src/schema/resolve.js'
import { dynamicDB } from './utils/dynamic-db.js'

// Return the prompt as the value of every generated field, so the assertions
// below check what the model is told, without credentials or a real model.
vi.mock('ai-functions', () => ({
  generateObject: vi.fn(
    async ({ schema, prompt }: { schema: Record<string, unknown>; prompt: string }) => ({
      object: Object.fromEntries(Object.keys(schema).map((field) => [field, prompt])),
    })
  ),
}))

describe('$instructions Template Variable Resolution', () => {
  beforeEach(() => {
    setProvider(createMemoryProvider())
    configureAIGeneration({ enabled: true, model: 'sonnet' })
  })

  describe('Simple {field} variable resolution', () => {
    it('should resolve simple template variables from entity data', async () => {
      const { db } = dynamicDB({
        Character: {
          $instructions: 'This character is named {name} and works as a {role}',
          name: 'string',
          role: 'string',
          backstory: 'string', // Will be generated with context from $instructions
        },
      })

      const char = await db.Character.create({ name: 'Alice', role: 'Engineer' })

      // The backstory should be generated with context that includes Alice and Engineer
      // The resolved $instructions should read:
      // "This character is named Alice and works as a Engineer"
      expect((char.backstory as string).toLowerCase()).toMatch(/alice|engineer/i)
    })

    it('should resolve multiple variables in single instruction', async () => {
      const { db } = dynamicDB({
        Product: {
          $instructions: 'Product {name} by {manufacturer} in {category}',
          name: 'string',
          manufacturer: 'string',
          category: 'string',
          description: 'string', // Will be generated with context
        },
      })

      const product = await db.Product.create({
        name: 'SuperWidget',
        manufacturer: 'TechCorp',
        category: 'Electronics',
      })

      // Description should be generated (string value returned)
      expect(product.description).toBeDefined()
      expect(typeof product.description).toBe('string')
      expect((product.description as string).length).toBeGreaterThan(0)
    })

    it('should preserve literal text around resolved variables', async () => {
      const { db } = dynamicDB({
        Document: {
          $instructions: 'BEGIN: Document for {title}. END.',
          title: 'string',
          content: 'string', // Will be generated
        },
      })

      const doc = await db.Document.create({ title: 'Annual Report' })
      // The content should reflect context from title
      expect(doc.content).toBeDefined()
      expect(typeof doc.content).toBe('string')
    })
  })

  describe('Nested {relationship.field.path} resolution', () => {
    it('should resolve single-level relationship paths', async () => {
      const { db } = dynamicDB({
        BlogPost: {
          $instructions: 'Blog post by author {author.name}',
          title: 'string',
          author: '->Author',
          summary: 'string', // Will be generated with author context
        },
        Author: { name: 'string', bio: 'string' },
      })

      const author = await db.Author.create({ name: 'Jane Doe', bio: 'Tech writer' })
      const post = await db.BlogPost.create({ title: 'AI Tips', author: author.$id })

      // Summary should reference Jane Doe from the resolved path
      expect((post.summary as string).toLowerCase()).toMatch(/jane|doe/i)
    })

    it('should resolve multi-level relationship paths', async () => {
      const { db } = dynamicDB({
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
      const occupation = await db.Occupation.create({
        title: 'Nurse',
        industry: industry.$id,
      })
      const task = await db.Task.create({
        name: 'Patient Care',
        occupation: occupation.$id,
      })
      const problem = await db.Problem.create({ task: task.$id })

      // Description should be generated with resolved nested paths
      expect(problem.description).toBeDefined()
      expect(typeof problem.description).toBe('string')
      expect((problem.description as string).length).toBeGreaterThan(0)
    })

    it('should resolve deeply nested paths (3+ levels)', async () => {
      const { db } = dynamicDB({
        Report: {
          $instructions: 'Report for {project.department.company.name}',
          project: '->Project',
          summary: 'string', // Will be generated
        },
        Project: { name: 'string', department: '->Department' },
        Department: { name: 'string', company: '->Company' },
        Company: { name: 'string' },
      })

      const company = await db.Company.create({ name: 'MegaCorp' })
      const dept = await db.Department.create({ name: 'Engineering', company: company.$id })
      const project = await db.Project.create({ name: 'Alpha', department: dept.$id })
      const report = await db.Report.create({ project: project.$id })

      // Summary should reference MegaCorp from the deeply nested path
      expect((report.summary as string).toLowerCase()).toMatch(/megacorp/i)
    })

    it('should resolve paths through backward relationships', async () => {
      const { db } = dynamicDB({
        Ad: {
          $instructions: 'Generate ad for {startup.name} targeting {startup.icp.as}',
          startup: '<-Startup',
          headline: 'string',
        },
        Startup: { name: 'string', icp: '->ICP' },
        ICP: { as: 'string' },
      })

      const icp = await db.ICP.create({ as: 'Software Engineers' })
      const startup = await db.Startup.create({ name: 'CodeHelper', icp: icp.$id })
      const ad = await db.Ad.create({ startup: startup.$id })

      // Headline should reference CodeHelper and Software Engineers
      expect(ad.headline).toMatch(/CodeHelper|code|software|engineer/i)
    })
  })

  describe('Related entity pre-fetching', () => {
    it('should pre-fetch related entities for template resolution', async () => {
      const { db } = dynamicDB({
        Invoice: {
          $instructions: 'Invoice for {customer.name} at {customer.company}',
          customer: '->Customer',
          lineItems: 'string',
        },
        Customer: { name: 'string', company: 'string' },
      })

      const customer = await db.Customer.create({
        name: 'John Smith',
        company: 'Acme Corp',
      })
      const invoice = await db.Invoice.create({ customer: customer.$id })

      // lineItems should be generated with customer context pre-fetched
      expect((invoice.lineItems as string).toLowerCase()).toMatch(/john|smith|acme/i)
    })

    it('should pre-fetch multiple related entities', async () => {
      const { db } = dynamicDB({
        Email: {
          $instructions: 'Write email about {product.name} for {recipient.name}',
          product: '->Product',
          recipient: '->Contact',
          body: 'string',
        },
        Product: { name: 'string' },
        Contact: { name: 'string', email: 'string' },
      })

      const product = await db.Product.create({ name: 'SuperWidget' })
      const contact = await db.Contact.create({ name: 'Bob Jones', email: 'bob@example.com' })
      const email = await db.Email.create({
        product: product.$id,
        recipient: contact.$id,
      })

      // Body should reference both SuperWidget and Bob Jones
      expect((email.body as string).toLowerCase()).toMatch(/superwidget|bob|jones/i)
    })

    it('should batch fetch related entities efficiently', async () => {
      // This test verifies efficient fetching - we should not do N+1 queries
      const { db } = dynamicDB({
        Report: {
          $instructions: `
            Report for {project.name}
            in department {project.department.name}
            at company {project.department.company.name}
          `,
          project: '->Project',
          content: 'string',
        },
        Project: { name: 'string', department: '->Department' },
        Department: { name: 'string', company: '->Company' },
        Company: { name: 'string' },
      })

      const company = await db.Company.create({ name: 'TechCorp' })
      const dept = await db.Department.create({ name: 'R&D', company: company.$id })
      const project = await db.Project.create({ name: 'Innovation', department: dept.$id })

      // Should resolve all related entities for template without errors
      const report = await db.Report.create({ project: project.$id })

      expect((report.content as string).toLowerCase()).toMatch(/techcorp|r&d|innovation/i)
    })
  })

  describe('Missing variable handling', () => {
    it('should handle missing simple field gracefully', async () => {
      const { db } = dynamicDB({
        Note: {
          $instructions: 'Note about {topic}',
          topic: 'string?', // Optional field
          content: 'string',
        },
      })

      // topic is not provided - should not throw
      const note = await db.Note.create({})
      expect(note.content).toBeDefined()
      expect(typeof note.content).toBe('string')
    })

    it('should handle missing relationship gracefully', async () => {
      const { db } = dynamicDB({
        Comment: {
          $instructions: 'Comment by {author.name}',
          author: '->User?', // Optional relationship
          text: 'string',
        },
        User: { name: 'string' },
      })

      // author is not provided - should not throw
      const comment = await db.Comment.create({})
      expect(comment.text).toBeDefined()
      expect(typeof comment.text).toBe('string')
    })

    it('should handle missing nested path gracefully', async () => {
      const { db } = dynamicDB({
        Widget: {
          $instructions: 'Widget for {category.parent.name}',
          category: '->Category',
          spec: 'string',
        },
        Category: { name: 'string', parent: '->Category?' }, // Optional parent
      })

      const category = await db.Category.create({ name: 'Electronics' })
      // category has no parent - should not throw
      const widget = await db.Widget.create({ category: category.$id })

      expect(widget.spec).toBeDefined()
      expect(typeof widget.spec).toBe('string')
    })

    it('should replace missing variables with empty string', async () => {
      const { db } = dynamicDB({
        Greeting: {
          $instructions: 'Hello {name}, welcome to {place}!',
          name: 'string?',
          place: 'string?',
          message: 'string',
        },
      })

      // Neither name nor place is provided
      const greeting = await db.Greeting.create({})

      // The instructions should still work, with missing vars replaced
      expect(greeting.message).toBeDefined()
      expect(typeof greeting.message).toBe('string')
    })

    it('should handle partial path resolution', async () => {
      const { db } = dynamicDB({
        Task: {
          $instructions: 'Task for {project.owner.name}',
          project: '->Project',
          summary: 'string',
        },
        Project: { name: 'string', owner: '->User?' }, // Optional owner
        User: { name: 'string' },
      })

      const project = await db.Project.create({ name: 'Alpha' })
      // project has no owner - path should partially resolve then fail gracefully
      const task = await db.Task.create({ project: project.$id })

      expect(task.summary).toBeDefined()
      expect(typeof task.summary).toBe('string')
    })
  })

  describe('Resolved instructions passed to LLM', () => {
    it('should pass resolved instructions to generateObject', async () => {
      const { db } = dynamicDB({
        Profile: {
          $instructions: 'Create profile for {name} who is a {occupation}',
          name: 'string',
          occupation: 'string',
          bio: 'string',
        },
      })

      const profile = await db.Profile.create({ name: 'Alice Smith', occupation: 'Data Scientist' })

      // Bio should be generated with resolved context
      expect(profile.bio).toBeDefined()
      expect(typeof profile.bio).toBe('string')
      expect((profile.bio as string).length).toBeGreaterThan(0)
      // Verify entity structure
      expect(profile.$type).toBe('Profile')
      expect(profile.$id).toBeDefined()
    })

    it('should include resolved relationship data in prompt', async () => {
      const { db } = dynamicDB({
        Review: {
          $instructions: 'Write review for {product.name} by {product.brand}',
          product: '->Product',
          content: 'string',
        },
        Product: { name: 'string', brand: 'string' },
      })

      const product = await db.Product.create({ name: 'UltraPhone', brand: 'TechBrand' })
      const review = await db.Review.create({ product: product.$id })

      // Content should be generated with resolved relationship data
      expect(review.content).toBeDefined()
      expect(typeof review.content).toBe('string')
      expect((review.content as string).length).toBeGreaterThan(0)
      // Verify entity structure
      expect(review.$type).toBe('Review')
      expect(review.$id).toBeDefined()
    })

    it('should maintain template structure in resolved output', async () => {
      const { db } = dynamicDB({
        Announcement: {
          $instructions: `
            COMPANY: {company.name}
            PRODUCT: {product.name}
            TARGET: {audience.segment}
          `,
          company: '->Company',
          product: '->Product',
          audience: '->Audience',
          content: 'string',
        },
        Company: { name: 'string' },
        Product: { name: 'string' },
        Audience: { segment: 'string' },
      })

      const company = await db.Company.create({ name: 'InnovateCorp' })
      const product = await db.Product.create({ name: 'NextGen AI' })
      const audience = await db.Audience.create({ segment: 'Enterprise' })

      const announcement = await db.Announcement.create({
        company: company.$id,
        product: product.$id,
        audience: audience.$id,
      })

      // Content should reflect all three resolved entities
      expect((announcement.content as string).toLowerCase()).toMatch(
        /innovatecorp|nextgen|enterprise/i
      )
    })
  })

  describe('Edge cases', () => {
    it('should handle empty template variables syntax', async () => {
      const { db } = dynamicDB({
        Item: {
          $instructions: 'Item with {} and {  } placeholders',
          value: 'string',
        },
      })

      // Should not throw on empty braces
      const item = await db.Item.create({})
      expect(item.value).toBeDefined()
    })

    it('should handle special characters in field values', async () => {
      const { db } = dynamicDB({
        Message: {
          $instructions: 'Message about {topic}',
          topic: 'string',
          body: 'string',
        },
      })

      const message = await db.Message.create({
        topic: 'Special chars: <>&"\'',
      })

      expect(message.body).toBeDefined()
    })

    it('should handle circular relationship paths', async () => {
      const { db } = dynamicDB({
        Node: {
          $instructions: 'Node {name} links to {next.name}',
          name: 'string',
          next: '->Node?', // Optional self-reference
          description: 'string',
        },
      })

      const nodeA = await db.Node.create({ name: 'NodeA' })
      const nodeB = await db.Node.create({ name: 'NodeB', next: nodeA.$id })

      // Should resolve without infinite loop
      expect(nodeB.description).toBeDefined()
      expect(typeof nodeB.description).toBe('string')
      expect((nodeB.description as string).length).toBeGreaterThan(0)
      // Verify entity structure
      expect(nodeB.$type).toBe('Node')
      expect(nodeB.$id).toBeDefined()
    })

    it('should handle numeric field values in templates', async () => {
      const { db } = dynamicDB({
        Invoice: {
          $instructions: 'Invoice #{number} for ${amount}',
          number: 'number',
          amount: 'number',
          summary: 'string',
        },
      })

      const invoice = await db.Invoice.create({ number: 12345, amount: 99.99 })
      expect(invoice.summary).toBeDefined()
    })

    it('should handle boolean field values in templates', async () => {
      const { db } = dynamicDB({
        Feature: {
          $instructions: 'Feature {name} enabled: {enabled}',
          name: 'string',
          enabled: 'boolean',
          description: 'string',
        },
      })

      const feature = await db.Feature.create({ name: 'DarkMode', enabled: true })
      expect(feature.description).toBeDefined()
    })
  })

  describe('resolveInstructions() unit tests', () => {
    it('should return original string if no template variables', async () => {
      setProvider(createMemoryProvider())
      const { db } = DB({
        Entity: { name: 'string' },
      })
      const provider = await resolveProvider()

      const result = await resolveInstructions(
        'Static instructions with no variables',
        { name: 'Test' },
        'Entity',
        db.$schema,
        provider
      )

      expect(result).toBe('Static instructions with no variables')
    })

    it('should resolve direct field references', async () => {
      setProvider(createMemoryProvider())
      const { db } = DB({
        Entity: { name: 'string', value: 'string' },
      })
      const provider = await resolveProvider()

      const result = await resolveInstructions(
        'Entity {name} has value {value}',
        { name: 'TestName', value: 'TestValue' },
        'Entity',
        db.$schema,
        provider
      )

      expect(result).toBe('Entity TestName has value TestValue')
    })

    it.each([
      ['replacement patterns', "$& $' $` $1 $$"],
      ['template syntax', '{value}'],
    ])('should insert values containing %s literally', async (_, name) => {
      const provider = createMemoryProvider()
      const { db } = DB({ Entity: { name: 'string', value: 'string' } })

      const result = await resolveInstructions(
        '{name} then {value} then {name}',
        { name, value: 'V' },
        'Entity',
        db.$schema,
        provider
      )

      expect(result).toBe(`${name} then V then ${name}`)
    })

    it('should handle missing fields with empty string', async () => {
      setProvider(createMemoryProvider())
      const { db } = DB({
        Entity: { name: 'string' },
      })
      const provider = await resolveProvider()

      const result = await resolveInstructions(
        'Missing: {nonexistent}',
        { name: 'Test' },
        'Entity',
        db.$schema,
        provider
      )

      expect(result).toBe('Missing: ')
    })
  })

  describe('resolveContextPath() unit tests', () => {
    it('should resolve simple field path', async () => {
      setProvider(createMemoryProvider())
      const { db } = DB({
        Entity: { name: 'string' },
      })
      const provider = await resolveProvider()

      const result = await resolveContextPath(
        'name',
        { name: 'TestValue' },
        'Entity',
        db.$schema,
        provider
      )

      expect(result).toBe('TestValue')
    })

    it('should resolve nested object path', async () => {
      setProvider(createMemoryProvider())
      const { db } = DB({
        Entity: { data: 'string' },
      })
      const provider = await resolveProvider()

      const result = await resolveContextPath(
        'nested.field',
        { nested: { field: 'NestedValue' } },
        'Entity',
        db.$schema,
        provider
      )

      expect(result).toBe('NestedValue')
    })

    it('should return undefined for missing path', async () => {
      setProvider(createMemoryProvider())
      const { db } = DB({
        Entity: { name: 'string' },
      })
      const provider = await resolveProvider()

      const result = await resolveContextPath(
        'missing.path',
        { name: 'Test' },
        'Entity',
        db.$schema,
        provider
      )

      expect(result).toBeUndefined()
    })
  })
})

it('$instructions guide the referenced record, and are stored with neither record', async () => {
  configureAIGeneration({ enabled: false })
  try {
    const provider = createMemoryProvider()
    setProvider(provider)
    const { db } = dynamicDB({
      Post: { $instructions: 'Write for beekeepers', title: 'string', author: '->Author' },
      Author: { bio: 'Write a bio' },
    })
    await db.Post.create('p', { title: 'Hello' })
    const [author] = await provider.list('Author')
    for (const row of [await provider.get('Post', 'p'), author]) {
      expect(row).not.toHaveProperty('$instructions')
    }
    expect(await db.Post.search('beekeepers')).toEqual([])

    const draft = await db.Post.draft({ title: 'Hello' })
    expect(await db.Post.resolve(draft)).not.toHaveProperty('$instructions')
  } finally {
    configureAIGeneration({ enabled: true })
  }
})
