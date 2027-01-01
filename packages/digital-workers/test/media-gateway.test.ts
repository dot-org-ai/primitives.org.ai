import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { image } from '../src/image.js'
import { video } from '../src/video.js'

const SOURCE = 'https://source.test/image.png'
const DATA_URL = 'data:image/png;base64,AAAA'
const VARIABLES = ['AI_GATEWAY_URL', 'IMAGE_GATEWAY_URL', 'VIDEO_GATEWAY_URL', 'VIDEO_WORKER_URL']

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation(async () =>
    Response.json({ url: 'https://result.test/1', data: [{ url: 'https://result.test/1' }] })
  )
  vi.stubGlobal('fetch', fetchMock)
  for (const name of VARIABLES) vi.stubEnv(name, '')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const requestedUrl = () => fetchMock.mock.calls.at(-1)?.[0]

describe('image gateway', () => {
  const calls = {
    generate: (gatewayUrl?: string) => image('A tree', gatewayUrl ? { gatewayUrl } : {}),
    variations: (gatewayUrl?: string) => image.variations(SOURCE, gatewayUrl ? { gatewayUrl } : {}),
    edit: (gatewayUrl?: string) =>
      image.edit(SOURCE, { prompt: 'Add snow', ...(gatewayUrl && { gatewayUrl }) }),
    upscale: (gatewayUrl?: string) => image.upscale(SOURCE, gatewayUrl ? { gatewayUrl } : {}),
  }

  it.each(Object.entries(calls))(
    '%s rejects before any request when nothing is configured',
    async (_name, call) => {
      await expect(call()).rejects.toThrow(/No image gateway URL configured.*IMAGE_GATEWAY_URL/)
      expect(fetchMock).not.toHaveBeenCalled()
    }
  )

  it.each([
    ['generate', '/openai/images/generations'],
    ['variations', '/openai/images/variations'],
    ['edit', '/openai/images/edits'],
    ['upscale', '/upscale'],
  ] as const)('%s uses the option', async (name, path) => {
    await calls[name]('https://option.test/')
    expect(requestedUrl()).toBe(`https://option.test${path}`)
  })

  it('prefers the option, then AI_GATEWAY_URL, then IMAGE_GATEWAY_URL', async () => {
    vi.stubEnv('IMAGE_GATEWAY_URL', 'https://image.test')
    await image.variations(DATA_URL)
    expect(requestedUrl()).toBe('https://image.test/openai/images/variations')
    vi.stubEnv('AI_GATEWAY_URL', 'https://ai.test')
    await image.variations(DATA_URL)
    expect(requestedUrl()).toBe('https://ai.test/openai/images/variations')
    await image.variations(DATA_URL, { gatewayUrl: 'https://option.test' })
    expect(requestedUrl()).toBe('https://option.test/openai/images/variations')
  })
})

describe('video gateway', () => {
  const calls = {
    generate: (options = {}) => video('A river', options),
    fromImage: (options = {}) => video.fromImage(SOURCE, 'Pan left', options),
    extend: (options = {}) => video.extend('https://source.test/1.mp4', 4, options),
    edit: (options = {}) => video.edit('https://source.test/1.mp4', 'Add rain', options),
  }

  it.each(Object.entries(calls))(
    '%s returns a failed result without any request when nothing is configured',
    async (_name, call) => {
      const result = await call()
      expect(result.status).toBe('failed')
      expect(result.error).toMatch(/No video gateway URL configured.*VIDEO_GATEWAY_URL/)
      expect(fetchMock).not.toHaveBeenCalled()
    }
  )

  it.each(Object.entries(calls))('%s uses the option', async (_name, call) => {
    await call({ gatewayUrl: 'https://option.test/' })
    expect(requestedUrl()).toBe('https://option.test/runway/gen3')
  })

  it('prefers the option, then VIDEO_WORKER_URL, then VIDEO_GATEWAY_URL', async () => {
    vi.stubEnv('VIDEO_GATEWAY_URL', 'https://video.test')
    await video('A river', { model: 'custom' })
    expect(requestedUrl()).toBe('https://video.test/custom')
    vi.stubEnv('VIDEO_WORKER_URL', 'https://worker.test/generate')
    await video('A river')
    expect(requestedUrl()).toBe('https://worker.test/generate')
    await video('A river', { gatewayUrl: 'https://option.test' })
    expect(requestedUrl()).toBe('https://option.test/runway/gen3')
  })

  it('does not send video requests to AI_GATEWAY_URL', async () => {
    vi.stubEnv('AI_GATEWAY_URL', 'https://ai.test')
    expect((await video('A river')).status).toBe('failed')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
