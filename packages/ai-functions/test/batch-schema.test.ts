/** The model learns which fields `.map()` needs, from each provider, and an answer without them fails */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { createBatchMap } from '../src/batch-map.js'
import '../src/batch/anthropic.js'
import { configureAWSBedrock } from '../src/batch/bedrock.js'
import { configureCloudflare } from '../src/batch/cloudflare.js'
import { configureGoogleGenAI } from '../src/batch/google.js'
import { configureOpenAI } from '../src/batch/openai.js'
import {
  ai,
  configure,
  createAITemplateFunction,
  extract,
  is,
  list,
  resetContext,
} from '../src/index.js'

type Body = Record<string, any>
let sent: Array<{ url: string; headers: Headers; body: Body }>
let answer: string

beforeEach(() => {
  sent = []
  answer = '{"summary":"S","author":{"name":"Ann"}}'
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    sent.push({
      url: String(url),
      headers: new Headers(init.headers),
      body: JSON.parse(init.body as string),
    })
    return Response.json({
      choices: [{ message: { content: answer }, finish_reason: 'stop' }],
      content: [{ type: 'text', text: answer }],
      stop_reason: 'end_turn',
      candidates: [{ content: { parts: [{ text: answer }] }, finishReason: 'STOP' }],
      output: { message: { content: [{ text: answer }] } },
      stopReason: 'end_turn',
      results: [{ outputText: answer, completionReason: 'FINISH' }],
    })
  })
  const keys = { accessKeyId: 'test', secretAccessKey: 'test' }
  configureOpenAI({ apiKey: 'test' })
  configureGoogleGenAI({ apiKey: 'test' })
  configureCloudflare({ accountId: 'a', gatewayId: 'g', apiToken: 'test' })
  configureAWSBedrock({ region: 'us-east-1', s3Bucket: 'b', ...keys })
})
afterEach(() => {
  resetContext()
  vi.unstubAllGlobals()
})

const PROVIDERS = [
  ['openai', 'gpt-5', false],
  ['google', 'gemini-2.5-pro', true],
  ['cloudflare', 'openai/gpt-5', true],
  ['cloudflare', 'anthropic/claude-sonnet-4-5', true],
  ['cloudflare', '@cf/meta/llama-3.3-70b-instruct-fp8-fast', true],
  ['bedrock', 'anthropic.claude-sonnet-4-5-v1:0', true],
  ['bedrock', 'amazon.titan-text-express-v1', true],
  ['bedrock', 'us.amazon.nova-lite-v1:0', true],
] as const

describe.each(PROVIDERS)('%s, %s', (provider, model, deferred) => {
  beforeEach(() => configure({ provider, model, batchMode: deferred ? 'deferred' : 'flex' }))
  const map = <T>(callback: (n: string) => T, names = ['one']) =>
    createBatchMap(names, callback, deferred ? { deferred } : {})
  const about = (n: string) => {
    const { summary, author } = ai`about ${n}` as unknown as {
      summary: string
      author: { name: string }
    }
    return { n, summary, by: author.name }
  }
  const failure = async (run: { resolve(): Promise<unknown> }) =>
    run.resolve().then(
      () => undefined,
      (error) => error
    )

  it('sends the fields with their types and descriptions', async () => {
    expect(await map(about)).toEqual([{ n: 'one', summary: 'S', by: 'Ann' }])
    const text = JSON.stringify(sent[0]!.body).replaceAll('\\', '')
    expect(text).toContain('"summary":{"type":"string","description":"The summary"}')
    expect(text).toContain('"name":{"type":"string","description":"The name"}')
    expect(text).toContain('"required":["summary","author"]')
  })

  it('sends the two answers of is', async () => {
    answer = '{"answer":"true"}'
    expect(await map((n) => is`${n}`)).toEqual([true])
    const text = JSON.stringify(sent[0]!.body).replaceAll('\\', '')
    expect(text).toContain('"answer":{"type":"string","enum":["true","false"]}')
  })

  it.each([
    ['{"company_overview":"Long and paid for"}', 'summary'],
    ['Sorry, no', 'summary'],
    ['{"summary":"S","author":"Ann"}', 'author.name'],
    ['["S"]', 'summary'],
  ])('fails for the answer %s', async (text, field) => {
    answer = text
    const error = await failure(map(about))
    expect(error?.message).toContain(`has no "${field}": ${text.slice(0, 20)}`)
    expect(error.results).toMatchObject([{ n: 'one' }])
  })

  it.each([
    'Yes',
    'TRUE.',
    '**True**',
    '"true"',
    '```json\n{"answer": "True"}\n```',
    '{"a":"yes"}',
  ])('takes %s for a true', async (text) => {
    answer = text
    expect(await map((n) => is`${n}`)).toEqual([true])
  })

  it.each<[string, () => unknown, string]>([
    ['{"items":[{"name":"x"},{"title":"x"}]}', () => (list`x` as any)[0].name, 'items[1].name'],
    ['{"steps":[{"title":"x"}]}', () => (ai`x` as any).steps[0].name, 'steps[0].name'],
    ['{"steps":"x"}', () => (ai`x` as any).steps[0].name, 'steps'],
  ])('fails for the items of %s', async (text, callback, field) => {
    answer = text
    expect((await failure(map(callback)))?.message).toContain(`has no "${field}": ${text}`)
  })

  it.each<[string, () => unknown, unknown]>([
    ['{"items":[]}', () => (list`x` as any)[0].name, undefined],
    ['{"steps":[]}', () => (ai`x` as any).steps[0].name, undefined],
    ['{"status":"ok"}', () => (ai`x` as any).status, 'ok'],
    ['["a"]', () => extract`x`[0], 'a'],
    ['[{"name":"a"}]', () => (extract`x` as any)[0].name, 'a'],
    ['["a"]', () => list`x`[0], 'a'],
  ])('takes %s', async (text, callback, value) => {
    answer = text
    expect(await map(callback)).toEqual([value])
  })

  it.each(['No', '```\nfalse\n```', '{"answer":false}'])('takes %s for a false', async (text) => {
    answer = text
    expect(await map((n) => is`${n}`)).toEqual([false])
  })

  it.each([
    'Yes and no',
    'constructor',
    'Example: ```false``` but the answer is yes',
    '{"answer":"maybe"}',
  ])('fails for %s', async (text) => {
    answer = text
    expect((await failure(map((n) => is`${n}`)))?.message).toMatch(/is no boolean/)
  })

  it.each([
    '```json\n{"summary":"Run `npm i` first"}\n```',
    'The `summary` you want:\n```\n{"summary":"Run `npm i` first"}\n```',
    'Here:\n```json\n{"summary":"Run `npm i` first"}\n```\nLet me know.',
    '```json\n{"summary":"Run `npm i` first"}\n```\nI set `summary`.',
  ])('takes the block of %s', async (text) => {
    answer = text
    const read = () => (ai`x` as unknown as { summary: string }).summary
    expect(await map(read)).toEqual(['Run `npm i` first'])
  })

  it('takes a block with a code block in a text of it', async () => {
    const summary = 'Run\n```sh\nnpm i\n```\nfirst'
    answer = `Here:\n\`\`\`json\n${JSON.stringify({ summary })}\n\`\`\`\nLet me know.`
    expect(await map(() => (ai`x` as unknown as { summary: string }).summary)).toEqual([summary])
  })

  it('does not choose between two blocks', async () => {
    answer = 'Not ```{"answer":"false"}``` but ```{"answer":"true"}```'
    expect((await failure(map(() => is`x`)))?.message).toMatch(/is no boolean/)
  })

  it('takes an answer without a field that is optional in a Zod schema', async () => {
    const review = createAITemplateFunction<{ summary: string; score?: number }>('object', {
      baseSchema: { summary: z.string(), score: z.number().optional() },
    })
    answer = '{"summary":"S"}'
    const read = () => {
      const { summary, score } = review`x` as unknown as { summary: string; score?: number }
      return { summary, score }
    }
    expect(await map(read)).toEqual([{ summary: 'S', score: undefined }])
    expect(JSON.stringify(sent[0]!.body).replaceAll('\\', '')).toContain('"required":["summary"]')
  })

  it('takes JSON in a code block', async () => {
    answer = 'Here it is:\n```json\n{"items":["a","b"]}\n```'
    expect(await map((n) => list`${n}`)).toEqual([['a', 'b']])
  })
})

it('sends to Anthropic behind the Cloudflare gateway only what its API knows', async () => {
  configure({ provider: 'cloudflare', model: 'anthropic/claude-sonnet-4-5' })
  answer = 'true'
  await createBatchMap(['one'], (n) => is`${n}`, { deferred: true })
  const [{ url, headers, body }] = sent as [(typeof sent)[0]]
  expect(url).toMatch(/\/anthropic\/.*messages$/)
  expect(headers.get('anthropic-version')).toBe('2023-06-01')
  expect(Object.keys(body).sort()).toEqual(['max_tokens', 'messages', 'model', 'system'])
  expect(body['messages'].map(({ role }: Body) => role)).toEqual(['user'])
})

it('says JSON to OpenAI behind the Cloudflare gateway, which refuses json_object without', async () => {
  configure({ provider: 'cloudflare', model: 'openai/gpt-5' })
  answer = 'true'
  await createBatchMap(['one'], (n) => is`${n}`, { deferred: true })
  expect(sent[0]!.body['response_format']).toEqual({ type: 'json_object' })
  expect(sent[0]!.body['messages'].at(-1).content).toContain('JSON')
})
