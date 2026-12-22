import { describe, expect, it, vi } from 'vitest'
import {
  createDatabaseClient,
  type DatabaseClientProxy,
  type DatabaseServiceCoreAPI,
} from '../src/client-core.js'

const loadRpc = vi.hoisted(() => vi.fn())
vi.mock('rpc.do', () => {
  loadRpc()
  return {
    http: (url: string, token?: string) => ({ url, token }),
    RPC: (connection: unknown) => connection,
  }
})

const coreLoadedRpc = loadRpc.mock.calls.length > 0

describe('database client transports', () => {
  it('forwards options to the selected transport without loading RPC', async () => {
    const remote: Pick<DatabaseClientProxy, 'connect'> = {
      connect: async () => ({} as DatabaseServiceCoreAPI),
    }
    const connect = vi.fn(() => remote as DatabaseClientProxy)
    const options = { token: 'example', timeout: 200, headers: { 'X-Workspace': 'demo' } }
    const client = createDatabaseClient({ connect }, 'local://database', options)
    expect(connect).toHaveBeenCalledWith('local://database', options)
    expect(client).toBe(remote)
    expect(await client.connect('demo')).toEqual({})
    expect(coreLoadedRpc).toBe(false)
  })

  it('keeps the default client, default URL and URL-first calls on the RPC adapter', async () => {
    const legacy = await import('../src/client.js')
    const adapter = await import('../src/transports/rpc.js')
    expect(legacy.default).toBe(adapter.default)
    expect(legacy.default).toEqual({ url: 'https://ai-database.workers.dev' })
    expect(legacy.createDatabaseClient()).toEqual(legacy.default)
    expect(legacy.createDatabaseClient('https://example.test', { token: 'demo' })).toEqual({
      url: 'https://example.test',
      token: 'demo',
    })
  })
})
