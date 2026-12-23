/** The output limit that a batch sends when the caller gives none. It was 4096 for every model. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createBatch } from '../src/batch-queue.js'
import '../src/batch/anthropic.js'
import {
  bedrockFlexAdapter,
  configureAWSBedrock,
  createBedrockBatchJob,
} from '../src/batch/bedrock.js'
import { configureCloudflare } from '../src/batch/cloudflare.js'

let sent: Array<Record<string, any>>
beforeEach(() => {
  sent = []
  vi.stubEnv('ANTHROPIC_API_KEY', 'test')
  configureCloudflare({ accountId: 'a', gatewayId: 'g', apiToken: 'test' })
  const keys = { accessKeyId: 'test', secretAccessKey: 'test' }
  configureAWSBedrock({ region: 'us-east-1', s3Bucket: 'b', ...keys })
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    if (init.body) sent.push(JSON.parse(String(init.body)))
    return Response.json({
      id: 'b',
      jobArn: 'arn',
      processing_status: 'ended',
      request_counts: { succeeded: 1, errored: 0, canceled: 0, expired: 0, processing: 0 },
      choices: [{ message: { content: 'x' }, finish_reason: 'stop' }],
      content: [{ type: 'text', text: 'x' }],
      stop_reason: 'end_turn',
    })
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

async function submit(provider: 'anthropic' | 'cloudflare', model: string, maxTokens?: number) {
  const batch = createBatch({ provider, model })
  batch.add('Hi', maxTokens === undefined ? {} : { options: { maxTokens } })
  const { completion } = await batch.submit()
  completion.catch(() => {})
  await vi.waitFor(() => expect(sent.length).toBeGreaterThan(0))
  return (provider === 'anthropic' ? sent[0]!['requests'][0].params : sent[0]!) as {
    max_tokens?: number
  }
}

it.each([
  ['claude-opus-5-6', 128_000],
  ['claude-opus-4-5-20251101', 64_000],
  ['claude-sonnet-4-20250514', 64_000],
  ['claude-sonnet-4-0', 64_000],
  ['claude-opus-4-0', 32_000],
  ['claude-opus-4-1', 32_000],
  ['claude-3-haiku-20240307', 4096],
  ['claude-of-next-year', 4096],
])('sends what %s can give: %i', async (model, limit) => {
  expect((await submit('anthropic', model)).max_tokens).toBe(limit)
  sent = []
  expect((await submit('cloudflare', `anthropic/${model}`)).max_tokens).toBe(limit)
})

it('keeps the limit of the caller', async () => {
  expect((await submit('anthropic', 'claude-opus-5-6', 9)).max_tokens).toBe(9)
  sent = []
  expect((await submit('cloudflare', 'openai/gpt-4o', 9)).max_tokens).toBe(9)
})

it('leaves the limit to OpenAI behind the gateway, but not to Workers AI, whose default is low', async () => {
  expect(await submit('cloudflare', 'openai/gpt-5')).not.toHaveProperty('max_tokens')
  sent = []
  const llama = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
  expect((await submit('cloudflare', llama)).max_tokens).toBe(4096)
})

it('uses the limit in a job of Bedrock, but not in single calls, where it would use up the quota', async () => {
  const model = 'us.anthropic.claude-opus-4-1-20250805-v1:0'
  const item = { id: '1', prompt: 'Hi', status: 'pending' as const }
  await createBedrockBatchJob([item], model, { jobName: 'job', roleArn: 'arn:role' })
  expect(sent[0]!['modelInput'].max_tokens).toBe(32_000)
  sent = []
  await bedrockFlexAdapter.submitFlex([item], { model })
  expect(sent[0]!['max_tokens']).toBe(4096)
})
