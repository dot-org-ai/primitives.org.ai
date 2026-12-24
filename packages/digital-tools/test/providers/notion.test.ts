/**
 * The Notion provider with the data sources of API version 2026-12-01. The fake below has the
 * shapes and rules of Notion's documentation, and refuses every request that it does not know:
 * - https://developers.notion.com/reference/retrieve-database
 * - https://developers.notion.com/reference/retrieve-a-data-source
 * - https://developers.notion.com/reference/query-a-data-source
 * - https://developers.notion.com/reference/post-page
 * - https://developers.notion.com/reference/trash-page
 * - https://developers.notion.com/reference/post-search
 * - https://developers.notion.com/reference/capabilities
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNotionProvider } from '../../src/providers/knowledge/notion.js'

const PAGE = '59833787-2cf9-4fdf-8782-e53db20768a5'
const DATABASE = 'd9824bdc-8445-4327-be8b-5b47500af6ce'
const SOURCE = '1a44be12-0953-4631-b498-9e5817518db8'
/** A database with two data sources */
const SHARED = '248104cd-477e-80fd-b757-e945d38000bd'
const FIRST = '11111111-1111-4111-8111-111111111111'
const SECOND = '22222222-2222-4222-8222-222222222222'
const withoutDashes = (id: string) => id.replaceAll('-', '')

const text = (content: string) => [{ type: 'text', text: { content }, plain_text: content }]
const times = {
  created_time: '2026-09-01T00:00:00.000Z',
  last_edited_time: '2026-09-02T00:00:00.000Z',
}
const page = {
  object: 'page',
  id: 'new-page',
  ...times,
  created_by: { object: 'user', id: 'ann' },
  last_edited_by: { object: 'user', id: 'bob' },
  parent: { type: 'data_source_id', data_source_id: SOURCE, database_id: DATABASE },
  in_trash: false,
  is_archived: false,
  icon: { type: 'emoji', emoji: '🥬' },
  cover: null,
  url: 'https://www.notion.so/new-page',
  // All that a list has without `filter_properties`
  properties: { 'Grocery item': { id: 'title', type: 'title', title: text('Tomatoes') } },
}
const database = (id: string, name: string, sources: [string, string][]) => ({
  object: 'database',
  id,
  title: text(name),
  description: text('What we sell'),
  icon: { type: 'emoji', emoji: '🥬' },
  cover: null,
  parent: { type: 'page_id', page_id: PAGE },
  in_trash: false,
  url: `https://www.notion.so/${withoutDashes(id)}`,
  data_sources: sources.map(([id, name]) => ({ id, name })),
})
const source = (id: string, name: string, parent: object) => ({
  object: 'data_source',
  id,
  title: text(name),
  description: [],
  icon: null,
  cover: null,
  parent,
  database_parent: { type: 'page_id', page_id: PAGE },
  in_trash: false,
  url: `https://www.notion.so/${withoutDashes(id)}`,
  properties: { Name: { id: 'title', type: 'title', name: 'Name', title: {} } },
})
const inDatabase = (database_id: string) => ({ type: 'database_id', database_id })

const databases = [
  database(DATABASE, 'Groceries', [[SOURCE, 'Groceries']]),
  database(SHARED, 'Tasks', [
    [FIRST, 'Open'],
    [SECOND, 'Done'],
  ]),
]
const sources = [
  source(SOURCE, 'Groceries', inDatabase(DATABASE)),
  source(FIRST, 'Open', inDatabase(SHARED)),
  source(SECOND, 'Done', inDatabase(SHARED)),
]

const failure = (status: number, code: string, message: string) =>
  Response.json({ object: 'error', status, code, message }, { status })
const list = (results: object[], next_cursor: string | null = null) =>
  Response.json({
    object: 'list',
    type: 'page_or_data_source',
    results,
    next_cursor,
    has_more: next_cursor !== null,
  })

type Sent = { method: string; path: string; body: any }
let sent: Sent[] = []
/** Answers in place of the fake, when it gives one */
let instead: (request: Sent) => Response | undefined

function notion({ method, path, body }: Sent): Response {
  const [kind, id = '', action] = path.slice(1).split('/')
  const same = (item: { id: string }) => withoutDashes(item.id) === withoutDashes(id)
  const missing = failure(404, 'object_not_found', `Could not find ${kind} with ID: ${id}.`)
  if (method === 'GET' && kind === 'databases') {
    const found = databases.find(same)
    return found ? Response.json(found) : missing
  }
  if (method === 'GET' && kind === 'data_sources') {
    const found = sources.find(same)
    return found ? Response.json(found) : missing
  }
  if (method === 'POST' && kind === 'data_sources' && action === 'query') {
    return sources.some(same) ? list([page], body.start_cursor ? null : 'next') : missing
  }
  if (method === 'POST' && path === '/pages') {
    const parent = body.parent.page_id ?? body.parent.data_source_id
    const known = body.parent.page_id ? [PAGE] : sources.map((item) => item.id)
    return known.some((item) => withoutDashes(item) === withoutDashes(parent))
      ? Response.json(page)
      : failure(404, 'object_not_found', `Could not find the parent with ID: ${parent}.`)
  }
  if (method === 'PATCH' && kind === 'pages') {
    // Since 2026-03-11
    if ('archived' in body) return failure(400, 'validation_error', 'body.archived is not allowed')
    return Response.json(page)
  }
  if (method === 'POST' && path === '/search') {
    const { value } = body.filter
    if (value === 'page') return list([page], 'next')
    if (value === 'data_source') return list(sources)
    return failure(400, 'validation_error', 'body.filter.value should be "page" or "data_source"')
  }
  throw new Error(`The documentation has no ${method} ${path}`)
}

const realFetch = globalThis.fetch
beforeEach(() => {
  sent = []
  instead = () => undefined
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const base = 'https://api.notion.com/v1'
    if (!url.startsWith(base)) throw new Error(`Not at Notion: ${url}`)
    const headers = new Headers(init.headers)
    expect(headers.get('notion-version')).toBe('2026-12-01')
    expect(headers.get('authorization')).toBe('Bearer made-up')
    const request = {
      method: init.method ?? 'GET',
      path: url.slice(base.length),
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    }
    sent.push(request)
    return instead(request) ?? notion(request)
  }) as unknown as typeof globalThis.fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
})

const provider = async (config: Record<string, string> = {}) => {
  const result = createNotionProvider({})
  await result.initialize({ integrationToken: 'made-up', ...config })
  return result
}
const requests = () => sent.map(({ method, path }) => `${method} ${path}`)
const TWO_SOURCES = new RegExp(`2 data sources.*Open.*${FIRST}.*Done.*${SECOND}`)

describe('listPages', () => {
  it.each([DATABASE, withoutDashes(DATABASE)])(
    'finds the data source of the database %s and queries it',
    async (id) => {
      const result = await (await provider()).listPages({ parentId: id, limit: 5 })
      expect(sent).toEqual([
        { method: 'GET', path: `/databases/${id}`, body: undefined },
        { method: 'POST', path: `/data_sources/${SOURCE}/query`, body: { page_size: 5 } },
      ])
      expect(result).toMatchObject({ hasMore: true, nextCursor: 'next' })
      expect(result.items).toMatchObject([
        { id: 'new-page', title: 'Tomatoes', icon: '🥬', parentId: DATABASE, spaceId: DATABASE },
      ])
    }
  )

  it('goes on with the cursor', async () => {
    const notion = await provider({ defaultDatabaseId: DATABASE })
    const { nextCursor } = await notion.listPages()
    const last = await notion.listPages({ cursor: nextCursor! })
    expect(sent.at(-1)!.body).toEqual({ page_size: 100, start_cursor: 'next' })
    expect(last.hasMore).toBe(false)
    expect(last).not.toHaveProperty('nextCursor')
  })

  it('names the data sources of a database that has several, and queries none', async () => {
    const notion = await provider()
    await expect(notion.listPages({ parentId: SHARED })).rejects.toThrow(TWO_SOURCES)
    expect(requests()).toEqual([`GET /databases/${SHARED}`])
  })

  it('takes the ID of a data source, and looks only once what it is', async () => {
    const notion = await provider({ defaultDatabaseId: SECOND })
    await notion.listPages()
    await notion.listPages()
    const query = `POST /data_sources/${SECOND}/query`
    expect(requests()).toEqual([
      `GET /databases/${SECOND}`,
      `GET /data_sources/${SECOND}`,
      query,
      query,
    ])
  })

  it('looks each time for the data source of a database, which can get a second one', async () => {
    const notion = await provider({ defaultDatabaseId: DATABASE })
    await notion.listPages()
    const { data_sources: _, ...rest } = databases[0]!
    instead = ({ path }) =>
      path === `/databases/${DATABASE}`
        ? Response.json({ ...rest, data_sources: databases[1]!.data_sources })
        : undefined
    await expect(notion.listPages()).rejects.toThrow(TWO_SOURCES)
  })

  it('throws for a database without a data source', async () => {
    instead = () => Response.json({ ...databases[0], data_sources: [] })
    await expect((await provider()).listPages({ parentId: DATABASE })).rejects.toThrow(
      /no data source/
    )
  })

  it('gives the message of Notion for an ID that it does not find', async () => {
    await expect((await provider()).listPages({ parentId: PAGE })).rejects.toThrow(
      /Could not find .*59833787/
    )
  })

  it('does not take another error for a missing database', async () => {
    instead = () => failure(429, 'rate_limited', 'Slow down')
    await expect((await provider()).listPages({ parentId: DATABASE })).rejects.toThrow('Slow down')
    expect(sent).toHaveLength(1)
  })
})

describe('createPage', () => {
  const inSource = (id: string) => ({ type: 'data_source_id', data_source_id: id })
  const parents = () =>
    sent.filter(({ path }) => path === '/pages').map(({ body }) => body.parent as object)

  it('sends the title, icon, cover and content as the documentation has them', async () => {
    const notion = await provider({ defaultDatabaseId: DATABASE })
    await notion.createPage({
      title: 'Tomatoes',
      icon: '🥬',
      cover: 'https://example.com/a.png',
      content: 'Red',
    })
    expect(requests()).toEqual([`GET /databases/${DATABASE}`, 'POST /pages'])
    expect(sent[1]!.body).toEqual({
      parent: inSource(SOURCE),
      properties: { title: { title: [{ text: { content: 'Tomatoes' } }] } },
      icon: { emoji: '🥬' },
      cover: { external: { url: 'https://example.com/a.png' } },
      children: [
        {
          object: 'block',
          type: 'paragraph',
          paragraph: { rich_text: [{ type: 'text', text: { content: 'Red' } }] },
        },
      ],
    })
  })

  it('asks nothing else for a page as the parent', async () => {
    await (await provider()).createPage({ title: 'a', parentId: PAGE })
    expect(requests()).toEqual(['POST /pages'])
    expect(parents()).toEqual([{ page_id: PAGE }])
  })

  // The address of a page has its ID without dashes
  it('takes a page without dashes, which looks like a database', async () => {
    const id = withoutDashes(PAGE)
    await (await provider()).createPage({ title: 'a', parentId: id })
    expect(parents()).toEqual([{ page_id: id }])
  })

  it.each([
    ['a database without dashes', { parentId: withoutDashes(DATABASE) }, SOURCE],
    ['a database with dashes', { parentId: DATABASE }, SOURCE],
    ['a data source', { parentId: SECOND }, SECOND],
    ['a database as the space', { spaceId: DATABASE }, SOURCE],
    ['a data source as the space', { spaceId: FIRST }, FIRST],
  ])('takes %s', async (_, options, expected) => {
    await (await provider()).createPage({ title: 'a', ...options })
    expect(parents().at(-1)).toEqual(inSource(expected))
  })

  it.each([{ parentId: SHARED }, { parentId: withoutDashes(SHARED) }, { spaceId: SHARED }])(
    'names the data sources of a database that has several: %o',
    async (options) => {
      const notion = await provider()
      await expect(notion.createPage({ title: 'a', ...options })).rejects.toThrow(TWO_SOURCES)
      expect(parents()).not.toContainEqual(inSource(FIRST))
    }
  )

  it('gives the first error of Notion when the parent is nothing that it finds', async () => {
    const notion = await provider()
    const id = '99999999-9999-4999-8999-999999999999'
    await expect(notion.createPage({ title: 'a', parentId: id })).rejects.toThrow(
      `Could not find the parent with ID: ${id}`
    )
    expect(parents()).toHaveLength(1)
  })
})

// Such a connection is normal for one that only brings data into Notion
describe('createPage of an integration that may insert, but not read', () => {
  const NO_READ =
    'The integration cannot read this database. Give it the capability Read content, or pass the ID of the data source.'
  const unread = async () => {
    instead = ({ method }) =>
      method === 'GET' ? failure(403, 'restricted_resource', 'No access') : undefined
    return provider()
  }
  const parents = () => sent.filter(({ path }) => path === '/pages').map(({ body }) => body.parent)

  it.each([
    ['parentId', { parentId: SOURCE }],
    ['spaceId', { spaceId: SOURCE }],
    ['parentId without dashes', { parentId: withoutDashes(SOURCE) }],
  ])('takes a data source as %s, and then asks nothing more', async (_, options) => {
    const notion = await unread()
    const id = Object.values(options)[0]
    await notion.createPage({ title: 'a', ...options })
    expect(parents().at(-1)).toEqual({ type: 'data_source_id', data_source_id: id })
    sent = []
    await notion.createPage({ title: 'b', ...options })
    expect(requests()).toEqual(['POST /pages'])
  })

  it.each([DATABASE, withoutDashes(DATABASE)])(
    'says what the database %s needs',
    async (parentId) => {
      const notion = await unread()
      await expect(notion.createPage({ title: 'a', parentId })).rejects.toThrow(NO_READ)
    }
  )

  it.each([PAGE, withoutDashes(PAGE)])('takes the page %s', async (parentId) => {
    await (await unread()).createPage({ title: 'a', parentId })
    expect(parents().at(-1)).toEqual({ page_id: parentId })
  })

  it('says what Notion answered for a page, as the ID need not be of a database', async () => {
    const id = '99999999999949998999999999999999'
    await expect((await unread()).createPage({ title: 'a', parentId: id })).rejects.toThrow(
      /Could not find the parent.*; if this is the ID of a database/
    )
  })

  it('listPages and getSpace still throw', async () => {
    const notion = await unread()
    await expect(notion.listPages({ parentId: DATABASE })).rejects.toThrow('No access')
    await expect(notion.getSpace!(DATABASE)).rejects.toThrow('No access')
  })
})

describe('the first error of Notion', () => {
  it('is in the message when the lookup of the parent fails too', async () => {
    instead = ({ method }) =>
      method === 'GET'
        ? failure(429, 'rate_limited', 'Slow down')
        : failure(400, 'validation_error', 'The content is too long')
    await expect((await provider()).createPage({ title: 'a', parentId: PAGE })).rejects.toThrow(
      /The content is too long; .*Slow down/
    )
  })

  it('is there once when Notion gives it for a page and for a data source', async () => {
    instead = ({ method }) =>
      method === 'GET'
        ? failure(403, 'restricted_resource', 'No access')
        : failure(400, 'validation_error', 'The content is too long.')
    const error = await (await provider())
      .createPage({ title: 'a', parentId: PAGE })
      .catch((error: Error) => error)
    expect((error as Error).message.split('The content is too long')).toHaveLength(2)
    expect((error as Error).message).toContain('too long; if this is the ID of a database')
  })

  it('is in the message when neither a database nor a data source has the ID', async () => {
    instead = ({ path }) =>
      path.startsWith('/databases')
        ? failure(400, 'validation_error', 'This is a page')
        : failure(404, 'object_not_found', 'No data source')
    const notion = await provider()
    const both = /This is a page; No data source/
    await expect(notion.listPages({ parentId: PAGE })).rejects.toThrow(both)
    await expect(notion.getSpace!(PAGE)).rejects.toThrow(both)
  })
})

it('updatePage sends the title under its type', async () => {
  await (await provider()).updatePage(PAGE, { title: 'New', icon: '' })
  expect(sent).toEqual([
    {
      method: 'PATCH',
      path: `/pages/${PAGE}`,
      body: { properties: { title: { title: [{ text: { content: 'New' } }] } }, icon: null },
    },
  ])
})

it('deletePage moves the page to the trash', async () => {
  expect(await (await provider()).deletePage!(PAGE)).toBe(true)
  expect(sent).toEqual([{ method: 'PATCH', path: `/pages/${PAGE}`, body: { in_trash: true } }])
})

it('searchPages asks for pages', async () => {
  const result = await (await provider()).searchPages('Tom', { limit: 5, cursor: 'c' })
  const filter = { property: 'object', value: 'page' }
  expect(sent).toEqual([
    {
      method: 'POST',
      path: '/search',
      body: { query: 'Tom', page_size: 5, filter, start_cursor: 'c' },
    },
  ])
  expect(result).toMatchObject({ items: [{ title: 'Tomatoes' }], nextCursor: 'next' })
})

describe('spaces', () => {
  it('are databases, or the data sources of a database that has several', async () => {
    const spaces = await (await provider()).listSpaces!()
    expect(sent[0]!.body).toEqual({
      filter: { property: 'object', value: 'data_source' },
      page_size: 100,
    })
    expect(spaces.map(({ id, name }) => [id, name])).toEqual([
      [DATABASE, 'Groceries'],
      [FIRST, 'Open'],
      [SECOND, 'Done'],
    ])
  })

  it('are complete, also when the data sources of a database are in two answers', async () => {
    instead = ({ body }) =>
      body.start_cursor ? list(sources.slice(2)) : list(sources.slice(0, 2), 'next')
    const spaces = await (await provider()).listSpaces!()
    expect(sent.map(({ body }) => body.start_cursor)).toEqual([undefined, 'next'])
    expect(spaces.map(({ id }) => id)).toEqual([DATABASE, FIRST, SECOND])
  })

  it.each([
    ['the same cursor again', ['a', 'a'], 2],
    ['cursors in turn', ['a', 'b', 'a'], 3],
  ])('throws when Notion gives %s', async (_, cursors, expected) => {
    instead = () => list(sources, cursors[sent.length - 1] ?? null)
    await expect((await provider()).listSpaces!()).rejects.toThrow('cursor')
    expect(sent).toHaveLength(expected)
  })

  it('have the ID of the data source when its parent is another one', async () => {
    const parent = { type: 'data_source_id', data_source_id: FIRST, database_id: SHARED }
    instead = () => list([source('synced', 'Synced', parent)])
    expect(await (await provider()).listSpaces!()).toMatchObject([{ id: 'synced' }])
  })

  it('getSpace reads a database, also one with several data sources', async () => {
    const notion = await provider()
    expect(await notion.getSpace!(SHARED)).toEqual({
      id: SHARED,
      name: 'Tasks',
      description: 'What we sell',
      icon: '🥬',
      url: `https://www.notion.so/${withoutDashes(SHARED)}`,
    })
    expect(requests()).toEqual([`GET /databases/${SHARED}`])
  })

  it('getSpace reads a data source', async () => {
    expect(await (await provider()).getSpace!(FIRST)).toMatchObject({ id: FIRST, name: 'Open' })
  })

  it('getSpace gives null for what is not there, and throws for another error', async () => {
    const notion = await provider()
    expect(await notion.getSpace!(PAGE)).toBeNull()
    instead = () => failure(400, 'validation_error', 'path.id should be a valid uuid')
    await expect(notion.getSpace!('x')).rejects.toThrow('valid uuid')
  })
})
