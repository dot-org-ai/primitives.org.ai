import { describe, expect, it, vi } from 'vitest'
import { createAgentClient, type AgentServiceAPI } from '../src/client-core.js'

const loadRpc = vi.hoisted(() => vi.fn())
vi.mock('rpc.do', () => {
  loadRpc()
  return {
    http: (url: string, token?: string) => ({ url, token }),
    RPC: (connection: unknown) => connection,
  }
})

const coreLoadedRpc = loadRpc.mock.calls.length > 0

describe('agent client transports', () => {
  it('forwards options to the selected transport without loading RPC', async () => {
    const remote: Pick<AgentServiceAPI, 'get'> = { get: async () => null }
    const connect = vi.fn(() => remote as AgentServiceAPI)
    const options = { token: 'example', timeout: 200, headers: { 'X-Workspace': 'demo' } }
    const client = createAgentClient({ connect }, 'local://agent', options)
    expect(connect).toHaveBeenCalledWith('local://agent', options)
    expect(client).toBe(remote)
    expect(await client.get('missing')).toBeNull()
    expect(coreLoadedRpc).toBe(false)
  })

  it('keeps the default client, default URL and URL-first calls on the RPC adapter', async () => {
    const legacy = await import('../src/client.js')
    const adapter = await import('../src/transports/rpc.js')
    expect(legacy.default).toBe(adapter.default)
    expect(legacy.default).toEqual({ url: 'https://autonomous-agents.workers.dev' })
    expect(legacy.createAgentClient()).toEqual(legacy.default)
    expect(legacy.createAgentClient('https://example.test', { token: 'demo' })).toEqual({
      url: 'https://example.test',
      token: 'demo',
    })
  })
})
