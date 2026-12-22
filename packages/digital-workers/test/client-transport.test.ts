import { describe, expect, it, vi } from 'vitest'
import { createDigitalWorkersClient, type DigitalWorkersClientProxy } from '../src/client-core.js'

const loadRpc = vi.hoisted(() => vi.fn())
vi.mock('rpc.do', () => {
  loadRpc()
  return {
    http: (url: string, token?: string) => ({ url, token }),
    RPC: (connection: unknown) => connection,
  }
})

const coreLoadedRpc = loadRpc.mock.calls.length > 0

describe('worker client transports', () => {
  it('forwards options to the selected transport without loading RPC', async () => {
    const remote: Pick<DigitalWorkersClientProxy, 'getState'> = { getState: async () => null }
    const connect = vi.fn(() => remote as DigitalWorkersClientProxy)
    const options = { token: 'example', timeout: 200, headers: { 'X-Workspace': 'demo' } }
    const client = createDigitalWorkersClient({ connect }, 'local://worker', options)
    expect(connect).toHaveBeenCalledWith('local://worker', options)
    expect(client).toBe(remote)
    expect(await client.getState('missing')).toBeNull()
    expect(coreLoadedRpc).toBe(false)
  })

  it('keeps the default client, default URL and URL-first calls on the RPC adapter', async () => {
    const legacy = await import('../src/client.js')
    const adapter = await import('../src/transports/rpc.js')
    expect(legacy.default).toBe(adapter.default)
    expect(legacy.default).toEqual({ url: 'https://digital-workers.workers.dev' })
    expect(legacy.createDigitalWorkersClient()).toEqual(legacy.default)
    expect(legacy.createDigitalWorkersClient('https://example.test', { token: 'demo' })).toEqual({
      url: 'https://example.test',
      token: 'demo',
    })
  })
})
