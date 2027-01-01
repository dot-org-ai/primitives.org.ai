/** The system prompt, in the form that each family of models on Bedrock wants */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  bedrockFlexAdapter,
  configureAWSBedrock,
  createBedrockBatchJob,
} from '../src/batch/bedrock.js'

const keys = { region: 'us-east-1', s3Bucket: 'b', accessKeyId: 'test', secretAccessKey: 'test' }
let body: Record<string, any>
let url: string
beforeEach(() => {
  vi.stubGlobal('fetch', async (to: string, init: RequestInit) => {
    url = to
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
  ...[
    'anthropic.claude-sonnet-4-5-v1:0',
    'arn:aws:bedrock:us-east-1:1:inference-profile/us.anthropic.claude-sonnet-4-5-v1:0',
  ].map(
    (model) =>
      [
        model,
        {
          anthropic_version: 'bedrock-2023-05-31',
          system: 'Be brief',
          messages: [{ role: 'user', content: 'Hi' }],
        },
        { messages: [{ role: 'user', content: 'Hi' }] },
      ] as const
  ),
  ...[
    'openai.gpt-oss-120b-1:0',
    'us.deepseek.r1-v1:0',
    'deepseek.v3.2',
    'qwen.qwen3-32b-v1:0',
    'google.gemma-3-27b-it',
    'mistral.mistral-large-2407-v1:0',
    'mistral.mistral-large-3-675b-instruct',
    'us.mistral.pixtral-large-2502-v1:0',
    'mistral.ministral-3-8b-instruct',
    'global.amazon.ergo-1.0',
    'zai.glm-4.7',
    // Does not tell the family, so it can be Claude too
    'arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/abc123',
  ].map((model) => {
    const body = {
      messages: [{ role: 'user', content: [{ text: 'Hi' }] }],
      inferenceConfig: { maxTokens: 4096 },
    }
    return [model, { ...body, system: [{ text: 'Be brief' }] }, body] as const
  }),
] as const

/** The API whose form is the same for all models that take messages */
const isConverse = (model: string) =>
  /openai|deepseek|qwen|gemma|2407|large-3|pixtral|ministral|ergo|glm|abc123/.test(model)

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
    expect(url.endsWith(isConverse(model) ? '/converse' : '/invoke')).toBe(true)
    if (isConverse(model)) {
      expect(Object.keys(body).sort()).toEqual(['inferenceConfig', 'messages'])
    }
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
    ['qwen.qwen3-32b-v1:0', 0, () => body['inferenceConfig'].temperature],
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
    // AWS reads the form of the model if the job does not say this
    const job = JSON.parse(send.mock.calls[1]![1].body as string)
    expect(job.modelInvocationType).toBe(isConverse(model) ? 'Converse' : undefined)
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

describe('an answer of Converse', () => {
  const model = 'openai.gpt-oss-20b-1:0'
  const answer = (stopReason: string, content: object[]) => {
    const usage = { inputTokens: 3, outputTokens: 5, totalTokens: 8 }
    const message = { role: 'assistant', content }
    vi.stubGlobal('fetch', async () => Response.json({ output: { message }, stopReason, usage }))
    return bedrockFlexAdapter.submitFlex([{ id: '1', prompt: 'Hi', status: 'pending' }], { model })
  }
  const reasoning = { reasoningContent: { reasoningText: { text: 'Hm' } } }

  it('has its text without the reasoning, and its usage', async () => {
    expect(await answer('end_turn', [reasoning, { text: 'Hello' }])).toMatchObject([
      {
        status: 'completed',
        result: 'Hello',
        usage: { promptTokens: 3, completionTokens: 5, totalTokens: 8 },
      },
    ])
  })

  it('fails when it was cut off, or has only reasoning', async () => {
    const [cut] = await answer('max_tokens', [reasoning, { text: 'Hel' }])
    expect(cut).toMatchObject({ status: 'failed', cutOff: 'length' })
    expect(cut!.error).toContain('maxTokens: 4096')
    const [none] = await answer('content_filtered', [reasoning])
    expect(none).toMatchObject({ status: 'failed' })
  })
})
