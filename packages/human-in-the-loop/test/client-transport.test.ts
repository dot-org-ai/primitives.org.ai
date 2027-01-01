import { describe, expect, it, vi } from 'vitest'
import { createHumanReviewClient, type HumanReviewAPI } from '../src/client-core.js'

const loadRpc = vi.hoisted(() => vi.fn())
vi.mock('rpc.do', () => {
  loadRpc()
  return {
    http: (url: string, token?: string) => ({ url, token }),
    RPC: (connection: unknown) => connection,
  }
})

const coreLoadedRpc = loadRpc.mock.calls.length > 0

describe('review client transports', () => {
  it('forwards options to the selected transport without loading RPC', async () => {
    const remote: Pick<HumanReviewAPI, 'getRequest'> = { getRequest: async () => null }
    const connect = vi.fn(() => remote as HumanReviewAPI)
    const options = { token: 'example', timeout: 200, headers: { 'X-Workspace': 'demo' } }
    const client = createHumanReviewClient({ connect }, 'local://review', options)
    expect(connect).toHaveBeenCalledWith('local://review', options)
    expect(client).toBe(remote)
    expect(await client.getRequest('missing')).toBeNull()
    expect(coreLoadedRpc).toBe(false)
  })

  it('keeps the default client, default URL and URL-first calls on the RPC adapter', async () => {
    const legacy = await import('../src/client.js')
    const adapter = await import('../src/transports/rpc.js')
    expect(legacy.default).toBe(adapter.default)
    expect(legacy.default).toEqual({ url: 'https://human-in-the-loop.workers.dev' })
    expect(legacy.createHumanReviewClient()).toEqual(legacy.default)
    expect(legacy.createHumanReviewClient('https://example.test', { token: 'demo' })).toEqual({
      url: 'https://example.test',
      token: 'demo',
    })
  })
})
