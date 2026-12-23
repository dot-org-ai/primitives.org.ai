/** The second line of defence of the batches, so the check of the name is off. The keys are made up. */
import { afterEach, expect, it, vi } from 'vitest'
import { bedrockFlexAdapter, configureAWSBedrock } from '../src/batch/bedrock.js'
import { configureGoogleGenAI, googleFlexAdapter } from '../src/batch/google.js'
import type { BatchItem } from '../src/index.js'

vi.mock('language-models/addresses', async (original) => ({
  ...(await original<object>()),
  checkModelName: (name: string) => name,
}))

const items: BatchItem[] = [{ id: 'a', prompt: 'a', status: 'pending' }]

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it.each(['', 'https://gateway.test/v1/account/name'])(
  'sends nothing to an address outside of the base address, with the gateway "%s"',
  async (gateway) => {
    const send = vi.fn(async () => new Response('stub', { status: 400 }))
    vi.stubGlobal('fetch', send)
    vi.stubEnv('AI_GATEWAY_URL', gateway)
    vi.stubEnv('AI_GATEWAY_TOKEN', gateway && 'made-up')
    configureGoogleGenAI({ apiKey: 'made-up' })
    configureAWSBedrock({ accessKeyId: 'id', secretAccessKey: 'made-up', s3Bucket: 'made-up' })
    const ask = async (adapter: typeof googleFlexAdapter, model: string) => {
      const [result] = await adapter.submitFlex(items, { model })
      return result?.error
    }
    for (const [adapter, model] of [
      [googleFlexAdapter, '../../../../../x'],
      [bedrockFlexAdapter, '..'],
    ] as const) {
      expect(await ask(adapter, model)).toContain('is not under the base URL')
      expect(send).not.toHaveBeenCalled()
      expect(await ask(adapter, 'some-model')).toContain('400')
      expect(send).toHaveBeenCalledOnce()
      send.mockClear()
    }
  }
)
