/** Which key reaches which host. The keys are made up, and `fetch` is a stub. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { image } from '../src/image.js'
import { notify } from '../src/notify.js'
import { sendViaTransport, type DeliveryResult, type Transports } from '../src/transports.js'
import { video } from '../src/video.js'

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

  it('sends the token of AI_GATEWAY_URL to no other account of Cloudflare', async () => {
    const host = 'gateway.ai.cloudflare.com'
    vi.stubEnv('AI_GATEWAY_URL', `https://${host}/v1/account/name`)
    await image('A tree', { gatewayUrl: `https://${host}/v1/account-2/name`, model: 'flux-pro' })
    await image('A tree', { gatewayUrl: `https://${host}/v1/account/other`, model: 'flux-pro' })
    expect(sent).toEqual([
      `nothing > ${host}/v1/account-2/name/flux/images/generations`,
      `token > ${host}/v1/account/other/flux/images/generations`,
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

it.each(['../../other', 'x/../../y', 'openai/../x', 'x/%2e%2e/y', 'x%2Fy', 'x\\y', 'x?y', 'x#y'])(
  'sends nothing for a model with the name %s',
  async (model) => {
    const result = await video('A tree', {
      model: model as never,
      gatewayUrl: 'https://video.test/v1',
    })
    const error = expect.stringContaining('is not the name of a model')
    expect(result).toMatchObject({ status: 'failed', error })
    expect(sent).toEqual([])
  }
)

it.each(['./models/flux', '../flux', 'C:\\models\\x.gguf', 'model#deployment', 'x?y%2F'])(
  'images: %s is only in the body, and unchanged',
  async (model) => {
    const bodies: unknown[] = []
    const { fetch } = globalThis
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      const { body } = init ?? {}
      bodies.push(
        typeof body === 'string' ? JSON.parse(body).model : (body as FormData).get('model')
      )
      return fetch(url, init)
    })
    await image('A tree', { model })
    await image(DATA_URL, { model: `openai/${model}` })
    await image.variations(DATA_URL, { model })
    await image.edit(DATA_URL, { model, prompt: 'Add snow' })
    await image.upscale(DATA_URL, { model })
    expect(bodies).toEqual([model, `openai/${model}`, model, model, model])
    expect(sent.map((request) => request.split('gateway.test/v1')[1])).toEqual([
      '/images/generations',
      '/openai/images/generations',
      '/openai/images/variations',
      '/openai/images/edits',
      '/upscale',
    ])
  }
)

describe('image() with OpenAI itself as the gateway', () => {
  it.each([
    'https://api.openai.com/v1',
    'https://eu.api.openai.com/v1/',
    'https://api.openai.com./v1',
  ])('%s', async (gatewayUrl) => {
    const bodies: unknown[] = []
    const record = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const { body } = init!
      bodies.push(
        typeof body === 'string' ? JSON.parse(body).model : (body as FormData).get('model')
      )
      return record(url, init)
    })
    // The token of AI_GATEWAY_URL is not for OpenAI
    await image('A tree', { gatewayUrl, model: 'gpt-image-1' })
    await image('A tree', { gatewayUrl, model: 'openai/gpt-image-1' })
    await image('A tree', { gatewayUrl })
    await image.variations(DATA_URL, { gatewayUrl })
    await image.edit(DATA_URL, { gatewayUrl, prompt: 'Add snow', model: 'openai/gpt-image-1' })
    const base = `OpenAI key > ${new URL(gatewayUrl).host}/v1/images`
    expect(sent).toEqual([
      `${base}/generations`,
      `${base}/generations`,
      `${base}/generations`,
      `${base}/variations`,
      `${base}/edits`,
    ])
    // The prefix is only for a gateway
    expect(bodies).toEqual(['gpt-image-1', 'gpt-image-1', 'dall-e-3', 'dall-e-2', 'gpt-image-1'])
  })

  it.each([
    'https://evil-api.openai.com',
    'https://api.openai.com.evil.test',
    'https://openai.com',
  ])('not %s', async (gatewayUrl) => {
    await image('A tree', { gatewayUrl, model: 'gpt-image-1' })
    expect(sent).toEqual([`nothing > ${new URL(gatewayUrl).host}/images/generations`])
  })
})

it.each([
  'https://made-up-user:made-up-password@gateway.test/v1',
  'https://made-up-user@gateway.test',
])('image() refuses a gateway with a login, and does not show it: %s', async (address) => {
  const refusal = (setting: string) =>
    new RegExp(`^(?!.*made-up)${setting.replace('.', '\\.')} must not have a user name`)
  await expect(image('A tree', { gatewayUrl: address })).rejects.toThrow(
    refusal('options.gatewayUrl')
  )
  vi.stubEnv('AI_GATEWAY_URL', address)
  await expect(image.upscale(DATA_URL)).rejects.toThrow(refusal('AI_GATEWAY_URL'))
  vi.stubEnv('AI_GATEWAY_URL', '')
  vi.stubEnv('IMAGE_GATEWAY_URL', address)
  await expect(image.variations(DATA_URL)).rejects.toThrow(refusal('IMAGE_GATEWAY_URL'))
  expect(sent).toEqual([])
})

describe('image() with an address that is not complete', () => {
  const calls = (gatewayUrl?: string) => {
    const options = gatewayUrl === undefined ? {} : { gatewayUrl }
    return [
      () => image('A tree', options),
      () => image.variations(DATA_URL, options),
      () => image.edit(DATA_URL, { ...options, prompt: 'Add snow' }),
      () => image.upscale('https://source.test/1.png', options),
    ]
  }

  it.each(['/api/images', 'gateway.test/v1', 'localhost:8787', 'ftp://gateway.test'])(
    '%s',
    async (address) => {
      for (const call of calls(address))
        await expect(call()).rejects.toThrow('options.gatewayUrl must')
      vi.stubEnv('AI_GATEWAY_URL', address)
      for (const call of calls()) await expect(call()).rejects.toThrow('AI_GATEWAY_URL must')
      // It says to which host the token belongs
      for (const call of calls('https://option.test'))
        await expect(call()).rejects.toThrow('AI_GATEWAY_URL must')
      vi.stubEnv('AI_GATEWAY_URL', '')
      vi.stubEnv('IMAGE_GATEWAY_URL', address)
      for (const call of calls()) await expect(call()).rejects.toThrow('IMAGE_GATEWAY_URL must')
      expect(sent).toEqual([])
    }
  )
})

it.each([
  ['webhook', 'https://hooks.test/made-up-secret?key=made-up-secret'],
  ['webhook', { url: 'https://me:made-up-secret@hooks.test/made-up-secret' }],
  ['api', { endpoint: 'https://hooks.test/made-up-secret' }],
  ['slack', 'https://hooks.test/made-up-secret'],
  ['webhook', 'hooks.test/made-up-secret'],
  ['webhook', 'made-up-secret'],
  ['slack', 'hooks.test/services/made-up-secret'],
  ['slack', { channel: '//hooks.test/made-up-secret' }],
  ['teams', 'hooks.test:443/made-up-secret'],
  ['discord', { channel: 'hooks.test/api/webhooks/1/made-up-secret' }],
])('prints no address of a %s contact that can be a secret', async (via, contact) => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const worker = { id: 'ann', type: 'human', name: 'Ann', status: 'available' }
  const contacts = { [via]: contact }
  await notify({ ...worker, contacts } as never, 'Down', {
    via: via as never,
    transports: new Map(),
  })
  expect(log).toHaveBeenCalledOnce()
  const printed = JSON.stringify(log.mock.calls)
  expect(printed).not.toContain('made-up-secret')
  if (JSON.stringify(contact).includes('https://')) expect(printed).toContain('https://hooks.test')
})

it.each([
  ['slack', '#general'],
  ['slack', 'U0123'],
  ['teams', '19:abc@thread.tacv2'],
  ['email', 'ann@example.com'],
  ['sms', '+1 555 0100'],
])('prints the address of a %s contact: %s', async (via, contact) => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const worker = { id: 'ann', type: 'human', name: 'Ann', status: 'available' }
  await notify({ ...worker, contacts: { [via]: contact } } as never, 'Down', {
    via: via as never,
    transports: new Map(),
  })
  expect(log.mock.calls[0]![1]).toMatchObject({ to: contact })
})

describe('the error of a transport', () => {
  const ADDRESS = 'https://hooks.test/made-up-secret?key=ä'
  const failures: [string, (to: string) => DeliveryResult][] = [
    ['returned', (to) => ({ success: false, transport: 'webhook', error: `No answer from ${to}` })],
    [
      'thrown',
      (to) => {
        throw new TypeError(`Failed to fetch ${new URL(to).href} or ${new URL(to).pathname}`)
      },
    ],
  ]

  it.each(failures)('does not have the address of a webhook: %s', async (_, fail) => {
    const payload = { to: ADDRESS, body: 'Down' } as never
    const transports: Transports = new Map([['webhook', async () => fail(ADDRESS)]])
    const result = await sendViaTransport('webhook', payload, undefined, transports)
    expect(result.success).toBe(false)
    expect(result.error).toContain('https://hooks.test')
    expect(result.error).not.toContain('made-up-secret')
  })

  it.each([
    ['https://hooks.test/run?v=1&sig=made-up%2Fsecret', '?v=1&sig=made-up%2Fsecret is refused'],
    ['https://hooks.test/run?v=1&sig=made-up%2Fsecret', 'v=1&sig=made-up%2Fsecret is refused'],
    ['https://hooks.test/run?v=1&sig=made-up%2Fsecret', 'sig=made-up%2Fsecret is refused'],
    ['https://hooks.test/run?v=1&sig=made-up%2Fsecret', 'sig=made-up/secret is refused'],
    ['https://hooks.test/run?v=1&pin=made-up', 'pin=made-up is refused'],
    ['https://hooks.test/run?v=1&sig=made-up%2Fsecret-1', 'made-up%2Fsecret-1 is refused'],
    ['https://hooks.test/run?v=1&sig=made-up%2Fsecret-1', 'made-up/secret-1 is refused'],
    ['https://hooks.test?made-up%2Fsecret-1', 'made-up/secret-1 is refused'],
    ['hooks.test?key=made-up/secret ä', '?key=made-up/secret ä is refused'],
    ['hooks.test?key=made-up/secret ä', 'key=made-up/secret%20%C3%A4 is refused'],
    ['https://hooks.test/run?sig=x/run/made-up', 'sig=x/run/made-up is refused'],
    ['https://hooks.test/services/T0/B0/made-up-secret-1', 'made-up-secret-1 is refused'],
    ['https://hooks.test/services/made-up%2Fsecret-1/x', 'made-up/secret-1 is refused'],
    ['hooks.test/services/made-up-secret-ä', 'made-up-secret-ä is refused'],
    ['https://hooks.test/services/made-up-secret-%E0', 'made-up-secret-%E0 is refused'],
    ['https://hooks.test/run?pin=made-up', 'hooks.test/run/x?pin=made-up is refused'],
    ['https://hooks.test/pin=made-up', 'hooks.test/pin=made-up is refused'],
    ['https://hooks.test/run?sig=made%2fup', 'sig=made%2Fup is refused'],
    ['https://hooks.test/made%2fup', '/made%2Fup is refused'],
    ['https://hooks.test/services/made-up%2Fsecret-1/x', 'made-up%2fsecret-1 is refused'],
  ])('does not have the query or a long part of the path of %s: %s', async (to, error) => {
    const payload = { to, body: 'Down' } as never
    const transports: Transports = new Map([
      ['webhook', async () => ({ success: false, transport: 'webhook', error })],
    ])
    const result = await sendViaTransport('webhook', payload, undefined, transports)
    expect(result.error).toMatch(/\(not shown\) is refused$/)
    expect(result.error).not.toMatch(/made-up|secret|%C3|ä/)
  })

  it.each([
    ['?v=1&a&api-version=2', 'status 401 after 1 try: api-version is not known'],
    ['?type=notification&env=production', 'a notification is not allowed in production'],
    ['?timeout=300000', 'no answer after 300000 ms'],
    ['?e=1', 'refused with code=1, größe=1 and 2e=1'],
    ['?host=long-name.hooks.test', 'https://long-name.hooks.test does not answer'],
  ])('keeps the useful words of an error with the query %s', async (query, error) => {
    const to = `https://long-name.hooks.test/services/run${query}`
    const payload = { to, body: 'Down' } as never
    const transports: Transports = new Map([
      ['webhook', async () => ({ success: false, transport: 'webhook', error })],
    ])
    expect(await sendViaTransport('webhook', payload, undefined, transports)).toMatchObject({
      error,
    })
  })

  it('does not have a part of one address if another one is its start', async () => {
    const short = 'https://hooks.test/services/T0/B0'
    const long = `${short}/made-up`
    const error = `${long} or /services/T0/B0/made-up or ${short} is refused`
    const transports: Transports = new Map([
      ['webhook', async () => ({ success: false, transport: 'webhook', error })],
    ])
    for (const to of [
      [short, long],
      [long, short],
    ]) {
      const payload = { to, body: 'Down' } as never
      expect(await sendViaTransport('webhook', payload, undefined, transports)).toMatchObject({
        error: 'https://hooks.test or (not shown) or https://hooks.test is refused',
      })
    }
  })

  it('has the address of a person, and stays as it is without an address', async () => {
    const error = 'ann@example.com is unknown'
    const transports: Transports = new Map([
      ['email', async () => ({ success: false, transport: 'email', error })],
    ])
    for (const to of ['ann@example.com', ['ann@example.com'], '']) {
      const payload = { to, body: 'Down' } as never
      expect(await sendViaTransport('email', payload, undefined, transports)).toMatchObject({
        error,
      })
    }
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
  expect(printed).toContain('https://hooks.test')
  expect(printed).not.toContain('made-up-secret')
})
