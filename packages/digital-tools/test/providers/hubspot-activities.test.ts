/** The activities of a contact, by https://developers.hubspot.com/docs/api-reference/crm-notes-v3/guide and the guides of the other four */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createHubSpotProvider } from '../../src/providers/crm/hubspot.js'

const realFetch = globalThis.fetch
type Activity = { id: string; properties: Record<string, string | null>; createdAt?: string }
let calls: { route: string; body: any }[]
/** The activities of contact 7, by the name of their object */
let stored: Record<string, Activity[]>
/** Answers of a route that is not as usual */
let special: Record<string, () => Response>

beforeEach(() => {
  calls = []
  stored = {}
  special = {}
  globalThis.fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    const route = `${init?.method ?? 'GET'} ${url.pathname}`
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ route: route + url.search, body })
    if (special[route]) return special[route]!()

    const list = /^GET \/crm\/v4\/objects\/contacts\/7\/associations\/(\w+)$/.exec(route)
    if (list) {
      // One for each page
      const at = Number(url.searchParams.get('after') ?? 0)
      const all = stored[list[1]!] ?? []
      const results = all.slice(at, at + 1).map(({ id }) => ({ toObjectId: id }))
      const more = at + 1 < all.length
      return Response.json({ results, ...(more && { paging: { next: { after: `${at + 1}` } } }) })
    }
    const read = /^POST \/crm\/v3\/objects\/(\w+)\/batch\/read$/.exec(route)
    if (read) {
      const ids = body.inputs.map(({ id }: { id: string }) => id)
      return Response.json({ results: stored[read[1]!]!.filter(({ id }) => ids.includes(id)) })
    }
    const create = /^POST \/crm\/v3\/objects\/(notes|calls|emails|meetings|tasks)$/.exec(route)
    if (create) return Response.json({ id: '1', properties: body.properties, createdAt: at })
    return Response.json({ message: 'Not found' }, { status: 404 })
  }) as typeof globalThis.fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
})
const at = '2026-01-02T03:00:00.000Z'
const dueDate = new Date('2026-02-03T04:00:00.000Z')

async function create() {
  const provider = createHubSpotProvider({ accessToken: 'test' })
  await provider.initialize({ accessToken: 'test' })
  return provider
}

it.each([
  ['call', 'calls', { hs_call_title: 'Hi', hs_call_body: 'All' }, 194],
  ['email', 'emails', { hs_email_subject: 'Hi', hs_email_text: 'All' }, 198],
  ['meeting', 'meetings', { hs_meeting_title: 'Hi', hs_meeting_body: 'All' }, 200],
  ['note', 'notes', { hs_note_body: 'Hi\n\nAll' }, 202],
  ['task', 'tasks', { hs_task_subject: 'Hi', hs_task_body: 'All' }, 204],
] as const)('logs a %s as an object of its own', async (type, objects, properties, typeId) => {
  const provider = await create()
  const before = Date.now()
  const logged = await provider.logActivity!('7', {
    type,
    subject: 'Hi',
    body: 'All',
    ...(type === 'task' && { dueDate }),
  })
  expect(calls).toHaveLength(1)
  const { route, body } = calls[0]!
  expect(route).toBe(`POST /crm/v3/objects/${objects}`)
  const { hs_timestamp, ...others } = body.properties
  expect(others).toEqual(properties)
  if (type === 'task') expect(hs_timestamp).toBe(dueDate.toISOString())
  else expect(Date.parse(hs_timestamp)).toBeGreaterThanOrEqual(before)
  // HubSpot makes both or neither, so there is no activity without its contact
  const types = [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: typeId }]
  expect(body.associations).toEqual([{ to: { id: '7' }, types }])

  expect(logged).toMatchObject({ id: '1', type, contactId: '7', createdAt: new Date(at) })
  expect(logged).toMatchObject(
    type === 'note' ? { subject: '', body: 'Hi\n\nAll' } : { subject: 'Hi', body: 'All' }
  )
  if (type === 'task') expect(logged.dueDate).toEqual(dueDate)
  else expect(logged).not.toHaveProperty('dueDate')
})

it('refuses a task without a due date, which HubSpot requires, and another type with one', async () => {
  const provider = await create()
  const log = (type: 'task' | 'call', due?: Date) =>
    provider.logActivity!('7', { type, subject: 'Hi', ...(due && { dueDate: due }) })
  await expect(log('task')).rejects.toThrow('dueDate')
  await expect(log('call', dueDate)).rejects.toThrow('dueDate')
  expect(calls).toEqual([])
})

it('lists the activities of each type, from all pages', async () => {
  stored = {
    notes: [
      { id: '1', properties: { hs_note_body: 'One', hubspot_owner_id: '5' }, createdAt: at },
      { id: '2', properties: { hs_note_body: null } },
    ],
    tasks: [
      {
        id: '3',
        properties: { hs_task_subject: 'Ring', hs_timestamp: dueDate.toISOString() },
      },
    ],
  }
  const provider = await create()
  const activities = await provider.listActivities!('7')
  const byId = [...activities].sort((a, b) => a.id.localeCompare(b.id))
  const ofContact = { contactId: '7', ownerId: '' }
  expect(byId).toEqual([
    {
      id: '1',
      type: 'note',
      subject: '',
      body: 'One',
      contactId: '7',
      ownerId: '5',
      createdAt: new Date(at),
    },
    { id: '2', type: 'note', subject: '', ...ofContact },
    { id: '3', type: 'task', subject: 'Ring', dueDate, ...ofContact },
  ])
  // HubSpot gives only some properties if nobody names them
  const read = calls.find(({ route }) => route.includes('tasks/batch'))!
  expect(read.body.properties).toEqual(
    expect.arrayContaining(['hs_task_subject', 'hs_task_body', 'hs_timestamp', 'hubspot_owner_id'])
  )
  expect(calls.filter(({ route }) => route.includes('batch'))).toHaveLength(2)
})

it('reads 100 activities at a time', async () => {
  const many = Array.from({ length: 101 }, (_, i) => ({ id: `${i}`, properties: {} }))
  stored = { calls: many }
  special['GET /crm/v4/objects/contacts/7/associations/calls'] = () =>
    Response.json({ results: many.map(({ id }) => ({ toObjectId: id })) })
  expect(await (await create()).listActivities!('7')).toHaveLength(101)
  const reads = calls.filter(({ route }) => route.includes('batch'))
  expect(reads.map(({ body }) => body.inputs.length)).toEqual([100, 1])
})

it('drops no activity that it cannot read', async () => {
  const provider = await create()
  stored = { emails: [{ id: '1', properties: {} }] }
  special['POST /crm/v3/objects/emails/batch/read'] = () =>
    Response.json({ message: 'Missing scope' }, { status: 403 })
  await expect(provider.listActivities!('7')).rejects.toThrow('Missing scope')
  // An answer with status 207 has some records, and errors for the others
  special['POST /crm/v3/objects/emails/batch/read'] = () =>
    Response.json({ results: [], errors: [{ message: 'Not readable' }] }, { status: 207 })
  await expect(provider.listActivities!('7')).rejects.toThrow('Not readable')
})
