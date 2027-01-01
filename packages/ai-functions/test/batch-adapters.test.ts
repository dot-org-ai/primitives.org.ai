/** The batch adapters against the answers that the providers document. No request leaves the test. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBatch, registerBatchAdapter } from '../src/index.js'
import type { BatchAdapter, BatchItem } from '../src/index.js'
import { anthropicAdapter, configureAnthropic } from '../src/batch/anthropic.js'
import { configureOpenAI, openaiAdapter } from '../src/batch/openai.js'

const fetchMock = vi.fn<[string, RequestInit?], Promise<Response>>()

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  configureOpenAI({ apiKey: 'test' })
  configureAnthropic({ apiKey: 'test' })
  registerBatchAdapter('openai', openaiAdapter)
  registerBatchAdapter('anthropic', anthropicAdapter)
})

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

const lines = (values: object[]) => values.map((value) => `${JSON.stringify(value)}\n`).join('')
const items = (...ids: string[]) =>
  ids.map((id): BatchItem => ({ id, prompt: id, status: 'pending' }))

// https://developers.openai.com/api/docs/guides/batch
describe('OpenAI', () => {
  const done = (id: string) => ({
    custom_id: id,
    response: {
      status_code: 200,
      body: {
        choices: [{ message: { content: `about ${id}` } }],
        usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 },
      },
    },
    error: null,
  })
  const refused = (id: string, status_code: number, body: unknown) => ({
    custom_id: id,
    response: { status_code, body },
    error: null,
  })
  const expired = (id: string) => ({
    custom_id: id,
    response: null,
    error: { code: 'batch_expired', message: 'This request could not be executed in time.' },
  })

  function answer(
    status: string,
    files: { output?: object[]; error?: object[] },
    errors?: object[],
    /** What a batch has for a file that does not exist: OpenAI's reference calls the IDs optional */
    noFile: { id?: null | '' } = { id: null }
  ) {
    fetchMock.mockImplementation(async (url) => {
      if (url.endsWith('/files')) return Response.json({ id: 'input' })
      if (url.endsWith('/files/output/content')) return new Response(lines(files.output!))
      if (url.endsWith('/files/error/content')) return new Response(lines(files.error!))
      return Response.json({
        id: 'batch',
        status,
        created_at: 1,
        request_counts: { total: 2, completed: 1, failed: 1 },
        output_file_id: files.output ? 'output' : noFile.id,
        error_file_id: files.error ? 'error' : noFile.id,
        errors: errors ? { object: 'list', data: errors } : null,
      })
    })
  }

  const run = async (...ids: string[]) => (await openaiAdapter.submit(items(...ids), {})).completion

  it.each([
    [
      refused('b', 400, { error: { message: 'Invalid image.', code: 'invalid_image' } }),
      'Invalid image.',
    ],
    [refused('b', 500, null), 'The request failed with status 500'],
    [expired('b'), 'This request could not be executed in time.'],
    [{ custom_id: 'b', response: null, error: null }, 'The request failed'],
  ])('gives the reason of %j', async (line, error) => {
    const failed = { id: 'b', customId: 'b', status: 'failed', error }
    answer('completed', { output: [done('a')], error: [line] })
    expect(await run('a', 'b')).toMatchObject([{ id: 'a', result: 'about a' }, failed])
    answer('completed', { output: [done('a'), line] })
    expect(await run('a', 'b')).toMatchObject([{ id: 'a', result: 'about a' }, failed])
  })

  it.each(['expired', 'cancelled'])(
    'gives what was done before the batch was %s',
    async (status) => {
      answer(status, { output: [done('a')], error: [expired('b')] })
      expect(await run('a', 'b')).toMatchObject([
        { id: 'a', status: 'completed' },
        { id: 'b', status: 'failed' },
      ])
    }
  )

  it.each([{}, { id: '' as const }, { id: null }])(
    'asks for no file if its ID is as in %j',
    async (noFile) => {
      answer('completed', { output: [done('a')] }, undefined, noFile)
      expect(await run('a')).toMatchObject([{ id: 'a', result: 'about a' }])
      answer('completed', { error: [expired('a')] }, undefined, noFile)
      expect(await run('a')).toMatchObject([{ id: 'a', status: 'failed' }])
      answer('cancelled', {}, [{ message: 'Stopped' }], noFile)
      await expect(run('a')).rejects.toThrow(new Error('Batch cancelled: Stopped'))
      expect(fetchMock.mock.calls.map(([url]) => url).join()).not.toMatch(
        /undefined|null|files\/\//
      )
    }
  )

  it('keeps a result without its usage', async () => {
    const line = done('a')
    answer('completed', {
      output: [
        { ...line, response: { status_code: 200, body: { choices: line.response.body.choices } } },
        done('b'),
      ],
    })
    const [first, second] = await run('a', 'b')
    expect(first).toEqual({ id: 'a', customId: 'a', status: 'completed', result: 'about a' })
    expect(second!.usage).toBeDefined()
  })

  it('reads an empty file', async () => {
    answer('completed', { output: [], error: [expired('b')] })
    expect(await run('b')).toHaveLength(1)
  })

  it.each([
    [
      'failed',
      [
        { code: 'x', message: 'Bad model', line: 3 },
        { code: 'y', message: 'No' },
      ],
      'Batch failed: Bad model (line 3); No',
    ],
    ['failed', [{ code: 'x', line: 3 }, { line: 4 }, {}], 'Batch failed: x (line 3); line 4'],
    ['failed', undefined, 'Batch failed'],
    ['expired', undefined, 'Batch expired'],
    ['cancelled', undefined, 'Batch cancelled'],
  ])('rejects a batch that is %s without any result: %j', async (status, errors, message) => {
    answer(status, {}, errors)
    await expect(run('a')).rejects.toThrow(new Error(message))
  })
})

// https://platform.claude.com/docs/en/api/messages/batches/results
describe('Anthropic', () => {
  let sent: { custom_id: string }[]

  function answer(result: (id: string) => object) {
    fetchMock.mockImplementation(async (url, init) => {
      if (init?.method === 'POST') sent = JSON.parse(init.body as string).requests
      if (url.endsWith('/results')) {
        return new Response(
          lines(sent.map(({ custom_id }) => ({ custom_id, result: result(custom_id) })))
        )
      }
      return Response.json({
        id: 'batch',
        processing_status: 'ended',
        request_counts: { processing: 0, succeeded: 0, errored: 1, canceled: 0, expired: 0 },
        created_at: '2026-01-01T00:00:00Z',
        expires_at: '2026-01-02T00:00:00Z',
        results_url: 'https://example.com/results',
      })
    })
  }

  it('gives the reason of a failed request', async () => {
    const error = { type: 'invalid_request_error', message: 'max_tokens is too large' }
    answer(() => ({ type: 'errored', error: { type: 'error', error, request_id: null } }))
    const { completion } = await anthropicAdapter.submit(items('a'), {})
    expect(await completion).toMatchObject([{ status: 'failed', error: error.message }])
  })

  it('gets an ID of ours for each one that it refuses', async () => {
    answer((id) => ({
      type: 'succeeded',
      message: {
        content: [{ type: 'text', text: `for ${id}` }],
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    }))
    const long = 'x'.repeat(65)
    const given = ['fine', 'my post', 'my/post', 'my_post_2', long, `${long}y`, 'é', 'fine']
    const batch = createBatch({ provider: 'anthropic' })
    for (const customId of given) batch.add(customId, { customId })
    const { completion } = await batch.submit()
    const results = await completion

    const ids = sent.map(({ custom_id }) => custom_id)
    expect(new Set(ids).size).toBe(given.length)
    for (const id of ids) expect(id).toMatch(/^[a-zA-Z0-9_-]{1,64}$/)
    expect([ids[0], ids[3]]).toEqual(['fine', 'my_post_2'])
    expect(results).toMatchObject(
      given.map((id, i) => ({ id, customId: id, status: 'completed', result: `for ${ids[i]}` }))
    )
  })
})

it('sends the ID of the caller to a provider that takes any', async () => {
  const submit = vi.fn(async () => ({ job: { id: 'j' }, completion: Promise.resolve([]) }))
  registerBatchAdapter('openai', { submit } as unknown as BatchAdapter)
  const batch = createBatch()
  batch.add('p', { customId: 'my post/1' })
  await batch.submit()
  expect(submit).toHaveBeenCalledWith(
    [expect.objectContaining({ id: 'my post/1' })],
    expect.anything()
  )
})

describe('a batch whose completion fails', () => {
  const failure = new Error('Batch expired')
  const unhandled = vi.fn()

  beforeEach(() => {
    unhandled.mockReset()
    process.on('unhandledRejection', unhandled)
    registerBatchAdapter('openai', {
      submit: async () => ({ job: { id: 'j' }, completion: Promise.reject(failure) }),
      waitForCompletion: async () => Promise.reject(failure),
    } as unknown as BatchAdapter)
  })
  afterEach(() => void process.off('unhandledRejection', unhandled))

  const settled = () => new Promise((resolve) => setTimeout(resolve, 20))

  it('fails its items and emits the error, without an unhandled rejection', async () => {
    const batch = createBatch()
    const item = batch.add('p')
    const onError = vi.fn()
    batch.on('error', onError)
    const { completion } = await batch.submit()
    await settled()
    expect(unhandled).not.toHaveBeenCalled()
    expect(item).toMatchObject({ status: 'failed', error: 'Batch expired' })
    expect(onError.mock.calls).toEqual([[failure]])
    await expect(completion).rejects.toBe(failure)
    await expect(batch.wait()).rejects.toBe(failure)
  })
})
