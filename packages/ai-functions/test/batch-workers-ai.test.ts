/** Which provider behind the AI Gateway a batch asks, by the name of the model */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createBatch } from '../src/batch-queue.js'
import { configureCloudflare } from '../src/batch/cloudflare.js'

const fetched = vi.fn()
beforeEach(() => {
  configureCloudflare({ accountId: 'a', gatewayId: 'g', apiToken: 'test' })
  fetched.mockReset()
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    fetched(url, JSON.parse(String(init.body)).model)
    return Response.json({ choices: [{ message: { content: 'x' }, finish_reason: 'stop' }] })
  })
})
afterEach(() => vi.unstubAllGlobals())

const submit = async (model: string) => {
  const batch = createBatch({ provider: 'cloudflare', model })
  batch.add('Hi')
  await (
    await batch.submit()
  ).completion
}
const GATEWAY = 'https://gateway.ai.cloudflare.com/v1/a/g'

it.each([
  ['@cf/openai/gpt-oss-120b', '@cf/openai/gpt-oss-120b'],
  ['@hf/nousresearch/hermes', '@hf/nousresearch/hermes'],
  ['workers-ai/@cf/meta/x', '@cf/meta/x'],
  ['workers-ai/@hf/meta/x', '@hf/meta/x'],
])('asks Workers AI for %s', async (model, name) => {
  await submit(model)
  expect(fetched.mock.calls).toEqual([[`${GATEWAY}/workers-ai/v1/chat/completions`, name]])
})

it('asks no one for a name that Workers AI does not have', async () => {
  await expect(submit('workers-ai/meta/x')).rejects.toThrow('must have @cf/ or @hf/')
  expect(fetched).not.toHaveBeenCalled()
})

it('still asks OpenAI for other names', async () => {
  await submit('openai/gpt-4o')
  await submit('some-model')
  expect(fetched.mock.calls).toEqual([
    [`${GATEWAY}/openai/chat/completions`, 'gpt-4o'],
    [`${GATEWAY}/openai/chat/completions`, 'some-model'],
  ])
})
