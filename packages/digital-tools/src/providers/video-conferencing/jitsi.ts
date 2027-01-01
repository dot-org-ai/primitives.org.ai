/**
 * Jitsi Meet Video Conferencing Provider
 *
 * Concrete implementation of VideoConferencingProvider using Jitsi Meet.
 * Self-hostable open source video conferencing solution.
 *
 * @packageDocumentation
 */

import { refuseOptions } from '../refuse-options.js'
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
import { signJwt } from '../signing.js'

const DEFAULT_JITSI_SERVER = 'https://meet.jit.si'

/**
 * Jitsi Meet provider info
 */
export const jitsiInfo: ProviderInfo = {
  id: 'meeting.jitsi',
  name: 'Jitsi Meet',
  description: 'Open source self-hostable video conferencing solution',
  category: 'video-conferencing',
  website: 'https://jitsi.org',
  docsUrl: 'https://jitsi.github.io/handbook/docs/devops-guide/devops-guide-docker',
  requiredConfig: [],
  optionalConfig: ['serverUrl', 'hostId', 'jwtSecret', 'jwtAppId', 'jwtAudience', 'jwtSubject'],
}

/**
 * In-memory meeting storage (since Jitsi is stateless by default)
 */
interface StoredMeeting {
  id: string
  topic: string
  startTime?: Date
  duration?: number
  timezone?: string
  agenda?: string
  joinUrl: string
  hostId?: string
  status: 'waiting' | 'started' | 'finished'
  password?: string
  createdAt: Date
  roomName: string
}

/**
 * Create Jitsi Meet provider
 */
export function createJitsiProvider(config: ProviderConfig): VideoConferencingProvider {
  let serverUrl: string
  let jwtSecret: string | undefined
  let jwtAppId: string | undefined
  let jwtAudience: string | undefined
  let jwtSubject: string
  let hostId: string | undefined

  // In-memory storage for meetings
  const meetings = new Map<string, StoredMeeting>()

  /**
   * Generate a unique room name
   */
  function generateRoomName(topic: string): string {
    // Create URL-safe room name from topic
    const safeTopic = topic
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .substring(0, 50)

    // Add random suffix to ensure uniqueness
    const randomSuffix = Math.random().toString(36).substring(2, 8)
    return `${safeTopic}-${randomSuffix}`
  }

  /**
   * Build the join URL for a room, with a signed token if a secret is configured
   *
   * This URL is shared with every participant, so its token admits the holder to this
   * room only, without a host identity or moderator rights. It stays valid for an hour
   * after the planned end of the meeting.
   *
   * @see https://github.com/jitsi/lib-jitsi-meet/blob/master/doc/tokens.md
   */
  async function buildJoinUrl(
    roomName: string,
    { startTime, duration = 60 }: Pick<CreateMeetingOptions, 'startTime' | 'duration'>
  ): Promise<string> {
    const url = `${serverUrl}/${roomName}`
    if (!jwtSecret) return url

    const start = Math.max(Date.now(), startTime?.getTime() ?? 0)
    const token = await signJwt(
      {
        iss: jwtAppId,
        aud: jwtAudience,
        sub: jwtSubject,
        room: roomName,
        exp: Math.floor(start / 1000) + duration * 60 + 3600,
        context: { user: { moderator: false } },
      },
      jwtSecret
    )
    return `${url}?jwt=${token}`
  }

  /**
   * Convert stored meeting to MeetingData
   */
  function convertMeeting(meeting: StoredMeeting): MeetingData {
    return {
      id: meeting.id,
      topic: meeting.topic,
      ...(meeting.startTime !== undefined && { startTime: meeting.startTime }),
      ...(meeting.duration !== undefined && { duration: meeting.duration }),
      ...(meeting.timezone !== undefined && { timezone: meeting.timezone }),
      ...(meeting.agenda !== undefined && { agenda: meeting.agenda }),
      joinUrl: meeting.joinUrl,
      ...(meeting.hostId !== undefined && { hostId: meeting.hostId }),
      status: meeting.status,
      ...(meeting.password !== undefined && { password: meeting.password }),
      createdAt: meeting.createdAt,
    }
  }

  // Meetings are local records of the rooms this adapter named. Jitsi has no built-in
  // API to end a room or read its participants, and recordings need a separate Jibri
  // setup, so those optional operations are absent.
  return {
    info: jitsiInfo,

    async initialize(cfg: ProviderConfig): Promise<void> {
      cfg = withDefaults(cfg, config)
      serverUrl = (cfg['serverUrl'] as string) || DEFAULT_JITSI_SERVER
      jwtSecret = cfg['jwtSecret'] as string | undefined
      hostId = (cfg['hostId'] as string) || undefined

      // Remove trailing slash from server URL
      serverUrl = serverUrl.replace(/\/$/, '')

      if (jwtSecret === undefined) return
      if (!jwtSecret) throw new Error('Jitsi jwtSecret must not be empty')

      // The server rejects a token unless its issuer is the configured app ID
      jwtAppId = cfg['jwtAppId'] as string | undefined
      if (!jwtAppId) throw new Error('Jitsi jwtAppId is required when jwtSecret is set')
      jwtAudience = (cfg['jwtAudience'] as string) || jwtAppId
      jwtSubject = (cfg['jwtSubject'] as string) || new URL(serverUrl).hostname
    },

    async healthCheck(): Promise<ProviderHealth> {
      const start = Date.now()
      try {
        // Check if Jitsi server is accessible
        const response = await fetch(serverUrl, {
          method: 'HEAD',
        })

        if (!response.ok && response.status !== 404) {
          throw new Error(`Server returned status ${response.status}`)
        }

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
      // Clear all stored meetings
      meetings.clear()
    },

    async createMeeting(meeting: CreateMeetingOptions): Promise<MeetingData> {
      refuseOptions('jitsi.createMeeting', meeting, ['settings'])
      const id = `jitsi-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
      const roomName = generateRoomName(meeting.topic)
      const joinUrl = await buildJoinUrl(roomName, meeting)

      const storedMeeting: StoredMeeting = {
        id,
        topic: meeting.topic,
        ...(meeting.startTime !== undefined && { startTime: meeting.startTime }),
        ...(meeting.duration !== undefined && { duration: meeting.duration }),
        ...(meeting.timezone !== undefined && { timezone: meeting.timezone }),
        ...(meeting.agenda !== undefined && { agenda: meeting.agenda }),
        joinUrl,
        ...(hostId !== undefined && { hostId }),
        status: 'waiting',
        ...(meeting.password !== undefined && { password: meeting.password }),
        createdAt: new Date(),
        roomName,
      }

      meetings.set(id, storedMeeting)

      return convertMeeting(storedMeeting)
    },

    async getMeeting(meetingId: string): Promise<MeetingData | null> {
      const meeting = meetings.get(meetingId)
      return meeting ? convertMeeting(meeting) : null
    },

    async updateMeeting(
      meetingId: string,
      updates: Partial<CreateMeetingOptions>
    ): Promise<MeetingData> {
      refuseOptions('jitsi.updateMeeting', updates, ['settings'])
      const meeting = meetings.get(meetingId)
      if (!meeting) {
        throw new Error(`Meeting ${meetingId} not found`)
      }

      // Update meeting properties
      if (updates.topic) meeting.topic = updates.topic
      if (updates.startTime !== undefined) meeting.startTime = updates.startTime
      if (updates.duration !== undefined) meeting.duration = updates.duration
      if (updates.timezone !== undefined) meeting.timezone = updates.timezone
      if (updates.agenda !== undefined) meeting.agenda = updates.agenda
      if (updates.password !== undefined) meeting.password = updates.password

      // A new topic changes the room, and a new time changes the token expiry
      if (updates.topic) meeting.roomName = generateRoomName(updates.topic)
      meeting.joinUrl = await buildJoinUrl(meeting.roomName, meeting)

      meetings.set(meetingId, meeting)

      return convertMeeting(meeting)
    },

    async deleteMeeting(meetingId: string): Promise<boolean> {
      return meetings.delete(meetingId)
    },

    async listMeetings(options: MeetingListOptions = {}): Promise<PaginatedResult<MeetingData>> {
      let items = Array.from(meetings.values())

      // Filter by type
      const now = new Date()
      if (options.type === 'upcoming' || options.type === 'scheduled') {
        items = items.filter((m) => m.startTime && m.startTime > now)
      } else if (options.type === 'previous') {
        items = items.filter((m) => m.startTime && m.startTime < now)
      } else if (options.type === 'live') {
        items = items.filter((m) => m.status === 'started')
      }

      // Sort by start time
      items.sort((a, b) => {
        const aTime = a.startTime?.getTime() || 0
        const bTime = b.startTime?.getTime() || 0
        return aTime - bTime
      })

      // Apply pagination
      const offset = options.offset || parseInt(options.cursor || '0', 10)
      const limit = options.limit || 50
      const paginatedItems = items.slice(offset, offset + limit)

      return {
        items: paginatedItems.map(convertMeeting),
        hasMore: offset + limit < items.length,
        ...(offset + limit < items.length && { nextCursor: (offset + limit).toString() }),
      }
    },
  }
}

/**
 * Jitsi Meet provider definition
 */
export const jitsiProvider = defineProvider(jitsiInfo, async (config) =>
  createJitsiProvider(config)
)
