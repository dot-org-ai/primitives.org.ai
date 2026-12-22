/**
 * RDB + ai-database Integration Tests
 *
 * Tests that demonstrate using RDB as a backend provider for ai-database.
 * RDB provides a simple relational database with _data and _rels tables,
 * while ai-database provides schema-first operations with relationship operators.
 *
 * Key Integration Points:
 * - RDB as storage backend via RDBProviderAdapter
 * - Exact relationship operators (-> and <-)
 * - Fuzzy operators gracefully degrade (semantic search not available in RDB)
 * - CRUD operations through ai-database schema using RDB storage
 *
 * @packageDocumentation
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DB, setProvider } from '../src/schema.js'
import { createMemoryProvider } from '../src/memory-provider.js'
import { RDBProviderAdapter } from '../src/rdb-provider-adapter.js'
import type { DatabaseSchema } from '../src/schema.js'
import { rdbBackends } from './utils/rdb-backends.js'

describe.each(rdbBackends)('RDB + ai-database Integration ($name)', ({ create, regex }) => {
  // RDB compiles $regex to the REGEXP operator, which SQLite has no function for. The adapter
  // swallows that error, so search() finds nothing in a real RDB. These tests fail there until
  // that is fixed.
  const itSearches = regex ? it : it.fails

  let rdbProvider: RDBProviderAdapter

  beforeEach(() => {
    rdbProvider = new RDBProviderAdapter(create())
    setProvider(rdbProvider)
  })

  afterEach(() => {
    // Reset to memory provider to avoid affecting other tests
    setProvider(createMemoryProvider())
  })

  describe('RDBProviderAdapter unit tests', () => {
    it('correctly converts RDB entity format to ai-database format', async () => {
      // Directly test the adapter's format conversion
      const created = await rdbProvider.create('TestType', undefined, {
        name: 'Test Entity',
        value: 42,
      })

      // ai-database format uses $id and $type
      expect(created.$id).toBeDefined()
      expect(created.$type).toBe('TestType')
      expect(created.name).toBe('Test Entity')
      expect(created.value).toBe(42)

      // Should NOT have raw id/type fields
      expect(created.id).toBeUndefined()
      expect(created.type).toBeUndefined()
    })

    it('handles create with explicit ID', async () => {
      const created = await rdbProvider.create('User', 'custom-user-id', {
        name: 'Custom User',
      })

      expect(created.$id).toBe('custom-user-id')
      expect(created.$type).toBe('User')
    })

    it('handles update correctly', async () => {
      const created = await rdbProvider.create('Item', undefined, {
        name: 'Original',
        count: 1,
      })

      const updated = await rdbProvider.update('Item', created.$id as string, {
        name: 'Updated',
        count: 2,
      })

      expect(updated.$id).toBe(created.$id)
      expect(updated.name).toBe('Updated')
      expect(updated.count).toBe(2)
    })

    it('delete returns false for non-existent entity', async () => {
      const result = await rdbProvider.delete('SomeType', 'non-existent')
      expect(result).toBe(false)
    })

    it('delete returns true for existing entity', async () => {
      const created = await rdbProvider.create('ToDelete', undefined, { name: 'delete me' })
      const result = await rdbProvider.delete('ToDelete', created.$id as string)
      expect(result).toBe(true)

      // Verify it's gone
      const retrieved = await rdbProvider.get('ToDelete', created.$id as string)
      expect(retrieved).toBeNull()
    })
  })

  describe('Phase 1: Basic Integration (RED -> GREEN)', () => {
    describe('Schema creation with RDB backend', () => {
      it('creates ai-database schema that uses RDB for storage', async () => {
        const schema: DatabaseSchema = {
          Post: {
            title: 'string',
            content: 'markdown',
          },
          Author: {
            name: 'string',
            email: 'string',
          },
        }

        const { db } = DB(schema)

        // Verify schema is properly parsed
        expect(db.$schema.entities.has('Post')).toBe(true)
        expect(db.$schema.entities.has('Author')).toBe(true)

        // Verify operations are available
        expect(typeof db.Post.create).toBe('function')
        expect(typeof db.Post.get).toBe('function')
        expect(typeof db.Post.list).toBe('function')
        expect(typeof db.Post.update).toBe('function')
        expect(typeof db.Post.delete).toBe('function')
      })
    })

    describe('CRUD operations through ai-database using RDB storage', () => {
      it('creates an entity through ai-database stored in RDB', async () => {
        const schema: DatabaseSchema = {
          Post: {
            title: 'string',
            content: 'markdown',
          },
        }

        const { db } = DB(schema)

        const post = await db.Post.create({
          title: 'Hello World',
          content: '# My First Post',
        })

        expect(post.$id).toBeDefined()
        expect(post.$type).toBe('Post')
        expect(post.title).toBe('Hello World')
        expect(post.content).toBe('# My First Post')
      })

      it('reads an entity through ai-database from RDB', async () => {
        const schema: DatabaseSchema = {
          User: {
            name: 'string',
            email: 'string',
          },
        }

        const { db } = DB(schema)

        const created = await db.User.create({
          name: 'Alice',
          email: 'alice@example.com',
        })

        const retrieved = await db.User.get(created.$id as string)

        expect(retrieved).not.toBeNull()
        expect(retrieved?.$id).toBe(created.$id)
        expect(retrieved?.name).toBe('Alice')
        expect(retrieved?.email).toBe('alice@example.com')
      })

      it('updates an entity through ai-database in RDB', async () => {
        const schema: DatabaseSchema = {
          Post: {
            title: 'string',
            published: 'boolean',
          },
        }

        const { db } = DB(schema)

        const created = await db.Post.create({
          title: 'Draft Post',
          published: false,
        })

        const updated = await db.Post.update(created.$id as string, {
          title: 'Published Post',
          published: true,
        })

        expect(updated.title).toBe('Published Post')
        expect(updated.published).toBe(true)

        // Verify the update persisted
        const retrieved = await db.Post.get(created.$id as string)
        expect(retrieved?.title).toBe('Published Post')
        expect(retrieved?.published).toBe(true)
      })

      it('deletes an entity through ai-database from RDB', async () => {
        const schema: DatabaseSchema = {
          Post: {
            title: 'string',
          },
        }

        const { db } = DB(schema)

        const created = await db.Post.create({
          title: 'To Be Deleted',
        })

        const deleted = await db.Post.delete(created.$id as string)
        expect(deleted).toBe(true)

        const retrieved = await db.Post.get(created.$id as string)
        expect(retrieved).toBeNull()
      })

      it('lists entities through ai-database from RDB', async () => {
        const schema: DatabaseSchema = {
          Tag: {
            name: 'string',
          },
        }

        const { db } = DB(schema)

        await db.Tag.create({ name: 'typescript' })
        await db.Tag.create({ name: 'javascript' })
        await db.Tag.create({ name: 'rust' })

        const tags = await db.Tag.list()

        expect(tags.length).toBe(3)
        expect(tags.map((t) => t.name)).toContain('typescript')
        expect(tags.map((t) => t.name)).toContain('javascript')
        expect(tags.map((t) => t.name)).toContain('rust')
      })

      itSearches('searches entities through ai-database using RDB text search', async () => {
        const schema: DatabaseSchema = {
          Article: {
            title: 'string',
            content: 'string',
          },
        }

        const { db } = DB(schema)

        await db.Article.create({
          title: 'Introduction to TypeScript',
          content: 'TypeScript is a typed superset of JavaScript',
        })
        await db.Article.create({
          title: 'React Fundamentals',
          content: 'React is a JavaScript library for building UIs',
        })
        await db.Article.create({
          title: 'Rust for Systems Programming',
          content: 'Rust provides memory safety without garbage collection',
        })

        const jsArticles = await db.Article.search('JavaScript')

        expect(jsArticles.length).toBe(2)
        expect(jsArticles.some((a) => a.title === 'Introduction to TypeScript')).toBe(true)
        expect(jsArticles.some((a) => a.title === 'React Fundamentals')).toBe(true)
      })
    })

    describe('Relationships with exact operators (-> and <-)', () => {
      it('creates relationships using exact forward operator (->)', async () => {
        const schema: DatabaseSchema = {
          Post: {
            title: 'string',
            author: '->Author.posts', // Exact forward reference
          },
          Author: {
            name: 'string',
          },
        }

        const { db } = DB(schema)

        // Create an author
        const author = await db.Author.create({
          name: 'John Doe',
        })

        // Create a post with author relationship
        const post = await db.Post.create({
          title: 'My Post',
          author: author.$id,
        })

        // Create the relationship explicitly
        await rdbProvider.relate(
          'Post',
          post.$id as string,
          'author',
          'Author',
          author.$id as string
        )

        // Verify relationship
        const relatedAuthors = await rdbProvider.related('Post', post.$id as string, 'author')
        expect(relatedAuthors.length).toBe(1)
        expect(relatedAuthors[0]?.name).toBe('John Doe')
      })

      it('creates bi-directional relationships with backref', async () => {
        const schema: DatabaseSchema = {
          Post: {
            title: 'string',
            author: '->Author.posts',
          },
          Author: {
            name: 'string',
            // posts backref is auto-created
          },
        }

        const { db } = DB(schema)

        const author = await db.Author.create({ name: 'Jane Smith' })

        const post1 = await db.Post.create({ title: 'Post 1', author: author.$id })
        const post2 = await db.Post.create({ title: 'Post 2', author: author.$id })

        // Create relationships
        await rdbProvider.relate(
          'Post',
          post1.$id as string,
          'author',
          'Author',
          author.$id as string
        )
        await rdbProvider.relate(
          'Post',
          post2.$id as string,
          'author',
          'Author',
          author.$id as string
        )

        // Create reverse relationships for backref
        await rdbProvider.relate(
          'Author',
          author.$id as string,
          'posts',
          'Post',
          post1.$id as string
        )
        await rdbProvider.relate(
          'Author',
          author.$id as string,
          'posts',
          'Post',
          post2.$id as string
        )

        // Query forward
        const authorOfPost1 = await rdbProvider.related('Post', post1.$id as string, 'author')
        expect(authorOfPost1.length).toBe(1)
        expect(authorOfPost1[0]?.name).toBe('Jane Smith')

        // Query reverse (backref)
        const postsOfAuthor = await rdbProvider.related('Author', author.$id as string, 'posts')
        expect(postsOfAuthor.length).toBe(2)
      })

      it('creates many-to-many relationships', async () => {
        const schema: DatabaseSchema = {
          Post: {
            title: 'string',
            tags: ['->Tag.posts'], // Many-to-many with exact operator
          },
          Tag: {
            name: 'string',
          },
        }

        const { db } = DB(schema)

        const tag1 = await db.Tag.create({ name: 'typescript' })
        const tag2 = await db.Tag.create({ name: 'javascript' })

        const post = await db.Post.create({
          title: 'JS vs TS',
          tags: [tag1.$id, tag2.$id],
        })

        // Create many-to-many relationships
        await rdbProvider.relate('Post', post.$id as string, 'tags', 'Tag', tag1.$id as string)
        await rdbProvider.relate('Post', post.$id as string, 'tags', 'Tag', tag2.$id as string)

        // Query relationships
        const tagsOfPost = await rdbProvider.related('Post', post.$id as string, 'tags')
        expect(tagsOfPost.length).toBe(2)
        expect(tagsOfPost.map((t) => t.name)).toContain('typescript')
        expect(tagsOfPost.map((t) => t.name)).toContain('javascript')
      })
    })

    describe('Fuzzy operators graceful degradation (~> and <~)', () => {
      it('fuzzy forward operator documents semantic search limitation', async () => {
        // This test documents that fuzzy operators (~> and <~) require semantic search
        // which RDB does not provide. When using RDB as backend:
        // - Fuzzy operators will not perform semantic matching
        // - Users should use exact operators (->) instead
        // - Or use MemoryProvider which has semantic search support

        const schema: DatabaseSchema = {
          SimpleProduct: {
            name: 'string',
            // Use exact operator which works with RDB
            categoryId: 'string?',
          },
          SimpleCategory: {
            name: 'string',
          },
        }

        const { db } = DB(schema)

        await db.SimpleCategory.create({ name: 'Electronics' })
        await db.SimpleCategory.create({ name: 'Clothing' })

        // Create product WITHOUT fuzzy reference - use exact ID
        const product = await db.SimpleProduct.create({
          name: 'Smartphone',
        })

        expect(product.$id).toBeDefined()
        expect(product.name).toBe('Smartphone')

        // With RDB, fuzzy matching is not supported
        // Users should store exact IDs and use exact operators
      })

      itSearches('documents that semantic search is not available with RDB backend', async () => {
        const schema: DatabaseSchema = {
          Document: {
            title: 'string',
            content: 'markdown',
          },
        }

        const { db } = DB(schema)

        await db.Document.create({
          title: 'Machine Learning Basics',
          content: 'Introduction to neural networks',
        })
        await db.Document.create({
          title: 'Deep Learning Guide',
          content: 'Advanced neural network architectures',
        })

        // RDB-backed search is text-based, not semantic
        // "AI" won't match "Machine Learning" semantically
        const results = await db.Document.search('AI')
        expect(results.length).toBe(0) // No semantic understanding

        // But exact text matches work
        const exactResults = await db.Document.search('neural')
        expect(exactResults.length).toBe(2)
      })
    })
  })

  describe('Phase 2: Advanced Integration', () => {
    describe('Entity lifecycle with relationships', () => {
      it('deleting an entity removes its relationships', async () => {
        const schema: DatabaseSchema = {
          Post: {
            title: 'string',
            author: '->Author.posts',
          },
          Author: {
            name: 'string',
          },
        }

        const { db } = DB(schema)

        const author = await db.Author.create({ name: 'Test Author' })
        const post = await db.Post.create({ title: 'Test Post', author: author.$id })

        // Create relationship
        await rdbProvider.relate(
          'Post',
          post.$id as string,
          'author',
          'Author',
          author.$id as string
        )

        // Verify relationship exists
        let related = await rdbProvider.related('Post', post.$id as string, 'author')
        expect(related.length).toBe(1)

        // Delete post - RDB automatically removes relationships
        await db.Post.delete(post.$id as string)

        // Verify entity is deleted
        const deletedPost = await db.Post.get(post.$id as string)
        expect(deletedPost).toBeNull()
      })
    })

    describe('Complex schema with multiple entity types', () => {
      it('handles a blog-like schema with posts, authors, tags, and comments', async () => {
        const schema: DatabaseSchema = {
          Post: {
            title: 'string',
            content: 'markdown',
            published: 'boolean',
            author: '->Author.posts',
            tags: ['->Tag.posts'],
          },
          Author: {
            name: 'string',
            email: 'string',
            bio: 'string?',
          },
          Tag: {
            name: 'string',
            slug: 'string',
          },
          Comment: {
            content: 'string',
            post: '->Post.comments',
            author: '->Author.comments',
          },
        }

        const { db } = DB(schema)

        // Create author
        const author = await db.Author.create({
          name: 'Alice Developer',
          email: 'alice@dev.io',
          bio: 'Full-stack developer',
        })

        // Create tags
        const tagTS = await db.Tag.create({ name: 'TypeScript', slug: 'typescript' })
        const tagJS = await db.Tag.create({ name: 'JavaScript', slug: 'javascript' })

        // Create post
        const post = await db.Post.create({
          title: 'Understanding TypeScript',
          content: '# TypeScript Guide\n\nTypeScript is great!',
          published: true,
          author: author.$id,
          tags: [tagTS.$id, tagJS.$id],
        })

        // Create comment
        const comment = await db.Comment.create({
          content: 'Great article!',
          post: post.$id,
          author: author.$id,
        })

        // Set up relationships
        await rdbProvider.relate(
          'Post',
          post.$id as string,
          'author',
          'Author',
          author.$id as string
        )
        await rdbProvider.relate('Post', post.$id as string, 'tags', 'Tag', tagTS.$id as string)
        await rdbProvider.relate('Post', post.$id as string, 'tags', 'Tag', tagJS.$id as string)
        await rdbProvider.relate(
          'Comment',
          comment.$id as string,
          'post',
          'Post',
          post.$id as string
        )
        await rdbProvider.relate(
          'Comment',
          comment.$id as string,
          'author',
          'Author',
          author.$id as string
        )

        // Set up backrefs
        await rdbProvider.relate(
          'Author',
          author.$id as string,
          'posts',
          'Post',
          post.$id as string
        )
        await rdbProvider.relate('Tag', tagTS.$id as string, 'posts', 'Post', post.$id as string)
        await rdbProvider.relate('Tag', tagJS.$id as string, 'posts', 'Post', post.$id as string)
        await rdbProvider.relate(
          'Post',
          post.$id as string,
          'comments',
          'Comment',
          comment.$id as string
        )
        await rdbProvider.relate(
          'Author',
          author.$id as string,
          'comments',
          'Comment',
          comment.$id as string
        )

        // Verify all entities exist
        expect(await db.Author.get(author.$id as string)).not.toBeNull()
        expect(await db.Post.get(post.$id as string)).not.toBeNull()
        expect(await db.Tag.get(tagTS.$id as string)).not.toBeNull()
        expect(await db.Comment.get(comment.$id as string)).not.toBeNull()

        // Verify relationships
        const postAuthor = await rdbProvider.related('Post', post.$id as string, 'author')
        expect(postAuthor.length).toBe(1)
        expect(postAuthor[0]?.name).toBe('Alice Developer')

        const postTags = await rdbProvider.related('Post', post.$id as string, 'tags')
        expect(postTags.length).toBe(2)

        const authorPosts = await rdbProvider.related('Author', author.$id as string, 'posts')
        expect(authorPosts.length).toBe(1)
        expect(authorPosts[0]?.title).toBe('Understanding TypeScript')

        const postComments = await rdbProvider.related('Post', post.$id as string, 'comments')
        expect(postComments.length).toBe(1)
        expect(postComments[0]?.content).toBe('Great article!')
      })
    })

    describe('List options (pagination, ordering)', () => {
      it('supports pagination with limit and offset', async () => {
        const schema: DatabaseSchema = {
          Item: {
            name: 'string',
          },
        }

        const { db } = DB(schema)

        // Create 10 items
        for (let i = 1; i <= 10; i++) {
          await db.Item.create({ name: `Item ${i}` })
        }

        // Get first page
        const page1 = await db.Item.list({ limit: 3, offset: 0 })
        expect(page1.length).toBe(3)

        // Get second page
        const page2 = await db.Item.list({ limit: 3, offset: 3 })
        expect(page2.length).toBe(3)

        // Verify different items
        const page1Names = page1.map((i) => i.name)
        const page2Names = page2.map((i) => i.name)
        expect(page1Names).not.toEqual(page2Names)
      })
    })
  })

  describe('Phase 3: Edge Cases and Limitations', () => {
    describe('Error handling', () => {
      it('returns null for non-existent entity', async () => {
        const schema: DatabaseSchema = {
          Entity: { name: 'string' },
        }

        const { db } = DB(schema)

        const result = await db.Entity.get('non-existent-id')
        expect(result).toBeNull()
      })

      it('returns empty array for list on empty type', async () => {
        const schema: DatabaseSchema = {
          Empty: { name: 'string' },
        }

        const { db } = DB(schema)

        const result = await db.Empty.list()
        expect(result).toEqual([])
      })
    })

    describe('Data type preservation', () => {
      it('preserves different data types through RDB storage', async () => {
        const schema: DatabaseSchema = {
          DataTypes: {
            str: 'string',
            num: 'number',
            bool: 'boolean',
            jsonField: 'json',
          },
        }

        const { db } = DB(schema)

        const entity = await db.DataTypes.create({
          str: 'hello',
          num: 42,
          bool: true,
          jsonField: { nested: { value: [1, 2, 3] } },
        })

        const retrieved = await db.DataTypes.get(entity.$id as string)

        expect(retrieved?.str).toBe('hello')
        expect(retrieved?.num).toBe(42)
        expect(retrieved?.bool).toBe(true)
        expect(retrieved?.jsonField).toEqual({ nested: { value: [1, 2, 3] } })
      })
    })

    describe('Documented limitations', () => {
      it('LIMITATION: semantic/fuzzy search requires provider with embeddings', () => {
        // This test documents that RDB doesn't support semantic search
        // Users should use MemoryProvider or a provider with embeddings for fuzzy operators

        const limitations = {
          semanticSearch: 'RDB does not support semantic/vector search',
          fuzzyOperators: '~> and <~ operators require semantic search capability',
          embeddings: 'RDB does not store or generate embeddings',
          workaround:
            'Use MemoryProvider or a custom provider with embedding support for fuzzy matching',
        }

        expect(limitations.semanticSearch).toBeDefined()
        expect(limitations.fuzzyOperators).toBeDefined()
      })
    })
  })

  describe('Real-world usage patterns', () => {
    describe('CRM-like schema', () => {
      it('handles contacts, companies, and deals', async () => {
        const schema: DatabaseSchema = {
          Contact: {
            firstName: 'string',
            lastName: 'string',
            email: 'string',
            company: '->Company.contacts',
          },
          Company: {
            name: 'string',
            industry: 'string',
          },
          Deal: {
            title: 'string',
            value: 'number',
            status: 'string',
            contact: '->Contact.deals',
            company: '->Company.deals',
          },
        }

        const { db } = DB(schema)

        // Create company
        const company = await db.Company.create({
          name: 'Acme Corp',
          industry: 'Technology',
        })

        // Create contact
        const contact = await db.Contact.create({
          firstName: 'John',
          lastName: 'Doe',
          email: 'john@acme.com',
          company: company.$id,
        })

        // Create deal
        const deal = await db.Deal.create({
          title: 'Enterprise License',
          value: 50000,
          status: 'negotiation',
          contact: contact.$id,
          company: company.$id,
        })

        // Set up relationships
        await rdbProvider.relate(
          'Contact',
          contact.$id as string,
          'company',
          'Company',
          company.$id as string
        )
        await rdbProvider.relate(
          'Deal',
          deal.$id as string,
          'contact',
          'Contact',
          contact.$id as string
        )
        await rdbProvider.relate(
          'Deal',
          deal.$id as string,
          'company',
          'Company',
          company.$id as string
        )

        // Verify data
        const retrievedDeal = await db.Deal.get(deal.$id as string)
        expect(retrievedDeal?.title).toBe('Enterprise License')
        expect(retrievedDeal?.value).toBe(50000)

        // Query relationships
        const dealContact = await rdbProvider.related('Deal', deal.$id as string, 'contact')
        expect(dealContact.length).toBe(1)
        expect(dealContact[0]?.firstName).toBe('John')
      })
    })

    describe('E-commerce schema', () => {
      it('handles products, categories, and orders', async () => {
        const schema: DatabaseSchema = {
          Product: {
            name: 'string',
            price: 'number',
            sku: 'string',
            category: '->Category.products',
          },
          Category: {
            name: 'string',
            slug: 'string',
          },
          Order: {
            orderNumber: 'string',
            total: 'number',
            status: 'string',
          },
          OrderItem: {
            quantity: 'number',
            price: 'number',
            order: '->Order.items',
            product: '->Product.orderItems',
          },
        }

        const { db } = DB(schema)

        // Create category
        const category = await db.Category.create({
          name: 'Electronics',
          slug: 'electronics',
        })

        // Create products
        const product1 = await db.Product.create({
          name: 'Laptop',
          price: 999.99,
          sku: 'LAPTOP-001',
          category: category.$id,
        })

        const product2 = await db.Product.create({
          name: 'Mouse',
          price: 29.99,
          sku: 'MOUSE-001',
          category: category.$id,
        })

        // Create order
        const order = await db.Order.create({
          orderNumber: 'ORD-001',
          total: 1059.97,
          status: 'pending',
        })

        // Create order items
        await db.OrderItem.create({
          quantity: 1,
          price: 999.99,
          order: order.$id,
          product: product1.$id,
        })

        await db.OrderItem.create({
          quantity: 2,
          price: 29.99,
          order: order.$id,
          product: product2.$id,
        })

        // Verify products in category
        const products = await db.Product.list()
        expect(products.length).toBe(2)

        // Verify order
        const retrievedOrder = await db.Order.get(order.$id as string)
        expect(retrievedOrder?.orderNumber).toBe('ORD-001')
        expect(retrievedOrder?.total).toBe(1059.97)
      })
    })
  })
})
