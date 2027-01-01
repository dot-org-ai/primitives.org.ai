/** Workers AI in the worker: which address gets the call, through which gateway, and with which keys */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ProviderServiceCore } from '../src/worker.js'

const GATEWAY = 'https://gateway.ai.cloudflare.com/v1/account/name'
const REST = 'https://api.cloudflare.com/client/v4/accounts/account/ai'
const TOKEN = 'made-up-gateway-token'
const env = {
  CLOUDFLARE_ACCOUNT_ID: 'account',
  CLOUDFLARE_API_TOKEN: 'made-up-cloudflare',
  AI_GATEWAY_TOKEN: TOKEN,
}

let sent: { url: string; headers: Record<string, string> }[] = []
beforeEach(() => {
  sent = []
  vi.stubEnv('CLOUDFLARE_AI_GATEWAY', undefined as unknown as string)
  vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
    sent.push({ url: String(url), headers: Object.fromEntries(new Headers(init?.headers)) })
    return Response.json({ error: { message: 'stub' } }, { status: 400 })
  })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

/** Asks for a chat or an embedding, and gives the only request */
async function ask(kind: 'chat' | 'embedding', gatewayUrl?: string) {
  sent = []
  const service = new ProviderServiceCore({ ...env, AI_GATEWAY_URL: gatewayUrl } as never)
  const prompt = [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }]
  const answer =
    kind === 'chat'
      ? ((await service.model('@cf/x/y')) as any).doGenerate({ prompt })
      : ((await service.embeddingModel('@cf/x/y')) as any).doEmbed({ values: ['Hello'] })
  await expect(answer).rejects.toThrow('stub')
  expect(sent).toHaveLength(1)
  expect(sent[0]!.headers['authorization']).toBe('Bearer made-up-cloudflare')
  return sent[0]!
}

it.each([GATEWAY, `${GATEWAY}/`])('both kinds go through the gateway %s', async (gatewayUrl) => {
  const chat = await ask('chat', gatewayUrl)
  // The API of Cloudflare takes the name of the gateway, and needs no token of it
  expect(chat.url).toMatch(`${REST}/v1/`)
  expect(chat.headers['cf-aig-gateway-id']).toBe('name')
  expect(JSON.stringify(chat)).not.toContain(TOKEN)

  const embedding = await ask('embedding', gatewayUrl)
  expect(new URL(embedding.url).host).toBe('gateway.ai.cloudflare.com')
  expect(embedding.headers['cf-aig-authorization']).toBe(`Bearer ${TOKEN}`)
})

it.each([undefined, GATEWAY.replace('/account/', '/account-2/')])(
  'both kinds go straight to Workers AI with the gateway %s',
  async (gatewayUrl) => {
    for (const kind of ['chat', 'embedding'] as const) {
      const { url, headers } = await ask(kind, gatewayUrl)
      expect(url.startsWith(REST)).toBe(true)
      expect(headers['cf-aig-gateway-id']).toBeUndefined()
      expect(headers['cf-aig-authorization']).toBeUndefined()
    }
  }
)

it('AI_GATEWAY_URL comes before CLOUDFLARE_AI_GATEWAY for both kinds', async () => {
  vi.stubEnv('CLOUDFLARE_AI_GATEWAY', 'other')
  expect((await ask('chat', GATEWAY)).headers['cf-aig-gateway-id']).toBe('name')
  expect((await ask('embedding', GATEWAY)).url).toContain('/account/name/')
})
