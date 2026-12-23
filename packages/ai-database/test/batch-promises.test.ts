/** DurablePromises with priority `batch`: the scheduler must run their work */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClickHouseDurableProvider } from '../src/durable-clickhouse.js'
import { DurablePromise, getCurrentContext, withContext } from '../src/durable-promise.js'
import { createExecutionQueue, type BatchProvider } from '../src/execution-queue.js'
import { createMemoryProvider } from '../src/memory-provider.js'

const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('batch promises in an ExecutionQueue', () => {
  const open = (batchWindow = 60_000, batch = 1000) =>
    createExecutionQueue({ batchWindow, flushOnExit: false, concurrency: { standard: 2, batch } })
  let queue: ReturnType<typeof open> | undefined
  afterEach(() => queue?.destroy())

  const make = (provider = createMemoryProvider(), work: () => Promise<unknown> = async () => 1) =>
    new DurablePromise({ method: 'test.work', priority: 'batch', provider, executor: work })

  it('waits for flush(), which returns when the work is done', async () => {
    queue = open()
    const provider = createMemoryProvider()
    const ran: number[] = []
    const promises = [1, 2, 3].map((n) =>
      make(provider, async () => {
        await later(5)
        ran.push(n)
        if (n === 2) throw new Error('two')
        return n
      })
    )
    const outcome = Promise.allSettled(promises)
    await later(10)
    expect(ran).toEqual([])
    expect(queue.pending).toBe(3)

    await queue.flush()
    expect(ran.sort()).toEqual([1, 2, 3])
    expect((await outcome).map(({ status }) => status)).toEqual([
      'fulfilled',
      'rejected',
      'fulfilled',
    ])
    expect((await provider.listActions()).map(({ status }) => status)).toEqual([
      'completed',
      'failed',
      'completed',
    ])
    expect(queue.getStats().totals).toMatchObject({ pending: 0, completed: 2, failed: 1 })
  })

  it('runs them when the window ends, each in the context where it was made', async () => {
    queue = open(20)
    const seen: unknown[] = []
    const provider = createMemoryProvider()
    const promises: DurablePromise<unknown>[] = []
    for (const actor of ['a', 'b']) {
      await withContext({ actor }, async () => {
        promises.push(make(provider, async () => seen.push(getCurrentContext()?.actor)))
      })
    }
    await Promise.all(promises)
    expect(seen.sort()).toEqual(['a', 'b'])
  })

  it('does not run one that was cancelled, or one twice', async () => {
    queue = open()
    const work = vi.fn(async () => 1)
    const [first, second] = [make(undefined, work), make(undefined, work)]
    await later(5)
    await first.cancel()
    await first.then(undefined, () => {})
    await Promise.all([queue.flush(), second.run(), second.run()])
    expect(work).toHaveBeenCalledOnce()
  })

  it('waits for dependencies without taking the place of the work they need', async () => {
    queue = open()
    const provider = createMemoryProvider()
    let end = () => {}
    const base = new DurablePromise({
      method: 'test.base',
      provider,
      executor: () => new Promise<void>((resolve) => (end = resolve)),
    })
    await later(5)
    const order: string[] = []
    const dependent = [1, 2].map(
      () =>
        new DurablePromise({
          method: 'test.after',
          priority: 'batch',
          provider,
          dependsOn: [base.actionId],
          executor: async () => order.push('after'),
        })
    )
    const free = make(provider, async () => {
      order.push('free')
      end()
    })
    await later(5)
    await queue.flush()
    await Promise.all([...dependent, free])
    expect(order).toEqual(['free', 'after', 'after'])
  })

  it('runs them itself if the batch provider refuses them or has no batches', async () => {
    queue = open()
    const provider = (name: string, supportsBatch: boolean): BatchProvider => ({
      name,
      supportsBatch,
      supportsFlex: false,
      submitBatch: async () => {
        throw new Error('refused')
      },
      getBatchStatus: async () => {
        throw new Error('not used')
      },
      async *streamResults() {},
    })
    queue.registerProvider(provider('refuses', true))
    queue.registerProvider(provider('none', false))
    const promises = ['refuses.a', 'none.a'].map(
      (method) =>
        new DurablePromise({
          method,
          priority: 'batch',
          provider: createMemoryProvider(),
          executor: async () => method,
        })
    )
    await later(5)
    await queue.flush()
    expect(await Promise.all(promises)).toEqual(['refuses.a', 'none.a'])
  })
})

describe('batch promises in ClickHouseDurableProvider', () => {
  type Row = Record<string, unknown>
  function open(namespace: string) {
    const rows = new Map<string, Row>()
    let isAway = false
    const provider = new ClickHouseDurableProvider({
      executor: {
        async query<T>(sql: string) {
          const id = / id = '([^']*)'/.exec(sql)?.[1]
          return [...rows.values()].filter((row) => row['id'] === id) as T[]
        },
        async insert<T>(_table: string, values: T[]) {
          if (isAway && (values as Row[]).some((row) => row['batch'])) throw new Error('away')
          for (const row of structuredClone(values) as Row[]) rows.set(String(row['id']), row)
        },
        command: async () => {},
        close: async () => {},
      },
      namespace,
      autoRecover: false,
    })
    return { provider, rows, goAway: () => (isAway = true) }
  }

  it('runs the promises of its own store, and keeps their row whole', async () => {
    const [a, b] = [open('a'), open('b')]
    const work = { method: 'test.work', priority: 'batch' as const, args: [1] }
    const promise = a.provider.createPromise({
      ...work,
      actor: 'ann',
      executor: async () => 'done',
    })
    await later(5)
    // b was made last, so it is the scheduler of the process
    await b.provider.flush()
    expect(promise.status).toBe('pending')

    await a.provider.flush()
    expect(await promise).toBe('done')
    expect(a.rows.get(promise.actionId)).toMatchObject({
      actor: 'ann',
      object: 'test.work',
      status: 'completed',
      batch: expect.stringMatching(/.+/),
      batchTotal: 1,
    })
    expect(b.rows.size).toBe(0)
    await Promise.all([a.provider.close(), b.provider.close()])
  })

  it('does the work also if it cannot record the batch, or the action is in another store', async () => {
    const { provider, rows, goAway } = open('a')
    const own = provider.createPromise({
      method: 'test.own',
      priority: 'batch',
      executor: async () => 1,
    })
    const other = new DurablePromise({
      method: 'test.other',
      priority: 'batch',
      provider: createMemoryProvider(),
      executor: async () => 2,
    })
    await later(5)
    goAway()
    await provider.flush()
    expect(await Promise.all([own, other])).toEqual([1, 2])
    expect([...rows.keys()]).toEqual([own.actionId])
    await provider.close()
  })
})
