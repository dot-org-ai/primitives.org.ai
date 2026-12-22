import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { createDBProviderAdapter } from '../src/ai-database-adapter.js'
import { MemoryProvider } from '../src/memory-provider.js'
import type { DigitalObjectsProvider } from '../src/types.js'
import type { DigitalObjectsService, DigitalObjectsWorker } from '../src/worker.js'
import { unrelatesExactly } from './unrelating.suite.js'

const binding = SELF as unknown as Pick<DigitalObjectsWorker, 'open'>
const overRPC = async (work: (source: DigitalObjectsProvider) => Promise<void>) =>
  work((await binding.open()) as unknown as DigitalObjectsProvider)

describe('the adapter over memory', () => unrelatesExactly((work) => work(new MemoryProvider())))
describe('the adapter over the service', () => unrelatesExactly(overRPC))
describe('the service, over Workers RPC', () =>
  unrelatesExactly(overRPC, (source) => {
    const service = source as unknown as DigitalObjectsService
    return async (...args) => service.unrelate(...args)
  }))

describe('hasRelation() of the adapter', () => {
  it('compares empty ids and refuses missing ones', async () => {
    const source = new MemoryProvider()
    const adapter = createDBProviderAdapter(source)
    await source.perform('like', 'a', 'b')
    expect(await adapter.hasRelation!('User', '', 'like', 'Post', 'b')).toBe(false)
    await source.perform('like', '', 'b')
    expect(await adapter.hasRelation!('User', '', 'like', 'Post', 'b')).toBe(true)
    await expect(
      adapter.hasRelation!('User', undefined as never, 'like', 'Post', 'b')
    ).rejects.toThrow('must be a string')
  })
})
