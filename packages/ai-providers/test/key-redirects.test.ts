/**
 * Keys on a redirect, blank keys, and Cloudflare with a gateway token.
 * Every key is made up, and `fetch` is a stub.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProviderServiceCore } from '../src/worker.js'
import { cloudflareLanguageModel } from '../src/providers/cloudflare.js'
import { createRegistry, type ProviderConfig, type ProviderId } from '../src/registry.js'
import { sameHostFetch } from '../src/same-host-fetch.js'

const VARIABLES = {
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  google: 'GOOGLE_GENERATIVE_AI_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  cloudflare: 'CLOUDFLARE_API_TOKEN',
} as const
const OTHERS = [
  'GOOGLE_AI_API_KEY',
  'AI_GATEWAY_URL',
  'AI_GATEWAY_TOKEN',
  'DO_TOKEN',
  'LLM_WEBSOCKET',
  'USE_LLM_WEBSOCKET',
  'OPENAI_BASE_URL',
  'ANTHROPIC_BASE_URL',
  'CLOUDFLARE_AI_GATEWAY',
  'AWS_BEARER_TOKEN_BEDROCK',
]
const GATEWAY = 'https://gateway.example.com/v1/account/name'
const TOKEN = 'made-up-gateway-token'
const gateway = { gatewayUrl: GATEWAY, gatewayToken: TOKEN }

type Sent = { method: string; url: string; headers: Record<string, string>; body: unknown }
let sent: Sent[] = []
/** Where the first request is sent on to */
let redirect: { status: number; location: string } | undefined

/** Like fetch(): it follows a redirect unless told not to, and drops only `authorization` */
async function stubFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const url = String(input)
  const headers = Object.fromEntries(new Headers(init.headers))
  sent.push({ method: init.method ?? 'GET', url, headers, body: init.body })
  if (redirect && sent.length === 1) {
    const { status, location } = redirect
    if (init.redirect === 'manual') return new Response(null, { status, headers: { location } })
    const { authorization: _, ...others } = headers
    return stubFetch(new URL(location, url), { ...init, headers: others })
  }
  return Response.json({ error: { message: 'stub' } }, { status: 400 })
}

beforeEach(() => {
  sent = []
  redirect = undefined
  for (const [provider, name] of Object.entries(VARIABLES)) vi.stubEnv(name, `made-up-${provider}`)
  for (const name of OTHERS) vi.stubEnv(name, undefined as unknown as string)
  vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'account')
  vi.stubEnv('AWS_REGION', 'us-east-1')
  vi.stubEnv('AWS_ACCESS_KEY_ID', 'MADEUPAWSID')
  vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'made-up-aws-secret')
  vi.stubEnv('AWS_SESSION_TOKEN', 'made-up-aws-session')
  vi.stubGlobal('fetch', stubFetch)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function call(
  provider: ProviderId,
  config: ProviderConfig = {},
  kind: 'chat' | 'embedding' = 'chat'
): Promise<Error> {
  const registry = await createRegistry(config)
  const id = `${provider}:some-model` as const
  try {
    if (kind === 'embedding') {
      await (registry.textEmbeddingModel(id) as any).doEmbed({ values: ['Hello'] })
    } else {
      const model = (await registry.languageModel(id)) as any
      await model.doGenerate({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
      })
    }
  } catch (error) {
    return error as Error
  }
  throw new Error('The stub answers every call with an error')
}

describe('a redirect', () => {
  const cases: [string, ProviderId, ProviderConfig][] = [
    ['OpenAI', 'openai', {}],
    ['Anthropic', 'anthropic', {}],
    ['Google', 'google', {}],
    ['OpenRouter', 'openrouter', {}],
    ['Bedrock', 'bedrock', {}],
    ['a gateway with a token', 'openai', gateway],
    ['a gateway without a token', 'anthropic', { gatewayUrl: GATEWAY }],
    ['a base URL', 'google', { baseUrls: { google: 'https://proxy.example.com/v1' } }],
  ]

  it.each(cases)('from %s to another host is refused', async (_, provider, config) => {
    redirect = { status: 307, location: 'https://other.example.com/v1' }
    const error = await call(provider, config)
    expect(sent.map(({ url }) => new URL(url).host)).not.toContain('other.example.com')
    expect(sent).toHaveLength(1)
    expect(error.message).toContain('other.example.com')
  })

  it.each(['http://gateway.example.com/x', 'https://gateway.example.com:8443/x', 'ftp://a/b'])(
    'from a gateway to %s is refused',
    async (location) => {
      redirect = { status: 308, location }
      await call('openai', gateway)
      expect(sent).toHaveLength(1)
    }
  )

  it('of an embedding of Cloudflare to another host is refused', async () => {
    redirect = { status: 307, location: 'https://other.example.com/v1' }
    await call('cloudflare', gateway, 'embedding')
    expect(sent).toHaveLength(1)
  })

  it('on the same host is followed with the whole request', async () => {
    redirect = { status: 307, location: '/v2/other' }
    await call('openai', gateway)
    expect(sent).toHaveLength(2)
    const [first, second] = sent as [Sent, Sent]
    expect(second).toEqual({ ...first, url: 'https://gateway.example.com/v2/other' })
    expect(second.headers['cf-aig-authorization']).toBe(`Bearer ${TOKEN}`)
  })

  it('from http to https on the same host is followed', async () => {
    redirect = { status: 308, location: 'https://gateway.example.com/v1' }
    await call('openai', { ...gateway, gatewayUrl: 'http://gateway.example.com/v1' })
    expect(sent).toHaveLength(2)
  })

  it('that asks for a GET is followed with one, as fetch() does', async () => {
    redirect = { status: 303, location: '/result' }
    await call('openai', gateway)
    expect(sent[1]).toMatchObject({ method: 'GET', body: null })
  })

  // The table of the fetch standard
  it.each([
    [301, 'POST', 'GET'],
    [302, 'post', 'GET'],
    [301, 'PUT', 'PUT'],
    [302, 'DELETE', 'DELETE'],
    [303, 'PUT', 'GET'],
    [303, 'HEAD', 'HEAD'],
    [307, 'POST', 'POST'],
    [308, 'PUT', 'PUT'],
  ])('with status %i turns %s into %s', async (status, method, next) => {
    redirect = { status, location: '/next' }
    const body = method === 'HEAD' ? null : 'text'
    const headers = { 'x-api-key': 'made-up', 'content-type': 'text/plain' }
    await sameHostFetch('https://api.example.com/', { method, body, headers })
    expect(sent[1]).toMatchObject({ method: next, headers: { 'x-api-key': 'made-up' } })
    expect(sent[1]!.body).toBe(next === 'GET' ? null : body)
    expect('content-type' in sent[1]!.headers).toBe(next !== 'GET')
  })

  it('keeps the method, headers and body of a Request', async () => {
    redirect = { status: 307, location: '/next' }
    await sameHostFetch(
      new Request('https://api.example.com/', {
        method: 'PUT',
        headers: { 'x-api-key': 'made-up' },
        body: 'text',
      })
    )
    expect(sent.map(({ url }) => url)).toEqual([
      'https://api.example.com/',
      'https://api.example.com/next',
    ])
    for (const { method, headers, body } of sent) {
      expect({ method, key: headers['x-api-key'] }).toEqual({ method: 'PUT', key: 'made-up' })
      expect(await new Response(body as BodyInit).text()).toBe('text')
    }
  })

  it('cannot send a stream again, and says so', async () => {
    redirect = { status: 307, location: '/next' }
    const body = new Response('text').body
    await expect(
      sameHostFetch('https://api.example.com/', { method: 'POST', body })
    ).rejects.toThrow(/api\.example\.com redirects.*stream/)
    expect(sent).toHaveLength(1)
  })

  it('in a browser is refused, as a browser does not say where to', async () => {
    const hidden = Object.defineProperties(new Response(), {
      type: { value: 'opaqueredirect' },
      status: { value: 0 },
    })
    vi.stubGlobal('fetch', async () => hidden)
    await expect(sameHostFetch('https://api.example.com/')).rejects.toThrow(
      /api\.example\.com redirects.*browser/
    )
  })
})

describe('a blank key', () => {
  it.each(Object.entries(VARIABLES))('of %s is missing', async (provider, name) => {
    for (const blank of ['', '  ', '\n']) {
      vi.stubEnv(name, blank)
      const error = await call(provider as ProviderId)
      expect(sent).toEqual([])
      expect(error.message).toContain(name)
    }
  })

  it.each([
    ['openai', 'openaiApiKey'],
    ['anthropic', 'anthropicApiKey'],
    ['google', 'googleApiKey'],
    ['openrouter', 'openrouterApiKey'],
    ['cloudflare', 'cloudflareApiToken'],
  ] as const)('of %s in the config gives way to the variable', async (provider, setting) => {
    await call(provider, { [setting]: ' ' })
    expect(sent).toHaveLength(1)
    expect(Object.values(sent[0]!.headers).join()).toContain(`made-up-${provider}`)
  })

  /** A blank key for your own server, which must not get the real one */
  const OWN_SERVERS: [string, (provider: ProviderId) => ProviderConfig][] = [
    ['a base URL', (provider) => ({ baseUrls: { [provider]: 'http://localhost:1234/v1' } })],
    ['a gateway without a token', () => ({ gatewayUrl: GATEWAY })],
    ['llm.do', () => ({ useWebSocket: true, gatewayToken: TOKEN, llmUrl: 'ws://localhost:1/ws' })],
  ]
  describe.each(OWN_SERVERS)('in the config with %s', (_, server) => {
    it.each([
      ['openai', 'openaiApiKey'],
      ['anthropic', 'anthropicApiKey'],
      ['google', 'googleApiKey'],
      ['cloudflare', 'cloudflareApiToken'],
    ] as const)('of %s does not give way to the variable', async (provider, setting) => {
      for (const blank of ['', ' ']) {
        const kind = provider === 'cloudflare' ? 'embedding' : 'chat'
        const error = await call(provider, { ...server(provider), [setting]: blank }, kind)
        expect(sent).toEqual([])
        expect(error.message).toContain(VARIABLES[provider])
        expect(error.message).toContain(setting)
      }
    })
  })

  it.each(OWN_SERVERS.slice(0, 2))(
    'in the config with %s of openrouter does not give way to the variable',
    async (_, server) => {
      const error = await call('openrouter', { ...server('openrouter'), openrouterApiKey: '' })
      expect(sent).toEqual([])
      expect(error.message).toContain('openrouterApiKey')
      expect(error.message).toContain('`none`')
    }
  )

  it.each([
    ['openai', 'openaiApiKey', 'OPENAI_BASE_URL'],
    ['anthropic', 'anthropicApiKey', 'ANTHROPIC_BASE_URL'],
  ] as const)('of %s stays blank with %s and %s', async (provider, setting, variable) => {
    vi.stubEnv(variable, 'http://localhost:1234/v1')
    await call(provider, { [setting]: '' })
    expect(sent).toEqual([])
  })

  it('names the way out for a server without keys', async () => {
    const config = { baseUrls: { openai: 'http://localhost:1234/v1' } }
    const error = await call('openai', { ...config, openaiApiKey: '' })
    expect(error.message).toContain('`none`')
    await call('openai', { ...config, openaiApiKey: 'none' })
    expect(sent[0]!.headers['authorization']).toBe('Bearer none')
  })

  it('of Google gives way to its other variable', async () => {
    vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', ' ')
    vi.stubEnv('GOOGLE_AI_API_KEY', 'made-up-other')
    await call('google')
    expect(sent[0]!.headers['x-goog-api-key']).toBe('made-up-other')
  })

  it.each(['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'])('in %s is missing', async (name) => {
    vi.stubEnv(name, ' ')
    const error = await call('bedrock')
    expect(sent).toEqual([])
    expect(error.message).toContain(name)
  })

  it('in AWS_BEARER_TOKEN_BEDROCK changes nothing', async () => {
    vi.stubEnv('AWS_BEARER_TOKEN_BEDROCK', ' ')
    await call('bedrock', { gatewayUrl: GATEWAY })
    expect(sent[0]!.url).toContain('gateway.example.com')
    expect(sent[0]!.headers['authorization']).toContain('MADEUPAWSID')
  })
})

describe('a gateway token of blanks', () => {
  const calls: [ProviderId, 'chat' | 'embedding'][] = [
    ['openai', 'chat'],
    ['anthropic', 'chat'],
    ['google', 'chat'],
    ['openrouter', 'chat'],
    ['cloudflare', 'embedding'],
  ]
  it.each(calls)('stops %s, so the gateway gets no key of it', async (provider, kind) => {
    vi.stubEnv('AI_GATEWAY_TOKEN', 'made-up-other')
    const error = await call(provider, { ...gateway, gatewayToken: ' ' }, kind)
    expect(sent).toEqual([])
    expect(error.message).toContain('gatewayToken')
    expect(error.message).toContain('AI_GATEWAY_TOKEN')
  })

  it('in the variable stops the call too', async () => {
    vi.stubEnv('AI_GATEWAY_URL', GATEWAY)
    vi.stubEnv('AI_GATEWAY_TOKEN', '\n')
    await call('openai')
    expect(sent).toEqual([])
  })

  it('gives way to DO_TOKEN', async () => {
    vi.stubEnv('AI_GATEWAY_URL', GATEWAY)
    vi.stubEnv('AI_GATEWAY_TOKEN', ' ')
    vi.stubEnv('DO_TOKEN', TOKEN)
    await call('openai')
    expect(sent[0]!.headers['cf-aig-authorization']).toBe(`Bearer ${TOKEN}`)
  })

  it('gives way to DO_TOKEN in the worker', async () => {
    const env = { AI_GATEWAY_URL: GATEWAY, AI_GATEWAY_TOKEN: ' ', DO_TOKEN: TOKEN }
    const model = (await new ProviderServiceCore(env).model('openai:some-model')) as any
    const prompt = [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }]
    await expect(model.doGenerate({ prompt })).rejects.toThrow()
    expect(sent[0]!.headers['cf-aig-authorization']).toBe(`Bearer ${TOKEN}`)
  })

  it('does not stop a call that goes past the gateway', async () => {
    await call('openai', { gatewayToken: ' ' })
    expect(sent).toHaveLength(1)
  })

  // `AI_GATEWAY_TOKEN=` is how a .env file turns the token off
  it('is not the same as an empty one, which means a gateway without a token', async () => {
    await call('openai', { ...gateway, gatewayToken: '' })
    expect(sent[0]!.headers['authorization']).toBe('Bearer made-up-openai')
    expect(sent[0]!.headers).not.toHaveProperty('cf-aig-authorization')
  })
})

describe('Cloudflare with a gateway token', () => {
  it('a language model sends the Cloudflare token to Cloudflare', async () => {
    await call('cloudflare', gateway)
    expect(new URL(sent[0]!.url).host).toBe('api.cloudflare.com')
    expect(sent[0]!.headers['authorization']).toBe('Bearer made-up-cloudflare')
    expect(sent[0]!.headers).not.toHaveProperty('cf-aig-authorization')
  })

  const CF_GATEWAY = 'https://gateway.ai.cloudflare.com/v1/account/name'

  it.each([
    ['gets the token of a gateway of the same account', CF_GATEWAY, `Bearer ${TOKEN}`],
    [
      'gets the token of another gateway of the account',
      CF_GATEWAY.replace('name', 'other'),
      `Bearer ${TOKEN}`,
    ],
    [
      'does not get the token of another account',
      CF_GATEWAY.replace('/account/', '/account-2/'),
      undefined,
    ],
    [
      'does not get the token of an address without an account',
      'https://gateway.ai.cloudflare.com/v1',
      undefined,
    ],
    ['does not get the token of a gateway elsewhere', GATEWAY, undefined],
  ])('CLOUDFLARE_AI_GATEWAY %s', async (_, gatewayUrl, expected) => {
    vi.stubEnv('CLOUDFLARE_AI_GATEWAY', 'name')
    await call('cloudflare', { gatewayUrl, gatewayToken: TOKEN })
    expect(sent[0]!.url).toContain(`${CF_GATEWAY}/workers-ai/v1/`)
    expect(sent[0]!.headers['authorization']).toBe('Bearer made-up-cloudflare')
    expect(sent[0]!.headers['cf-aig-authorization']).toBe(expected)
  })

  it('a language model without the registry takes the gateway token', async () => {
    const model = (await cloudflareLanguageModel('some-model', {
      gateway: 'name',
      gatewayToken: TOKEN,
    })) as any
    redirect = { status: 307, location: 'https://other.example.com/' }
    const prompt = [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }]
    await expect(model.doGenerate({ prompt })).rejects.toThrow('other.example.com')
    expect(sent).toHaveLength(1)
    expect(sent[0]!.headers['cf-aig-authorization']).toBe(`Bearer ${TOKEN}`)
  })

  it('an embedding model asks the gateway for the model, with both tokens', async () => {
    await call('cloudflare', gateway, 'embedding')
    expect(sent[0]).toMatchObject({
      url: `${GATEWAY}/workers-ai/some-model`,
      headers: {
        authorization: 'Bearer made-up-cloudflare',
        'cf-aig-authorization': `Bearer ${TOKEN}`,
      },
    })
  })

  it.each(['chat', 'embedding'] as const)(
    'without a Cloudflare token a call for %s sends nothing',
    async (kind) => {
      vi.stubEnv('CLOUDFLARE_API_TOKEN', undefined as unknown as string)
      const error = await call('cloudflare', gateway, kind)
      expect(sent).toEqual([])
      expect(error.message).toContain('CLOUDFLARE_API_TOKEN')
    }
  )
})
