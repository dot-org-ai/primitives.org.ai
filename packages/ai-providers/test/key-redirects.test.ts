/**
 * Keys on a redirect, blank keys, and Cloudflare with a gateway token.
 * Every key is made up, and `fetch` is a stub.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRegistry, type ProviderConfig, type ProviderId } from '../src/registry.js'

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

  it('as the gateway token is no token, so the gateway gets the key of the provider', async () => {
    await call('openai', { ...gateway, gatewayToken: ' ' })
    expect(sent[0]!.headers).toMatchObject({ authorization: 'Bearer made-up-openai' })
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
