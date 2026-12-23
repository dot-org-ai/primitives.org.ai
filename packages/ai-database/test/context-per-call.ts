/** Calls that overlap in one process, each with its own withContext(). Runs in Node and in workerd. */
import { afterEach, expect, it } from 'vitest'
import {
  createExecutionQueue,
  createMemoryProvider,
  DurablePromise,
  getCurrentContext,
  setBatchScheduler,
  withContext,
} from '../src/index.js'

type Store = ReturnType<typeof createMemoryProvider>

export const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export const saved = async (store: Store) =>
  (await store.listActions()).map(({ object, actor }) => [object, actor])

export function keepsOverlappingCallsApart(): void {
  afterEach(() => setBatchScheduler(null))

  it('saves the action of each call in its own store, with its own actor', async () => {
    const stores = { a: createMemoryProvider(), b: createMemoryProvider() }
    const call = (who: 'a' | 'b', before: number) =>
      withContext({ provider: stores[who], actor: who }, async () => {
        await later(before)
        const value = await new DurablePromise({ method: `of.${who}`, executor: async () => who })
        await later(60)
        return [value, getCurrentContext()?.actor]
      })

    expect(await Promise.all([call('a', 10), call('b', 30)])).toEqual([
      ['a', 'a'],
      ['b', 'b'],
    ])
    expect(await saved(stores.a)).toEqual([['of.a', 'a']])
    expect(await saved(stores.b)).toEqual([['of.b', 'b']])
    expect(getCurrentContext()).toBeUndefined()
  })

  it('gives a call without withContext() nothing of the call beside it', async () => {
    const store = createMemoryProvider()
    const [, seen] = await Promise.all([
      withContext({ provider: store, actor: 'a' }, () => later(40)),
      (async () => {
        await later(10)
        await new DurablePromise({ method: 'of.nobody', executor: async () => 1 })
        return getCurrentContext()
      })(),
    ])
    expect(seen).toBeUndefined()
    expect(await saved(store)).toEqual([])
  })

  it('keeps nested contexts apart, side by side and after an await', async () => {
    const seen = await withContext({ actor: 'outer', priority: 'flex' }, async () => {
      await later(5)
      const inner = await Promise.all(
        ['one', 'two'].map((actor, index) =>
          withContext({ actor }, async () => {
            await later(10 * (index + 1))
            return [getCurrentContext()?.actor, getCurrentContext()?.priority]
          })
        )
      )
      return [...inner, getCurrentContext()?.actor]
    })
    expect(seen).toEqual([['one', 'flex'], ['two', 'flex'], 'outer'])
  })

  it('runs the work of a promise in the context where it was made', async () => {
    const seen: unknown[] = []
    let promise: DurablePromise<void> | undefined
    await withContext({ provider: createMemoryProvider(), actor: 'a' }, async () => {
      promise = new DurablePromise({
        method: 'of.a',
        executor: async () => {
          await later(5)
          seen.push(getCurrentContext()?.actor)
          if (seen.length === 1) throw new Error('once more')
        },
      })
    })
    await expect(promise!.then()).rejects.toThrow('once more')
    await withContext({ actor: 'b' }, () => promise!.retry())
    expect(seen).toEqual(['a', 'a'])
  })

  it('sends a batch without the context of the call that started its timer', async () => {
    const stores = { a: createMemoryProvider(), b: createMemoryProvider() }
    const queue = createExecutionQueue({ batchWindow: 40, flushOnExit: false })
    const sent: unknown[] = []
    queue.registerProvider({
      name: 'of',
      supportsBatch: true,
      supportsFlex: false,
      submitBatch: async (requests) => {
        sent.push([requests.length, getCurrentContext()])
        return { batchId: 'x', count: requests.length }
      },
      getBatchStatus: async () => {
        throw new Error('not used')
      },
      async *streamResults() {},
    })

    for (const who of ['a', 'b'] as const) {
      await withContext({ provider: stores[who], actor: who, priority: 'batch' }, async () => {
        new DurablePromise({ method: `of.${who}`, executor: async () => who })
      })
    }
    await later(80)

    expect(sent).toEqual([[2, undefined]])
    expect(await saved(stores.a)).toEqual([['of.a', 'a']])
    expect(await saved(stores.b)).toEqual([['of.b', 'b']])
    queue.destroy()
  })
}
