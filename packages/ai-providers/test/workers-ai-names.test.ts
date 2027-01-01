/** Each form of a name on Workers AI reaches Cloudflare, not OpenRouter */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cloudflareEmbedding, cloudflareLanguageModel } from '../src/providers/cloudflare.js'
import { configureRegistry, embeddingModel, model } from '../src/registry.js'
import { ProviderServiceCore } from '../src/worker.js'

const config = { cloudflareAccountId: 'a', cloudflareApiToken: 'test', openrouterApiKey: 'test' }
const env = {
  CLOUDFLARE_ACCOUNT_ID: 'a',
  CLOUDFLARE_API_TOKEN: 'test',
  OPENROUTER_API_KEY: 'test',
}
beforeEach(async () => {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  await configureRegistry(config)
})
afterEach(() => vi.unstubAllEnvs())

/** The address that a model asks, and the name that it sends */
async function asked(found: unknown) {
  const { modelId, config } = found as {
    modelId: string
    config: { url(options: { path: string; modelId: string }): string }
  }
  return [new URL(config.url({ path: '/x', modelId })).host, modelId]
}

const FORMS = ['', 'workers-ai/', 'workers-ai:', 'cloudflare/', 'cloudflare:']

it.each(FORMS)('model() sends %s@cf/… and %s@hf/… to Workers AI', async (prefix) => {
  for (const name of ['@cf/openai/gpt-oss-120b', '@hf/nousresearch/hermes']) {
    const expected = ['api.cloudflare.com', name]
    expect(await asked(await model(prefix + name))).toEqual(expected)
    const service = new ProviderServiceCore(env as never)
    expect(await asked(await service.model(prefix + name))).toEqual(expected)
  }
})

it.each(FORMS)('embeddingModel() knows %s@cf/…', async (prefix) => {
  const name = '@cf/baai/bge-m3'
  const expected = { provider: 'cloudflare', modelId: name }
  expect(await embeddingModel(prefix + name)).toMatchObject(expected)
  for (const AI of [undefined, { run: vi.fn() }]) {
    const service = new ProviderServiceCore({ ...env, AI } as never)
    expect(await service.embeddingModel(prefix + name)).toMatchObject(expected)
  }
})

it('takes the prefix of the gateway off for the models of Cloudflare', async () => {
  expect(await cloudflareLanguageModel('workers-ai/@cf/x/y')).toMatchObject({ modelId: '@cf/x/y' })
  expect(cloudflareEmbedding('workers-ai/@cf/x/y')).toMatchObject({ modelId: '@cf/x/y' })
  // Its API also has the models of others
  expect(await cloudflareLanguageModel('openai/gpt-5')).toMatchObject({ modelId: 'openai/gpt-5' })
})

it('refuses a name that Workers AI does not have', async () => {
  const service = new ProviderServiceCore(env as never)
  for (const ask of [model, embeddingModel, service.model.bind(service)])
    await expect(ask('workers-ai/meta/x')).rejects.toThrow('must have @cf/ or @hf/')
})
