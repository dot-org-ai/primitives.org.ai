import { describe, expect, it, vi } from 'vitest'
import { createDigitalObjectsClient, type DigitalObjectsClientProxy } from '../src/client-core.js'

const loadRpc = vi.hoisted(() => vi.fn())
vi.mock('rpc.do', () => {
  loadRpc()
  return {
    http: (url: string, token?: string) => ({ url, token }),
    RPC: (connection: unknown) => connection,
  }
})

const coreLoadedRpc = loadRpc.mock.calls.length > 0

describe('object client transports', () => {
  it('forwards options to the selected transport without loading RPC', async () => {
    const client: Pick<DigitalObjectsClientProxy, 'get'> = { get: async () => null }
    const connect = vi.fn(() => client as DigitalObjectsClientProxy)
    const options = { token: 'example', timeout: 200, headers: { 'X-Workspace': 'demo' } }
    const objects = createDigitalObjectsClient({ connect }, 'local://objects', options)
    expect(connect).toHaveBeenCalledWith('local://objects', options)
    expect(objects).toBe(client)
    expect(await objects.get('missing')).toBeNull()
    expect(coreLoadedRpc).toBe(false)
  })

  it('keeps the default client, default URL and URL-first calls on the RPC adapter', async () => {
    const legacy = await import('../src/client.js')
    const adapter = await import('../src/transports/rpc.js')
    expect(legacy.default).toBe(adapter.default)
    expect(legacy.default).toEqual({ url: 'https://digital-objects.workers.dev' })
    expect(legacy.createDigitalObjectsClient()).toEqual(legacy.default)
    expect(legacy.createDigitalObjectsClient('https://example.test', { token: 'demo' })).toEqual({
      url: 'https://example.test',
      token: 'demo',
    })
  })
})
