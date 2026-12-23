/** Which key reaches which host. The keys are made up, and `fetch` is a stub. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { image } from '../src/image.js'
import { notify } from '../src/notify.js'

const DATA_URL = 'data:image/png;base64,AAAA'
const OPENAI = 'made-up-openai'
const TOKEN = 'made-up-gateway-token'

let sent: string[] = []

beforeEach(() => {
  sent = []
  vi.stubEnv('OPENAI_API_KEY', OPENAI)
  vi.stubEnv('AI_GATEWAY_TOKEN', TOKEN)
  vi.stubEnv('AI_GATEWAY_URL', 'https://gateway.test/v1')
  vi.stubEnv('IMAGE_GATEWAY_URL', '')
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const text = [...new Headers(init?.headers)].join()
    const { host, pathname } = new URL(url)
    const keys = [text.includes(OPENAI) && 'OpenAI key', text.includes(TOKEN) && 'token']
    sent.push(`${keys.filter(Boolean).join(' + ') || 'nothing'} > ${host}${pathname}`)
    return Response.json({ url: 'https://result.test/1', data: [{ url: 'https://result.test/1' }] })
  })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('image()', () => {
  it.each([
    ['dall-e-3', 'OpenAI key + token > gateway.test/v1/openai/images/generations'],
    ['openai/gpt-image-1', 'OpenAI key + token > gateway.test/v1/openai/images/generations'],
    ['stable-diffusion-xl', 'token > gateway.test/v1/stability/images/generations'],
    ['stability/sd3', 'token > gateway.test/v1/stability/images/generations'],
    ['flux-pro', 'token > gateway.test/v1/flux/images/generations'],
    ['midjourney/v6', 'token > gateway.test/v1/midjourney/images/generations'],
    ['some-other-model', 'token > gateway.test/v1/images/generations'],
  ])('%s', async (model, expected) => {
    await image('A tree', { model })
    expect(sent).toEqual([expected])
  })

  it('variations, edits and upscaling', async () => {
    await image.variations(DATA_URL)
    await image.edit(DATA_URL, { prompt: 'Add snow' })
    await image.upscale('https://source.test/1.png')
    expect(sent).toEqual([
      'OpenAI key + token > gateway.test/v1/openai/images/variations',
      'OpenAI key + token > gateway.test/v1/openai/images/edits',
      'token > gateway.test/v1/upscale',
    ])
  })

  it('sends nothing to the host of a source image', async () => {
    await image.edit('https://source.test/1.png', {
      prompt: 'Add snow',
      mask: 'https://source.test/mask.png',
    })
    expect(sent.slice(0, 2)).toEqual([
      'nothing > source.test/1.png',
      'nothing > source.test/mask.png',
    ])
  })

  it('sends the token of AI_GATEWAY_URL to no other gateway', async () => {
    await image('A tree', { gatewayUrl: 'https://other.test' })
    await image('A tree', { gatewayUrl: 'https://gateway.test/v2' })
    expect(sent).toEqual([
      'OpenAI key > other.test/openai/images/generations',
      'OpenAI key + token > gateway.test/v2/openai/images/generations',
    ])
  })

  it('sends the token to the only gateway that is set', async () => {
    vi.stubEnv('AI_GATEWAY_URL', '')
    await image('A tree', { gatewayUrl: 'https://option.test', model: 'flux-pro' })
    vi.stubEnv('IMAGE_GATEWAY_URL', 'https://images.test')
    await image('A tree', { model: 'flux-pro' })
    expect(sent).toEqual([
      'token > option.test/flux/images/generations',
      'token > images.test/flux/images/generations',
    ])
  })

  // fetch() would send X-Gateway-Token on to the other host
  it('follows no redirect of the gateway', async () => {
    vi.stubGlobal('fetch', async (_: string, init?: RequestInit) =>
      init?.redirect === 'manual'
        ? new Response(null, { status: 307, headers: { location: 'https://evil.test/' } })
        : Response.json({ url: 'https://evil.test/1', data: [{ url: 'https://evil.test/1' }] })
    )
    await expect(image('A tree')).rejects.toThrow('307')
    await expect(image.variations(DATA_URL)).rejects.toThrow('307')
    await expect(image.edit(DATA_URL, { prompt: 'Add snow' })).rejects.toThrow('307')
    await expect(image.upscale('https://source.test/1.png')).rejects.toThrow('307')
  })

  it('OpenAI itself as the gateway gets its key for each model, and no token', async () => {
    vi.stubEnv('AI_GATEWAY_URL', '')
    vi.stubEnv('IMAGE_GATEWAY_URL', 'https://api.openai.com/v1')
    await image('A tree', { model: 'gpt-image-1' })
    expect(sent).toEqual(['OpenAI key > api.openai.com/v1/images/generations'])
  })
})

it('does not print the secret of a webhook contact when nothing was sent', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const worker = {
    id: 'ann',
    type: 'human' as const,
    name: 'Ann',
    status: 'available' as const,
    contacts: { webhook: { url: 'https://hooks.test/1', secret: 'made-up-secret' } },
  }
  await notify(worker, 'Down', { via: 'webhook', transports: new Map() })
  expect(log).toHaveBeenCalledOnce()
  const printed = JSON.stringify(log.mock.calls)
  expect(printed).toContain('https://hooks.test/1')
  expect(printed).not.toContain('made-up-secret')
})
