/**
 * Which key reaches which host.
 *
 * Every key is made up and `fetch` and `WebSocket` are stubs, so nothing leaves
 * the test. All the other providers' keys are always set: the SDKs read some of
 * them on their own, and a key must never go out to another provider.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createOpenAI } from '@ai-sdk/openai'
import { cloudflareEmbedding, cloudflareLanguageModel } from '../src/providers/cloudflare.js'
import { createRegistry, model, type ProviderConfig, type ProviderId } from '../src/registry.js'
import { fetchUnder } from '../src/same-host-fetch.js'
import { ProviderServiceCore } from '../src/worker.js'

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

// A caller of an app can often choose the model
describe('a name that is only in the body is sent as it is', () => {
  const base = 'https://models.test/v1'
  const prompt = [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }]
  const NAMES = ['./models/llama', '../llama', 'C:\\models\\x.gguf', 'model#deployment', 'x?y%2F']
  let requests: [string, unknown][] = []

  beforeEach(() => {
    requests = []
    vi.stubGlobal('fetch', async (url: string, { body }: { body: string | FormData }) => {
      const name = typeof body === 'string' ? JSON.parse(body).model : body.get('model')
      requests.push([url, name])
      return Response.json({ error: { message: 'stub' } }, { status: 400 })
    })
  })

  it.each(NAMES)('%s', async (name) => {
    const baseUrls = { openai: base, anthropic: base, openrouter: base }
    const registry = (await createRegistry({ baseUrls })) as any
    const sdk = createOpenAI({ apiKey: 'made-up', baseURL: base }) as any
    const image = { prompt: 'x', n: 1, providerOptions: {} }
    const speech = { text: 'Hi', providerOptions: {} }
    const audio = { audio: new Uint8Array(1), mediaType: 'audio/wav', providerOptions: {} }
    const kinds = ['openai', 'openrouter'].flatMap((provider): [string, () => unknown][] => {
      const id = `${provider}:${name}`
      return [
        ['/responses', () => registry.languageModel(id).doGenerate({ prompt })],
        ['/embeddings', () => registry.textEmbeddingModel(id).doEmbed({ values: ['Hi'] })],
        ['/images/generations', () => registry.imageModel(id).doGenerate(image)],
        ['/audio/speech', () => registry.speechModel(id).doGenerate(speech)],
        ['/audio/transcriptions', () => registry.transcriptionModel(id).doGenerate(audio)],
      ]
    })
    kinds.push(
      ['/messages', () => registry.languageModel(`anthropic:${name}`).doGenerate({ prompt })],
      // The registry does not have these two kinds of the SDK
      ['/chat/completions', () => sdk.chat(name).doGenerate({ prompt })],
      ['/completions', () => sdk.completion(name).doGenerate({ prompt })]
    )
    for (const [path, ask] of kinds) {
      requests = []
      await expect(ask()).rejects.toThrow()
      expect(requests).toEqual([[base + path, name]])
    }
  })

  it.each(NAMES)('%s without the registry', async (name) => {
    const service = new ProviderServiceCore({ ...KEYS } as never)
    for (const id of [name, `openai/${name}`]) {
      for (const from of [model, (id: string) => service.model(id)]) {
        requests = []
        await expect(((await from(id)) as any).doGenerate({ prompt })).rejects.toThrow()
        expect(requests).toEqual([['https://openrouter.ai/api/v1/responses', id]])
      }
    }
  })
})

describe('a name that would change the address', () => {
  const NAMES = ['../../../other/name/x', 'x/../../y', 'x/%2e%2e/y', 'x%2Fy', 'x\\y', 'x?y', 'x#y']
  /** The providers with the name in the address */
  const PROVIDERS = ['google', 'cloudflare', 'bedrock'] as const
  const GATEWAYS: Record<string, ProviderConfig> = {
    'without a gateway': {},
    'with a gateway': { gatewayUrl: GATEWAY, gatewayToken: GATEWAY_TOKEN },
    'over llm.do': { useWebSocket: true, gatewayToken: GATEWAY_TOKEN },
  }

  for (const [title, config] of Object.entries(GATEWAYS)) {
    it.each(PROVIDERS)(`sends nothing to %s ${title}`, async (provider) => {
      vi.stubGlobal('WebSocket', StubWebSocket)
      const registry = await createRegistry(config)
      const prompt = [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }]
      const calls: ((id: `${string}:${string}`) => unknown)[] = [
        async (id) => ((await registry.languageModel(id)) as any).doGenerate({ prompt }),
        async (id) => (registry.textEmbeddingModel(id) as any).doEmbed({ values: ['Hello'] }),
        async (id) =>
          (registry.imageModel(id) as any).doGenerate({ prompt: 'x', n: 1, providerOptions: {} }),
      ]
      for (const name of NAMES) {
        for (const ask of calls) await expect(ask(`${provider}:${name}`)).rejects.toThrow()
        await expect(calls[0]!(`${provider}:${name}`)).rejects.toThrow('is not the name of a model')
      }
      expect(sent).toEqual([])
    })
  }

  it('sends nothing without the registry', async () => {
    for (const name of NAMES) {
      const message = 'is not the name of a model'
      await expect(async () =>
        (cloudflareEmbedding(name) as any).doEmbed({ values: ['Hello'] })
      ).rejects.toThrow(message)
      await expect(cloudflareLanguageModel(name)).rejects.toThrow(message)
      for (const id of [`google:${name}`, `cloudflare:${name}`, `bedrock:${name}`, `@cf/${name}`]) {
        await expect(model(id)).rejects.toThrow(message)
        const service = new ProviderServiceCore({
          ...KEYS,
          CLOUDFLARE_ACCOUNT_ID: 'account',
        } as never)
        await expect(service.model(id)).rejects.toThrow(message)
      }
      for (const id of [`google:${name}`, `cloudflare:${name}`, `@cf/${name}`]) {
        const run = vi.fn()
        for (const AI of [undefined, { run }]) {
          const service = new ProviderServiceCore({ ...KEYS, AI } as never)
          await expect(service.embeddingModel(id)).rejects.toThrow(message)
        }
        expect(run).not.toHaveBeenCalled()
      }
    }
    expect(sent).toEqual([])
  })
})

it('sends no key to an address outside of the base address', async () => {
  const base = 'https://gateway.test/v1/account/name/google'
  const fetchUnderBase = fetchUnder(base)
  await fetchUnderBase(`${base}/models/x`)
  await fetchUnderBase(new Request(`${base}/models/x`))
  expect(sent).toHaveLength(2)
  for (const address of [`${base}/../../other/x`, 'https://other.test/v1/account/name/google/x']) {
    for (const input of [address, new URL(address), new Request(address)]) {
      await expect(fetchUnderBase(input)).rejects.toThrow('no request was sent')
    }
  }
  expect(sent).toHaveLength(2)
})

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

    // Other ways to write the same host
    it.each([
      'http://gateway.ai.cloudflare.com',
      'https://gateway.ai.cloudflare.com.',
      'https://gateway.ai.cloudflare.com:8443',
      'https://GATEWAY.ai.cloudflare.com',
    ])('the token stays in its account at %s', async (origin) => {
      const { host } = new URL(origin)
      const config = { gatewayUrl: `${origin}/v1/account-2/name`, gatewayToken: GATEWAY_TOKEN }
      const ask = async (account: string) => {
        sent = []
        const openai = `${origin}/v1/${account}/other/openai`
        await call('openai', 'chat', { ...config, baseUrls: { openai } })
        return destinations()
      }
      expect(await ask('account-3')).toEqual([`OPENAI_API_KEY > ${host}`])
      expect(await ask('account-2')).toEqual([`GATEWAY_TOKEN > ${host}`])

      sent = []
      await call('cloudflare', 'embedding', config)
      expect(destinations()).toEqual(['CLOUDFLARE_API_TOKEN > api.cloudflare.com'])
    })

    it.each([
      ['http://gateway.ai.cloudflare.com', 'https://gateway.ai.cloudflare.com'],
      ['https://gateway.ai.cloudflare.com:8443', 'https://gateway.ai.cloudflare.com'],
    ])('the token goes to no other port or scheme: %s', async (origin, gateway) => {
      await call('openai', 'chat', {
        gatewayUrl: `${gateway}/v1/account/name`,
        gatewayToken: GATEWAY_TOKEN,
        baseUrls: { openai: `${origin}/v1/account/name/openai` },
      })
      expect(destinations()).toEqual([`OPENAI_API_KEY > ${new URL(origin).host}`])
    })

    it('an embedding of Workers AI does not go to a gateway without a readable account', async () => {
      const gatewayUrl = 'https://gateway.ai.cloudflare.com//v1/account-2/name'
      await call('cloudflare', 'embedding', { gatewayUrl, gatewayToken: GATEWAY_TOKEN })
      expect(destinations()).toEqual(['CLOUDFLARE_API_TOKEN > api.cloudflare.com'])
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
