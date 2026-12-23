/**
 * Cal.com Provider
 *
 * Concrete implementation of CalendarProvider using Cal.com API v2. Version 1 was shut down on April 8, 2026.
 * Cal.com is an open-source Calendly alternative for scheduling.
 *
 * @packageDocumentation
 */

import type {
  CalendarProvider,
  ProviderConfig,
  ProviderHealth,
  ProviderInfo,
  CalendarData,
  CreateEventOptions,
  EventData,
  EventListOptions,
  PaginatedResult,
  AvailabilityData,
  PaginationOptions,
} from '../types.js'
import { defineProvider, withDefaults } from '../registry.js'
import { refuseOptions } from '../refuse-options.js'
import { withoutKey } from '../key-hosts.js'

const DEFAULT_BASE_URL = 'https://api.cal.com/v2'

/** Each group of endpoints has its own version. Without the header, Cal.com takes an older one. */
const EVENT_TYPES = '2026-06-12'
const BOOKINGS = '2026-02-25'
const BOOKING_LIST = '2026-05-01'

/**
 * Cal.com provider info
 */
export const calComInfo: ProviderInfo = {
  id: 'calendar.cal-com',
  name: 'Cal.com',
  description:
    'Cal.com API for scheduling and calendar management (open-source Calendly alternative)',
  category: 'calendar',
  website: 'https://cal.com',
  docsUrl: 'https://cal.com/docs/api-reference/v2',
  requiredConfig: ['apiKey'],
  optionalConfig: ['baseUrl'],
}

/**
 * Cal.com API Response Types
 */
interface CalComEventType {
  id: number
  title: string
  description?: string | null
  hidden?: boolean
  lengthInMinutes: number
  /** Only if the attendee can choose the length */
  lengthInMinutesOptions?: number[]
}

interface CalComBooking {
  uid: string
  title: string
  description?: string | null
  start: string
  end: string
  status: 'accepted' | 'pending' | 'awaiting_host' | 'cancelled' | 'rejected'
  attendees?: Array<{ email: string }>
  location?: string | null
  eventTypeId: number
}

interface CalComResponse<T> {
  data: T
  pagination?: { nextCursor?: string | null; hasMore?: boolean }
}

function mapEventType(type: CalComEventType): CalendarData {
  return {
    id: String(type.id),
    name: type.title,
    ...(type.description && { description: type.description }),
    // Cal.com has no primary event type
    primary: false,
    accessRole: 'owner',
  }
}

const EVENT_STATUS = {
  accepted: 'confirmed',
  pending: 'tentative',
  awaiting_host: 'tentative',
  cancelled: 'cancelled',
  rejected: 'cancelled',
} as const

/**
 * Create Cal.com provider
 */
export function createCalComProvider(config: ProviderConfig): CalendarProvider {
  let apiKey: string
  let baseUrl: string

  /** Give the answer, or throw with the message of Cal.com. A 404 gives null. */
  async function request<T>(
    endpoint: string,
    version?: string,
    body?: object
  ): Promise<CalComResponse<T> | null> {
    const response = await fetch(`${baseUrl}${endpoint}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(version && { 'cal-api-version': version }),
        ...(body && { 'Content-Type': 'application/json' }),
      },
      ...(body && { body: JSON.stringify(body) }),
    }).catch((error: unknown) => {
      // It can quote the header, which has the key
      throw new Error(withoutKey(error instanceof Error ? error.message : String(error), apiKey))
    })
    if (response.ok) return (await response.json()) as CalComResponse<T>
    if (response.status === 404) return null
    const answer = (await response.json().catch(() => ({}))) as {
      error?: { message?: string }
      message?: string
    }
    const message = answer.error?.message || answer.message || response.statusText
    throw new Error(`Cal.com: ${withoutKey(message, apiKey) || `HTTP ${response.status}`}`)
  }

  /** Gives a list. There is no record that could be missing, so a 404 is an error. */
  async function requestList<T>(endpoint: string, version: string): Promise<CalComResponse<T[]>> {
    const found = await request<T[]>(endpoint, version)
    if (!found) throw new Error(`Cal.com: HTTP 404 for ${endpoint.split('?')[0]}`)
    return found
  }

  function mapBooking(booking: CalComBooking): EventData {
    return {
      id: booking.uid,
      calendarId: String(booking.eventTypeId),
      summary: booking.title,
      ...(booking.description && { description: booking.description }),
      ...(booking.location && { location: booking.location }),
      start: new Date(booking.start),
      end: new Date(booking.end),
      attendees: (booking.attendees ?? []).map(({ email }) => ({
        email,
        responseStatus: booking.status === 'accepted' ? 'accepted' : 'needsAction',
      })),
      status: EVENT_STATUS[booking.status],
      // The address of the web app is only known for Cal.com itself
      ...(baseUrl === DEFAULT_BASE_URL && {
        htmlLink: `https://app.cal.com/booking/${booking.uid}`,
      }),
    }
  }

  /**
   * The start and the length of a booking. Cal.com takes no end, and takes a length only for an event
   * type with several, so another length is refused here before anything is booked.
   */
  async function timesOf(method: string, calendarId: string, start: Date, end: Date) {
    const found = await request<CalComEventType>(
      `/event-types/${encodeURIComponent(calendarId)}`,
      EVENT_TYPES
    )
    if (!found) throw new Error(`Cal.com has no event type ${calendarId}, so nothing was done.`)
    const { id, lengthInMinutes, lengthInMinutesOptions = [] } = found.data
    const minutes = (end.getTime() - start.getTime()) / 60_000
    const several = lengthInMinutesOptions.length > 0
    const possible = several ? lengthInMinutesOptions : [lengthInMinutes]
    if (!possible.includes(minutes)) {
      throw new Error(
        `${method}() cannot take ${minutes} minutes, because event type ${calendarId} takes ${possible.join(
          ', '
        )}. Nothing was done.`
      )
    }
    return {
      eventTypeId: id,
      times: { start: start.toISOString(), ...(several && { lengthInMinutes: minutes }) },
    }
  }

  /** A booking of a recurring event type comes as a list */
  const first = (data: CalComBooking | CalComBooking[]) => (Array.isArray(data) ? data[0]! : data)

  return {
    info: calComInfo,

    async initialize(cfg: ProviderConfig): Promise<void> {
      cfg = withDefaults(cfg, config)
      apiKey = cfg.apiKey as string
      baseUrl = (cfg.baseUrl as string) || DEFAULT_BASE_URL

      if (!apiKey) {
        throw new Error('Cal.com API key is required')
      }
    },

    async healthCheck(): Promise<ProviderHealth> {
      const start = Date.now()
      const error = await request('/me').then(
        (found) => (found ? undefined : 'HTTP 404'),
        (error: unknown) => (error instanceof Error ? error.message : 'Unknown error')
      )

      return {
        healthy: error === undefined,
        latencyMs: Date.now() - start,
        message: error ?? 'Connected',
        checkedAt: new Date(),
      }
    },

    async dispose(): Promise<void> {
      // No cleanup needed
    },

    /** The event types, except the hidden ones */
    async listCalendars(options?: PaginationOptions): Promise<PaginatedResult<CalendarData>> {
      // Cal.com gives all of them at once
      refuseOptions('cal-com.listCalendars', options, ['offset', 'cursor'])
      const found = await requestList<CalComEventType>('/event-types', EVENT_TYPES)
      const items = (found.data ?? []).filter(({ hidden }) => !hidden).map(mapEventType)
      const limit = options?.limit || items.length
      return { items: items.slice(0, limit), hasMore: items.length > limit }
    },

    async getCalendar(calendarId: string): Promise<CalendarData | null> {
      const found = await request<CalComEventType>(
        `/event-types/${encodeURIComponent(calendarId)}`,
        EVENT_TYPES
      )
      return found && mapEventType(found.data)
    },

    async createEvent(calendarId: string, event: CreateEventOptions): Promise<EventData> {
      refuseOptions('cal-com.createEvent', event, ['reminders', 'recurrence', 'conferenceData'])
      const [email, ...guests] = event.attendees ?? []
      if (!email) {
        throw new Error(
          'cal-com.createEvent() needs attendees, because a booking is for the first of them. Nothing was booked.'
        )
      }
      const { eventTypeId, times } = await timesOf(
        'cal-com.createEvent',
        calendarId,
        event.start,
        event.end
      )
      const booked = await request<CalComBooking | CalComBooking[]>('/bookings', BOOKINGS, {
        ...times,
        eventTypeId,
        // Cal.com requires a name, and only the address is known. The time zone is that of the start.
        attendee: { name: email, email, timeZone: 'UTC' },
        ...(guests.length > 0 && { guests }),
        ...(event.location && { location: { type: 'attendeeDefined', location: event.location } }),
        // The fields that each event type has for the title and the notes
        bookingFieldsResponses: {
          title: event.summary,
          ...(event.description && { notes: event.description }),
        },
      })
      if (!booked) throw new Error('Cal.com: HTTP 404')
      return mapBooking(first(booked.data))
    },

    async getEvent(calendarId: string, eventId: string): Promise<EventData | null> {
      const found = await request<CalComBooking | CalComBooking[]>(
        `/bookings/${encodeURIComponent(eventId)}`,
        BOOKINGS
      )
      return found && mapBooking(first(found.data))
    },

    /** Move a booking. Cal.com makes a new one for it, so the result has another id. */
    async updateEvent(
      calendarId: string,
      eventId: string,
      updates: Partial<CreateEventOptions>
    ): Promise<EventData> {
      refuseOptions('cal-com.updateEvent', updates, [
        'summary',
        'description',
        'location',
        'attendees',
        'reminders',
        'recurrence',
        'conferenceData',
      ])
      if (!updates.start || !updates.end) {
        throw new Error('cal-com.updateEvent() needs start and end together, so nothing was done.')
      }
      const { times } = await timesOf('cal-com.updateEvent', calendarId, updates.start, updates.end)
      const moved = await request<CalComBooking | CalComBooking[]>(
        `/bookings/${encodeURIComponent(eventId)}/reschedule`,
        BOOKINGS,
        times
      )
      if (!moved) throw new Error(`Cal.com has no booking ${eventId}`)
      return mapBooking(first(moved.data))
    },

    async deleteEvent(calendarId: string, eventId: string): Promise<boolean> {
      const path = `/bookings/${encodeURIComponent(eventId)}/cancel`
      return (await request(path, BOOKINGS, {})) !== null
    },

    async listEvents(
      calendarId: string,
      options?: EventListOptions
    ): Promise<PaginatedResult<EventData>> {
      refuseOptions('cal-com.listEvents', options, ['singleEvents', 'orderBy', 'offset'])
      const params = new URLSearchParams({ eventTypeId: calendarId })
      if (options?.limit) params.set('limit', String(options.limit))
      if (options?.cursor) params.set('cursor', options.cursor)
      if (options?.timeMin) params.set('afterStart', options.timeMin.toISOString())
      if (options?.timeMax) params.set('beforeEnd', options.timeMax.toISOString())

      const found = await requestList<CalComBooking>(`/bookings?${params}`, BOOKING_LIST)
      const nextCursor = found.pagination?.nextCursor
      return {
        items: (found.data ?? []).map(mapBooking),
        hasMore: found.pagination?.hasMore ?? false,
        ...(nextCursor && { nextCursor }),
      }
    },

    /** Cal.com gives the free times of an event type, and not the busy ones */
    async findAvailability(): Promise<AvailabilityData[]> {
      throw new Error(
        'cal-com.findAvailability() is not supported, because API v2 gives no busy times for an event type.'
      )
    },
  }
}

/**
 * Cal.com provider definition
 */
export const calComProvider = defineProvider(calComInfo, async (config) =>
  createCalComProvider(config)
)
