/** Which names of models are refused before a request. The keys are made up, and `fetch` is a stub. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { list } from 'language-models'
import { cloudflareEmbedding, cloudflareLanguageModel } from '../src/providers/cloudflare.js'
import { createRegistry, model, type ProviderConfig } from '../src/registry.js'
import { ProviderServiceCore } from '../src/worker.js'

const REFUSED = ['..', 'x/./y', 'x/../y', 'x/.. ', 'x\\y', 'x?y', 'x#y', 'x%2Fy', 'x/\n/y']
const MESSAGE = 'is not the name of a model'
const PROVIDERS = ['openai', 'anthropic', 'google', 'openrouter', 'cloudflare', 'bedrock'] as const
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
    for (const id of [`google:${name}`, `cloudflare:${name}`, `openai/${name}`]) {
      await expect(model(id)).rejects.toThrow(MESSAGE)
      await expect(service.model(id)).rejects.toThrow(MESSAGE)
    }
    for (const id of [`google:${name}`, `cloudflare:${name}`]) {
      await expect(service.embeddingModel(id)).rejects.toThrow(MESSAGE)
      await expect(withBinding.embeddingModel(id)).rejects.toThrow(MESSAGE)
    }
  }
  expect(fetchMock).not.toHaveBeenCalled()
  expect(run).not.toHaveBeenCalled()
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
