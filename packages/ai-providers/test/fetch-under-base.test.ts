/**
 * The second line of defence: the `fetch` that each SDK gets sends nothing outside of its base
 * address. The names of models are checked before, so only a stub of the SDK can ask for that. The
 * keys are made up.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cloudflareLanguageModel } from '../src/providers/cloudflare.js'
import { createRegistry, type ProviderConfig, type ProviderId } from '../src/registry.js'

const { settings } = vi.hoisted(() => ({
  settings: [] as { fetch: typeof fetch; baseURL?: string }[],
}))
const stub = vi.hoisted(() => (options: (typeof settings)[number]) => {
  settings.push(options)
  return Object.assign(() => ({}), { languageModel: () => ({}) })
})
vi.mock('@ai-sdk/openai', () => ({ createOpenAI: stub }))
vi.mock('@ai-sdk/anthropic', () => ({ createAnthropic: stub }))
vi.mock('@ai-sdk/google', () => ({ createGoogleGenerativeAI: stub }))
vi.mock('@ai-sdk/amazon-bedrock', () => ({ createAmazonBedrock: stub }))

const KEY = 'made-up'
const HOST = 'https://gateway.test/v1/account'
const GATEWAY: ProviderConfig = { gatewayUrl: `${HOST}/name`, gatewayToken: KEY }
const AMAZON = 'https://bedrock-runtime.us-east-1.amazonaws.com'
const send = vi.fn(async (..._args: unknown[]) => new Response('{}'))

beforeEach(() => {
  settings.length = 0
  send.mockClear()
  vi.stubGlobal('fetch', send)
  for (const name of ['AI_GATEWAY_URL', 'AI_GATEWAY_TOKEN', 'CLOUDFLARE_AI_GATEWAY']) {
    vi.stubEnv(name, '')
  }
  for (const name of ['OPENAI_BASE_URL', 'ANTHROPIC_BASE_URL', 'AWS_REGION']) vi.stubEnv(name, '')
  vi.stubEnv('AWS_BEARER_TOKEN_BEDROCK', '')
  vi.stubEnv('AWS_ACCESS_KEY_ID', KEY)
  vi.stubEnv('AWS_SECRET_ACCESS_KEY', KEY)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

/** The only SDK that was set up sends a request under `base`, and none to the other addresses */
async function expectOnlyUnder(base: string, others: string[]) {
  expect(settings).toHaveLength(1)
  const { fetch } = settings[0]!
  await fetch(`${base}/x`, { method: 'POST', body: '{}' })
  expect(send).toHaveBeenCalledOnce()
  for (const address of others) {
    await expect(fetch(address, { method: 'POST', body: '{}' })).rejects.toThrow(
      'is not under the base URL'
    )
  }
  expect(send).toHaveBeenCalledOnce()
}

const keys: ProviderConfig = {
  openaiApiKey: KEY,
  anthropicApiKey: KEY,
  googleApiKey: KEY,
  openrouterApiKey: KEY,
}

it.each<[ProviderId, string]>([
  ['openai', 'https://api.openai.com/v1'],
  ['anthropic', 'https://api.anthropic.com/v1'],
  ['google', 'https://generativelanguage.googleapis.com/v1beta'],
  ['openrouter', 'https://openrouter.ai/api/v1'],
  ['bedrock', AMAZON],
])('%s without a gateway', async (provider, base) => {
  await createRegistry(keys, { providers: [provider] })
  await expectOnlyUnder(base, ['https://other.test/x'])
})

it.each<ProviderId>(['openai', 'anthropic', 'google', 'openrouter', 'bedrock'])(
  '%s with a gateway',
  async (provider) => {
    await createRegistry(GATEWAY, { providers: [provider] })
    const base = settings[0]?.baseURL
    expect(base).toContain(`${HOST}/name/`)
    await expectOnlyUnder(base!, [`${HOST}/other/x`, `${base}/../../../other/x`])
  }
)

it('bedrock with a bearer token, which goes to no gateway', async () => {
  vi.stubEnv('AWS_BEARER_TOKEN_BEDROCK', KEY)
  await createRegistry(GATEWAY, { providers: ['bedrock'] })
  await expectOnlyUnder(AMAZON, ['https://other.test/x', `${HOST}/name/aws-bedrock/x`])
})

it.each([
  ['', 'https://api.cloudflare.com/client/v4/accounts/account/ai/v1'],
  ['name', 'https://gateway.ai.cloudflare.com/v1/account/name/workers-ai/v1'],
])('a language model of Cloudflare with the gateway "%s"', async (gateway, base) => {
  await cloudflareLanguageModel('@cf/meta/x', {
    accountId: 'account',
    apiToken: KEY,
    ...(gateway && { gateway, gatewayToken: KEY }),
  })
  await expectOnlyUnder(base, [`${base}/../../../other/x`, 'https://other.test/x'])
})
