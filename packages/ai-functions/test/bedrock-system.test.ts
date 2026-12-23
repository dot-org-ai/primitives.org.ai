/** The system prompt, in the form that each family of models on Bedrock wants */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bedrockFlexAdapter, configureAWSBedrock } from '../src/batch/bedrock.js'

const keys = { region: 'us-east-1', s3Bucket: 'b', accessKeyId: 'test', secretAccessKey: 'test' }
let body: Record<string, any>
beforeEach(() => {
  vi.stubGlobal('fetch', async (_url: unknown, init: RequestInit) => {
    body = JSON.parse(init.body as string)
    return Response.json({ generation: 'x', stop_reason: 'stop' })
  })
})
afterEach(() => vi.unstubAllGlobals())
const send = (model: string, system?: string) =>
  bedrockFlexAdapter.submitFlex(
    [{ id: '1', prompt: 'Hi', status: 'pending', options: system ? { system } : {} }],
    { model }
  )

const LLAMA =
  '<|begin_of_text|><|start_header_id|>system<|end_header_id|>\n\nBe brief<|eot_id|>' +
  '<|start_header_id|>user<|end_header_id|>\n\nHi<|eot_id|>' +
  '<|start_header_id|>assistant<|end_header_id|>\n\n'

const cases = [
  ['amazon.titan-text-express-v1', { inputText: 'Be brief\n\nHi' }, { inputText: 'Hi' }],
  ['meta.llama3-70b-instruct-v1:0', { prompt: LLAMA }, { prompt: 'Hi' }],
  [
    'mistral.mistral-large-2402-v1:0',
    { prompt: '<s>[INST] Be brief\n\nHi [/INST]' },
    { prompt: '<s>[INST] Hi [/INST]' },
  ],
  ...['amazon.nova-pro-v1:0', 'us.amazon.nova-2-lite-v1:0'].map((model) => {
    const body = {
      schemaVersion: 'messages-v1',
      messages: [{ role: 'user', content: [{ text: 'Hi' }] }],
      inferenceConfig: { maxTokens: 4096 },
    }
    return [model, { ...body, system: [{ text: 'Be brief' }] }, body] as const
  }),
  ...['anthropic.claude-sonnet-4-5-v1:0', 'arn:aws:bedrock:us-east-1:1:inference-profile/x'].map(
    (model) =>
      [
        model,
        { system: 'Be brief', messages: [{ role: 'user', content: 'Hi' }] },
        { messages: [{ role: 'user', content: 'Hi' }] },
      ] as const
  ),
] as const

// The settings of the gateway stay, so it comes last
describe.each([
  ['direct', {}],
  ['gateway', { gatewayUrl: 'https://gateway.test', gatewayToken: 'test' }],
])('%s', (_name, gateway) => {
  it.each(cases)('%s', async (model, withSystem, without) => {
    configureAWSBedrock({ ...keys, ...gateway })
    await send(model, 'Be brief')
    expect(body).toMatchObject(withSystem)
    await send(model)
    expect(body).toMatchObject(without)
    expect(body).not.toHaveProperty('system')
  })
})
