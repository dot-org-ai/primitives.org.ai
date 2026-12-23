/** Which names of models a batch refuses. The keys are made up, and `fetch` is a stub. */
import { readFile } from 'node:fs/promises'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { list } from 'language-models'
import { bedrockAdapter, bedrockFlexAdapter, configureAWSBedrock } from '../src/batch/bedrock.js'
import { configureGoogleGenAI, googleAdapter, googleFlexAdapter } from '../src/batch/google.js'
import type { BatchItem } from '../src/index.js'

const items: BatchItem[] = [{ id: 'a', prompt: 'a', status: 'pending' }]
const REFUSED = ['..', 'x/./y', 'x/../y', 'x/.. ', 'x\\y', 'x?y', 'x#y', 'x%2Fy', 'x/\n/y']
const fetchMock = vi.fn<unknown[], Promise<Response>>()

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation(async () => new Response('stub', { status: 400 }))
  vi.stubGlobal('fetch', fetchMock)
  configureGoogleGenAI({ apiKey: 'made-up' })
  configureAWSBedrock({ accessKeyId: 'id', secretAccessKey: 'made-up', s3Bucket: 'made-up' })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it.each(['', 'https://gateway.test/v1/account/name'])(
  'sends nothing for a name that is not one, with the gateway "%s"',
  async (gateway) => {
    vi.stubEnv('AI_GATEWAY_URL', gateway)
    vi.stubEnv('AI_GATEWAY_TOKEN', gateway && 'made-up')
    for (const model of REFUSED) {
      for (const adapter of [googleAdapter, bedrockAdapter]) {
        await expect(adapter.submit(items, { model })).rejects.toThrow('is not the name of a model')
      }
      for (const adapter of [googleFlexAdapter, bedrockFlexAdapter]) {
        const answer = adapter.submitFlex(items, { model })
        await expect(answer).rejects.toThrow('is not the name of a model')
      }
    }
    expect(fetchMock).not.toHaveBeenCalled()
  }
)

it('refuses what is not a text', async () => {
  const model = { trim: () => 'x', toString: () => 'x' } as never
  const message = 'is not the name of a model'
  for (const adapter of [googleAdapter, bedrockAdapter]) {
    await expect(adapter.submit(items, { model })).rejects.toThrow(message)
  }
  for (const adapter of [googleFlexAdapter, bedrockFlexAdapter]) {
    await expect(adapter.submitFlex(items, { model })).rejects.toThrow(message)
  }
  expect(fetchMock).not.toHaveBeenCalled()
})

it('takes each name of the model list', async () => {
  for (const { id, provider_model_id } of list()) {
    for (const model of [id, provider_model_id ?? id])
      await googleFlexAdapter.submitFlex(items, { model })
  }
  expect(fetchMock.mock.calls.length).toBe(list().length * 2)
})

// They have no shared package for it that would not get a new export
it('the packages have the same check', async () => {
  const read = (name: string) =>
    readFile(new URL(`../../${name}/src/model-name.ts`, import.meta.url), 'utf8')
  const check = await read('ai-functions')
  expect(await read('ai-providers')).toBe(check)
  expect(await read('digital-workers')).toBe(check)
})
