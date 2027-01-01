/** The second line of defence of the Cloudflare embeddings, so the check of the name is off. */
import { afterEach, expect, it, vi } from 'vitest'
import { cloudflareEmbedding } from '../src/providers/cloudflare.js'
import { createRegistry } from '../src/registry.js'

vi.mock('language-models/addresses', async (original) => ({
  ...(await original<object>()),
  checkModelName: (name: string) => name,
}))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('sends nothing to an address outside of the base address', async () => {
  const send = vi.fn(async () => new Response('stub', { status: 400 }))
  vi.stubGlobal('fetch', send)
  vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'account')
  vi.stubEnv('CLOUDFLARE_API_TOKEN', 'made-up')
  const config = { accountId: 'account', apiToken: 'made-up' }
  const registry = await createRegistry(
    { gatewayUrl: 'https://gateway.test/v1/account/name', gatewayToken: 'made-up' },
    { providers: ['cloudflare'] }
  )
  const models: ((name: string) => unknown)[] = [
    (name) => cloudflareEmbedding(name, config),
    (name) => cloudflareEmbedding(name, { ...config, gateway: 'name', gatewayToken: 'made-up' }),
    (name) => registry.textEmbeddingModel(`cloudflare:${name}`),
  ]
  const ask = async (create: (typeof models)[number], name: string) =>
    (create(name) as any).doEmbed({ values: ['Hi'] })
  for (const create of models) {
    await expect(ask(create, '../../x')).rejects.toThrow('is not under the base URL')
    expect(send).not.toHaveBeenCalled()
    await expect(ask(create, 'x')).rejects.toThrow('400')
    expect(send).toHaveBeenCalledOnce()
    send.mockClear()
  }
})
