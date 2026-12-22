import { afterEach, expect, it, vi } from 'vitest'
import { bedrockFlexAdapter, configureAWSBedrock } from '../src/batch/bedrock.js'

afterEach(() => vi.unstubAllGlobals())

it('signs Bedrock requests, with the host that AWS requires in a signature', async () => {
  const request = vi.fn(async (_url: string, _init: { headers: Headers }) =>
    Response.json({ content: [{ type: 'text', text: 'hello' }] })
  )
  vi.stubGlobal('fetch', request)
  vi.stubEnv('AI_GATEWAY_URL', '')
  configureAWSBedrock({
    region: 'us-east-1',
    accessKeyId: 'test-id',
    secretAccessKey: 'test-key',
    s3Bucket: 'test-bucket',
  })

  const [result] = await bedrockFlexAdapter.submitFlex([{ id: 'a', prompt: 'hi' }], {})

  expect(result).toMatchObject({ status: 'completed', result: 'hello' })
  const authorization = request.mock.calls[0]![1].headers.get('authorization')
  expect(authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=test-id\/\d{8}\/us-east-1\/bedrock\//)
  expect(authorization).toMatch(/SignedHeaders=[^,]*\bhost;/)
})
