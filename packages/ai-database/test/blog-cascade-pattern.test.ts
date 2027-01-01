/**
 * Quick test to verify db4.ai Blog cascade pattern works in ai-database
 * The deterministic model in ./utils/fixture-model.ts answers in place of ai-functions
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setProvider, createMemoryProvider, configureAIGeneration } from '../src/index.js'
import { FIXTURE_MARK, callsFor, expectGenerated, generateObject } from './utils/fixture-model.js'
import { dynamicDB, type DynamicEntity } from './utils/dynamic-db.js'

vi.mock('ai-functions', () => import('./utils/fixture-model.js'))

// TODO: Advanced feature tests - needs investigation
describe('Blog Cascade Pattern (db4.ai style)', () => {
  beforeEach(() => {
    setProvider(createMemoryProvider())
    configureAIGeneration({ enabled: true, model: 'sonnet' })
    generateObject.mockClear()
  })

  it('should support prompt-driven forward exact generation (->Type)', async () => {
    const { db } = dynamicDB({
      Startup: {
        name: 'string',
        idea: 'What problem does this solve? ->Idea',
      },
      Idea: {
        problem: 'string',
        solution: 'string',
      },
    })

    const startup = await db.Startup.create({ name: 'TestStartup' })

    // Access the idea
    const idea = (await startup.idea) as DynamicEntity
    expect(idea).toBeDefined()
    expect(idea.$type).toBe('Idea')

    // Verify generated content has proper structure
    expect(idea['problem']).toContain(FIXTURE_MARK)

    expect(idea['solution']).toContain(FIXTURE_MARK)
    expectGenerated(idea, 'Idea')
    expect(callsFor('Idea')[0]?.prompt).toContain('What problem does this solve?')
    expect(callsFor('Idea')[0]?.prompt).toContain('TestStartup')
  })

  it('should handle Company -> Product cascade', async () => {
    const { db } = dynamicDB({
      Company: {
        name: 'string',
        product: 'Generate a product for this company ->Product',
      },
      Product: {
        name: 'string',
        description: 'string',
      },
    })

    const company = await db.Company.create({ name: 'Acme Corp' })

    expect(company).toBeDefined()
    expect(company.$type).toBe('Company')
    expect(company.name).toBe('Acme Corp')

    // Access the product (should be generated via forward exact)
    const product = (await company.product) as DynamicEntity
    expect(product).toBeDefined()
    expect(product.$type).toBe('Product')

    // Verify generated content has proper structure
    expect(product['name']).toContain(FIXTURE_MARK)

    expect(product['description']).toContain(FIXTURE_MARK)
    expectGenerated(product, 'Product')
  })

  it('should cascade through multiple levels', async () => {
    const { db } = dynamicDB({
      Blog: {
        title: 'string',
        topic: 'Generate the main topic ->Topic',
      },
      Topic: {
        name: 'string',
        post: 'Write a blog post about this topic ->Post',
      },
      Post: {
        title: 'string',
        content: 'string',
      },
    })

    const blog = await db.Blog.create({ title: 'AI Services Blog' })

    expect(blog).toBeDefined()
    expect(blog.title).toBe('AI Services Blog')

    // Access topic (level 1 cascade)
    const topic = (await blog.topic) as DynamicEntity
    expect(topic).toBeDefined()
    expect(topic.$type).toBe('Topic')

    // Verify topic has generated content
    expect(topic['name']).toContain(FIXTURE_MARK)
    expectGenerated(topic, 'Topic')

    // Access post (level 2 cascade)
    const post = (await topic['post']) as DynamicEntity
    expect(post).toBeDefined()
    expect(post.$type).toBe('Post')

    // Verify post has generated content
    expect(post['title']).toContain(FIXTURE_MARK)

    expect(post['content']).toContain(FIXTURE_MARK)
    expectGenerated(post, 'Post')
  })

  it('should include context in generation prompt', async () => {
    const { db } = dynamicDB({
      Company: {
        $instructions: 'This is a B2B SaaS company',
        name: 'string',
        industry: 'string',
        product: 'Generate a product suited for this company ->Product',
      },
      Product: {
        name: 'string',
        description: 'string',
      },
    })

    const company = await db.Company.create({
      name: 'TechCorp',
      industry: 'Enterprise Software',
    })

    // Access the product to trigger generation
    const product = (await company.product) as DynamicEntity

    // Verify generated product has proper structure
    expect(product).toBeDefined()
    expect(product.$type).toBe('Product')
    expect(product['name']).toContain(FIXTURE_MARK)

    expect(product['description']).toContain(FIXTURE_MARK)
    expectGenerated(product, 'Product')
    expect(callsFor('Product')[0]?.prompt).toContain('This is a B2B SaaS company')
    expect(callsFor('Product')[0]?.prompt).toContain('TechCorp')
    expect(callsFor('Product')[0]?.prompt).toContain('Enterprise Software')
  })

  it('should handle backward references (<-Type)', async () => {
    const { db } = dynamicDB({
      Author: {
        name: 'string',
        posts: ['<-Post.author'], // Posts that reference this author
      },
      Post: {
        title: 'string',
        author: '->Author',
      },
    })

    // Create an author
    const author = await db.Author.create({ name: 'Jane Doe' })

    // Create posts that reference the author
    await db.Post.create({ title: 'First Post', author: author.$id })
    await db.Post.create({ title: 'Second Post', author: author.$id })

    // Get the author's posts via backward reference
    const authorWithPosts = await db.Author.get(author.$id)
    const posts = (await authorWithPosts?.posts) as DynamicEntity[]

    expect(Array.isArray(posts)).toBe(true)
    expect(posts.length).toBe(2)
    expect(posts.map((p) => p['title'])).toContain('First Post')
    expect(posts.map((p) => p['title'])).toContain('Second Post')
  })
})
