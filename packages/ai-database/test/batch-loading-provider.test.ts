/**
 * Batch loading of nested relations in .map() uses the provider passed to
 * DB(schema, { provider }), not the global one (GAPS: "a batch loader for
 * nested relations that still uses the global provider").
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { DB, setProvider, createMemoryProvider } from '../src/index.js'

interface Row {
  [key: string]: any
}

describe('batch loading honours the passed provider', () => {
  beforeEach(() => {
    // The global provider is empty: anything read from it comes back missing.
    setProvider(createMemoryProvider())
  })

  it('loads related and nested related records from the passed provider', async () => {
    const own = createMemoryProvider()
    const reads: string[] = []
    const get = own.get.bind(own)
    own.get = async (type: string, id: string) => {
      reads.push(`${type}:${id}`)
      return get(type, id)
    }
    const { db } = DB(
      {
        Post: { title: 'string', author: '->Author' },
        Author: { name: 'string', team: '->Team' },
        Team: { name: 'string' },
      },
      { provider: own }
    )
    const team = await db.Team.create({ name: 'Platform' })
    const author = await db.Author.create({ name: 'John', team: team.$id })
    await db.Post.create({ title: 'One', author: author.$id })
    await db.Post.create({ title: 'Two', author: author.$id })

    reads.length = 0
    const posts = await db.Post.list()
    const rows = await posts.map((p: Row) => ({
      title: p.title,
      author: p.author.name,
      team: p.author.team.name,
    }))
    expect(rows.map((r: Row) => r.author)).toEqual(['John', 'John'])
    expect(rows.map((r: Row) => r.team)).toEqual(['Platform', 'Platform'])
    expect(reads.some((r) => r.startsWith('Author:'))).toBe(true)
  })

  it('two databases with their own providers and schemas do not share relation info', async () => {
    const a = DB(
      { Post: { title: 'string', author: '->Author' }, Author: { name: 'string' } },
      { provider: createMemoryProvider() }
    ).db
    const b = DB(
      { Note: { body: 'string', owner: '->Person' }, Person: { name: 'string' } },
      { provider: createMemoryProvider() }
    ).db
    const author = await a.Author.create({ name: 'Ada' })
    await a.Post.create({ title: 'P', author: author.$id })
    const person = await b.Person.create({ name: 'Bo' })
    await b.Note.create({ body: 'N', owner: person.$id })

    const posts = await a.Post.list()
    expect(await posts.map((p: Row) => p.author.name)).toEqual(['Ada'])
  })
})
