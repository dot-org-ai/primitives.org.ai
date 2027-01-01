/**
 * What DB() stores and reports when a model call fails.
 *
 * A failed generation rejects and leaves nothing behind. Placeholder values appear only when
 * generation is turned off, and the record names the fields that hold them.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { dynamicDB, type DynamicData } from './utils/dynamic-db.js'
import { createEntityOperations } from '../src/schema/entity-operations.js'
import { createDefaultNLQueryGenerator } from '../src/schema/nl-query-generator.js'
import { configureAIGeneration } from '../src/schema/cascade.js'
import { parseSchema } from '../src/schema/parse.js'
import { setProvider } from '../src/schema/provider.js'
import { createMemoryProvider, type MemoryProvider } from '../src/memory-provider.js'
import { AIGenerationError } from '../src/errors.js'

const generateObject = vi.hoisted(() => vi.fn())
vi.mock('ai-functions', () => ({ generateObject }))

type Call = { schema: Record<string, unknown>; prompt: string }

/** Answers every requested field, and fails when asked for a `failOn` entity */
function answer(failOn?: string) {
  generateObject.mockImplementation(async ({ schema, prompt }: Call) => {
    if (failOn && prompt.includes(`Generate a ${failOn} `)) throw new Error('quota exceeded')
    return {
      object: Object.fromEntries(
        Object.entries(schema).map(([name, hint]) => {
          const value = `model ${name}`
          return [name, Array.isArray(hint) ? [value] : value]
        })
      ),
    }
  })
}

let provider: MemoryProvider

function open<T extends Record<string, DynamicData>>(schema: T, enabled = true) {
  return dynamicDB(schema, { provider, aiGeneration: { model: 'fixture', enabled } }).db
}

async function stored(...types: string[]) {
  const rows = await Promise.all(types.map((type) => provider.list(type)))
  return Object.fromEntries(types.map((type, i) => [type, rows[i]!.length]))
}

beforeEach(() => {
  provider = createMemoryProvider()
  generateObject.mockReset()
  configureAIGeneration({ enabled: true, model: 'fixture' })
  answer()
})

const Post = {
  Post: { title: 'string', author: '->Author', editor: '->Editor' },
  Author: { name: 'string', tags: 'string[]' },
  Editor: { name: 'string' },
} as const

const Company = {
  Company: { name: 'string', teams: ['->Team'] },
  Team: { name: 'string', members: ['->Member'] },
  Member: { name: 'string' },
} as const

describe('a required reference', () => {
  it('is written by the model', async () => {
    await open(Post).Post.create('p', { title: 'Hello' })

    expect(generateObject).toHaveBeenCalledTimes(2)
    const [author] = await provider.list('Author')
    expect(author).toMatchObject({ name: 'model name', tags: ['model tags'] })
    expect(author).not.toHaveProperty('$placeholderFields')
  })

  it('rejects with the cause and removes the reference created before the failure', async () => {
    answer('Editor')
    const error = await open(Post)
      .Post.create({ title: 'Hello' })
      .then(
        () => undefined,
        (reason: unknown) => reason
      )

    expect(error).toBeInstanceOf(AIGenerationError)
    expect(error).toMatchObject({ entityType: 'Editor', cause: { message: 'quota exceeded' } })
    expect((error as Error).message).toContain('Model call failed: quota exceeded')
    expect(await stored('Post', 'Author', 'Editor')).toEqual({ Post: 0, Author: 0, Editor: 0 })
  })

  it('does not send invented text to the model as context', async () => {
    const db = open({
      Post: { title: 'string', summary: 'Write a summary', author: '->Author' },
      Author: { name: 'string' },
    })
    await db.Post.create({ title: 'Hello' })

    const prompts = generateObject.mock.calls.map(([call]) => (call as Call).prompt)
    expect(prompts[0]).toContain('Parent entity: title: Hello\n')
  })

  it('removes references when a later field of the parent fails', async () => {
    answer('Post')
    const db = open({
      Post: { title: 'string', summary: 'Write a summary', author: '->Author' },
      Author: { name: 'string' },
    })

    await expect(db.Post.create({ title: 'Hello' })).rejects.toThrow(AIGenerationError)
    expect(await stored('Post', 'Author')).toEqual({ Post: 0, Author: 0 })
  })

  it('rejects when the model leaves out a required field', async () => {
    generateObject.mockResolvedValue({ object: {} })
    await expect(open(Post).Post.create({ title: 'Hello' })).rejects.toThrow(
      'The model returned no value for name, tags'
    )
  })

  it('removes earlier references when resolve() is called directly', async () => {
    answer('Editor')
    const db = open(Post)
    const draft = await db.Post.draft({ title: 'Hello' })

    await expect(db.Post.resolve(draft)).rejects.toThrow(AIGenerationError)
    expect(await stored('Author', 'Editor')).toEqual({ Author: 0, Editor: 0 })
  })

  it('reports the field in $errors when resolve() may skip', async () => {
    answer('Editor')
    const db = open(Post)
    const draft = await db.Post.draft({ title: 'Hello' })
    const resolved = await db.Post.resolve(draft, { onError: 'skip' })

    expect(resolved.$errors).toMatchObject([{ field: 'editor' }])
    expect(await stored('Author', 'Editor')).toEqual({ Author: 1, Editor: 0 })
  })
})

describe('a fuzzy reference without a match', () => {
  const schema = {
    Post: { title: 'string', topics: ['~>Topic'] },
    Topic: { name: 'string' },
  } as const

  it('is written by the model', async () => {
    await open(schema)['Post'].create({ title: 'Hello', topicsHint: ['rust'] } as never)
    expect(await provider.list('Topic')).toMatchObject([{ name: 'model name' }])
  })

  it('rejects and leaves nothing', async () => {
    answer('Topic')
    const created = open(schema)['Post'].create({ title: 'Hello', topicsHint: ['rust'] } as never)
    await expect(created).rejects.toThrow(AIGenerationError)
    expect(await stored('Post', 'Topic', 'Edge')).toEqual({ Post: 0, Topic: 0, Edge: 0 })
  })
})

describe('a cascade', () => {
  it('rejects and removes the whole graph', async () => {
    answer('Member')
    const onError = vi.fn()

    await expect(
      open(Company).Company.create({ name: 'Acme' }, { cascade: true, onError })
    ).rejects.toThrow(AIGenerationError)

    expect(onError).toHaveBeenCalled()
    expect(await stored('Company', 'Team', 'Member')).toEqual({ Company: 0, Team: 0, Member: 0 })
  })

  describe('that updated an existing record before it failed', () => {
    const Existing = {
      ...Company,
      Team: { name: 'string', motto: 'string', members: ['->Member'], offices: ['->Office'] },
      Office: { city: 'string' },
    } as const
    const cascade = () =>
      open(Existing)['Company'].create({ name: 'Acme', teams: ['t'] } as never, { cascade: true })
    let before: Record<string, unknown>

    beforeEach(async () => {
      before = await provider.create('Team', 't', { name: 'Existing', motto: null })
      answer('Office')
    })

    it('restores the record', async () => {
      const update = vi.spyOn(provider, 'update')
      await expect(cascade()).rejects.toThrow(AIGenerationError)

      // The step that has to be taken back
      expect(update).toHaveBeenCalledWith('Team', 't', { members: [expect.any(String)] })
      expect(await provider.get('Team', 't')).toStrictEqual({
        ...before,
        updatedAt: expect.any(String),
      })
      expect(await provider.related('Team', 't', 'members')).toEqual([])
      expect(await stored('Member', 'Office')).toEqual({ Member: 0, Office: 0 })
    })

    it('empties and reports a field that the provider cannot remove', async () => {
      const update = provider.update.bind(provider)
      vi.spyOn(provider, 'update').mockImplementation((type, id, data) =>
        update(type, id, JSON.parse(JSON.stringify(data)))
      )

      await expect(cascade()).rejects.toThrow('Could not undo: the previous values of Team/t')
      expect(await provider.get('Team', 't')).toMatchObject({ name: 'Existing', members: null })
    })
  })

  it('keeps what succeeded and lists what failed with stopOnError: false', async () => {
    answer('Member')
    const company = await open(Company).Company.create(
      { name: 'Acme' },
      { cascade: true, stopOnError: false }
    )

    expect((company as unknown as Record<string, unknown>)['$errors']).toMatchObject([
      { type: 'Team', field: 'members', error: expect.stringContaining('quota exceeded') },
    ])
    expect(await stored('Company', 'Team', 'Member')).toEqual({ Company: 1, Team: 1, Member: 0 })
  })

  it('stores a required reference of a generated child once', async () => {
    const db = open({
      Company: { name: 'string', teams: ['->Team'] },
      Team: { name: 'string', office: '->Office' },
      Office: { city: 'string' },
    })
    await db.Company.create({ name: 'Acme' }, { cascade: true })

    const [team] = await provider.list('Team')
    const [office, ...others] = await provider.list('Office')
    expect(others).toEqual([])
    expect(team).toMatchObject({ office: office!['$id'] })
    expect(Object.keys(team!).filter((key) => key.startsWith('_pending'))).toEqual([])
  })

  it('says which records it could not remove', async () => {
    answer('Member')
    vi.spyOn(provider, 'undoCreate').mockRejectedValue(new Error('read only'))

    await expect(open(Company).Company.create('c', { name: 'Acme' }, { cascade: true }))
      .rejects //
      .toThrow(/Could not undo.*Company\/c/)
  })
})

describe('the message', () => {
  const schema = { Post: { summary: 'Write a summary' } }

  it('says when no model is configured', async () => {
    const missing = Object.assign(new Error('OpenAI API key is missing.'), {
      name: 'AI_LoadAPIKeyError',
    })
    generateObject.mockRejectedValue(missing)
    const created = open(schema).Post.create({})

    await expect(created).rejects.toMatchObject({ name: 'AIGenerationError', cause: missing })
    await expect(created).rejects.toThrow(/No model configured.*enabled: false/)
  })

  it('keeps the reason when something other than an Error is thrown', async () => {
    generateObject.mockRejectedValue('overloaded')
    await expect(open(schema).Post.create({})).rejects.toMatchObject({
      message: expect.stringContaining('Model call failed: overloaded'),
      cause: { message: 'overloaded' },
    })
  })
})

describe('with generation turned off', () => {
  it('names the placeholder fields of every record and calls no model', async () => {
    const db = open(
      {
        Post: { title: 'string', summary: 'Write a summary', author: '->Author' },
        Author: { name: 'string', posts: '<-Post' },
      },
      false
    )
    await db.Post.create('p', { title: 'Hello' })

    expect(generateObject).not.toHaveBeenCalled()
    expect((await provider.get('Post', 'p'))!['$placeholderFields']).toEqual(['summary'])
    expect(await provider.list('Author')).toMatchObject([{ $placeholderFields: ['name'] }])
  })

  it('fills a list field of a required reference with a list', async () => {
    await open(Post, false).Post.create({ title: 'Hello' })
    expect(await provider.list('Author')).toMatchObject([{ tags: [expect.any(String)] }])
  })

  it('fills the prompt fields of a record that a fuzzy reference creates', async () => {
    const db = open(
      { Post: { title: 'string', topics: ['~>Topic'] }, Topic: { about: 'What is it about?' } },
      false
    )
    await db.Post.create({ title: 'Hello', topicsHint: ['Gardening'] })
    expect(await provider.list('Topic')).toMatchObject([
      { about: expect.any(String), $placeholderFields: ['about'] },
    ])
  })

  it('marks cascaded records', async () => {
    await open(Company, false).Company.create('c', { name: 'Acme' }, { cascade: true })
    expect(await provider.list('Team')).toMatchObject([{ $placeholderFields: ['name'] }])
    expect(await provider.get('Company', 'c')).not.toHaveProperty('$placeholderFields')
  })
})

it('marks the text that draft() invents', async () => {
  const draft = await open({ Post: { title: 'string', summary: 'Write a summary' } }).Post.draft({
    title: 'Hello',
  })
  expect(draft).toMatchObject({ $placeholderFields: ['summary'] })
})

describe('standalone entity operations', () => {
  const schema = parseSchema(Post)
  const operations = () =>
    createEntityOperations<Record<string, unknown>>('Post', schema.entities.get('Post')!, schema)

  it('rejects and leaves nothing', async () => {
    setProvider(provider)
    answer('Editor')
    await expect(operations().create({ title: 'Hello' })).rejects.toThrow(AIGenerationError)
    expect(await stored('Post', 'Author', 'Editor')).toEqual({ Post: 0, Author: 0, Editor: 0 })
  })

  it('marks placeholders when generation is off', async () => {
    setProvider(provider)
    configureAIGeneration({ enabled: false })
    await operations().create({ title: 'Hello' })
    expect(await provider.list('Editor')).toMatchObject([{ $placeholderFields: ['name'] }])
  })

  it('asks the model for the references of a draft', async () => {
    setProvider(provider)
    const draft = await operations().draft!({ title: 'Hello' })
    await operations().resolve!(draft)
    expect(await provider.list('Editor')).toMatchObject([{ name: 'model name' }])
  })
})

it('a natural language query rejects instead of searching for the question', async () => {
  generateObject.mockRejectedValue(new Error('OpenAI API key is missing'))
  const plan = createDefaultNLQueryGenerator()('recent posts', {
    types: [{ name: 'Post', fields: ['title'], relationships: {} }],
  } as never)
  await expect(plan).rejects.toThrow(AIGenerationError)
})
