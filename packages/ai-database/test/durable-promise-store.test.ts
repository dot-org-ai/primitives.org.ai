/** A DurablePromise that saves its action in a store */
import { describe, expect, it } from 'vitest'
import { DurablePromise } from '../src/durable-promise.js'
import { createMemoryProvider } from '../src/memory-provider.js'

const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('DurablePromise with a store', () => {
  it('does its work and records it under actionId', async () => {
    const provider = createMemoryProvider()
    const promise = new DurablePromise({
      method: 'report.write',
      args: ['q3'],
      actor: 'ann',
      provider,
      executor: async () => 'done',
    })

    expect(await promise).toBe('done')
    expect(promise.status).toBe('completed')
    expect(await provider.getAction(promise.actionId)).toMatchObject({
      id: promise.actionId,
      actor: 'ann',
      object: 'report.write',
      status: 'completed',
      result: { value: 'done' },
    })
    expect(await provider.listActions()).toHaveLength(1)
  })

  it('records a failure, and the retry after it', async () => {
    const provider = createMemoryProvider()
    let runs = 0
    const promise = new DurablePromise({
      method: 'report.write',
      provider,
      executor: async () => {
        if (++runs === 1) throw new Error('no paper')
        return runs
      },
    })

    await expect(promise.then()).rejects.toThrow('no paper')
    expect(await provider.getAction(promise.actionId)).toMatchObject({
      status: 'failed',
      error: 'no paper',
    })

    await promise.retry()
    expect(await promise).toBe(2)
    expect((await provider.getAction(promise.actionId))?.status).toBe('completed')
  })

  it('waits for the promises it depends on', async () => {
    const provider = createMemoryProvider()
    const order: string[] = []
    const first = new DurablePromise({
      method: 'a.first',
      provider,
      executor: async () => {
        await later(30)
        order.push('first')
      },
    })
    const second = new DurablePromise({
      method: 'a.second',
      provider,
      dependsOn: [first.actionId],
      executor: async () => order.push('second'),
    })

    await second
    expect(order).toEqual(['first', 'second'])
  })

  it('stays cancelled when the work ends after cancel()', async () => {
    const provider = createMemoryProvider()
    const promise = new DurablePromise({
      method: 'report.write',
      provider,
      executor: () => later(20),
    })
    await later(5)
    await promise.cancel()
    await expect(promise.then()).rejects.toThrow('cancelled')
    await later(40)
    expect((await provider.getAction(promise.actionId))?.status).toBe('cancelled')
  })

  it('does not start work that was cancelled before', async () => {
    const provider = createMemoryProvider()
    let started = false
    const promise = new DurablePromise({
      method: 'report.write',
      provider,
      executor: async () => {
        started = true
      },
    })
    await promise.cancel()
    await later(10)
    expect(started).toBe(false)
    expect((await provider.getAction(promise.actionId))?.status).toBe('cancelled')
  })

  it('works with a store that gives its own ID', async () => {
    const provider = createMemoryProvider()
    const create = provider.createAction.bind(provider)
    provider.createAction = (data) => create(data)
    const promise = new DurablePromise({ method: 'a.b', provider, executor: async () => 1 })
    expect(await promise).toBe(1)
    expect(await provider.listActions()).toMatchObject([{ object: 'a.b', status: 'completed' }])
  })
})
