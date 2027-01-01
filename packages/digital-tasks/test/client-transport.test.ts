import { describe, expect, it, vi } from 'vitest'
import { createTaskClient, type TaskServiceAPI } from '../src/client-core.js'

const loadRpc = vi.hoisted(() => vi.fn())
vi.mock('rpc.do', () => {
  loadRpc()
  return {
    http: (url: string, token?: string) => ({ url, token }),
    RPC: (connection: unknown) => connection,
  }
})

const coreLoadedRpc = loadRpc.mock.calls.length > 0

describe('task client transports', () => {
  it('forwards options to the selected transport without loading RPC', async () => {
    const remote: Pick<TaskServiceAPI, 'getStatus'> = { getStatus: async () => null }
    const connect = vi.fn(() => remote as TaskServiceAPI)
    const options = { token: 'example', headers: { 'X-Workspace': 'demo' } }
    const client = createTaskClient({ connect }, 'local://task', options)
    expect(connect).toHaveBeenCalledWith('local://task', options)
    expect(client).toBe(remote)
    expect(await client.getStatus('missing')).toBeNull()
    expect(coreLoadedRpc).toBe(false)
  })

  it('keeps the default client, default URL and URL-first calls on the RPC adapter', async () => {
    const legacy = await import('../src/client.js')
    const adapter = await import('../src/transports/rpc.js')
    expect(legacy.default).toBe(adapter.default)
    expect(legacy.default).toEqual({ url: 'https://digital-tasks.workers.dev' })
    expect(legacy.createTaskClient()).toEqual(legacy.default)
    expect(legacy.createTaskClient('https://example.test', { token: 'demo' })).toEqual({
      url: 'https://example.test',
      token: 'demo',
    })
  })
})
