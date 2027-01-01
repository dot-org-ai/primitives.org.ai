/** Which key reaches which host. The keys are made up, and `fetch` is a stub. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { anthropicAdapter, configureAnthropic } from '../src/batch/anthropic.js'
import {
  bedrockAdapter,
  bedrockFlexAdapter,
  configureAWSBedrock,
  createBedrockBatchJob,
} from '../src/batch/bedrock.js'
import { cloudflareAdapter, configureCloudflare } from '../src/batch/cloudflare.js'
import { configureGoogleGenAI, googleAdapter, googleFlexAdapter } from '../src/batch/google.js'
import { configureOpenAI, openaiAdapter, openaiFlexAdapter } from '../src/batch/openai.js'
import { LocalJobStore } from '../src/batch/provider.js'
import type { BatchItem } from '../src/index.js'

const KEY = 'made-up-key'
const items: BatchItem[] = [{ id: 'a', prompt: 'a', status: 'pending' }]

const fetchMock = vi.fn<[string, RequestInit?], Promise<Response>>()
/** The requests, each as its address and whether it had the key in a header */
const sent = () =>
  fetchMock.mock.calls.map(([url, init]) => [
    url,
    [...new Headers(init?.headers).values()].includes(KEY),
  ])

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('AI_GATEWAY_URL', '')
  vi.stubEnv('AI_GATEWAY_TOKEN', '')
})

afterEach(() => {
  configureAnthropic({ baseUrl: 'https://api.anthropic.com/v1' })
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('Google gets the key in a header, and not in the address', async () => {
  configureGoogleGenAI({ apiKey: KEY })
  fetchMock.mockImplementation(async () =>
    Response.json({ candidates: [{ content: { parts: [{ text: 'hi' }] }, finishReason: 'STOP' }] })
  )
  expect(await googleFlexAdapter.submitFlex(items, { model: 'some-model' })).toMatchObject([
    { status: 'completed', result: 'hi' },
  ])
  const base = 'https://generativelanguage.googleapis.com/v1beta'
  expect(sent()).toEqual([[`${base}/models/some-model:generateContent`, true]])
  expect(new Headers(fetchMock.mock.calls[0]![1]!.headers).get('x-goog-api-key')).toBe(KEY)
})

describe('the token of AI_GATEWAY_URL', () => {
  const HOST = 'https://gateway.ai.cloudflare.com/v1'

  /** Asks both providers through a gateway from the settings, and gives their errors */
  async function ask(gateway: { gatewayUrl?: string; gatewayToken?: string }) {
    vi.resetModules() // the settings stay in the modules
    const google = await import('../src/batch/google.js')
    const bedrock = await import('../src/batch/bedrock.js')
    google.configureGoogleGenAI({ apiKey: 'made-up-google', ...gateway })
    bedrock.configureAWSBedrock({
      accessKeyId: 'id',
      secretAccessKey: 'made-up',
      s3Bucket: 'made-up',
      ...gateway,
    })
    fetchMock.mockReset()
    fetchMock.mockImplementation(async () => new Response('stub', { status: 400 }))
    const model = 'some-model'
    // Google gives the error of each item, Bedrock throws one for all
    return [
      (await google.googleFlexAdapter.submitFlex(items, { model }))[0]?.error,
      await bedrock.bedrockFlexAdapter.submitFlex(items, { model }).then(
        ([result]) => result?.error,
        (error: Error) => error.message
      ),
    ]
  }
  /** Whether each request had the token */
  const withToken = () =>
    fetchMock.mock.calls.map(([, init]) =>
      new Headers(init?.headers).get('cf-aig-authorization')?.includes(KEY)
    )

  beforeEach(() => {
    vi.stubEnv('AI_GATEWAY_URL', `${HOST}/account/name`)
    vi.stubEnv('AI_GATEWAY_TOKEN', KEY)
  })

  it.each([`${HOST}/account-2/name`, 'https://gateway.test', `${HOST}/account/../account-2/name`])(
    'does not go to the gateway %s of the settings',
    async (gatewayUrl) => {
      const message = 'AI_GATEWAY_TOKEN is for the gateway of AI_GATEWAY_URL'
      const refused = expect.stringContaining(message)
      expect(await ask({ gatewayUrl })).toEqual([refused, refused])
      expect(fetchMock).not.toHaveBeenCalled()

      await ask({ gatewayUrl, gatewayToken: 'made-up-other' })
      expect(withToken()).toEqual([false, false])
    }
  )

  it.each(['gateway.test/v1', 'made-up-address', `${HOST}/`])(
    'does not go anywhere if AI_GATEWAY_URL is only "%s"',
    async (address) => {
      vi.stubEnv('AI_GATEWAY_URL', address)
      for (const settings of [{}, { gatewayUrl: 'https://gateway.test' }]) {
        const errors = await ask(settings)
        for (const error of errors) {
          expect(error).toMatch(/^AI_GATEWAY_URL must be the complete address of a gateway/)
          expect(error).not.toContain(address)
        }
      }
      expect(fetchMock).not.toHaveBeenCalled()
    }
  )

  it('goes to another gateway of the account, and to one of the settings if it is the only one', async () => {
    await ask({ gatewayUrl: `${HOST}/account/other` })
    expect(withToken()).toEqual([true, true])
    vi.stubEnv('AI_GATEWAY_URL', '')
    await ask({ gatewayUrl: 'https://gateway.test' })
    expect(withToken()).toEqual([true, true])
  })
})

it('a batch ID that is not one part of an address gets no request', async () => {
  vi.stubEnv('OPENAI_API_KEY', KEY)
  vi.stubEnv('ANTHROPIC_API_KEY', KEY)
  configureAnthropic({ apiKey: KEY })
  for (const adapter of [openaiAdapter, anthropicAdapter]) {
    const noText = { includes: () => false, toString: () => 'x', size: 1n } as never
    for (const id of [
      '..',
      '../x',
      'x/y',
      'x/../y',
      'x\\y',
      'x?y',
      'x#y',
      'x%2Fy',
      'x\ny',
      noText,
    ]) {
      const message = 'is not the ID of a batch'
      await expect(adapter.getStatus(id)).rejects.toThrow(message)
      await expect(adapter.cancel(id)).rejects.toThrow(message)
      await expect(adapter.getResults(id)).rejects.toThrow(message)
      await expect(adapter.waitForCompletion(id)).rejects.toThrow(message)
    }
    expect(fetchMock).not.toHaveBeenCalled()
    fetchMock.mockImplementation(async () => new Response('stub', { status: 400 }))
    for (const id of ['batch_68a1-x', 'msgbatch_01HkcTjaV5uDC8jWR4ZsDV8d']) {
      await expect(adapter.getStatus(id)).rejects.toThrow('stub')
      expect(fetchMock.mock.lastCall![0]).toMatch(new RegExp(`/batches/${id}$`))
    }
    fetchMock.mockReset()
  }
})

it.each(['./models/llama', '../llama', 'C:\\models\\x.gguf', 'model#deployment', 'x?y%2F'])(
  'OpenAI and Anthropic get %s only in the body, and unchanged',
  async (model) => {
    const base = 'https://models.test/v1'
    configureOpenAI({ apiKey: KEY, baseUrl: base })
    configureAnthropic({ apiKey: KEY, baseUrl: base })
    const requests: [string, string][] = []
    fetchMock.mockImplementation(async (url, init) => {
      const { body } = init!
      const text = body instanceof FormData ? (body.get('file') as File).text() : String(body)
      requests.push([url, await text])
      return url.endsWith('/files')
        ? Response.json({ id: 'file' })
        : new Response('', { status: 400 })
    })
    try {
      await openaiAdapter.submit(items, { model }).catch(() => undefined)
      await openaiFlexAdapter.submitFlex(items, { model })
      await anthropicAdapter.submit(items, { model }).catch(() => undefined)
    } finally {
      configureOpenAI({ baseUrl: 'https://api.openai.com/v1' })
    }
    const [file, batch, flex, anthropic] = requests
    expect(requests.map(([url]) => url.replace(base, ''))).toEqual([
      '/files',
      '/batches',
      '/chat/completions',
      '/messages/batches',
    ])
    expect(JSON.parse(file![1]).body.model).toBe(model)
    expect(batch![1]).toContain('/v1/chat/completions')
    expect(JSON.parse(flex![1]).model).toBe(model)
    expect(JSON.parse(anthropic![1]).requests[0].params.model).toBe(model)
  }
)

describe('a name that would change the address', () => {
  const NAMES = [
    '../../../other/name/x',
    'x/../../y',
    '..',
    'x/%2e%2e/y',
    'x%2Fy',
    'x\\y',
    'x?y',
    'x#y',
  ]

  it.each(['', 'https://gateway.test/v1/account/name'])(
    'with the gateway "%s"',
    async (gateway) => {
      vi.stubEnv('AI_GATEWAY_URL', gateway)
      vi.stubEnv('AI_GATEWAY_TOKEN', gateway && KEY)
      configureGoogleGenAI({ apiKey: KEY })
      configureCloudflare({ accountId: 'account', gatewayId: 'name', apiToken: KEY })
      configureAWSBedrock({ accessKeyId: 'id', secretAccessKey: 'made-up', s3Bucket: 'made-up' })
      const noText = { toString: () => 'x' } as never
      for (const model of [...NAMES, noText]) {
        const message = 'is not the name of a model'
        for (const adapter of [googleAdapter, bedrockAdapter, cloudflareAdapter]) {
          await expect(adapter.submit(items, { model })).rejects.toThrow(message)
        }
        for (const adapter of [googleFlexAdapter, bedrockFlexAdapter]) {
          await expect(adapter.submitFlex(items, { model })).rejects.toThrow(message)
        }
        const options = { jobName: 'job', roleArn: 'arn:role' }
        await expect(createBedrockBatchJob(items, model, options)).rejects.toThrow(message)
      }
      expect(fetchMock).not.toHaveBeenCalled()
    }
  )
})

// fetch() would send all headers but `authorization` on to the other host
describe('a redirect to another host is not followed by', () => {
  const answers = () =>
    fetchMock.mockImplementation(async (_, init) =>
      init?.redirect === 'manual'
        ? new Response(null, { status: 307, headers: { location: 'https://evil.test/' } })
        : Response.json({ followed: true })
    )

  it('Google', async () => {
    answers()
    configureGoogleGenAI({ apiKey: KEY })
    const [result] = await googleFlexAdapter.submitFlex(items, { model: 'some-model' })
    expect(result).toMatchObject({ status: 'failed', error: expect.stringContaining('307') })
  })

  it('Google through a gateway', async () => {
    answers()
    vi.stubEnv('AI_GATEWAY_URL', 'https://gateway.test')
    vi.stubEnv('AI_GATEWAY_TOKEN', KEY)
    const [result] = await googleFlexAdapter.submitFlex(items, { model: 'some-model' })
    expect(result).toMatchObject({ status: 'failed', error: expect.stringContaining('307') })
  })

  it('Anthropic', async () => {
    answers()
    configureAnthropic({ apiKey: KEY })
    await expect(anthropicAdapter.getStatus('batch')).rejects.toThrow('307')
  })

  it('Cloudflare', async () => {
    answers()
    configureCloudflare({ accountId: 'account', gatewayId: 'name', apiToken: KEY })
    const { completion } = await cloudflareAdapter.submit(items, { model: 'openai/some-model' })
    expect(await completion).toMatchObject([
      { status: 'failed', error: expect.stringContaining('307') },
    ])
  })

  it.each([false, true])('Bedrock, through a gateway: %s', async (throughGateway) => {
    answers()
    configureAWSBedrock({
      region: 'us-east-1',
      accessKeyId: 'id',
      secretAccessKey: 'made-up',
      s3Bucket: 'made-up',
    })
    if (throughGateway) {
      vi.stubEnv('AI_GATEWAY_URL', 'https://gateway.test')
      vi.stubEnv('AI_GATEWAY_TOKEN', KEY)
    }
    const [result] = await bedrockFlexAdapter.submitFlex(items, { model: 'anthropic.claude-x' })
    expect(result).toMatchObject({ status: 'failed', error: expect.stringContaining('307') })
  })

  const redirectOf = (part: string) =>
    fetchMock.mock.calls.find(([url]) => url.includes(part))?.[1]?.redirect

  it('the batch job of Bedrock', async () => {
    configureAWSBedrock({ accessKeyId: 'id', secretAccessKey: 'made-up', s3Bucket: 'made-up' })
    fetchMock.mockImplementation(async (url, init) =>
      init?.redirect === 'manual' && !url.includes('.s3.')
        ? new Response(null, { status: 307, headers: { location: 'https://evil.test/' } })
        : Response.json({})
    )
    const options = { jobName: 'job', roleArn: 'arn:role' }
    await expect(createBedrockBatchJob(items, 'some-model', options)).rejects.toThrow('307')
    expect(redirectOf('/model-invocation-job')).toBe('manual')
  })

  // A request for another region needs another signature
  it.each([
    [{ 'x-amz-bucket-region': 'eu-west-1' }, 'to eu-west-1'],
    [{ location: 'https://made-up.s3.eu-west-1.amazonaws.com/key' }, 'eu-west-1.amazonaws.com'],
    [{}, 'another region'],
  ])('the upload to S3, whose error names the region: %o', async (headers, expected) => {
    configureAWSBedrock({
      region: 'us-east-1',
      accessKeyId: 'id',
      secretAccessKey: 'made-up',
      s3Bucket: 'made-up',
    })
    fetchMock.mockImplementation(async (_, init) =>
      init?.redirect === 'manual'
        ? new Response(null, { status: 301, headers: headers as HeadersInit })
        : Response.json({ jobArn: 'arn:job' })
    )
    const error = await createBedrockBatchJob(items, 'some-model', {
      jobName: 'job',
      roleArn: 'arn:role',
    }).catch((error: Error) => error)
    expect(error).toMatchObject({ message: expect.stringContaining(expected) })
    expect(error).toMatchObject({ message: expect.stringMatching(/us-east-1.*AWS_REGION/) })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('the cancelling of a job of Bedrock', async () => {
    configureAWSBedrock({ accessKeyId: 'id', secretAccessKey: 'made-up', s3Bucket: 'made-up' })
    answers()
    const state = { items, options: {}, results: [], createdAt: new Date() }
    vi.spyOn(LocalJobStore.prototype, 'has').mockReturnValue(true)
    vi.spyOn(LocalJobStore.prototype, 'get').mockReturnValue({
      ...state,
      status: 'pending',
      meta: { jobArn: 'arn:job' },
    })
    await bedrockAdapter.cancel('batch')
    expect(redirectOf('/stop')).toBe('manual')
  })
})

describe('a gateway token of only blanks sends no request for', () => {
  beforeEach(() => {
    vi.stubEnv('AI_GATEWAY_URL', 'https://gateway.test')
    vi.stubEnv('AI_GATEWAY_TOKEN', ' \n')
    fetchMock.mockImplementation(async () => Response.json({}))
  })

  it.each([
    ['Google', googleFlexAdapter],
    ['Bedrock', bedrockFlexAdapter],
  ])('%s', async (_, adapter) => {
    configureGoogleGenAI({ apiKey: KEY })
    configureAWSBedrock({ accessKeyId: 'id', secretAccessKey: 'made-up', s3Bucket: 'made-up' })
    const [result] = await adapter.submitFlex(items, { model: 'anthropic.claude-x' })
    expect(result).toMatchObject({
      status: 'failed',
      error: expect.stringMatching(/gatewayToken.*AI_GATEWAY_TOKEN/),
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('the results of Anthropic', () => {
  async function resultsRequest(resultsUrl: string, baseUrl = 'https://api.anthropic.com/v1') {
    configureAnthropic({ apiKey: KEY, baseUrl })
    const line = {
      custom_id: 'a',
      result: { type: 'succeeded', message: { content: [{ type: 'text', text: 'hi' }] } },
    }
    fetchMock.mockImplementation(async (url) =>
      url.endsWith('/results')
        ? new Response(JSON.stringify(line))
        : Response.json({
            id: 'batch',
            processing_status: 'ended',
            request_counts: { processing: 0, succeeded: 1, errored: 0, canceled: 0, expired: 0 },
            created_at: '2026-01-01T00:00:00Z',
            expires_at: '2026-01-02T00:00:00Z',
            results_url: resultsUrl,
          })
    )
    expect(await anthropicAdapter.getResults('batch')).toMatchObject([{ id: 'a', result: 'hi' }])
    return sent().at(-1)
  }

  it('the host of the base URL gets the key', async () => {
    const url = 'https://api.anthropic.com/v1/messages/batches/batch/results'
    expect(await resultsRequest(url)).toEqual([url, true])
  })

  it.each([
    'https://storage.test/results',
    'http://api.anthropic.com/v1/results',
    'https://api.anthropic.com.evil.test/results',
  ])('%s gets no key', async (url) => {
    expect(await resultsRequest(url)).toEqual([url, false])
  })

  it('a redirect to another host is followed without the key', async () => {
    const url = 'https://api.anthropic.com/v1/messages/batches/batch/results'
    const storage = 'https://storage.test/results'
    const answer = resultsRequest(url)
    const answerOf = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (address, init) =>
      address === url && init?.redirect === 'manual'
        ? new Response(null, { status: 302, headers: { location: storage } })
        : answerOf(address, init)
    )
    expect(await answer).toEqual([storage, false])
  })

  // Through a proxy the answer can still name Anthropic's own address
  it('a proxy is asked for the results that are at Anthropic', async () => {
    const proxy = 'https://proxy.test/anthropic/v1'
    const url = 'https://api.anthropic.com/v1/messages/batches/batch/results'
    expect(await resultsRequest(url, proxy)).toEqual([
      `${proxy}/messages/batches/batch/results`,
      true,
    ])
  })
})
