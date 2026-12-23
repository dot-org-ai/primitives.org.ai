/**
 * Google Meet Video Conferencing Provider
 *
 * Concrete implementation of VideoConferencingProvider using Google Calendar API v3
 * to create and manage Google Meet video conferences.
 *
 * @packageDocumentation
 */

import type {
  VideoConferencingProvider,
  ProviderConfig,
  ProviderHealth,
  ProviderInfo,
  CreateMeetingOptions,
  MeetingData,
  MeetingListOptions,
  PaginatedResult,
} from '../types.js'
import { defineProvider, withDefaults } from '../registry.js'
import { refuseOptions } from '../refuse-options.js'
import { ifFound, NotFoundError, orNull } from '../not-found.js'
import { readJson } from '../read-json.js'

const CALENDAR_API_URL = 'https://www.googleapis.com/calendar/v3'

/**
 * Google Meet provider info
 */
export const googleMeetInfo: ProviderInfo = {
  id: 'meeting.google-meet',
  name: 'Google Meet',
  description: 'Google Meet video conferencing via Google Calendar API',
  category: 'video-conferencing',
  website: 'https://meet.google.com',
  docsUrl: 'https://developers.google.com/calendar/api',
  requiredConfig: ['accessToken'],
  optionalConfig: ['clientId', 'clientSecret', 'refreshToken'],
}

/**
 * Google Calendar API response types
 */
interface GoogleCalendarEvent {
  id: string
  summary: string
  description?: string
  location?: string
  start: {
    dateTime: string
    timeZone?: string
  }
  end: {
    dateTime: string
    timeZone?: string
  }
  hangoutLink?: string
  conferenceData?: {
    conferenceId: string
    conferenceSolution: {
      name: string
      iconUri?: string
    }
    entryPoints: Array<{
      entryPointType: string
      uri: string
      label?: string
    }>
  }
  status: string
  created: string
  creator?: {
    id?: string
    email?: string
  }
}

interface GoogleCalendarEventList {
  items: GoogleCalendarEvent[]
  nextPageToken?: string
  nextSyncToken?: string
}

interface GoogleTokenResponse {
  access_token: string
  expires_in: number
  token_type: string
  refresh_token?: string
}

/**
 * Create Google Meet provider
 */
export function createGoogleMeetProvider(config: ProviderConfig): VideoConferencingProvider {
  let accessToken: string
  let clientId: string | undefined
  let clientSecret: string | undefined
  let refreshToken: string | undefined
  let tokenExpiresAt: number = 0
  let calendarId = 'primary'

  /**
   * Refresh OAuth access token
   */
  async function refreshAccessToken(): Promise<string> {
    if (!clientId || !clientSecret || !refreshToken) {
      throw new Error('clientId, clientSecret, and refreshToken required for token refresh')
    }

    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    })

    if (!response.ok) {
      throw new Error(`Failed to refresh access token: HTTP ${response.status}`)
    }

    const data = (await response.json()) as GoogleTokenResponse
    accessToken = data.access_token
    tokenExpiresAt = Date.now() + data.expires_in * 1000

    return accessToken
  }

  /**
   * Get valid access token
   */
  async function getAccessToken(): Promise<string> {
    // Return cached token if still valid (with 5-minute buffer)
    if (accessToken && Date.now() < tokenExpiresAt - 300000) {
      return accessToken
    }

    // Try to refresh if we have refresh token
    if (refreshToken) {
      return refreshAccessToken()
    }

    // Otherwise use the provided token
    return accessToken
  }

  /**
   * Make authenticated API request
   */
  async function apiRequest<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const token = await getAccessToken()
    const url = `${CALENDAR_API_URL}${endpoint}`

    const response = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    })

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}))
      const message = `Google Calendar API error: ${response.status} - ${
        (errorData as any)?.error?.message || response.statusText
      }`
      // Google answers with 410 for an event that is deleted
      throw response.status === 404 || response.status === 410
        ? new NotFoundError(message)
        : new Error(message)
    }

    return readJson<T>(response)
  }

  /**
   * Convert Google Calendar event to MeetingData
   */
  function convertEvent(event: GoogleCalendarEvent): MeetingData {
    const startTime = new Date(event.start.dateTime)
    const endTime = new Date(event.end.dateTime)
    const duration = Math.round((endTime.getTime() - startTime.getTime()) / 60000) // minutes
    const joinUrl = event.hangoutLink || event.conferenceData?.entryPoints?.[0]?.uri
    const hostId = event.creator?.id || event.creator?.email

    return {
      id: event.id,
      topic: event.summary,
      startTime,
      duration,
      ...(event.start.timeZone != null && { timezone: event.start.timeZone }),
      ...(event.description != null && { agenda: event.description }),
      ...(joinUrl && { joinUrl }),
      ...(hostId && { hostId }),
      status: event.status === 'confirmed' ? 'waiting' : 'finished',
      createdAt: new Date(event.created),
    }
  }

  // The Calendar API cannot end a live meeting or read participants and recordings,
  // so those optional operations are absent. Use deleteMeeting to cancel an event.
  return {
    info: googleMeetInfo,

    async initialize(cfg: ProviderConfig): Promise<void> {
      cfg = withDefaults(cfg, config)
      accessToken = cfg.accessToken as string
      clientId = cfg['clientId'] as string | undefined
      clientSecret = cfg['clientSecret'] as string | undefined
      refreshToken = cfg.refreshToken as string | undefined

      if (!accessToken) {
        throw new Error('Google Meet requires accessToken')
      }

      // Override calendar ID if provided
      if (cfg['calendarId']) {
        calendarId = cfg['calendarId'] as string
      }
    },

    async healthCheck(): Promise<ProviderHealth> {
      const start = Date.now()
      try {
        // Get calendar to verify API access
        await apiRequest(`/calendars/${calendarId}`)

        return {
          healthy: true,
          latencyMs: Date.now() - start,
          message: 'Connected',
          checkedAt: new Date(),
        }
      } catch (error) {
        return {
          healthy: false,
          latencyMs: Date.now() - start,
          message: error instanceof Error ? error.message : 'Unknown error',
          checkedAt: new Date(),
        }
      }
    },

    async dispose(): Promise<void> {
      // Clear cached token
      accessToken = ''
      tokenExpiresAt = 0
    },

    async createMeeting(meeting: CreateMeetingOptions): Promise<MeetingData> {
      refuseOptions('google-meet.createMeeting', meeting, ['password', 'settings'])
      const endTime = meeting.startTime
        ? new Date(meeting.startTime.getTime() + (meeting.duration || 60) * 60000)
        : new Date(Date.now() + (meeting.duration || 60) * 60000)

      // Without one, the times still say their offset, and the calendar has a zone of its own
      const zone = meeting.timezone ? { timeZone: meeting.timezone } : {}

      const body = {
        summary: meeting.topic,
        description: meeting.agenda,
        start: {
          dateTime: (meeting.startTime || new Date()).toISOString(),
          ...zone,
        },
        end: {
          dateTime: endTime.toISOString(),
          ...zone,
        },
        conferenceData: {
          createRequest: {
            requestId: `meet-${Date.now()}`,
            conferenceSolutionKey: {
              type: 'hangoutsMeet',
            },
          },
        },
      }

      const response = await apiRequest<GoogleCalendarEvent>(
        `/calendars/${calendarId}/events?conferenceDataVersion=1`,
        {
          method: 'POST',
          body: JSON.stringify(body),
        }
      )

      return convertEvent(response)
    },

    async getMeeting(meetingId: string): Promise<MeetingData | null> {
      return orNull(async () => {
        const response = await apiRequest<GoogleCalendarEvent>(
          `/calendars/${calendarId}/events/${meetingId}`
        )
        return convertEvent(response)
      })
    },

    async updateMeeting(
      meetingId: string,
      updates: Partial<CreateMeetingOptions>
    ): Promise<MeetingData> {
      refuseOptions('google-meet.updateMeeting', updates, ['password', 'settings'])
      // First get the current event
      const current = await this.getMeeting(meetingId)
      if (!current) {
        throw new Error(`Meeting ${meetingId} not found`)
      }

      const body: Record<string, unknown> = {}

      if (updates.topic) body['summary'] = updates.topic
      if (updates.agenda !== undefined) body['description'] = updates.agenda

      // The end and the time zone are stored with the start
      const startTime =
        updates.startTime ?? (updates.duration || updates.timezone ? current.startTime : undefined)
      if (startTime) {
        const endTime = new Date(
          startTime.getTime() + (updates.duration || current.duration || 60) * 60000
        )
        const timeZone = updates.timezone || current.timezone
        const zone = timeZone ? { timeZone } : {}
        body['start'] = {
          dateTime: startTime.toISOString(),
          ...zone,
        }
        body['end'] = {
          dateTime: endTime.toISOString(),
          ...zone,
        }
      }

      const response = await apiRequest<GoogleCalendarEvent>(
        `/calendars/${calendarId}/events/${meetingId}`,
        {
          method: 'PATCH',
          body: JSON.stringify(body),
        }
      )

      return convertEvent(response)
    },

    async deleteMeeting(meetingId: string): Promise<boolean> {
      return ifFound(async () => {
        await apiRequest(`/calendars/${calendarId}/events/${meetingId}`, {
          method: 'DELETE',
        })
      })
    },

    async listMeetings(options: MeetingListOptions = {}): Promise<PaginatedResult<MeetingData>> {
      refuseOptions('google-meet.listMeetings', options, ['offset'])
      const params = new URLSearchParams()

      // Set time range based on type
      const now = new Date()
      if (options.type === 'upcoming' || options.type === 'scheduled') {
        params.append('timeMin', now.toISOString())
      } else if (options.type === 'previous') {
        params.append('timeMax', now.toISOString())
      }

      params.append('singleEvents', 'true')
      params.append('orderBy', 'startTime')

      if (options.limit) params.append('maxResults', options.limit.toString())
      if (options.cursor) params.append('pageToken', options.cursor)

      const response = await apiRequest<GoogleCalendarEventList>(
        `/calendars/${calendarId}/events?${params.toString()}`
      )

      // Filter to only events with Meet links
      const meetEvents = response.items.filter((event) => event.hangoutLink || event.conferenceData)

      return {
        items: meetEvents.map(convertEvent),
        hasMore: !!response.nextPageToken,
        ...(response.nextPageToken != null && { nextCursor: response.nextPageToken }),
      }
    },
  }
}

/**
 * Google Meet provider definition
 */
export const googleMeetProvider = defineProvider(googleMeetInfo, async (config) =>
  createGoogleMeetProvider(config)
)
