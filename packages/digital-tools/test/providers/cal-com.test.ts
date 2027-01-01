/** Cal.com API v2, answered as its documentation describes: https://cal.com/docs/api-reference/v2 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createCalComProvider } from '../../src/providers/calendar/cal-com.js'

const realFetch = globalThis.fetch
const type = { id: 7, title: 'Intro', description: '', lengthInMinutes: 30, hidden: false }
const booking = {
  uid: 'b1',
  title: 'Call',
  status: 'accepted',
  start: '2026-01-02T03:00:00.000Z',
  end: '2026-01-02T03:30:00.000Z',
  eventTypeId: 7,
  attendees: [{ name: 'ann@acme.test', email: 'ann@acme.test', timeZone: 'UTC' }],
  location: 'Room 5',
}
const start = new Date(booking.start)
const end = new Date(booking.end)
const later = new Date('2026-01-02T04:00:00.000Z')
const attendees = ['ann@acme.test', 'bob@acme.test']
const missing = { status: 'error', error: { code: 'NotFoundException', message: 'Not found' } }

let calls: { route: string; version: string | null; auth: string | null; body?: unknown }[]
let answers: Record<string, unknown>
beforeEach(() => {
  calls = []
  answers = { 'GET /event-types/7': type, 'GET /bookings/b1': booking }
  globalThis.fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    const route = `${init?.method ?? 'GET'} ${String(input).replace('https://api.cal.com/v2', '')}`
    calls.push({
      route,
      version: headers.get('cal-api-version'),
      auth: headers.get('authorization'),
      ...(init?.body != null && { body: JSON.parse(String(init.body)) }),
    })
    const data = answers[route.split('?')[0]!]
    if (data === undefined) return Response.json(missing, { status: 404 })
    if (data instanceof Response) return data.clone()
    return Response.json(
      data !== null && typeof data === 'object' && 'pagination' in data
        ? { status: 'success', ...data }
        : { status: 'success', data }
    )
  }) as typeof globalThis.fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
})

async function create(config = {}) {
  const provider = createCalComProvider({ apiKey: 'cal_test', ...config })
  await provider.initialize({ apiKey: 'cal_test', ...config })
  return provider
}

it('sends the key as a header, never in the address', async () => {
  answers['GET /me'] = { id: 1 }
  expect(await (await create()).healthCheck()).toMatchObject({ healthy: true })
  expect(calls).toEqual([{ route: 'GET /me', version: null, auth: 'Bearer cal_test' }])
  answers['GET /me'] = Response.json({ error: { message: 'Invalid key' } }, { status: 401 })
  expect(await (await create()).healthCheck()).toMatchObject({
    healthy: false,
    message: 'Cal.com: Invalid key',
  })
})

it('lists the event types, and cuts the list itself', async () => {
  answers['GET /event-types'] = [type, { ...type, id: 8, hidden: true }, { ...type, id: 9 }]
  const provider = await create()
  const calendar = { id: '7', name: 'Intro', primary: false, accessRole: 'owner' }
  expect(await provider.getCalendar!('7')).toEqual(calendar)
  expect(await provider.getCalendar!('0')).toBeNull()
  const second = { ...calendar, id: '9' }
  expect(await provider.listCalendars!()).toEqual({ items: [calendar, second], hasMore: false })
  expect(await provider.listCalendars!({ limit: 1 })).toEqual({ items: [calendar], hasMore: true })
  expect(new Set(calls.map(({ version }) => version))).toEqual(new Set(['2026-06-12']))
})

it('books with an attendee, guests, a title and notes', async () => {
  answers['POST /bookings'] = booking
  const event = { summary: 'Call', description: 'Bring it', location: 'Room 5', start, end }
  const made = await (await create()).createEvent('7', { ...event, attendees })
  expect(calls[1]).toEqual({
    route: 'POST /bookings',
    version: '2026-02-25',
    auth: 'Bearer cal_test',
    body: {
      eventTypeId: 7,
      start: booking.start,
      attendee: { name: 'ann@acme.test', email: 'ann@acme.test', timeZone: 'UTC' },
      guests: ['bob@acme.test'],
      location: { type: 'attendeeDefined', location: 'Room 5' },
      bookingFieldsResponses: { title: 'Call', notes: 'Bring it' },
    },
  })
  expect(made).toEqual({
    id: 'b1',
    calendarId: '7',
    summary: 'Call',
    location: 'Room 5',
    start,
    end,
    attendees: [{ email: 'ann@acme.test', responseStatus: 'accepted' }],
    status: 'confirmed',
    htmlLink: 'https://app.cal.com/booking/b1',
  })
})

it('sends a length only where there is a choice, and refuses one that is not possible', async () => {
  answers['POST /bookings'] = [booking]
  const provider = await create()
  const long = { summary: 'Call', start, end: later, attendees }
  await expect(provider.createEvent('7', long)).rejects.toThrow('60 minutes')
  await expect(provider.updateEvent('7', 'b1', { start, end: later })).rejects.toThrow('60 minutes')
  await expect(provider.createEvent('0', long)).rejects.toThrow('no event type 0')
  expect(calls.filter(({ route }) => route.startsWith('POST'))).toEqual([])

  answers['GET /event-types/7'] = { ...type, lengthInMinutesOptions: [30, 60] }
  // A recurring event type gives a list
  expect(await provider.createEvent('7', long)).toMatchObject({ id: 'b1' })
  expect(calls.at(-1)).toMatchObject({ body: { lengthInMinutes: 60 } })
})

it('moves a booking, which gives it another id, and changes nothing else', async () => {
  answers['POST /bookings/b1/reschedule'] = { ...booking, uid: 'b2', status: 'pending' }
  const provider = await create()
  for (const updates of [{ summary: 'x' }, { description: 'x' }, { start }, {}]) {
    await expect(provider.updateEvent('7', 'b1', updates)).rejects.toThrow('nothing was done')
  }
  expect(calls).toEqual([])
  const moved = await provider.updateEvent('7', 'b1', { start, end })
  expect(moved).toMatchObject({ id: 'b2', status: 'tentative' })
  expect(calls[1]).toMatchObject({ version: '2026-02-25', body: { start: booking.start } })
})

it('cancels a booking', async () => {
  answers['POST /bookings/b1/cancel'] = { ...booking, status: 'cancelled' }
  const provider = await create()
  expect(await provider.deleteEvent('7', 'b1')).toBe(true)
  expect(calls[0]).toMatchObject({ version: '2026-02-25', body: {} })
  expect(await provider.deleteEvent('7', 'gone')).toBe(false)
})

it('says why Cal.com does not cancel a booking', async () => {
  const provider = await create()
  globalThis.fetch = vi.fn(async () =>
    Response.json({ error: { message: 'A reason is required' } }, { status: 400 })
  ) as unknown as typeof globalThis.fetch
  await expect(provider.deleteEvent('7', 'b1')).rejects.toThrow('A reason is required')
})

it('lists bookings by cursor', async () => {
  answers['GET /bookings'] = { data: [booking], pagination: { nextCursor: 'n', hasMore: true } }
  const page = await (
    await create()
  ).listEvents('7', { limit: 1, cursor: 'c', timeMin: start, timeMax: end })
  expect(page).toMatchObject({ items: [{ id: 'b1' }], hasMore: true, nextCursor: 'n' })
  const { route, version } = calls[0]!
  expect(version).toBe('2026-05-01')
  expect(Object.fromEntries(new URL(route.slice(4), 'https://x.test').searchParams)).toEqual({
    eventTypeId: '7',
    limit: '1',
    cursor: 'c',
    afterStart: booking.start,
    beforeEnd: booking.end,
  })
})

it('throws if the request fails, as an empty list would say that nothing is booked', async () => {
  const refused = Response.json({ error: { message: 'Invalid key' } }, { status: 401 })
  answers = { 'GET /bookings': refused, 'GET /event-types': refused, 'GET /bookings/b1': refused }
  const provider = await create()
  await expect(provider.listEvents('7')).rejects.toThrow('Invalid key')
  await expect(provider.listCalendars!()).rejects.toThrow('Invalid key')
  await expect(provider.getEvent('7', 'b1')).rejects.toThrow('Invalid key')
  expect(await provider.getEvent('7', 'gone')).toBeNull()
  await expect(provider.findAvailability!(['7'], start, end)).rejects.toThrow('not supported')
})

it('knows no web address for another server', async () => {
  const provider = await create({ baseUrl: 'https://cal.acme.test/api/v2' })
  answers['GET https://cal.acme.test/api/v2/bookings/b1'] = booking
  expect(await provider.getEvent('7', 'b1')).not.toHaveProperty('htmlLink')
})
