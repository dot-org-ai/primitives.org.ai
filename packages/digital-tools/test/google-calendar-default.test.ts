import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGoogleCalendarProvider } from '../src/providers/calendar/google-calendar.js'

const time = { dateTime: '2026-01-02T03:04:05Z' }
const send = vi.fn(async (url: string, _init?: RequestInit) =>
  Response.json(
    url.endsWith('/freeBusy')
      ? {
          calendars: {
            'team@example.com': { busy: [{ start: time.dateTime, end: time.dateTime }] },
          },
        }
      : { id: 'e', start: time, end: time, items: [{ id: 'e', start: time, end: time }] }
  )
)
beforeEach(() => {
  send.mockClear()
  vi.stubGlobal('fetch', send)
})
afterEach(() => vi.unstubAllGlobals())

async function google(config: Record<string, unknown>) {
  const provider = createGoogleCalendarProvider(config)
  await provider.initialize({ accessToken: 'test-token', ...config })
  return provider
}

describe.each([
  ['the configured calendar', { calendarId: 'team@example.com' }, '', 'team@example.com'],
  ['the primary calendar without a configured one', {}, '', 'primary'],
  ['the given calendar', { calendarId: 'team@example.com' }, 'other', 'other'],
])('Google Calendar uses %s', (_, config, given, used) => {
  it('for events', async () => {
    const provider = await google(config)
    const now = new Date()
    const event = { summary: 's', start: now, end: now }
    expect((await provider.createEvent(given, event)).calendarId).toBe(used)
    expect((await provider.getEvent(given, 'e'))!.calendarId).toBe(used)
    expect((await provider.updateEvent(given, 'e', {})).calendarId).toBe(used)
    expect((await provider.listEvents(given)).items[0]!.calendarId).toBe(used)
    await provider.deleteEvent(given, 'e')
    await provider.getCalendar!(given)
    expect(send).toHaveBeenCalledTimes(6)
    for (const [url] of send.mock.calls) {
      expect(new URL(url).pathname.split('/')[4]).toBe(encodeURIComponent(used))
    }
  })
})

it.each([[[]], [['']]])('looks up the configured calendar if %j is given', async (given) => {
  const provider = await google({ calendarId: 'team@example.com' })
  const [found] = await provider.findAvailability!(given, new Date(), new Date())
  expect(found).toMatchObject({ calendarId: 'team@example.com', busy: [{}] })
  expect(JSON.parse(send.mock.lastCall![1]!.body as string).items).toEqual([
    { id: 'team@example.com' },
  ])
})

describe('a conference of a Google Calendar event', () => {
  const now = new Date()
  const event = { summary: 's', start: now, end: now }

  it('is a Google Meet', async () => {
    const provider = await google({})
    const conferenceData = { type: 'hangoutsMeet' } as const
    await provider.createEvent('', { ...event, conferenceData })
    await provider.updateEvent('', 'e', { conferenceData })
    expect(send).toHaveBeenCalledTimes(2)
    for (const [url, init] of send.mock.calls) {
      expect(new URL(url).searchParams.get('conferenceDataVersion')).toBe('1')
      expect(JSON.parse(init!.body as string).conferenceData.createRequest).toEqual({
        requestId: expect.any(String),
        conferenceSolutionKey: { type: 'hangoutsMeet' },
      })
    }
  })

  it.each(['zoom', 'teams'] as const)('is refused for %s', async (type) => {
    const provider = await google({})
    const conferenceData = { type }
    const message = `Google Calendar cannot create a "${type}" conference`
    await expect(provider.createEvent('', { ...event, conferenceData })).rejects.toThrow(message)
    await expect(provider.updateEvent('', 'e', { conferenceData })).rejects.toThrow(message)
    expect(send).not.toHaveBeenCalled()
  })
})
