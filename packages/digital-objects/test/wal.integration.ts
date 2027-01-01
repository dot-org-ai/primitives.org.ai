/** The WAL and snapshots, on a real R2 bucket. */
import { env, runInDurableObject } from 'cloudflare:test'
import { afterEach, describe, expect, vi } from 'vitest'
import { createDBProviderAdapter } from '../src/ai-database-adapter.js'
import { ReplayGapError } from '../src/errors.js'
import { MemoryProvider } from '../src/memory-provider.js'
import { testsWithOwn } from './own-scope.js'
import type { Action, DigitalObjectsProvider } from '../src/types.js'
import {
  appendWAL,
  compactWAL,
  createSnapshot,
  replayWAL,
  restoreSnapshot,
  type Snapshot,
  type WALEntry,
} from '../src/r2-persistence.js'

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    BACKUPS: R2Bucket
    NS: DurableObjectNamespace
  }
}

type ReplayAfter = Parameters<typeof replayWAL>[3]

const T = 1_766_400_000_000
const r2 = () => env.BACKUPS
const { it, own } = testsWithOwn(() => ({ ns: crypto.randomUUID() as string }))
// A test that reached its time limit can leave its clock behind
afterEach(() => void vi.restoreAllMocks())

const set = (n: unknown, timestamp = T, id = 'a'): WALEntry => ({
  type: 'create',
  noun: 'Post',
  id,
  data: { n },
  timestamp,
})
const append = (n: unknown, timestamp?: number) => appendWAL(r2(), own().ns, set(n, timestamp))
const keys = async () =>
  (await r2().list({ prefix: `wal/${own().ns}/` })).objects.map(({ key }) => key)
/** An entry under the key that earlier versions gave it */
const old = (n: unknown, timestamp: number) =>
  r2().put(`wal/${own().ns}/${timestamp}.json`, JSON.stringify(set(n, timestamp)))

/** The values of `n` in the order in which a replay stores them */
async function replayed(after?: Parameters<typeof replayWAL>[3]) {
  const target = new MemoryProvider()
  const order: unknown[] = []
  const put = target.put.bind(target)
  target.put = ((noun: string, data: { n: unknown }, id: string) => {
    order.push(data.n)
    return put(noun, data, id)
  }) as typeof target.put
  expect(await replayWAL(target, r2(), own().ns, after)).toBe(order.length)
  return order
}

describe('the order of the WAL', () => {
  it('keeps every entry of one millisecond', async () => {
    for (const n of [1, 2, 3]) await append(n)
    expect(await replayed()).toEqual([1, 2, 3])
    await Promise.all(Array.from({ length: 20 }, (_, n) => append(n + 4)))
    expect(await replayed()).toEqual(Array.from({ length: 23 }, (_, n) => n + 1))
  })

  it('is the order of the calls of one process, whichever reply comes first', async () => {
    vi.resetModules()
    const other = (await import('../src/r2-persistence.js')).appendWAL
    let seed = 1
    const wait = () => {
      seed = (seed * 48_271) % 2_147_483_647
      return new Promise((resolve) => setTimeout(resolve, seed % 8))
    }
    const bucket = {
      list: async (options: R2ListOptions) => {
        await wait()
        const page = await r2().list(options)
        await wait()
        return page
      },
      put: async (key: string, value: string) => {
        await wait()
        await r2().put(key, value)
      },
    } as unknown as R2Bucket
    const numbers = Array.from({ length: 12 }, (_, n) => n)
    for (let round = 0; round < 10; round++) {
      own().ns = crypto.randomUUID()
      const theirs = numbers.map(async (n) => {
        await wait()
        await other(bucket, own().ns, set(`other ${n}`))
      })
      const ours = numbers.map((n) => appendWAL(bucket, own().ns, set(n)))
      await Promise.all([...theirs, ...ours])
      const order = await replayed()
      expect(order).toHaveLength(24)
      expect(order.filter((n) => typeof n === 'number')).toEqual(numbers)
    }
  })

  it('is the order of writing when the clock steps back', async () => {
    for (const [n, step] of [0, -5_000, -4_999, 1, -9_000, 2].entries()) await append(n, T + step)
    expect(await replayed()).toEqual([0, 1, 2, 3, 4, 5])
    expect((await keys()).every((key, i, all) => !i || all[i - 1]! < key)).toBe(true)
  })

  it('holds across writers and restarts whose clocks differ', async () => {
    const writers: (typeof appendWAL)[] = []
    for (const _ of [0, 1]) {
      vi.resetModules()
      writers.push((await import('../src/r2-persistence.js')).appendWAL)
    }
    expect(writers[0]).not.toBe(writers[1])
    for (let n = 0; n < 6; n++)
      await writers[n % 2]!(r2(), own().ns, set(n, n % 2 ? T - 60_000 : T))
    expect(await replayed()).toEqual([0, 1, 2, 3, 4, 5])
    // At the same moment, neither loses an entry
    await Promise.all(
      writers.flatMap((write) => [write(r2(), own().ns, set('x')), write(r2(), own().ns, set('x'))])
    )
    expect(await replayed()).toHaveLength(10)
  })

  it('counts on in one millisecond without end', async () => {
    await r2().put(`wal/${own().ns}/${T}_999999_w_1.json`, JSON.stringify(set(1)))
    for (const n of [2, 3]) await append(n)
    expect(await replayed()).toEqual([1, 2, 3])
  })

  it('takes in the keys of earlier versions', async () => {
    await old(1, T - 1)
    await old(2, T)
    await append(3)
    await old(4, T + 1)
    await append(5)
    await old(6, T + 2)
    expect(await replayed()).toEqual([1, 2, 3, 4, 5, 6])
    expect(await replayed(T)).toEqual([4, 5, 6])
  })

  it('places keys of earlier versions with more than 13 digits by their first 13', async () => {
    await old(1, T)
    await old(2, (T + 1) * 1_000 + 5)
    await append(3, T)
    await append(4, T + 9)
    expect(await replayed()).toEqual([1, 2, 3, 4])
  })

  it('leaves out namespaces whose name continues this one', async () => {
    await append(1)
    await appendWAL(r2(), `${own().ns}/other`, set(2))
    expect(await replayed()).toEqual([1])
  })

  it('refuses a timestamp that has no place in it', async () => {
    for (const timestamp of [NaN, -1, Infinity, T * 10, T * 1_000])
      await expect(append(1, timestamp)).rejects.toThrow('timestamp')
  })
})

describe('snapshots and the WAL', () => {
  const at = async <T>(time: number, work: () => Promise<T>) => {
    own()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(time)
    try {
      return await work()
    } finally {
      clock.mockRestore()
    }
  }
  const snapshot = (time: number, options?: { timestamp: boolean }) =>
    at(time, () => createSnapshot(new MemoryProvider(), r2(), own().ns, options))

  for (const timestamp of [true, false])
    it(`keep what a writer with a slow clock adds after ${
      timestamp ? 'a dated' : 'the latest'
    } one`, async () => {
      await append(1)
      const { timestamp: time, ...result } = await snapshot(T + 10, { timestamp })
      await append(2, T - 5_000)
      expect(await replayed(time)).toEqual([2])
      expect(await replayed({ timestamp: time, ...result })).toEqual([2])
      expect(await compactWAL(r2(), own().ns, time)).toBe(1)
      expect(await replayed()).toEqual([2])
    })

  it('keep the order after the WAL was compacted to nothing', async () => {
    await append(1)
    const first = await snapshot(T + 10)
    expect(await compactWAL(r2(), own().ns)).toBe(1)
    await append(2, T - 5_000)
    expect(await replayed(first)).toEqual([2])
    expect(await compactWAL(r2(), own().ns)).toBe(0)
    expect(await compactWAL(r2(), own().ns, T + 10)).toBe(0)
    expect(await replayed(T + 10)).toEqual([2])

    // One small object stays, however often this happens
    for (const n of [1, 2]) {
      await snapshot(T + 20 + n)
      await compactWAL(r2(), own().ns)
    }
    expect(await keys()).toHaveLength(1)
  })

  for (const fault of ['a delete failed', 'another compaction ran before the delete'])
    it(`keep their marker when ${fault}`, async () => {
      // A writer whose id sorts after the name of the marker
      vi.resetModules()
      const id = vi.spyOn(crypto, 'randomUUID')
      id.mockReturnValueOnce('ffffffff-ffff-4fff-bfff-ffffffffffff')
      const late = (await import('../src/r2-persistence.js')).appendWAL
      await late(r2(), own().ns, set(1))
      id.mockRestore()
      const first = await snapshot(T + 10)

      let failed = false
      const bucket = {
        get: (key: string, options?: R2GetOptions) => r2().get(key, options),
        put: (key: string, value: string) => r2().put(key, value),
        list: (options: R2ListOptions) => r2().list(options),
        delete: async (batch: string[]) => {
          if (!failed) {
            failed = true
            if (fault === 'a delete failed') throw new Error('R2 is down')
            await compactWAL(r2(), own().ns)
          }
          await r2().delete(batch)
        },
      } as unknown as R2Bucket
      await compactWAL(bucket, own().ns).catch(() => {})
      expect(failed).toBe(true)
      await compactWAL(r2(), own().ns)
      expect(await keys()).toEqual([expect.stringContaining('compacted')])

      await append(2, T - 5_000)
      expect(await replayed(first)).toEqual([2])
      expect(await compactWAL(r2(), own().ns)).toBe(0)
      expect(await replayed()).toEqual([2])
    })

  it('delete nothing without a snapshot that covers it', async () => {
    for (const n of [1, 2, 3]) await append(n, T + n)
    expect(await compactWAL(r2(), own().ns)).toBe(0)
    expect(await compactWAL(r2(), own().ns, T + 3)).toBe(0)
    // A snapshot of an earlier version does not say what it covers
    await r2().put(
      `snapshots/${own().ns}/latest.json`,
      JSON.stringify({ version: 1, timestamp: T + 4 })
    )
    expect(await compactWAL(r2(), own().ns, T + 4)).toBe(0)
    await snapshot(T + 5)
    expect(await compactWAL(r2(), own().ns, T + 3)).toBe(2)
    await append(4, T + 6)
    expect(await compactWAL(r2(), own().ns, T + 100)).toBe(1)
    expect(await replayed()).toEqual([4])
  })

  it('refuse a snapshot of another namespace', async () => {
    await append(1)
    const shop = own().ns
    own().ns = `${shop}/eu"${'x'.repeat(300)}`
    for (const n of [1, 2]) await append(n, T + n)
    const other = await snapshot(T + 10, { timestamp: true })
    const stored = await (await r2().get(other.key))!.json<Snapshot>()
    // A copy in the place of this namespace is no better
    await r2().put(`snapshots/${shop}/latest.json`, JSON.stringify(stored))
    own().ns = shop
    for (const call of [
      () => compactWAL(r2(), own().ns, other),
      () => compactWAL(r2(), own().ns),
      () => compactWAL(r2(), own().ns, T + 10),
      () => replayWAL(new MemoryProvider(), r2(), own().ns, other),
      () => replayWAL(new MemoryProvider(), r2(), own().ns, stored),
      () => replayWAL(new MemoryProvider(), r2(), own().ns, T + 10),
    ])
      await expect(call(), String(call)).rejects.toThrow('namespace')
    expect(await replayed()).toEqual([1])
    own().ns = other.key.slice('snapshots/'.length, other.key.lastIndexOf('/'))
    expect(await compactWAL(r2(), own().ns, other)).toBe(2)
  })

  it('count only what the stored snapshot covers when an older one replaced it', async () => {
    await append(1)
    const slow = new MemoryProvider()
    const listVerbs = slow.listVerbs.bind(slow)
    slow.listVerbs = async () => {
      await append(2)
      await snapshot(T + 20)
      return listVerbs()
    }
    await at(T + 10, () => createSnapshot(slow, r2(), own().ns))
    expect(await compactWAL(r2(), own().ns)).toBe(1)
    expect(await replayed()).toEqual([2])
  })

  it('replay to the end when a record is changed and deleted during one', async () => {
    const source = new MemoryProvider()
    await source.create('Post', { n: 1 }, 'a')
    await append(1)
    const listVerbs = source.listVerbs.bind(source)
    source.listVerbs = async () => {
      await source.update('a', { n: 2 })
      await appendWAL(r2(), own().ns, { type: 'update', id: 'a', data: { n: 2 }, timestamp: T })
      await source.delete('a')
      await appendWAL(r2(), own().ns, { type: 'delete', id: 'a', timestamp: T })
      await source.create('Post', { n: 3 }, 'b')
      await appendWAL(r2(), own().ns, set(3, T, 'b'))
      return listVerbs()
    }
    const result = await at(T + 10, () => createSnapshot(source, r2(), own().ns))
    const target = new MemoryProvider()
    await restoreSnapshot(target, r2(), own().ns)
    expect(await replayWAL(target, r2(), own().ns, result)).toBe(3)
    expect(await target.get('a')).toBeNull()
    expect((await target.get('b'))?.data).toEqual({ n: 3 })
  })

  it('perform an action once that was made while one ran', async () => {
    const source = new MemoryProvider()
    const log = ({ id, verb, subject }: Action<unknown>) =>
      appendWAL(r2(), own().ns, { type: 'perform', id, verb, subject, timestamp: T })
    await log(await source.perform('like', 'covered'))
    // This one is stored before the snapshot starts, and logged after
    const early = await source.perform('like', 'early')
    const listVerbs = source.listVerbs.bind(source)
    source.listVerbs = async () => {
      source.listVerbs = listVerbs
      await log(early)
      await log(await source.perform('like', 'meanwhile'))
      return listVerbs()
    }
    const results = []
    for (const timestamp of [true, false])
      results.push(await at(T + 10, () => createSnapshot(source, r2(), own().ns, { timestamp })))
    const result = results[0]!
    await log(await source.perform('like', 'after'))
    const stored = await (await r2().get(result.key))!.json<Snapshot>()
    const subjects = async (after: Parameters<typeof replayWAL>[3]) => {
      const target = new MemoryProvider()
      await restoreSnapshot(target, r2(), own().ns, result.key)
      await replayWAL(target, r2(), own().ns, after)
      return (await target.listActions()).map(({ subject }) => subject)
    }
    for (const after of [result, stored, result.timestamp, { timestamp: T + 10, wal: result.wal }])
      expect(await subjects(after)).toEqual(['covered', 'early', 'meanwhile', 'after'])

    // The snapshot is gone, so nothing tells what it held: twice is better than never
    await r2().delete([result.key, `snapshots/${own().ns}/latest.json`])
    const target = new MemoryProvider()
    expect(await replayWAL(target, r2(), own().ns, result)).toBe(3)
    expect(await target.listActions()).toHaveLength(3)
  })

  describe('and actions that were deleted', () => {
    const edges = async (source: DigitalObjectsProvider) =>
      (await source.listActions()).map(({ subject, data }) => `${subject}:${JSON.stringify(data)}`)
    const like = async (source: MemoryProvider, subject: string, data?: unknown) => {
      const action = await source.perform('like', subject, 'post', data)
      const { id, verb, object } = action
      await appendWAL(r2(), own().ns, {
        type: 'perform',
        id,
        verb,
        subject,
        object,
        data,
        timestamp: T,
      })
      return action
    }
    const remove = async (source: MemoryProvider, { id }: Action<unknown>) => {
      const { verb, subject, object, data } = (await source.getAction(id))!
      await source.deleteAction(id)
      const entry = { type: 'deleteAction', id, verb, subject, object, data, timestamp: T } as const
      await appendWAL(r2(), own().ns, entry)
    }
    const unlike = async (source: MemoryProvider, subject: string) => {
      await createDBProviderAdapter(source).unrelate('User', subject, 'like', 'Post', 'post')
      const entry = {
        type: 'unrelate',
        verb: 'like',
        subject,
        object: 'post',
        timestamp: T,
      } as const
      await appendWAL(r2(), own().ns, entry)
    }
    /** Runs `work` in the middle of a snapshot, before that reads the actions */
    const during = (source: MemoryProvider, work: () => Promise<unknown>) => {
      const listVerbs = source.listVerbs.bind(source)
      source.listVerbs = async () => {
        source.listVerbs = listVerbs
        await work()
        return listVerbs()
      }
      return at(T + 10, () => createSnapshot(source, r2(), own().ns, { timestamp: true }))
    }
    const restored = async (from: { key: string } | undefined, after?: ReplayAfter) => {
      const target = new MemoryProvider()
      if (from) await restoreSnapshot(target, r2(), own().ns, from.key)
      await replayWAL(target, r2(), own().ns, after ?? (from as ReplayAfter))
      return edges(target)
    }

    it('keep them deleted, whatever the snapshot holds', async () => {
      const source = new MemoryProvider()
      const old = await like(source, 'old', { stars: 1, by: 'a' })
      await like(source, 'old', { stars: 2 })
      const early = await like(source, 'early')
      await like(source, 'gone')
      await like(source, 'gone')
      let meanwhile!: Action<unknown>
      const result = await during(source, async () => {
        await remove(source, early)
        meanwhile = await like(source, 'meanwhile')
      })
      await remove(source, meanwhile)
      await remove(source, old)
      const after = await like(source, 'after')
      await like(source, 'after')
      await remove(source, after)
      await unlike(source, 'gone')
      await unlike(source, 'never')
      const expected = ['old:{"stars":2}', 'after:undefined']
      expect(await edges(source)).toEqual(expected)
      const stored = await (await r2().get(result.key))!.json<Snapshot>()
      for (const after of [result, stored, result.timestamp])
        expect(await restored(result, after)).toEqual(expected)
      const sqlite = env.NS.get(env.NS.newUniqueId())
      const { ns } = own() // The callback runs in another request
      await runInDurableObject(sqlite, async (object) => {
        const target = object as unknown as DigitalObjectsProvider
        await restoreSnapshot(target, r2(), ns, result.key)
        await replayWAL(target, r2(), ns, result)
        expect(await edges(target)).toEqual(expected)
      })
      // Without a snapshot, from the first entry on
      expect(await restored(undefined)).toEqual(expected)
    })

    it('keep an action deleted when its deletion was logged first', async () => {
      const source = new MemoryProvider()
      const result = await during(source, async () => {})
      const [kept, gone] = [await source.perform('like', 'a'), await source.perform('like', 'a')]
      const log = (type: 'perform' | 'deleteAction', { id }: Action<unknown>) =>
        appendWAL(r2(), own().ns, { type, id, verb: 'like', subject: 'a', timestamp: T })
      await log('perform', kept)
      await log('deleteAction', gone)
      await log('perform', gone)
      expect(await restored(result)).toEqual(['a:undefined'])
      expect(await restored(undefined)).toEqual(['a:undefined'])
    })

    it('are found with few reads, however many are deleted', async () => {
      const source = new MemoryProvider()
      const all = 1_500
      for (let n = 0; n < all; n++) await source.perform('like', 'a', 'post', { n })
      const result = await during(source, async () => {})
      const actions = [...(await source.listActions({ limit: 1000 }))]
      actions.push(...(await source.listActions({ limit: 1000, offset: 1000 })))
      // The oldest, the newest and some between, and one that is made and deleted after
      const gone = [...actions.slice(0, 20), ...actions.slice(700, 720), ...actions.slice(-20)]
      for (const action of gone) await remove(source, action)
      await remove(source, await like(source, 'a', { n: 0 }))
      await like(source, 'a', { n: 0 })

      const target = new MemoryProvider()
      await restoreSnapshot(target, r2(), own().ns, result.key)
      const reads = vi.spyOn(target, 'listActions')
      await replayWAL(target, r2(), own().ns, result)
      expect(reads.mock.calls.length).toBeLessThan(25)
      reads.mockRestore()
      const left = async (provider: MemoryProvider) =>
        (
          await Promise.all(
            [0, 1000].map((offset) => provider.listActions({ limit: 1000, offset }))
          )
        )
          .flat()
          .map(({ data }) => (data as { n: number }).n)
      expect(await left(target)).toEqual(await left(source))
      expect(await left(target)).toHaveLength(all - 60 + 1)
    })

    it('find another equal action when one is gone meanwhile', async () => {
      const source = new MemoryProvider()
      const liked = [await like(source, 'a'), await like(source, 'a'), await like(source, 'a')]
      const result = await during(source, async () => {})
      await remove(source, liked[0]!)
      await remove(source, liked[1]!)
      const target = new MemoryProvider()
      await restoreSnapshot(target, r2(), own().ns, result.key)
      const ids = (await target.listActions()).map(({ id }) => id)
      const deleteAction = target.deleteAction.bind(target)
      target.deleteAction = async (id) => {
        // Somebody else deletes the second when the replay deletes the first
        if (id === ids[0]) await deleteAction(ids[1]!)
        return deleteAction(id)
      }
      await replayWAL(target, r2(), own().ns, result)
      expect(await target.listActions()).toEqual([])
    })

    it('keep a relation that was removed and made again during a snapshot', async () => {
      const source = new MemoryProvider()
      await like(source, 'a', 1)
      const result = await during(source, async () => {
        await unlike(source, 'a')
        await like(source, 'a', 2)
      })
      expect(await edges(source)).toEqual(['a:2'])
      expect(await restored(result)).toEqual(['a:2'])
    })

    it('tell when they cannot know which action was deleted', async () => {
      const source = new MemoryProvider()
      await like(source, 'a')
      const result = await during(source, async () => {})
      // Restored actions have new ids, which no snapshot holds
      const second = new MemoryProvider()
      await restoreSnapshot(second, r2(), own().ns, result.key)
      await remove(second, (await second.listActions())[0]!)
      await append('last')
      const target = new MemoryProvider()
      await restoreSnapshot(target, r2(), own().ns, result.key)
      const error = await replayWAL(target, r2(), own().ns, result).catch((error: unknown) => error)
      expect(error).toBeInstanceOf(ReplayGapError)
      expect((error as ReplayGapError).missing).toHaveLength(1)
      expect(await target.get('a')).not.toBeNull()
      expect(await target.listActions()).toHaveLength(1)
    })
  })

  it('stop a replay at an entry of a type that this version does not know', async () => {
    await append(1)
    await appendWAL(r2(), own().ns, { type: 'rename', id: 'a', timestamp: T } as never)
    await append(2)
    const target = new MemoryProvider()
    await expect(replayWAL(target, r2(), own().ns)).rejects.toThrow(/"rename".*[Uu]pdate/s)
    expect((await target.get('a'))?.data).toEqual({ n: 1 })
  })

  it('replay to the end, and then tell which changes had no record', async () => {
    const update = (id: string) =>
      appendWAL(r2(), own().ns, { type: 'update', id, data: { n: 0 }, timestamp: T })
    for (const id of ['lost', 'replaced', 'lost']) await update(id)
    await appendWAL(r2(), own().ns, set(1, T, 'replaced'))
    await append(2)
    const target = new MemoryProvider()
    const error = await replayWAL(target, r2(), own().ns).then(
      () => undefined,
      (error: unknown) => error
    )
    expect(error).toBeInstanceOf(ReplayGapError)
    const { message, replayed, missing } = error as ReplayGapError
    expect(message).toContain('lost')
    expect(replayed).toBe(5)
    expect(missing.map(({ id }) => id)).toEqual(['lost', 'lost'])
    expect(missing.every(({ key }) => key.startsWith(`wal/${own().ns}/`))).toBe(true)
    expect((await target.get('a'))?.data).toEqual({ n: 2 })
    expect((await target.get('replaced'))?.data).toEqual({ n: 1 })
  })

  it('stop a replay at an update that fails for another reason', async () => {
    await append(1)
    await appendWAL(r2(), own().ns, { type: 'update', id: 'a', data: { n: 2 }, timestamp: T })
    const target = new MemoryProvider()
    target.update = async () => {
      throw new Error('The disk is full')
    }
    await expect(replayWAL(target, r2(), own().ns)).rejects.toThrow('The disk is full')
  })

  it('of one millisecond have times of their own', async () => {
    const source = new MemoryProvider()
    const make = async (n: number, timestamp: boolean) => {
      await source.put('Post', { n }, 'a')
      await append(n)
      return at(T + 10, () => createSnapshot(source, r2(), own().ns, { timestamp }))
    }
    const results = [await make(1, true), await make(2, true), await make(3, false)]
    // Another process, whose clock says the same
    vi.resetModules()
    const other = await import('../src/r2-persistence.js')
    await append(4)
    results.push(
      await at(T + 10, () => other.createSnapshot(source, r2(), own().ns, { timestamp: true }))
    )
    expect(new Set(results.slice(0, 3).map(({ timestamp }) => timestamp)).size).toBe(3)
    expect(results[3]!.timestamp).toBe(results[2]!.timestamp)
    await append(5)
    const left = [[2, 3, 4, 5], [3, 4, 5], [4, 5], [5]]
    for (const [i, { timestamp, key }] of results.entries()) {
      // The last snapshot without a name of its own and one of another process can have the same time
      if (i >= 2) await expect(replayed(timestamp)).rejects.toThrow('Two snapshots')
      else expect(await replayed(timestamp)).toEqual(left[i])
      expect((await (await r2().get(key))!.json<Snapshot>()).timestamp).toBe(timestamp)
      expect(await replayed(results[i])).toEqual(left[i])
    }
  })

  it('end with an error if the bucket never stores them', async () => {
    let puts = 0
    const full = {
      list: async () => ({ objects: [], truncated: false }),
      get: async () => null,
      put: async () => (++puts > 1_000 ? {} : null),
    } as unknown as R2Bucket
    await expect(
      createSnapshot(new MemoryProvider(), full, own().ns, { timestamp: true })
    ).rejects.toThrow(/not stored after 10 attempts/)
    expect(puts).toBe(10)
  })

  it('of one millisecond do not replace each other', async () => {
    const results = []
    for (const name of ['one', 'two']) {
      const source = new MemoryProvider()
      await source.create('Post', {}, name)
      results.push(await at(T, () => createSnapshot(source, r2(), own().ns, { timestamp: true })))
    }
    expect(results[0]!.key).toBe(`snapshots/${own().ns}/${T}.json`)
    for (const [i, name] of ['one', 'two'].entries()) {
      const target = new MemoryProvider()
      await restoreSnapshot(target, r2(), own().ns, results[i]!.key)
      expect(await target.get(name)).not.toBeNull()
    }
  })

  it('read more than one page of the WAL', async () => {
    await Promise.all(Array.from({ length: 1_005 }, (_, n) => append(n, T + n)))
    await append('last', T - 1)
    expect((await replayed()).at(-1)).toBe('last')
    await snapshot(T + 5_000)
    expect(await compactWAL(r2(), own().ns)).toBe(1_006)
  })
})
