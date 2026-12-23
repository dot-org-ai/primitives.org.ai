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

describe('unrelate() while another action is deleted', () => {
  /** Calls `then` once, after the first page of actions */
  const interrupted = (then: (source: MemoryProvider) => Promise<unknown>) => {
    const source = new MemoryProvider()
    let done = false
    const after = <Args extends unknown[], T>(read: (...args: Args) => Promise<T>) =>
      (async (...args: Args) => {
        const page = await read.apply(source, args)
        if (!done) {
          done = true
          await then(source)
        }
        return page
      }) as never
    source.listActions = after(source.listActions)
    source.exportPage = after(source.exportPage)
    return source
  }
  const unrelate = (source: MemoryProvider) =>
    createDBProviderAdapter(source).unrelate('User', '', 'like', 'Post', 'b')

  const count = async (source: MemoryProvider) =>
    (await source.listActions({ limit: 1_000 })).length

  const fill = async (source: MemoryProvider, others: number, copies: number) => {
    const [first] = await source.performMany(
      Array.from({ length: others }, (_, n) => ({ verb: 'like', subject: `u${n}`, object: 'b' }))
    )
    for (let n = 0; n < copies; n++) await source.perform('like', '', 'b')
    return first!
  }

  it('finds a relation with an empty id that moved', async () => {
    for (const others of [500, 1_000]) {
      let first = ''
      const source = interrupted((source) => source.deleteAction(first))
      first = (await fill(source, others, 1)).id
      await unrelate(source)
      expect(await count(source)).toBe(others - 1)
    }
  })

  it('stops when a provider without exportPage() cannot tell', async () => {
    let first = ''
    const source = interrupted((source) => source.deleteAction(first))
    source.exportPage = undefined as never
    first = (await fill(source, 500, 1)).id
    await expect(unrelate(source)).rejects.toThrow('changed')
    expect(await count(source)).toBe(500)
    await unrelate(source)
    expect(await count(source)).toBe(499)
  })

  it('removes every copy, also when others remove some', async () => {
    const source = interrupted(async (source) => {
      for (const { id } of (await source.listActions({ limit: 1_000 })).slice(0, 700))
        await source.deleteAction(id)
    })
    for (let n = 0; n < 2_500; n++) await source.perform('like', 'a', 'b')
    await createDBProviderAdapter(source).unrelate('User', 'a', 'like', 'Post', 'b')
    expect(await source.listActions()).toEqual([])
  })

  it('stops when the provider does not delete', async () => {
    const source = new MemoryProvider()
    await source.performMany(
      Array.from({ length: 200 }, () => ({ verb: 'like', subject: 'a', object: 'b' }))
    )
    source.deleteAction = async () => false
    await expect(
      createDBProviderAdapter(source).unrelate('User', 'a', 'like', 'Post', 'b')
    ).rejects.toThrow('did not delete')
  })
})
