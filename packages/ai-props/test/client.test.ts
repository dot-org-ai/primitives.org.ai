/** `ai-props/client` runs in Node and browsers, where `cloudflare:workers` does not exist. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { calculateRetryDelay, createPropsClient, DEFAULT_RETRY_CONFIG } from '../src/client.js'

afterEach(() => vi.unstubAllGlobals())

describe('ai-props/client outside Workers', () => {
  it('calls the service over HTTP', async () => {
    const request = vi.fn(async () => Response.json({ result: 3 }))
    vi.stubGlobal('fetch', request)

    const client = createPropsClient('https://props.example.com')

    expect(await client.getCacheSize()).toBe(3)
    expect(request).toHaveBeenCalledOnce()
  })

  it('exports the retry helpers', () => {
    expect(calculateRetryDelay(2, DEFAULT_RETRY_CONFIG)).toBe(2000)
  })
})
