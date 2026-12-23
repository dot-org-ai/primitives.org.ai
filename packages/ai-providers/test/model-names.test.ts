/** Which names of models are refused before a request. The keys are made up, and `fetch` is a stub. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createOpenAI } from '@ai-sdk/openai'
import { list } from 'language-models'
import { cloudflareEmbedding, cloudflareLanguageModel } from '../src/providers/cloudflare.js'
import { createRegistry, model, type ProviderConfig } from '../src/registry.js'
import { ProviderServiceCore } from '../src/worker.js'

const REFUSED = ['..', 'x/./y', 'x/../y', 'x/.. ', 'x\\y', 'x?y', 'x#y', 'x%2Fy', 'x/\n/y']
const MESSAGE = 'is not the name of a model'
/** The providers with the name in the address */
const PROVIDERS = ['google', 'cloudflare', 'bedrock'] as const
/** Names on a server with a custom base URL, which gets them only in the body */
const PATHS = ['./models/llama', '../llama', 'C:\\models\\x.gguf', 'model#deployment', 'x?y%2F']
const env = {
  OPENAI_API_KEY: 'made-up',
  ANTHROPIC_API_KEY: 'made-up',
  GOOGLE_GENERATIVE_AI_API_KEY: 'made-up',
  OPENROUTER_API_KEY: 'made-up',
  CLOUDFLARE_ACCOUNT_ID: 'account',
  CLOUDFLARE_API_TOKEN: 'made-up',
  AWS_ACCESS_KEY_ID: 'made-up',
  AWS_SECRET_ACCESS_KEY: 'made-up',
}
const GATEWAY = { gatewayUrl: 'https://gateway.test/v1/account/name', gatewayToken: 'made-up' }
const prompt = [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }]
const fetchMock = vi.fn<unknown[], Promise<Response>>()

beforeEach(() => {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  for (const name of ['AI_GATEWAY_URL', 'AI_GATEWAY_TOKEN', 'CLOUDFLARE_AI_GATEWAY']) {
    vi.stubEnv(name, '')
  }
  fetchMock.mockReset()
  fetchMock.mockImplementation(async () => Response.json({ error: 'stub' }, { status: 400 }))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe.each<[string, ProviderConfig]>([
  ['without a gateway', {}],
  ['with a gateway', GATEWAY],
])('%s', (_, config) => {
  it.each(PROVIDERS)('%s gets no request for a name that is not one', async (provider) => {
    const registry = await createRegistry(config)
    for (const name of REFUSED) {
      const id = `${provider}:${name}` as const
      const chat = async () => ((await registry.languageModel(id)) as any).doGenerate({ prompt })
      await expect(chat()).rejects.toThrow(MESSAGE)
      const embed = async () => (registry.textEmbeddingModel(id) as any).doEmbed({ values: ['Hi'] })
      await expect(embed()).rejects.toThrow()
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

it('no other way in takes such a name', async () => {
  const run = vi.fn()
  const service = new ProviderServiceCore({ ...env } as never)
  const withBinding = new ProviderServiceCore({ ...env, AI: { run } } as never)
  for (const name of REFUSED) {
    const embed = async () => (cloudflareEmbedding(name) as any).doEmbed({ values: ['Hi'] })
    await expect(embed()).rejects.toThrow(MESSAGE)
    await expect(cloudflareLanguageModel(name)).rejects.toThrow(MESSAGE)
    for (const id of [`google:${name}`, `bedrock:${name}`]) {
      await expect(model(id)).rejects.toThrow(MESSAGE)
      await expect(service.model(id)).rejects.toThrow(MESSAGE)
    }
    await expect(model(`cloudflare:${name}`)).rejects.toThrow(MESSAGE)
    for (const id of [`google:${name}`, `cloudflare:${name}`]) {
      await expect(service.embeddingModel(id)).rejects.toThrow(MESSAGE)
      await expect(withBinding.embeddingModel(id)).rejects.toThrow(MESSAGE)
    }
  }
  expect(fetchMock).not.toHaveBeenCalled()
  expect(run).not.toHaveBeenCalled()
})

/** The address of the only request, and the name of the model in its body */
async function sentBy(ask: Promise<unknown>): Promise<[string, unknown]> {
  await ask.catch(() => undefined)
  expect(fetchMock).toHaveBeenCalledOnce()
  const [address, { body }] = fetchMock.mock.lastCall as [string, { body: string | FormData }]
  fetchMock.mockClear()
  return [address, typeof body === 'string' ? JSON.parse(body).model : body.get('model')]
}

describe('a name that is only in the body is sent as it is', () => {
  const base = 'https://models.test/v1'
  const image = { prompt: 'x', n: 1, providerOptions: {} }
  const speech = { text: 'Hi', providerOptions: {} }
  const audio = { audio: new Uint8Array(1), mediaType: 'audio/wav', providerOptions: {} }

  it.each(PATHS)('%s', async (name) => {
    const baseUrls = { openai: base, anthropic: base, openrouter: base }
    const registry = (await createRegistry({ baseUrls })) as any
    for (const provider of ['openai', 'openrouter']) {
      const id = `${provider}:${name}`
      const kinds: [string, () => Promise<unknown>][] = [
        ['/responses', () => registry.languageModel(id).doGenerate({ prompt })],
        ['/embeddings', () => registry.textEmbeddingModel(id).doEmbed({ values: ['Hi'] })],
        ['/images/generations', () => registry.imageModel(id).doGenerate(image)],
        ['/audio/speech', () => registry.speechModel(id).doGenerate(speech)],
        ['/audio/transcriptions', () => registry.transcriptionModel(id).doGenerate(audio)],
      ]
      for (const [path, ask] of kinds) {
        expect(await sentBy(ask())).toEqual([base + path, name])
      }
    }
    const messages = registry.languageModel(`anthropic:${name}`).doGenerate({ prompt })
    expect(await sentBy(messages)).toEqual([`${base}/messages`, name])

    // The other two kinds of the SDK, which the registry does not have
    const sdk = createOpenAI({ apiKey: 'made-up', baseURL: base }) as any
    const chat = sdk.chat(name).doGenerate({ prompt })
    expect(await sentBy(chat)).toEqual([`${base}/chat/completions`, name])
    const completion = sdk.completion(name).doGenerate({ prompt })
    expect(await sentBy(completion)).toEqual([`${base}/completions`, name])
  })

  it.each(PATHS)('%s without the registry', async (name) => {
    const openRouter = 'https://openrouter.ai/api/v1/responses'
    const service = new ProviderServiceCore({ ...env } as never)
    for (const id of [name, `openai/${name}`]) {
      for (const from of [model, (id: string) => service.model(id)]) {
        const asked = ((await from(id)) as any).doGenerate({ prompt })
        expect(await sentBy(asked)).toEqual([openRouter, id])
      }
    }
  })
})

it('refuses what is not a text', async () => {
  const registry = await createRegistry()
  const name = { trim: () => 'x', toString: () => 'x' }
  // The registry of the SDK cuts the provider from the start of the text
  const id = { indexOf: () => 6, slice: (from: number) => (from ? name : 'google') }
  expect(() => registry.languageModel(id as never)).toThrow(MESSAGE)
  await expect(cloudflareLanguageModel(name as never)).rejects.toThrow(MESSAGE)
})

it('takes each name of the model list, and the forms of other providers', async () => {
  const registry = await createRegistry()
  const names = list().flatMap(({ id, provider_model_id }) => [id, provider_model_id ?? id])
  expect(names.length).toBeGreaterThan(1000)
  for (const name of [
    ...names,
    '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    'us.anthropic.claude-opus-4-5-20251101-v1:0',
    'arn:aws:bedrock:us-east-1:123456789012:inference-profile/us.amazon.nova-pro-v1:0',
    'ft:gpt-4o-2024-08-06:org::id',
    'tunedModels/my-model_1',
  ]) {
    for (const provider of ['google', 'openrouter', 'bedrock'] as const) {
      expect(registry.languageModel(`${provider}:${name}`)).toMatchObject({ modelId: name })
    }
    expect(registry.textEmbeddingModel(`cloudflare:${name}`)).toMatchObject({ modelId: name })
  }
})
