/** Todoist API v1, answered as its documentation describes: https://developer.todoist.com/api/v1/ */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createTodoistProvider } from '../../src/providers/tasks/todoist.js'

const realFetch = globalThis.fetch
const added = '2026-01-02T03:04:05.000000Z'
const task = {
  id: '6X',
  project_id: 'p1',
  parent_id: null,
  content: 'Buy a saw',
  description: '',
  checked: false,
  labels: ['shop'],
  priority: 1,
  due: { date: '2026-01-05', string: '5 Jan', is_recurring: false, timezone: null, lang: 'en' },
  added_at: added,
  completed_at: null,
}
const data = {
  id: '6X',
  projectId: 'p1',
  content: 'Buy a saw',
  description: '',
  completed: false,
  labels: ['shop'],
  priority: 1,
  dueDate: new Date('2026-01-05'),
  createdAt: new Date(added),
}

let calls: { route: string; query: Record<string, string>; body?: unknown }[]
let answers: Record<string, unknown>
beforeEach(() => {
  calls = []
  answers = {}
  globalThis.fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    const route = `${init?.method ?? 'GET'} ${url.pathname}`
    calls.push({
      route,
      query: Object.fromEntries(url.searchParams),
      ...(init?.body != null && { body: JSON.parse(String(init.body)) }),
    })
    if (!url.pathname.startsWith('/api/v1/')) return new Response('Deprecated', { status: 410 })
    if (!(route in answers)) return Response.json({ error: 'Not found' }, { status: 404 })
    const answer = answers[route]
    return answer === undefined ? new Response(null, { status: 204 }) : Response.json(answer)
  }) as typeof globalThis.fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
})

async function create() {
  const provider = createTodoistProvider({ apiKey: 'test' })
  await provider.initialize({ apiKey: 'test' })
  return provider
}

it('reads, makes and changes a task', async () => {
  answers = {
    'GET /api/v1/tasks/6X': task,
    'POST /api/v1/tasks': task,
    'POST /api/v1/tasks/6X': task,
  }
  const provider = await create()
  expect(await provider.getTask('6X')).toEqual(data)
  expect(await provider.getTask('gone')).toBeNull()
  expect(await provider.createTask({ content: 'Buy a saw' })).toEqual(data)
  expect(await provider.updateTask('6X', { content: 'Buy a saw' })).toEqual(data)
  answers['GET /api/v1/tasks/6X'] = {
    ...task,
    checked: true,
    completed_at: added,
    parent_id: 't0',
    due: { date: '2026-01-05T10:00:00Z' },
    added_at: null,
  }
  const { createdAt: _, ...rest } = data
  expect(await provider.getTask('6X')).toEqual({
    ...rest,
    completed: true,
    completedAt: new Date(added),
    parentId: 't0',
    dueDate: new Date('2026-01-05T10:00:00Z'),
  })
})

it('sends the assignee as a number, and refuses an ID that is none', async () => {
  answers = {
    'GET /api/v1/tasks/6X': task,
    'POST /api/v1/tasks': task,
    'POST /api/v1/tasks/6X': task,
  }
  const provider = await create()
  await provider.createTask({ content: 'Buy a saw', assigneeId: '1234567' })
  await provider.updateTask('6X', { assigneeId: '1234567' })
  const bodies = () => calls.flatMap(({ body }) => (body === undefined ? [] : [body]))
  expect(bodies()).toEqual([
    { content: 'Buy a saw', assignee_id: 1234567 },
    { assignee_id: 1234567 },
  ])
  // Nobody has the task any more
  await provider.updateTask('6X', { assigneeId: null as never })
  expect(bodies().at(-1)).toEqual({ assignee_id: null })
  for (const assigneeId of ['ann', '0', '1.5', '12345678901234567890']) {
    await expect(provider.createTask({ content: 'x', assigneeId })).rejects.toThrow(assigneeId)
    await expect(provider.updateTask('6X', { assigneeId })).rejects.toThrow(assigneeId)
  }
  expect(bodies()).toHaveLength(3)
  await expect(provider.updateTask('6X', { assigneeId: '' })).rejects.toThrow('assigneeId')
  // It looks like an ID, so the message says what is wrong with it
  await expect(
    provider.createTask({ content: 'x', assigneeId: '12345678901234567890' })
  ).rejects.toThrow('too large')
})

it('closes, reopens and deletes a task, which gives no content', async () => {
  answers = {
    'POST /api/v1/tasks/6X/close': undefined,
    'POST /api/v1/tasks/6X/reopen': undefined,
    'DELETE /api/v1/tasks/6X': undefined,
  }
  const provider = await create()
  expect(await provider.completeTask('6X')).toBe(true)
  expect(await provider.reopenTask!('6X')).toBe(true)
  expect(await provider.deleteTask('6X')).toBe(true)
  expect(await provider.deleteTask('gone')).toBe(false)
})

it('lists open tasks by cursor, and searches at another address', async () => {
  answers = {
    'GET /api/v1/tasks': { results: [task], next_cursor: 'a.b' },
    'GET /api/v1/tasks/filter': { results: [], next_cursor: null },
  }
  const provider = await create()
  const page = await provider.listTasks({ projectId: 'p1', limit: 500, cursor: 'x.y' })
  expect(page).toEqual({ items: [data], hasMore: true, nextCursor: 'a.b' })
  expect(calls[0]!.query).toEqual({ project_id: 'p1', limit: '200', cursor: 'x.y' })
  expect(await provider.listTasks({ filter: 'today', completed: false })).toEqual({
    items: [],
    hasMore: false,
  })
  expect(calls[1]).toMatchObject({ route: 'GET /api/v1/tasks/filter', query: { query: 'today' } })
  await expect(provider.listTasks({ completed: true })).rejects.toThrow('open tasks only')
})

it('lists the projects of every page', async () => {
  answers['GET /api/v1/projects'] = {
    results: [{ id: 'p1', name: 'Home', color: 'red', parent_id: null }],
    next_cursor: 'a.b',
  }
  const provider = await create()
  expect(await provider.healthCheck()).toMatchObject({ healthy: true })
  calls = []
  const stub = globalThis.fetch
  globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
    const answer = await stub(...args)
    answers['GET /api/v1/projects'] = {
      results: [{ id: 'p2', name: 'Shed', color: 'blue', parent_id: 'p1' }],
      next_cursor: null,
    }
    return answer
  }) as typeof globalThis.fetch
  expect(await provider.listProjects!()).toEqual([
    { id: 'p1', name: 'Home', color: 'red' },
    { id: 'p2', name: 'Shed', color: 'blue', parentId: 'p1' },
  ])
  expect(calls.map(({ query }) => query['cursor'])).toEqual([undefined, 'a.b'])
})

it('names the author of a comment', async () => {
  answers['POST /api/v1/comments'] = {
    id: 'c1',
    content: 'Done',
    posted_uid: 'u1',
    posted_at: added,
  }
  expect(await (await create()).addComment!('6X', 'Done')).toEqual({
    id: 'c1',
    taskId: '6X',
    content: 'Done',
    authorId: 'u1',
    createdAt: new Date(added),
  })
})
