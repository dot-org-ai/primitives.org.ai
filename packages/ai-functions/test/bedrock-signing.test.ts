import { createHash, createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  bedrockFlexAdapter,
  configureAWSBedrock,
  createBedrockBatchJob,
} from '../src/batch/bedrock.js'

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
const hmac = (key: string | Buffer, text: string) => createHmac('sha256', key).update(text).digest()

/** RFC 3986 encoding of all but `/`, as AWS describes it */
const encodePath = (path: string) =>
  encodeURIComponent(path)
    .replace(/%2F/g, '/')
    .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

/**
 * The signature that AWS calculates for a request it receives, written from its Signature Version 4
 * documentation. S3 encodes the path once; the other services encode the path they received again.
 */
function awsSignature(
  request: { method: string; url: string; headers: Headers; body: string },
  secret: string
): string {
  const { host, pathname } = new URL(request.url)
  const [, scope, signedHeaders] = request.headers
    .get('authorization')!
    .match(/Credential=[^/]+\/([^,]+), ?SignedHeaders=([^,]+)/)!
  const [date, region, service] = scope!.split('/') as [string, string, string]
  const canonicalRequest = [
    request.method,
    encodePath(service === 's3' ? decodeURIComponent(pathname) : pathname),
    '',
    ...signedHeaders!
      .split(';')
      .map((name) => `${name}:${name === 'host' ? host : request.headers.get(name)}`),
    '',
    signedHeaders,
    sha256(request.body),
  ].join('\n')
  const toSign = [
    'AWS4-HMAC-SHA256',
    request.headers.get('x-amz-date'),
    scope,
    sha256(canonicalRequest),
  ].join('\n')
  const key = [date, region, service, 'aws4_request'].reduce<string | Buffer>(hmac, `AWS4${secret}`)
  return hmac(key, toSign).toString('hex')
}

const signatureOf = (headers: Headers) =>
  headers.get('authorization')!.match(/Signature=([0-9a-f]+)/)![1]

type Sent = { method: string; headers: Headers; body: string }
const send = vi.fn(async (_url: string, _init: Sent) =>
  Response.json({ content: [{ type: 'text', text: 'hello' }], jobArn: 'arn:job' })
)

beforeEach(() => {
  send.mockClear()
  vi.stubGlobal('fetch', send)
  vi.stubEnv('AI_GATEWAY_URL', '')
  vi.stubEnv('AI_GATEWAY_TOKEN', '')
  configureAWSBedrock({
    region: 'us-east-1',
    accessKeyId: 'test-id',
    secretAccessKey: 'test-key',
    s3Bucket: 'test-bucket',
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('Bedrock request signatures', () => {
  // "PUT Object" in https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html
  it('are checked here by a calculation that agrees with the example of AWS', () => {
    const body = 'Welcome to Amazon S3.'
    const headers = new Headers({
      authorization:
        'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,' +
        'SignedHeaders=date;host;x-amz-content-sha256;x-amz-date;x-amz-storage-class,Signature=',
      date: 'Fri, 24 May 2013 00:00:00 GMT',
      'x-amz-content-sha256': sha256(body),
      'x-amz-date': '20130524T000000Z',
      'x-amz-storage-class': 'REDUCED_REDUNDANCY',
    })
    const url = 'https://examplebucket.s3.amazonaws.com/test$file.text'
    expect(
      awsSignature(
        { method: 'PUT', url, headers, body },
        'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'
      )
    ).toBe('98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd')
  })

  it('are valid for a model call', async () => {
    const [result] = await bedrockFlexAdapter.submitFlex([{ id: 'a', prompt: 'hi' }], {})

    expect(result).toMatchObject({ status: 'completed', result: 'hello' })
    const [url, init] = send.mock.calls[0]!
    expect(signatureOf(init.headers)).toBe(awsSignature({ url, ...init }, 'test-key'))
  })

  it("are for Amazon's URL when the request goes through AI Gateway", async () => {
    const gateway = 'https://gateway.ai.cloudflare.com/v1/account/gateway'
    vi.stubEnv('AI_GATEWAY_URL', gateway)
    vi.stubEnv('AI_GATEWAY_TOKEN', 'gateway-token')

    await bedrockFlexAdapter.submitFlex([{ id: 'a', prompt: 'hi' }], {
      model: 'anthropic.claude-v1:0',
    })

    const [url, init] = send.mock.calls[0]!
    // Both URLs as in https://developers.cloudflare.com/ai-gateway/usage/providers/bedrock/
    expect(url).toBe(
      `${gateway}/aws-bedrock/bedrock-runtime/us-east-1/model/anthropic.claude-v1:0/invoke`
    )
    const amazon =
      'https://bedrock-runtime.us-east-1.amazonaws.com/model/anthropic.claude-v1:0/invoke'
    expect(signatureOf(init.headers)).toBe(awsSignature({ ...init, url: amazon }, 'test-key'))
    expect(init.headers.get('cf-aig-authorization')).toBe('Bearer gateway-token')
  })

  it.each(['plain-job', 'job+1', "a b(c)'d*é", 'what?#100%'])(
    'are valid for the S3 upload of a job named %j',
    async (jobName) => {
      await createBedrockBatchJob([{ id: 'a', prompt: 'hi' }], 'model', {
        jobName,
        roleArn: 'arn:role',
      })

      const [[url, init], [, job]] = send.mock.calls as [[string, Sent], [string, Sent]]
      expect(signatureOf(init.headers)).toBe(awsSignature({ url, ...init }, 'test-key'))
      // The upload is stored under the key that the job reads
      const key = decodeURIComponent(new URL(url).pathname.slice(1))
      expect(JSON.parse(job.body).inputDataConfig.s3InputDataConfig.s3Uri).toBe(
        `s3://test-bucket/${key}`
      )
      expect(key).toBe(`bedrock-batch/input/${jobName}.jsonl`)
    }
  )

  it.each([
    { jobName: '../other' },
    { jobName: '..' },
    { jobName: 'job', s3InputPrefix: 'input/../other' },
    { jobName: 'job', s3InputPrefix: './input' },
    { jobName: 'job', s3OutputPrefix: 'output/..' },
  ])('are not made for a key that a URL would change: %o', async (names) => {
    await expect(
      createBedrockBatchJob([{ id: 'a', prompt: 'hi' }], 'model', { ...names, roleArn: 'arn:role' })
    ).rejects.toThrow(/`\.\.`/)
    expect(send).not.toHaveBeenCalled()
  })

  it('are made for names with other dots', async () => {
    const jobName = 'v1..2.'
    await createBedrockBatchJob([], 'model', { jobName, roleArn: 'arn:role' })
    expect(send.mock.calls[0]![0]).toMatch(/\/v1\.\.2\.\.jsonl$/)
  })
})
