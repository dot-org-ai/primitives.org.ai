/**
 * Anything an adapter presents as signed must carry a signature that verifies.
 */

import { createHash, createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCloudinaryProvider, signDeliveryPath } from '../src/providers/media/cloudinary.js'
import { createJitsiProvider } from '../src/providers/video-conferencing/jitsi.js'

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Cloudinary signed delivery URLs', () => {
  const config = { cloudName: 'demo', apiKey: 'key', apiSecret: 'top-secret' }

  async function cloudinary(publicId: string) {
    fetchMock.mockImplementation(async () =>
      Response.json({
        public_id: publicId,
        resource_type: 'image',
        created_at: '2026-01-01T00:00:00Z',
      })
    )
    const provider = createCloudinaryProvider(config)
    await provider.initialize(config)
    return provider
  }

  const expected = (path: string) =>
    createHash('sha1')
      .update(path + config.apiSecret)
      .digest('base64url')
      .slice(0, 8)

  // https://cloudinary.com/documentation/delivery_url_signatures
  it('matches the documented example', async () => {
    expect(
      await signDeliveryPath('c_fill,w_300,h_250/e_grayscale/sample-authenticated.png', 'abcd')
    ).toBe('s--iDy_JeBq--')
  })

  it('signs the transformation and public ID', async () => {
    const provider = await cloudinary('sample')
    const path = 'w_300,c_fill/sample'
    expect(
      await provider.getUrl('sample', {
        signed: true,
        transformation: { width: 300, crop: 'fill' },
      })
    ).toBe(`https://res.cloudinary.com/demo/image/upload/s--${expected(path)}--/${path}`)
  })

  it('signs the public ID as it is encoded in the URL', async () => {
    const provider = await cloudinary('folder/a b?')
    const path = 'folder/a%20b%3F'
    expect(await provider.getUrl('folder/a b?', { signed: true })).toBe(
      `https://res.cloudinary.com/demo/image/upload/s--${expected(path)}--/${path}`
    )
  })

  it('leaves an unsigned URL unsigned', async () => {
    const provider = await cloudinary('sample')
    expect(await provider.getUrl('sample')).toBe(
      'https://res.cloudinary.com/demo/image/upload/sample'
    )
  })

  it.each([{ signed: true }, {}])('rejects an expiration with %j before any request', async (o) => {
    const provider = await cloudinary('sample')
    await expect(provider.getUrl('sample', { ...o, expiration: new Date() })).rejects.toThrow(
      'Cloudinary delivery URLs cannot expire'
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('Jitsi tokens', () => {
  const jwtSecret = 'top-secret'
  const config = { serverUrl: 'https://Meet.example.com/', jwtSecret, jwtAppId: 'my-app' }

  async function jitsi(cfg: Record<string, unknown>) {
    const provider = createJitsiProvider(cfg)
    await provider.initialize(cfg)
    return provider
  }

  /** Checks the signature independently and returns the claims. */
  function verify(joinUrl: string) {
    const token = new URL(joinUrl).searchParams.get('jwt')!
    expect(token).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/)
    const [header, payload, signature] = token.split('.') as [string, string, string]
    expect(signature).toBe(
      createHmac('sha256', jwtSecret).update(`${header}.${payload}`).digest('base64url')
    )
    const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
    expect(decode(header)).toEqual({ alg: 'HS256', typ: 'JWT' })
    return decode(payload)
  }

  it('issues an HS256 token for the room', async () => {
    vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') })
    const provider = await jitsi({ ...config, hostId: 'the-host' })
    const { joinUrl } = await provider.createMeeting({ topic: 'Weekly sync', duration: 30 })
    expect(verify(joinUrl)).toEqual({
      iss: 'my-app',
      aud: 'my-app',
      sub: 'meet.example.com',
      room: new URL(joinUrl).pathname.slice(1),
      exp: Date.parse('2026-01-01T01:30:00Z') / 1000,
      context: { user: { moderator: false } },
    })
  })

  it.each([{ topic: 'After' }, { startTime: new Date('2090-01-01T10:00:00Z') }])(
    'gives participants no host identity or moderator rights after updating %j',
    async (updates) => {
      const provider = await jitsi({ ...config, hostId: 'the-host' })
      const created = await provider.createMeeting({ topic: 'Before' })
      const updated = await provider.updateMeeting!(created.id, updates)
      const fetched = await provider.getMeeting(created.id)
      const { items } = await provider.listMeetings()

      for (const { joinUrl } of [created, updated, fetched!, ...items]) {
        const claims = verify(joinUrl)
        expect(claims.context).toEqual({ user: { moderator: false } })
        expect(JSON.stringify(claims)).not.toContain('the-host')
        expect(claims.room).toBe(new URL(joinUrl).pathname.slice(1))
      }
    }
  )

  it('limits each token to its own room, even for a wildcard topic', async () => {
    const provider = await jitsi(config)
    const rooms = []
    for (const topic of ['*', '*']) {
      const { joinUrl } = await provider.createMeeting({ topic })
      expect(verify(joinUrl).room).toBe(new URL(joinUrl).pathname.slice(1))
      expect(verify(joinUrl).room).toMatch(/^-[a-z0-9]+$/)
      rooms.push(verify(joinUrl).room)
    }
    expect(new Set(rooms).size).toBe(2)
  })

  it('uses the configured audience and subject', async () => {
    const provider = await jitsi({ ...config, jwtAudience: 'jitsi', jwtSubject: 'meet.jitsi' })
    const { joinUrl } = await provider.createMeeting({ topic: 'Sync' })
    expect(verify(joinUrl)).toMatchObject({ aud: 'jitsi', sub: 'meet.jitsi' })
  })

  it('keeps the token valid until a scheduled meeting is over', async () => {
    const provider = await jitsi(config)
    const meeting = await provider.createMeeting({
      topic: 'Later',
      startTime: new Date('2090-01-01T10:00:00Z'),
      duration: 60,
    })
    expect(verify(meeting.joinUrl).exp).toBe(Date.parse('2090-01-01T12:00:00Z') / 1000)

    const moved = await provider.updateMeeting!(meeting.id, {
      startTime: new Date('2090-01-02T10:00:00Z'),
    })
    expect(verify(moved.joinUrl).exp).toBe(Date.parse('2090-01-02T12:00:00Z') / 1000)
    expect(new URL(moved.joinUrl).pathname).toBe(new URL(meeting.joinUrl).pathname)
  })

  it('signs a new token when the topic changes the room', async () => {
    const provider = await jitsi(config)
    const { id } = await provider.createMeeting({ topic: 'Before' })
    const { joinUrl } = await provider.updateMeeting!(id, { topic: 'After' })
    expect(verify(joinUrl).room).toBe(new URL(joinUrl).pathname.slice(1))
    expect(verify(joinUrl).room).toMatch(/^after-/)
  })

  it('adds no token when no secret is configured', async () => {
    const provider = await jitsi({})
    const { joinUrl } = await provider.createMeeting({ topic: 'Open' })
    expect(new URL(joinUrl).search).toBe('')
  })

  it.each([
    ['an empty secret', { ...config, jwtSecret: '' }, 'jwtSecret must not be empty'],
    ['no app ID', { jwtSecret }, 'jwtAppId is required'],
  ])('rejects %s without revealing the secret', async (_, cfg, message) => {
    const error = await jitsi(cfg).catch((e: Error) => e)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain(message)
    expect((error as Error).message).not.toContain(jwtSecret)
  })
})
