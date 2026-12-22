import { describe, expect, it, vi } from 'vitest'
import { createToolClient, type ToolClientProxy } from '../src/client-core.js'

const loadRpc = vi.hoisted(() => vi.fn())
vi.mock('rpc.do', () => {
  loadRpc()
  return {
    http: (url: string, token?: string) => ({ url, token }),
    RPC: (connection: unknown) => connection,
  }
})

const coreLoadedRpc = loadRpc.mock.calls.length > 0

describe('tool client transports', () => {
  it('forwards options to the selected transport without loading RPC', async () => {
    const client: Pick<ToolClientProxy, 'list'> = { list: async () => ['local.tool'] }
    const connect = vi.fn(() => client as ToolClientProxy)
    const options = { token: 'example', headers: { 'X-Workspace': 'demo' } }
    const tools = createToolClient({ connect }, 'local://tools', options)
    expect(connect).toHaveBeenCalledWith('local://tools', options)
    expect(tools).toBe(client)
    expect(await tools.list()).toEqual(['local.tool'])
    expect(coreLoadedRpc).toBe(false)
  })

  it('keeps the default client, default URL and URL-first calls on the RPC adapter', async () => {
    const legacy = await import('../src/client.js')
    const adapter = await import('../src/transports/rpc.js')
    expect(legacy.default).toBe(adapter.default)
    expect(legacy.default).toEqual({ url: 'https://digital-tools.workers.dev' })
    expect(legacy.createToolClient()).toEqual(legacy.default)
    expect(legacy.createToolClient('https://example.test', { token: 'demo' })).toEqual({
      url: 'https://example.test',
      token: 'demo',
    })
  })
})
