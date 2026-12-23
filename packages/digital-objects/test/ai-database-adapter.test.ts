import { describe, it, expect, beforeEach } from 'vitest'
import { createDBProviderAdapter, type DBProvider } from '../src/ai-database-adapter.js'
import { MemoryProvider } from '../src/memory-provider.js'

describe('ai-database Adapter', () => {
  let memoryProvider: MemoryProvider
  let adapter: DBProvider

  beforeEach(() => {
    memoryProvider = new MemoryProvider()
    adapter = createDBProviderAdapter(memoryProvider)
  })

  describe('get(type, id)', () => {
    it('should retrieve an entity by type and id', async () => {
      // Setup: create a thing directly in the memory provider
      await memoryProvider.defineNoun({ name: 'User' })
      await memoryProvider.create('User', { name: 'Alice', email: 'alice@example.com' }, 'user-1')

      // Test: get via adapter
      const entity = await adapter.get('User', 'user-1')

      expect(entity).not.toBeNull()
      expect(entity!.$id).toBe('user-1')
      expect(entity!.$type).toBe('User')
      expect(entity!.name).toBe('Alice')
      expect(entity!.email).toBe('alice@example.com')
    })

    it('should return null for non-existent entity', async () => {
      const entity = await adapter.get('User', 'non-existent')
      expect(entity).toBeNull()
    })

    it('should return null if entity exists but type does not match', async () => {
      await memoryProvider.defineNoun({ name: 'User' })
      await memoryProvider.create('User', { name: 'Bob' }, 'user-1')

      // Try to get as a different type
      const entity = await adapter.get('Admin', 'user-1')
      expect(entity).toBeNull()
    })
  })

  describe('list(type, options)', () => {
    beforeEach(async () => {
      await memoryProvider.defineNoun({ name: 'Product' })
      await memoryProvider.create(
        'Product',
        { name: 'Apple', price: 1.5, category: 'fruit' },
        'prod-1'
      )
      await memoryProvider.create(
        'Product',
        { name: 'Banana', price: 0.75, category: 'fruit' },
        'prod-2'
      )
      await memoryProvider.create(
        'Product',
        { name: 'Carrot', price: 0.5, category: 'vegetable' },
        'prod-3'
      )
    })

    it('should list all entities of a type', async () => {
      const entities = await adapter.list('Product')

      expect(entities).toHaveLength(3)
      expect(entities.every((e) => e.$type === 'Product')).toBe(true)
    })

    it('should filter entities with where clause', async () => {
      const entities = await adapter.list('Product', { where: { category: 'fruit' } })

      expect(entities).toHaveLength(2)
      expect(entities.every((e) => e.category === 'fruit')).toBe(true)
    })

    it('should limit results', async () => {
      const entities = await adapter.list('Product', { limit: 2 })
      expect(entities).toHaveLength(2)
    })

    it('should offset results', async () => {
      const entities = await adapter.list('Product', { offset: 1 })
      expect(entities).toHaveLength(2)
    })

    it('should order results ascending', async () => {
      const entities = await adapter.list('Product', { orderBy: 'price', order: 'asc' })

      expect(entities[0].name).toBe('Carrot')
      expect(entities[1].name).toBe('Banana')
      expect(entities[2].name).toBe('Apple')
    })

    it('should order results descending', async () => {
      const entities = await adapter.list('Product', { orderBy: 'price', order: 'desc' })

      expect(entities[0].name).toBe('Apple')
      expect(entities[1].name).toBe('Banana')
      expect(entities[2].name).toBe('Carrot')
    })

    it('should combine limit and offset for pagination', async () => {
      const page1 = await adapter.list('Product', { limit: 2, offset: 0 })
      const page2 = await adapter.list('Product', { limit: 2, offset: 2 })

      expect(page1).toHaveLength(2)
      expect(page2).toHaveLength(1)
    })

    it('refuses a wrong limit or offset, also where it reads every record', async () => {
      const wrong = [
        { offset: -1 },
        { offset: NaN },
        { offset: 1.5 },
        { limit: -1 },
        { limit: NaN },
      ]
      for (const options of wrong) {
        const field = `Invalid ${Object.keys(options)[0]}`
        for (const more of [{}, { orderBy: 'price' }]) {
          const all = { ...options, ...more }
          await expect(adapter.list('Product', all)).rejects.toThrow(field)
          await expect(adapter.search('Product', 'a', all)).rejects.toThrow(field)
          const byField = adapter.search('Product', 'a', { ...all, fields: ['name'] })
          await expect(byField).rejects.toThrow(field)
        }
      }
    })

    it('should return empty array for unknown type', async () => {
      const entities = await adapter.list('Unknown')
      expect(entities).toEqual([])
    })
  })

  describe('search(type, query, options)', () => {
    beforeEach(async () => {
      await memoryProvider.defineNoun({ name: 'Article' })
      await memoryProvider.defineNoun({ name: 'Comment' })
      await memoryProvider.create(
        'Article',
        { title: 'TypeScript Guide', content: 'Learn TypeScript basics' },
        'art-1'
      )
      await memoryProvider.create(
        'Article',
        { title: 'JavaScript Tips', content: 'Improve your JS skills' },
        'art-2'
      )
      await memoryProvider.create('Comment', { text: 'Great TypeScript article!' }, 'com-1')
    })

    it('should search entities by query', async () => {
      const entities = await adapter.search('Article', 'TypeScript')

      expect(entities).toHaveLength(1)
      expect(entities[0].$id).toBe('art-1')
      expect(entities[0].$type).toBe('Article')
    })

    it('should filter by type (not return other types)', async () => {
      // Search for 'TypeScript' which exists in both Article and Comment
      const articles = await adapter.search('Article', 'TypeScript')
      const comments = await adapter.search('Comment', 'TypeScript')

      expect(articles).toHaveLength(1)
      expect(articles[0].$type).toBe('Article')
      expect(comments).toHaveLength(1)
      expect(comments[0].$type).toBe('Comment')
    })

    it('should be case-insensitive', async () => {
      const entities = await adapter.search('Article', 'typescript')
      expect(entities).toHaveLength(1)
    })

    it('should apply limit, offset and order to the matches of the type', async () => {
      for (let n = 0; n < 3; n++) await memoryProvider.create('Comment', { text: `needle ${n}` })
      for (const rank of [2, 3, 1])
        await memoryProvider.create('Article', { title: 'needle', rank }, `needle-${rank}`)
      const search = async (options: object) =>
        (await adapter.search('Article', 'needle', options)).map(({ rank }) => rank)
      expect(await search({ limit: 2 })).toEqual([2, 3])
      expect(await search({ offset: 1 })).toEqual([3, 1])
      expect(await search({ orderBy: 'rank' })).toEqual([1, 2, 3])
      expect(await search({ orderBy: 'rank', order: 'desc', limit: 1, offset: 1 })).toEqual([2])
    })

    it('should look only in the given fields', async () => {
      const add = (id: string, data: object) => memoryProvider.create('Article', data, id)
      await add('title', { title: 'A Needle', body: 'hay', rank: 2 })
      await add('body', { title: 'hay', body: 'needle', rank: 1 })
      await add('both', { title: 'needle', body: 'needle', rank: 3 })
      await add('other', { needle: 'hay', tags: ['needle', 'say "hi"'], count: 42 })
      const search = async (query: string, options: object) =>
        (await adapter.search('Article', query, options)).map(({ $id }) => $id)
      expect(await search('needle', { fields: ['title'] })).toEqual(['title', 'both'])
      expect(await search('needle', { fields: ['title', 'body'] })).toEqual([
        'title',
        'body',
        'both',
      ])
      expect(await search('needle', { fields: ['needle'] })).toEqual([])
      expect(await search('needle', { fields: ['tags'] })).toEqual(['other'])
      expect(await search('42', { fields: ['count'] })).toEqual(['other'])
      expect(await search('oth', { fields: ['$id'] })).toEqual(['both', 'other'])
      for (const fields of [['$all'], undefined])
        expect(await search('needle', { fields })).toHaveLength(4)
      expect(await search('needle', { fields: ['__proto__', 'constructor'] })).toEqual([])
      expect(await search('needle', { fields: [] })).toEqual([])
      const paged = { fields: ['title', 'body'], orderBy: 'rank', offset: 1, limit: 1 }
      expect(await search('needle', paged)).toEqual(['title'])
      expect(await search('needle', { fields: ['title'], where: { rank: 3 } })).toEqual(['both'])
    })

    it('should apply where to the matches', async () => {
      const where = { title: 'TypeScript Guide' }
      const search = (query: string) => adapter.search('Article', query, { where, limit: 1 })
      expect(await search('t')).toMatchObject([{ $id: 'art-1' }])
      expect(await search('JavaScript')).toEqual([])
    })

    it('should return empty array for no matches', async () => {
      const entities = await adapter.search('Article', 'Python')
      expect(entities).toEqual([])
    })

    it('should respect limit option', async () => {
      await memoryProvider.create(
        'Article',
        { title: 'More TypeScript', content: 'Advanced TypeScript' },
        'art-3'
      )

      // The search matches all content containing the query
      const entities = await adapter.search('Article', 'TypeScript', { limit: 1 })
      expect(entities).toHaveLength(1)
    })
  })

  describe('create(type, id, data)', () => {
    it('should create an entity with provided id', async () => {
      const entity = await adapter.create('Task', 'task-1', {
        title: 'Complete tests',
        done: false,
      })

      expect(entity.$id).toBe('task-1')
      expect(entity.$type).toBe('Task')
      expect(entity.title).toBe('Complete tests')
      expect(entity.done).toBe(false)
    })

    it('should create an entity with auto-generated id', async () => {
      const entity = await adapter.create('Task', undefined, { title: 'Auto ID task' })

      expect(entity.$id).toBeDefined()
      expect(entity.$id).not.toBe('')
      expect(entity.$type).toBe('Task')
    })

    it('should auto-define noun if not already defined', async () => {
      // Noun does not exist yet
      let noun = await memoryProvider.getNoun('NewType')
      expect(noun).toBeNull()

      // Create via adapter
      await adapter.create('NewType', 'nt-1', { value: 42 })

      // Noun should now exist
      noun = await memoryProvider.getNoun('NewType')
      expect(noun).not.toBeNull()
      expect(noun!.name).toBe('NewType')
    })

    it('should not re-define noun if already exists', async () => {
      // Pre-define noun with description
      await memoryProvider.defineNoun({ name: 'Widget', description: 'A widget thing' })

      // Create via adapter
      await adapter.create('Widget', 'w-1', { size: 'large' })

      // Original noun should still have description
      const noun = await memoryProvider.getNoun('Widget')
      expect(noun!.description).toBe('A widget thing')
    })

    it('should strip $id and $type from data before storing', async () => {
      const entity = await adapter.create('Item', 'item-1', {
        $id: 'should-be-ignored',
        $type: 'ShouldBeIgnored',
        name: 'Real Name',
      })

      // Entity should have correct $id and $type
      expect(entity.$id).toBe('item-1')
      expect(entity.$type).toBe('Item')
      expect(entity.name).toBe('Real Name')

      // Underlying thing should not have $id/$type in data
      const thing = await memoryProvider.get('item-1')
      expect(thing!.data).not.toHaveProperty('$id')
      expect(thing!.data).not.toHaveProperty('$type')
    })
  })

  describe('update(type, id, data)', () => {
    beforeEach(async () => {
      await memoryProvider.defineNoun({ name: 'Note' })
      await memoryProvider.create(
        'Note',
        { title: 'Original', content: 'Initial content' },
        'note-1'
      )
    })

    it('should update an entity', async () => {
      const updated = await adapter.update('Note', 'note-1', { title: 'Updated Title' })

      expect(updated.$id).toBe('note-1')
      expect(updated.$type).toBe('Note')
      expect(updated.title).toBe('Updated Title')
      expect(updated.content).toBe('Initial content') // Preserved
    })

    it('should merge new data with existing data', async () => {
      await adapter.update('Note', 'note-1', { tags: ['important'] })

      const entity = await adapter.get('Note', 'note-1')
      expect(entity!.title).toBe('Original')
      expect(entity!.content).toBe('Initial content')
      expect(entity!.tags).toEqual(['important'])
    })

    it('should throw error for non-existent entity', async () => {
      await expect(adapter.update('Note', 'non-existent', { title: 'Test' })).rejects.toThrow(
        'Thing not found'
      )
    })

    it('should strip $id and $type from update data', async () => {
      const updated = await adapter.update('Note', 'note-1', {
        $id: 'ignored',
        $type: 'Ignored',
        content: 'New content',
      })

      expect(updated.$id).toBe('note-1')
      expect(updated.$type).toBe('Note')
      expect(updated.content).toBe('New content')
    })
  })

  describe('delete(type, id)', () => {
    beforeEach(async () => {
      await memoryProvider.defineNoun({ name: 'Record' })
      await memoryProvider.create('Record', { value: 123 }, 'rec-1')
    })

    it('should delete an existing entity', async () => {
      const result = await adapter.delete('Record', 'rec-1')

      expect(result).toBe(true)
      expect(await adapter.get('Record', 'rec-1')).toBeNull()
    })

    it('should return false for non-existent entity', async () => {
      const result = await adapter.delete('Record', 'non-existent')
      expect(result).toBe(false)
    })

    it('should delete entity regardless of type parameter', async () => {
      // The adapter's delete doesn't check type, just passes id to provider
      const result = await adapter.delete('WrongType', 'rec-1')
      expect(result).toBe(true)
      expect(await memoryProvider.get('rec-1')).toBeNull()
    })
  })

  describe('related(type, id, relation)', () => {
    beforeEach(async () => {
      await memoryProvider.defineNoun({ name: 'Author' })
      await memoryProvider.defineNoun({ name: 'Book' })
      await memoryProvider.defineNoun({ name: 'Publisher' })
      await memoryProvider.defineVerb({ name: 'wrote' })
      await memoryProvider.defineVerb({ name: 'publishedBy' })

      await memoryProvider.create('Author', { name: 'Stephen King' }, 'author-1')
      await memoryProvider.create('Book', { title: 'The Shining' }, 'book-1')
      await memoryProvider.create('Book', { title: 'It' }, 'book-2')
      await memoryProvider.create('Publisher', { name: 'Scribner' }, 'pub-1')

      // Author wrote books
      await memoryProvider.perform('wrote', 'author-1', 'book-1')
      await memoryProvider.perform('wrote', 'author-1', 'book-2')
      // Book published by publisher
      await memoryProvider.perform('publishedBy', 'book-1', 'pub-1')
    })

    it('should get the entities that the given one has the relation to', async () => {
      const books = await adapter.related('Author', 'author-1', 'wrote')

      expect(books).toHaveLength(2)
      expect(books.every((b) => b.$type === 'Book')).toBe(true)
      expect(books.map((b) => b.title)).toContain('The Shining')
      expect(books.map((b) => b.title)).toContain('It')
    })

    it('should give entities of every type', async () => {
      await memoryProvider.create('Essay', { title: 'On Writing' }, 'essay-1')
      await memoryProvider.perform('wrote', 'author-1', 'essay-1')
      const works = await adapter.related('Author', 'author-1', 'wrote')
      expect(works.map((work) => work.$type)).toEqual(['Book', 'Book', 'Essay'])
    })

    it('should not follow a relation backwards', async () => {
      expect(await adapter.related('Book', 'book-1', 'wrote')).toEqual([])
    })

    it('should return empty array for entity with no relations', async () => {
      await memoryProvider.create('Author', { name: 'New Author' }, 'author-2')

      const books = await adapter.related('Author', 'author-2', 'wrote')
      expect(books).toEqual([])
    })

    it('should return empty array for unknown relation', async () => {
      const items = await adapter.related('Author', 'author-1', 'unknownRelation')
      expect(items).toEqual([])
    })
  })

  describe('relate(fromType, fromId, relation, toType, toId)', () => {
    beforeEach(async () => {
      await memoryProvider.defineNoun({ name: 'Person' })
      await memoryProvider.defineNoun({ name: 'Project' })
      await memoryProvider.create('Person', { name: 'Alice' }, 'person-1')
      await memoryProvider.create('Project', { name: 'Secret Project' }, 'project-1')
    })

    it('should create a relation between entities', async () => {
      await adapter.relate('Person', 'person-1', 'worksOn', 'Project', 'project-1')

      // Verify via related
      const projects = await adapter.related('Person', 'person-1', 'worksOn')
      expect(projects).toHaveLength(1)
      expect(projects[0].$id).toBe('project-1')
    })

    it('should auto-define verb if not already defined', async () => {
      // Verb does not exist yet
      let verb = await memoryProvider.getVerb('manages')
      expect(verb).toBeNull()

      // Create relation
      await adapter.relate('Person', 'person-1', 'manages', 'Project', 'project-1')

      // Verb should now exist
      verb = await memoryProvider.getVerb('manages')
      expect(verb).not.toBeNull()
      expect(verb!.name).toBe('manages')
    })

    it('should not re-define verb if already exists', async () => {
      // Pre-define verb with inverse
      await memoryProvider.defineVerb({ name: 'owns', inverse: 'ownedBy' })

      // Create relation
      await adapter.relate('Person', 'person-1', 'owns', 'Project', 'project-1')

      // Original verb should still have inverse
      const verb = await memoryProvider.getVerb('owns')
      expect(verb!.inverse).toBe('ownedBy')
    })

    it('should pass metadata to perform', async () => {
      await memoryProvider.defineVerb({ name: 'likes' })

      await adapter.relate('Person', 'person-1', 'likes', 'Project', 'project-1', {
        matchMode: 'fuzzy',
        similarity: 0.85,
        matchedType: 'Project',
      })

      // Verify action was created with metadata
      const actions = await memoryProvider.listActions({ verb: 'likes' })
      expect(actions).toHaveLength(1)
      expect(actions[0].data).toEqual({
        matchMode: 'fuzzy',
        similarity: 0.85,
        matchedType: 'Project',
      })
    })

    it('should allow multiple relations between same entities', async () => {
      await adapter.relate('Person', 'person-1', 'owns', 'Project', 'project-1')
      await adapter.relate('Person', 'person-1', 'manages', 'Project', 'project-1')

      const ownedProjects = await adapter.related('Person', 'person-1', 'owns')
      const managedProjects = await adapter.related('Person', 'person-1', 'manages')

      expect(ownedProjects).toHaveLength(1)
      expect(managedProjects).toHaveLength(1)
    })
  })

  describe('unrelate()', () => {
    it('should delete the action representing the relation', async () => {
      await memoryProvider.defineNoun({ name: 'Person' })
      await memoryProvider.defineNoun({ name: 'Project' })
      await memoryProvider.defineVerb({ name: 'owns' })
      await memoryProvider.create('Person', { name: 'Test' }, 'person-1')
      await memoryProvider.create('Project', { name: 'Proj' }, 'project-1')

      // Create a relation
      await adapter.relate('Person', 'person-1', 'owns', 'Project', 'project-1')

      // Verify relation exists
      const actionsBefore = await memoryProvider.listActions({
        verb: 'owns',
        subject: 'person-1',
        object: 'project-1',
      })
      expect(actionsBefore).toHaveLength(1)

      // Unrelate
      await adapter.unrelate('Person', 'person-1', 'owns', 'Project', 'project-1')

      // Verify relation is deleted
      const actionsAfter = await memoryProvider.listActions({
        verb: 'owns',
        subject: 'person-1',
        object: 'project-1',
      })
      expect(actionsAfter).toHaveLength(0)
    })

    it('should not throw an error when no relation exists', async () => {
      await expect(adapter.unrelate('A', 'a1', 'rel', 'B', 'b1')).resolves.toBeUndefined()
    })

    it('should delete multiple matching actions (GDPR compliance)', async () => {
      await memoryProvider.defineNoun({ name: 'User' })
      await memoryProvider.defineNoun({ name: 'Document' })
      await memoryProvider.defineVerb({ name: 'viewed' })
      await memoryProvider.create('User', { name: 'Test' }, 'user-1')
      await memoryProvider.create('Document', { name: 'Doc' }, 'doc-1')

      // Create multiple view actions (e.g., user viewed same document multiple times)
      await adapter.relate('User', 'user-1', 'viewed', 'Document', 'doc-1')
      await adapter.relate('User', 'user-1', 'viewed', 'Document', 'doc-1')
      await adapter.relate('User', 'user-1', 'viewed', 'Document', 'doc-1')

      // Verify 3 relations exist
      const actionsBefore = await memoryProvider.listActions({
        verb: 'viewed',
        subject: 'user-1',
        object: 'doc-1',
      })
      expect(actionsBefore).toHaveLength(3)

      // Unrelate should delete all
      await adapter.unrelate('User', 'user-1', 'viewed', 'Document', 'doc-1')

      // Verify all relations are deleted
      const actionsAfter = await memoryProvider.listActions({
        verb: 'viewed',
        subject: 'user-1',
        object: 'doc-1',
      })
      expect(actionsAfter).toHaveLength(0)
    })
  })

  describe('Entity format conversion', () => {
    it('should convert Thing to entity format with $id and $type', async () => {
      await memoryProvider.defineNoun({ name: 'Entity' })
      await memoryProvider.create('Entity', { foo: 'bar', count: 42 }, 'e-1')

      const entity = await adapter.get('Entity', 'e-1')

      expect(entity).toEqual({
        $id: 'e-1',
        $type: 'Entity',
        foo: 'bar',
        count: 42,
      })
    })

    it('should preserve all data fields when converting', async () => {
      await memoryProvider.defineNoun({ name: 'Complex' })
      await memoryProvider.create(
        'Complex',
        {
          string: 'text',
          number: 123,
          boolean: true,
          array: [1, 2, 3],
          nested: { a: 1, b: 2 },
          null: null,
        },
        'c-1'
      )

      const entity = await adapter.get('Complex', 'c-1')

      expect(entity!.string).toBe('text')
      expect(entity!.number).toBe(123)
      expect(entity!.boolean).toBe(true)
      expect(entity!.array).toEqual([1, 2, 3])
      expect(entity!.nested).toEqual({ a: 1, b: 2 })
      expect(entity!.null).toBeNull()
    })
  })

  describe('Integration scenarios', () => {
    it('should handle a complete CRUD workflow', async () => {
      // Create
      const created = await adapter.create('Todo', 'todo-1', {
        title: 'Write tests',
        completed: false,
      })
      expect(created.$id).toBe('todo-1')

      // Read
      const read = await adapter.get('Todo', 'todo-1')
      expect(read!.title).toBe('Write tests')

      // Update
      const updated = await adapter.update('Todo', 'todo-1', { completed: true })
      expect(updated.completed).toBe(true)

      // List
      const list = await adapter.list('Todo')
      expect(list).toHaveLength(1)

      // Delete
      const deleted = await adapter.delete('Todo', 'todo-1')
      expect(deleted).toBe(true)

      // Verify deletion
      const afterDelete = await adapter.get('Todo', 'todo-1')
      expect(afterDelete).toBeNull()
    })

    it('should handle a graph workflow with relations', async () => {
      // Create entities
      await adapter.create('Team', 'team-1', { name: 'Engineering' })
      await adapter.create('Member', 'member-1', { name: 'Alice' })
      await adapter.create('Member', 'member-2', { name: 'Bob' })

      // Create relations
      await adapter.relate('Member', 'member-1', 'belongsTo', 'Team', 'team-1')
      await adapter.relate('Member', 'member-2', 'belongsTo', 'Team', 'team-1')
      await adapter.relate('Member', 'member-1', 'manages', 'Member', 'member-2')

      // Query relations
      const teams = await adapter.related('Member', 'member-1', 'belongsTo')
      expect(teams).toMatchObject([{ $id: 'team-1', $type: 'Team' }])
      expect(await adapter.related('Team', 'team-1', 'belongsTo')).toEqual([])

      const managed = await adapter.related('Member', 'member-1', 'manages')
      expect(managed).toHaveLength(1)
      expect(managed[0].name).toBe('Bob')
    })
  })

  describe('more records than one page of the provider', () => {
    const COUNT = 1_250
    const link = ['Hub', 'hub', 'has', 'Part'] as const

    beforeEach(async () => {
      await memoryProvider.create('Hub', { name: 'hub' }, 'hub')
      for (let n = 0; n < COUNT; n++) {
        await memoryProvider.create('Part', { n, text: 'part' }, `part-${n}`)
        await memoryProvider.perform('has', 'hub', `part-${n}`)
      }
    })

    it('are all listed, found and related when there is no limit', async () => {
      expect(await adapter.list('Part')).toHaveLength(COUNT)
      expect(await adapter.search('Part', 'part')).toHaveLength(COUNT)
      const related = await adapter.related('Hub', 'hub', 'has')
      expect(new Set(related.map(({ $id }) => $id)).size).toBe(COUNT)
    })

    it('are all read when others are deleted meanwhile', async () => {
      for (const read of [
        () => adapter.list('Part'),
        () => adapter.list('Part', { where: { text: 'part' }, limit: 5_000 }),
        () => adapter.search('Part', 'part'),
      ]) {
        const gone = new Set<string>()
        const exportPage = memoryProvider.exportPage.bind(memoryProvider)
        memoryProvider.exportPage = (async (...args: Parameters<typeof exportPage>) => {
          const page = await exportPage(...args)
          // The first page has been read, so these leave no gap in what follows
          for (const { id } of (page.next ? page.items.slice(0, 20) : []) as { id: string }[]) {
            gone.add(id)
            await memoryProvider.delete(id)
          }
          return page
        }) as typeof exportPage
        const before = (await memoryProvider.find('Part', {})).map(({ id }) => id)
        const ids = (await read()).map(({ $id }) => $id)
        memoryProvider.exportPage = exportPage as typeof memoryProvider.exportPage
        expect(gone.size).toBe(20)
        expect(ids).toEqual(before)
      }
    })

    it('are counted from the offset to the limit', async () => {
      const numbers = async (options: object) =>
        (await adapter.list('Part', options)).map(({ n }) => n as number)
      expect(await numbers({ limit: 1_100 })).toHaveLength(1_100)
      expect(await numbers({ offset: 1_200 })).toEqual(
        Array.from({ length: 50 }, (_, n) => 1_200 + n)
      )
      expect(await numbers({ limit: 0 })).toEqual([])
      expect(await numbers({ limit: 1, orderBy: 'n', order: 'desc' })).toEqual([COUNT - 1])
    })

    it('give an error, not an endless loop, when the provider ignores the offset', async () => {
      const old = new MemoryProvider()
      let calls = 0
      old.related = (_id, _verb, _direction, options) =>
        ++calls > 5
          ? Promise.resolve([])
          : memoryProvider.related('hub', 'has', 'both', { limit: options?.limit })
      await expect(createDBProviderAdapter(old).related('Hub', 'hub', 'has')).rejects.toThrow(
        'Update the NS Worker'
      )
    })

    it('are never cut short in silence by an NS from before the offset', async () => {
      const old = Object.assign(new MemoryProvider(), { exportPage: undefined })
      // It gave 100 related things, whatever the limit, and always the first
      old.related = () => memoryProvider.related('hub', 'has', 'both')
      old.search = (query, options) => memoryProvider.search(query, { limit: options?.limit })
      const adapter = createDBProviderAdapter(old)
      await expect(adapter.related('Hub', 'hub', 'has')).rejects.toThrow('Update the NS Worker')
      await expect(adapter.search('Part', 'part')).rejects.toThrow('Update the NS Worker')
      expect(await adapter.search('Part', 'part', { limit: 200 })).toHaveLength(200)
    })

    it('are all read from a provider with smaller pages', async () => {
      const capped = Object.assign(Object.create(memoryProvider) as MemoryProvider, {
        list: (noun: string, options?: { limit?: number }) =>
          memoryProvider.list(noun, { ...options, limit: Math.min(options?.limit ?? 100, 100) }),
      })
      expect(await createDBProviderAdapter(capped).list('Part')).toHaveLength(COUNT)
    })

    it('leave no relation behind when they are unrelated', async () => {
      for (let n = 0; n < COUNT; n++) await memoryProvider.perform('has', 'hub', 'part-0')
      await adapter.unrelate(...link, 'part-0')
      expect(await adapter.hasRelation!(...link, 'part-0')).toBe(false)
      expect(await adapter.related('Hub', 'hub', 'has')).toHaveLength(COUNT - 1)
    })
  })
})
