/** The system prompt, in the form that each family of models on Bedrock wants */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  bedrockFlexAdapter,
  configureAWSBedrock,
  createBedrockBatchJob,
} from '../src/batch/bedrock.js'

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
      ...(!model.includes('nova-2') && { schemaVersion: 'messages-v1' }),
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

describe('limits and temperature', () => {
  const options = (model: string, options: object) =>
    bedrockFlexAdapter.submitFlex([{ id: '1', prompt: 'Hi', status: 'pending', options }], {
      model,
    })

  it.each([
    ['meta.llama3-70b-instruct-v1:0', 2048, () => body['max_gen_len']],
    ['amazon.titan-text-premier-v1:0', 3072, () => body['textGenerationConfig'].maxTokenCount],
    ['amazon.titan-text-express-v1', 4096, () => body['textGenerationConfig'].maxTokenCount],
  ])('%s gets at most %s tokens by default', async (model, most, sent) => {
    await options(model, {})
    expect(sent()).toBe(most)
    await options(model, { maxTokens: 9 })
    expect(sent()).toBe(9)
    await options(model, { maxTokens: 5000 })
    expect(sent()).toBe(most === 4096 ? 5000 : most)
  })

  it('names the limit that was sent when an answer is cut off', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ generation: 'x', stop_reason: 'length' }))
    const [result] = await options('meta.llama3-70b-instruct-v1:0', { maxTokens: 5000 })
    expect(result!.error).toContain('maxTokens: 2048')
  })

  it.each([
    ['amazon.titan-text-express-v1', 0, () => body['textGenerationConfig'].temperature],
    ['meta.llama3-70b-instruct-v1:0', 0, () => body['temperature']],
    ['mistral.mistral-large-2402-v1:0', 0, () => body['temperature']],
    ['amazon.nova-pro-v1:0', 0.00001, () => body['inferenceConfig'].temperature],
  ])('%s keeps a temperature of 0 as %s', async (model, least, sent) => {
    await options(model, { temperature: 0 })
    expect(sent()).toBe(least)
  })
})

describe('a batch job through S3', () => {
  /** What the job reads for this item */
  async function inputOf(model: string, options: Record<string, unknown>, more = {}) {
    configureAWSBedrock(keys)
    const send = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ jobArn: 'arn' }))
    vi.stubGlobal('fetch', send)
    const item = { id: '1', prompt: 'Hi', status: 'pending' as const, options, ...more }
    await createBedrockBatchJob([item], model, { jobName: 'job', roleArn: 'arn:role' })
    const { recordId, modelInput } = JSON.parse(send.mock.calls[0]![1].body as string)
    expect(recordId).toBe('1')
    return modelInput
  }

  it.each(cases)('has the form of %s', async (model, withSystem, without) => {
    expect(await inputOf(model, { system: 'Be brief' })).toMatchObject(withSystem)
    const input = await inputOf(model, {})
    expect(input).toMatchObject(without)
    expect(input).not.toHaveProperty('system')
  })

  it.each(cases)('has the same input as a single call: %s', async (model) => {
    const options = { system: 'Be brief', maxTokens: 9000, temperature: 0 }
    const more = { schema: { name: 'A name' } }
    const input = await inputOf(model, options, more)
    vi.stubGlobal('fetch', async (_url: unknown, init: RequestInit) => {
      body = JSON.parse(init.body as string)
      return Response.json({ generation: '{}', stop_reason: 'stop' })
    })
    const item = { id: '1', prompt: 'Hi', status: 'pending' as const, options, ...more }
    await bedrockFlexAdapter.submitFlex([item], { model })
    expect(input).toEqual(body)
  })
})
