/** Which key reaches which host. The keys are made up, and `fetch` is a stub. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { anthropicAdapter, configureAnthropic } from '../src/batch/anthropic.js'
import { configureGoogleGenAI, googleFlexAdapter } from '../src/batch/google.js'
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
