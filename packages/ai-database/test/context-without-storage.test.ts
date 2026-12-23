/** withContext() in a runtime without AsyncLocalStorage, such as a browser */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/async-local.js', () => ({ asyncLocal: () => ({ storage: null }) }))

import {
  ClickHouseDurableProvider,
  createMemoryProvider,
  DurablePromise,
  getCurrentContext,
  setBatchScheduler,
  withContext,
} from '../src/index.js'
import { later, saved } from './context-per-call.js'

const OVERLAP = /no AsyncLocalStorage/
const actor = () => getCurrentContext()?.actor

describe('withContext() without AsyncLocalStorage', () => {
  afterEach(() => {
    // Nothing of a finished call is left
    expect(getCurrentContext()).toBeUndefined()
    setBatchScheduler(null)
  })

  it('works for one call after the other, also after an await', async () => {
    for (const who of ['a', 'b']) {
      const provider = createMemoryProvider()
      const work = () =>
        withContext({ provider, actor: who }, async () => {
          await later(5)
          await Promise.all(
            [1, 2].map(
              (n) =>
                new DurablePromise({
                  method: `of.${who}${n}`,
                  executor: async () => {
                    await later(5 * n)
                    expect(actor()).toBe(who)
                  },
                })
            )
          )
          return actor()
        })
      expect(await work()).toBe(who)
      expect(await saved(provider)).toEqual([
        [`of.${who}1`, who],
        [`of.${who}2`, who],
      ])
    }
  })

  it('works for nested contexts that start before an await', async () => {
    const seen = await withContext({ actor: 'outer', priority: 'flex' }, async () => {
      const inner = await withContext({ actor: 'inner' }, async () => {
        await later(5)
        return [actor(), getCurrentContext()?.priority]
      })
      return [inner, actor()]
    })
    expect(seen).toEqual([['inner', 'flex'], 'outer'])
  })

  it('refuses a call that overlaps another, and leaves the first as it is', async () => {
    const a = createMemoryProvider()
    const first = withContext({ provider: a, actor: 'a' }, async () => {
      await later(20)
      await new DurablePromise({ method: 'of.a', executor: async () => 1 })
      return actor()
    })
    let ran = false
    await expect(
      withContext({ actor: 'b' }, async () => {
        ran = true
      })
    ).rejects.toThrow(OVERLAP)
    expect(ran).toBe(false)
    expect(await first).toBe('a')
    expect(await saved(a)).toEqual([['of.a', 'a']])
  })

  it('refuses a nested context after an await, which it cannot tell from another call', async () => {
    await withContext({ actor: 'outer' }, async () => {
      await later(5)
      await expect(withContext({ actor: 'inner' }, async () => 1)).rejects.toThrow(OVERLAP)
      expect(actor()).toBe('outer')
    })
  })

  it('refuses to guess between two nested contexts side by side', async () => {
    const read = async () => {
      expect(actor()).toBeDefined()
      await later(5)
      return actor()
    }
    await withContext({ actor: 'outer' }, async () => {
      const results = await Promise.allSettled(
        ['one', 'two'].map((who) => withContext({ actor: who }, read))
      )
      expect(results[0]).toMatchObject({
        status: 'rejected',
        reason: { message: expect.stringMatching(OVERLAP) },
      })
    })
  })

  it('refuses a context while the work of an earlier one still runs', async () => {
    let promise: DurablePromise<string | undefined> | undefined
    await withContext({ actor: 'a' }, async () => {
      promise = new DurablePromise({
        method: 'of.a',
        executor: async () => {
          await later(20)
          return actor()
        },
      })
    })
    await expect(withContext({ actor: 'b' }, async () => 1)).rejects.toThrow(OVERLAP)
    expect(await promise).toBe('a')
    expect(await withContext({ actor: 'b' }, async () => actor())).toBe('b')
  })

  it('takes a promise that brings all its settings, also where it cannot tell the calls apart', async () => {
    const own = createMemoryProvider()
    await withContext({ actor: 'outer' }, async () => {
      const calls = ['one', 'two'].map((who) => withContext({ actor: who }, () => later(20)))
      await later(5)
      expect(() => new DurablePromise({ method: 'of.x', executor: async () => 1 })).toThrow(OVERLAP)
      await new DurablePromise({
        method: 'of.x',
        provider: own,
        actor: 'x',
        priority: 'standard',
        executor: async () => 1,
      })
      await Promise.all(calls)
    })
    expect(await saved(own)).toEqual([['of.x', 'x']])
  })

  it('does not hang when the work of a batch closes its store', async () => {
    const provider = new ClickHouseDurableProvider({
      executor: {
        query: async () => [],
        insert: async () => {},
        command: async () => {},
        close: async () => {},
      },
      autoRecover: false,
    })
    const promise = new DurablePromise({
      method: 'of.x',
      provider: createMemoryProvider(),
      actor: 'x',
      priority: 'batch',
      executor: async () => {
        await later(5)
        await provider.close()
        return 'closed'
      },
    })
    await provider.flush()
    expect(await promise).toBe('closed')
  })

  it('ends the context when the work throws, at once or later', async () => {
    const now = () => {
      throw new Error('now')
    }
    await expect(withContext({ actor: 'a' }, now)).rejects.toThrow('now')
    await expect(withContext({ actor: 'a' }, () => later(1).then(now))).rejects.toThrow('now')
  })
})
