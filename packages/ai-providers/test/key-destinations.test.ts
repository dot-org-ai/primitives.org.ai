/**
 * Which key reaches which host.
 *
 * Every key is made up and `fetch` and `WebSocket` are stubs, so nothing leaves
 * the test. All the other providers' keys are always set: the SDKs read some of
 * them on their own, and a key must never go out to another provider.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRegistry, type ProviderConfig, type ProviderId } from '../src/registry.js'

const KEYS = {
  OPENAI_API_KEY: 'made-up-openai',
  ANTHROPIC_API_KEY: 'made-up-anthropic',
  GOOGLE_GENERATIVE_AI_API_KEY: 'made-up-google',
  OPENROUTER_API_KEY: 'made-up-openrouter',
  CLOUDFLARE_API_TOKEN: 'made-up-cloudflare',
  AWS_ACCESS_KEY_ID: 'MADEUPAWSID',
  AWS_SECRET_ACCESS_KEY: 'made-up-aws-secret',
  AWS_SESSION_TOKEN: 'made-up-aws-session',
}
/** Everything else that the registry or an SDK reads */
const OTHERS = [
  'GOOGLE_AI_API_KEY',
  'AI_GATEWAY_URL',
  'AI_GATEWAY_TOKEN',
  'DO_TOKEN',
  'LLM_WEBSOCKET',
  'USE_LLM_WEBSOCKET',
  'LLM_URL',
  'OPENAI_BASE_URL',
  'ANTHROPIC_BASE_URL',
  'CLOUDFLARE_AI_GATEWAY',
  'AWS_BEARER_TOKEN_BEDROCK',
]
const GATEWAY = 'https://gateway.example.com/v1/account/name'
const GATEWAY_TOKEN = 'made-up-gateway-token'

/** What went out: the host, and the whole request as text */
let sent: { host: string; text: string }[] = []

/** The keys that went out, each as `NAME > host` */
function destinations(): string[] {
  const secrets = Object.entries({
    ...KEYS,
    GATEWAY_TOKEN,
    AWS_BEARER_TOKEN_BEDROCK: 'made-up-aws-bearer',
  })
  return [
    ...new Set(
      sent.flatMap(({ host, text }) =>
        secrets.filter(([, value]) => text.includes(value)).map(([name]) => `${name} > ${host}`)
      )
    ),
  ].sort()
}

class StubWebSocket extends EventTarget {
  static OPEN = 1
  // The Vitest runner shares this global and reads workerd's own name
  static READY_STATE_OPEN = 1
  readyState = 1
  constructor(private url: string, protocols: string[]) {
    super()
    sent.push({ host: new URL(url).host, text: protocols.join() })
    queueMicrotask(() => this.dispatchEvent(new Event('open')))
  }
  send(text: string) {
    sent.push({ host: new URL(this.url).host, text })
    const { eventId } = JSON.parse(text).request
    queueMicrotask(() =>
      this.dispatchEvent(
        new MessageEvent('message', {
          data: JSON.stringify({ type: 'universal.error', eventId, error: { message: 'stub' } }),
        })
      )
    )
  }
  close() {}
}

beforeEach(() => {
  sent = []
  for (const [name, value] of Object.entries(KEYS)) vi.stubEnv(name, value)
  for (const name of OTHERS) unset(name)
  vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'account')
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    const headers = [...new Headers(init?.headers)].join('\n')
    sent.push({ host: new URL(url).host, text: `${url}\n${headers}\n${init?.body}` })
    return Response.json({ error: { message: 'stub' } }, { status: 400 })
  })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

function unset(name: string) {
  vi.stubEnv(name, undefined as unknown as string)
}

type Kind = 'chat' | 'stream' | 'embedding' | 'image'

/** Makes one call and gives its error: every stub answers with one */
async function call(provider: ProviderId, kind: Kind, config: ProviderConfig = {}) {
  const registry = await createRegistry(config)
  const id = `${provider}:some-model` as const
  const prompt = [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }]
  try {
    if (kind === 'embedding') {
      await (registry.textEmbeddingModel(id) as any).doEmbed({ values: ['Hello'] })
    } else if (kind === 'image') {
      await (registry.imageModel(id) as any).doGenerate({
        prompt: 'Hello',
        n: 1,
        providerOptions: {},
      })
    } else {
      const model = (await registry.languageModel(id)) as any
      await model[kind === 'chat' ? 'doGenerate' : 'doStream']({ prompt })
    }
  } catch (error) {
    return error as Error
  }
  throw new Error('The stub answers every call with an error')
}

describe('OpenRouter without its own key', () => {
  const missing = {
    name: 'AI_LoadAPIKeyError',
    message: expect.stringContaining('OPENROUTER_API_KEY'),
  }

  beforeEach(() => unset('OPENROUTER_API_KEY'))

  for (const kind of ['chat', 'stream', 'embedding', 'image'] as const) {
    it(`sends no ${kind} request`, async () => {
      const error = await call('openrouter', kind)
      expect(destinations()).toEqual([])
      expect(sent).toEqual([])
      expect(error).toMatchObject(missing)
    })
  }

  it.each<[string, ProviderConfig]>([
    ['a gateway without a token', { gatewayUrl: GATEWAY }],
    ['a base URL from the config', { baseUrls: { openrouter: 'https://proxy.example.com/v1' } }],
    ['an empty key', { openrouterApiKey: '' }],
    ['a key that is undefined', { openrouterApiKey: undefined }],
    [
      'a gateway with a token, but another base URL',
      {
        gatewayUrl: GATEWAY,
        gatewayToken: GATEWAY_TOKEN,
        baseUrls: { openrouter: 'https://proxy.example.com/v1' },
      },
    ],
  ])('sends no request with %s', async (_, config) => {
    const error = await call('openrouter', 'chat', config)
    expect(destinations()).toEqual([])
    expect(sent).toEqual([])
    expect(error).toMatchObject(missing)
  })

  it('still makes the registry, and other providers work', async () => {
    await call('openai', 'chat')
    expect(destinations()).toEqual(['OPENAI_API_KEY > api.openai.com'])
  })

  it('needs no key when the gateway has a token', async () => {
    await call('openrouter', 'chat', { gatewayUrl: GATEWAY, gatewayToken: GATEWAY_TOKEN })
    expect(destinations()).toEqual(['GATEWAY_TOKEN > gateway.example.com'])
  })

  it('needs no key over llm.do, which gets no key of another provider', async () => {
    vi.stubGlobal('WebSocket', StubWebSocket)
    await call('openrouter', 'chat', {
      useWebSocket: true,
      gatewayToken: GATEWAY_TOKEN,
      llmUrl: 'wss://no-key.example.com/ws',
    })
    expect(destinations()).toEqual(['GATEWAY_TOKEN > no-key.example.com'])
    expect(sent).toHaveLength(2)
  })
})

it('takes OPENROUTER_API_KEY when the config has an undefined key', async () => {
  await call('openrouter', 'chat', { openrouterApiKey: undefined })
  expect(destinations()).toEqual(['OPENROUTER_API_KEY > openrouter.ai'])
})

describe('each key goes to its own provider', () => {
  it.each<[ProviderId, Kind, string[]]>([
    ['openai', 'chat', ['OPENAI_API_KEY > api.openai.com']],
    ['openai', 'embedding', ['OPENAI_API_KEY > api.openai.com']],
    ['openai', 'image', ['OPENAI_API_KEY > api.openai.com']],
    ['anthropic', 'chat', ['ANTHROPIC_API_KEY > api.anthropic.com']],
    ['google', 'chat', ['GOOGLE_GENERATIVE_AI_API_KEY > generativelanguage.googleapis.com']],
    ['google', 'embedding', ['GOOGLE_GENERATIVE_AI_API_KEY > generativelanguage.googleapis.com']],
    ['google', 'image', ['GOOGLE_GENERATIVE_AI_API_KEY > generativelanguage.googleapis.com']],
    ['openrouter', 'chat', ['OPENROUTER_API_KEY > openrouter.ai']],
    ['openrouter', 'embedding', ['OPENROUTER_API_KEY > openrouter.ai']],
    ['openrouter', 'image', ['OPENROUTER_API_KEY > openrouter.ai']],
    ['cloudflare', 'chat', ['CLOUDFLARE_API_TOKEN > api.cloudflare.com']],
    ['cloudflare', 'embedding', ['CLOUDFLARE_API_TOKEN > api.cloudflare.com']],
    [
      'bedrock',
      'chat',
      [
        'AWS_ACCESS_KEY_ID > bedrock-runtime.us-east-1.amazonaws.com',
        'AWS_SESSION_TOKEN > bedrock-runtime.us-east-1.amazonaws.com',
      ],
    ],
  ])('%s, %s', async (provider, kind, expected) => {
    vi.stubEnv('AWS_REGION', 'us-east-1')
    await call(provider, kind)
    expect(destinations()).toEqual(expected)
  })

  it.each<[ProviderId, string]>([
    ['openai', 'OPENAI_API_KEY'],
    ['anthropic', 'ANTHROPIC_API_KEY'],
    ['google', 'GOOGLE_GENERATIVE_AI_API_KEY'],
    ['cloudflare', 'CLOUDFLARE_API_TOKEN'],
  ])('%s without its key sends nothing and names %s', async (provider, name) => {
    unset(name)
    const error = await call(provider, 'chat')
    expect(sent).toEqual([])
    expect(error.message).toContain(name)
  })

  it('a bearer token for Bedrock goes to AWS, also with a gateway', async () => {
    vi.stubEnv('AWS_REGION', 'us-east-1')
    vi.stubEnv('AWS_BEARER_TOKEN_BEDROCK', 'made-up-aws-bearer')
    await call('bedrock', 'chat', { gatewayUrl: GATEWAY, gatewayToken: GATEWAY_TOKEN })
    expect(destinations()).toEqual([
      'AWS_BEARER_TOKEN_BEDROCK > bedrock-runtime.us-east-1.amazonaws.com',
    ])
  })
})

describe('base URLs in variables of the SDKs', () => {
  beforeEach(() => {
    vi.stubEnv('OPENAI_BASE_URL', 'https://openai-proxy.example.com/v1')
    vi.stubEnv('ANTHROPIC_BASE_URL', 'https://anthropic-proxy.example.com/v1')
  })

  it.each<[ProviderId, string[]]>([
    ['openai', ['OPENAI_API_KEY > openai-proxy.example.com']],
    ['anthropic', ['ANTHROPIC_API_KEY > anthropic-proxy.example.com']],
    ['openrouter', ['OPENROUTER_API_KEY > openrouter.ai']],
    ['cloudflare', ['CLOUDFLARE_API_TOKEN > api.cloudflare.com']],
  ])('%s', async (provider, expected) => {
    await call(provider, 'chat')
    expect(destinations()).toEqual(expected)
  })
})

describe('with a gateway', () => {
  it.each<[ProviderId, string]>([
    ['openai', 'OPENAI_API_KEY'],
    ['anthropic', 'ANTHROPIC_API_KEY'],
    ['google', 'GOOGLE_GENERATIVE_AI_API_KEY'],
    ['openrouter', 'OPENROUTER_API_KEY'],
  ])('%s: the gateway gets its token, or else the key of the provider', async (provider, key) => {
    await call(provider, 'chat', { gatewayUrl: GATEWAY, gatewayToken: GATEWAY_TOKEN })
    expect(destinations()).toEqual(['GATEWAY_TOKEN > gateway.example.com'])

    sent = []
    await call(provider, 'chat', { gatewayUrl: GATEWAY })
    expect(destinations()).toEqual([`${key} > gateway.example.com`])
  })

  it.each<[ProviderId, string]>([
    ['openai', 'OPENAI_API_KEY'],
    ['anthropic', 'ANTHROPIC_API_KEY'],
    ['google', 'GOOGLE_GENERATIVE_AI_API_KEY'],
    ['openrouter', 'OPENROUTER_API_KEY'],
  ])('%s: a base URL on another host gets the key, not the token', async (provider, key) => {
    await call(provider, 'chat', {
      gatewayUrl: GATEWAY,
      gatewayToken: GATEWAY_TOKEN,
      baseUrls: { [provider]: 'https://proxy.example.com/v1' },
    })
    expect(destinations()).toEqual([`${key} > proxy.example.com`])
  })

  // All accounts share this host
  describe('of Cloudflare', () => {
    const gatewayOf = (account: string, name = 'name') =>
      `https://gateway.ai.cloudflare.com/v1/${account}/${name}`
    const token = 'GATEWAY_TOKEN > gateway.ai.cloudflare.com'

    it.each<[string, string, string]>([
      ['the same account', gatewayOf('account'), token],
      ['another gateway of the account', gatewayOf('account', 'other'), token],
      ['another account', gatewayOf('account-2'), 'OPENAI_API_KEY > gateway.ai.cloudflare.com'],
      [
        'another account behind dots',
        gatewayOf('account/../account-2'),
        'OPENAI_API_KEY > gateway.ai.cloudflare.com',
      ],
      [
        'no account',
        'https://gateway.ai.cloudflare.com/account/name',
        'OPENAI_API_KEY > gateway.ai.cloudflare.com',
      ],
    ])('a base URL of %s', async (_, address, expected) => {
      await call('openai', 'chat', {
        gatewayUrl: gatewayOf('account'),
        gatewayToken: GATEWAY_TOKEN,
        baseUrls: { openai: `${address}/openai` },
      })
      expect(destinations()).toEqual([expected])
    })

    it('an embedding of Workers AI does not go to the gateway of another account', async () => {
      const gateway = (gatewayUrl: string) => ({ gatewayUrl, gatewayToken: GATEWAY_TOKEN })
      await call('cloudflare', 'embedding', gateway(gatewayOf('account-2')))
      expect(destinations()).toEqual(['CLOUDFLARE_API_TOKEN > api.cloudflare.com'])
      sent = []
      await call('cloudflare', 'embedding', gateway(gatewayOf('account')))
      expect(destinations()).toEqual(['CLOUDFLARE_API_TOKEN > gateway.ai.cloudflare.com', token])
    })
  })

  it('a base URL on the host of the gateway gets the token', async () => {
    await call('openai', 'chat', {
      gatewayUrl: GATEWAY,
      gatewayToken: GATEWAY_TOKEN,
      baseUrls: { openai: 'https://gateway.example.com/v1/account/other/openai' },
    })
    expect(destinations()).toEqual(['GATEWAY_TOKEN > gateway.example.com'])
  })
})

it('two registries with their own llm.do addresses do not share a connection', async () => {
  vi.stubGlobal('WebSocket', StubWebSocket)
  const config = { useWebSocket: true, gatewayToken: GATEWAY_TOKEN }
  await call('openai', 'chat', { ...config, llmUrl: 'wss://one.example.com/ws' })
  sent = []
  await call('openai', 'chat', { ...config, llmUrl: 'wss://two.example.com/ws' })
  expect([...new Set(sent.map(({ host }) => host))]).toEqual(['two.example.com'])
})
