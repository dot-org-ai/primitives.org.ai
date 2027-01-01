/** DurablePromises with priority `batch`: the scheduler must run their work */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClickHouseDurableProvider } from '../src/durable-clickhouse.js'
import {
  DurablePromise,
  getCurrentContext,
  setBatchScheduler,
  withContext,
  type DurableActionStore,
} from '../src/durable-promise.js'
import { createExecutionQueue } from '../src/execution-queue.js'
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

  it('includes a promise that the store still saves in flush(), and not in a full batch', async () => {
    queue = open()
    const provider = createMemoryProvider()
    const create = provider.createAction.bind(provider)
    let delay = 10
    provider.createAction = async (data, id) => {
      await later(delay)
      return create(data, id)
    }
    const promise = make(provider, async () => 1)
    await queue.flush()
    expect(promise.status).toBe('completed')
    expect(await promise).toBe(1)

    // One that the store does not save does not hold the flush
    provider.createAction = async () => {
      await later(5)
      throw new Error('store is away')
    }
    const failed = expect(make(provider).then()).rejects.toThrow('store is away')
    await queue.flush()
    await failed

    provider.createAction = async (data, id) => {
      await later(delay)
      return create(data, id)
    }
    queue.setMaxBatchSize(1)
    const first = make(provider)
    delay = 50
    const second = make(provider)
    await first
    expect(second.status).toBe('pending')
    await second
  })

  it('ends the process after the work, or at once at the second signal', async () => {
    const on = vi.spyOn(process, 'on').mockReturnValue(process)
    const exit = vi.spyOn(process, 'exit').mockReturnValue(undefined as never)
    try {
      queue = createExecutionQueue()
      const handlers = new Map(on.mock.calls as unknown as [string, () => void][])
      let end = () => {}
      const promise = make(undefined, () => new Promise<void>((resolve) => (end = resolve)))
      handlers.get('SIGTERM')!()
      await later(10)
      expect(exit).not.toHaveBeenCalled()
      handlers.get('SIGINT')!()
      expect(exit).toHaveBeenCalledOnce()
      end()
      await promise
      await later(5)
      expect(exit).toHaveBeenCalledTimes(2)
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('lets the work of a running batch end before the process does', async () => {
    const on = vi.spyOn(process, 'on').mockReturnValue(process)
    const exit = vi.spyOn(process, 'exit').mockReturnValue(undefined as never)
    try {
      queue = createExecutionQueue()
      const handlers = new Map(on.mock.calls as unknown as [string, () => void][])
      const provider = createMemoryProvider()
      let end = () => {}
      const promise = make(provider, () => new Promise<void>((resolve) => (end = resolve)))
      const running = queue.flush()
      await later(5)
      // Another flush() returns before that work ends, so that work can call it
      await queue.flush()
      expect(promise.status).toBe('active')

      handlers.get('SIGTERM')!()
      await later(10)
      expect(exit).not.toHaveBeenCalled()
      end()
      await running
      await later(5)
      expect(exit).toHaveBeenCalledOnce()
      expect((await provider.getAction(promise.actionId))?.status).toBe('completed')
    } finally {
      vi.restoreAllMocks()
    }
  })

  it.each(['window', 'flush'])('runs the others if a store never answers: %s', async (start) => {
    queue = open(start === 'window' ? 20 : 60_000)
    const store = hanging()
    make(store)
    const promises = [make(), make(store)]
    await later(5)
    if (start === 'flush') void queue.flush()
    expect(await Promise.all(promises)).toEqual([1, 1])
    // Those saved later get a window of their own
    const next = make()
    await later(5)
    if (start === 'flush') void queue.flush()
    expect(await next).toBe(1)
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

  it('does the work itself for a provider without batches', async () => {
    queue = open()
    queue.registerProvider({
      name: 'test',
      supportsBatch: false,
      supportsFlex: false,
      submitBatch: () => Promise.reject(new Error('not used')),
      getBatchStatus: () => Promise.reject(new Error('not used')),
      async *streamResults() {},
    })
    const promise = make()
    await later(5)
    await queue.flush()
    expect(await promise).toBe(1)
  })
})

/** Saves its first action never, and the others at once */
function hanging() {
  const provider = createMemoryProvider()
  const create = provider.createAction.bind(provider)
  let calls = 0
  provider.createAction = (...given) => (calls++ ? create(...given) : new Promise<never>(() => {}))
  return provider
}

describe('batch promises in ClickHouseDurableProvider', () => {
  type Row = Record<string, unknown>
  function open(namespace: string, batch = 1000, batchWindow = 60_000) {
    const rows = new Map<string, Row>()
    let isAway = false
    let delays: number[] = []
    const provider = new ClickHouseDurableProvider({
      executor: {
        async query<T>(sql: string) {
          const id = / id = '([^']*)'/.exec(sql)?.[1]
          const found = [...rows.values()].filter((row) => row['id'] === id)
          await later(delays.shift() ?? 0)
          return found as T[]
        },
        async insert<T>(_table: string, values: T[]) {
          if (isAway && (values as Row[]).some((row) => row['batch'])) throw new Error('away')
          for (const row of structuredClone(values) as Row[]) rows.set(String(row['id']), row)
        },
        command: async () => {},
        close: async () => {},
      },
      namespace,
      concurrency: { batch },
      batchWindow,
      autoRecover: false,
    })
    return {
      ...{ provider, rows, goAway: () => (isAway = true) },
      delayQueries: (given: number[]) => (delays = given),
    }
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

  it('includes a promise made just before close()', async () => {
    const { provider, rows } = open('a')
    const promise = provider.createPromise({
      method: 'test.work',
      priority: 'batch',
      executor: async () => 1,
    })
    await provider.close()
    expect(rows.get(promise.actionId)).toMatchObject({ status: 'completed', batchTotal: 1 })
  })

  it.each(['window', 'flush'])('runs the others if a store never answers: %s', async (start) => {
    const { provider } = open('a', 1000, start === 'window' ? 20 : 60_000)
    const make = (store: DurableActionStore, executor: () => Promise<unknown>) =>
      new DurablePromise({ method: 'test.work', priority: 'batch', provider: store, executor })
    make(hanging(), async () => 'never')
    // A store that is no scheduler itself uses the one of the process
    const promises = [createMemoryProvider(), provider].map((store) => make(store, async () => 1))
    await later(5)
    if (start === 'flush') void provider.flush()
    expect(await Promise.all(promises)).toEqual([1, 1])
    setBatchScheduler(null)
  })

  it('waits in close() for a running batch', async () => {
    const { provider, rows } = open('a')
    const make = (executor: () => Promise<unknown>) =>
      provider.createPromise({ method: 'test.work', priority: 'batch', executor })
    const slow = make(() => later(30))
    const running = provider.flush()
    await later(5)
    await provider.close()
    expect(rows.get(slow.actionId)).toMatchObject({ status: 'completed' })
    await running
  })

  // Two of them, which would also wait for each other, and for a place if there is only one
  it.each([1, 1000])('does not hang if work calls close(), with %i places', async (places) => {
    const { provider } = open('a', places)
    const make = (executor: () => Promise<unknown>) =>
      provider.createPromise({ method: 'test.work', priority: 'batch', executor })
    let last: DurablePromise<unknown> | undefined
    const closing = [1, 2].map((n) =>
      make(async () => {
        await later(5)
        if (n === 1) last = make(async () => 'last')
        await provider.close()
        return n
      })
    )
    await provider.flush()
    expect(await Promise.all([...closing, last])).toEqual([1, 2, 'last'])
  })

  it('takes a callback of a promise as its work, and code after an await not', async () => {
    const { provider } = open('a')
    const make = (executor: () => Promise<unknown>) =>
      provider.createPromise({ method: 'test.work', priority: 'batch', executor })
    for (const isCallback of [true, false]) {
      const slow = make(() => later(30))
      const quick = make(async () => 1)
      const flushed = provider.flush()
      if (isCallback) await quick.then(() => provider.close())
      else {
        await quick
        await provider.close()
      }
      expect(slow.status).toBe(isCallback ? 'active' : 'completed')
      await flushed
    }
  })

  it('does not write back an old row over a cancel()', async () => {
    const { provider, rows, delayQueries } = open('a')
    const work = vi.fn(async () => 1)
    const promise = provider.createPromise({
      method: 'test.work',
      priority: 'batch',
      executor: work,
    })
    const outcome = expect(promise.then()).rejects.toThrow('cancelled')
    await later(5)
    // The flush reads the row first, and gets it last
    delayQueries([30, 0, 0, 0])
    const flushed = provider.flush()
    await later(5)
    await promise.cancel()
    await Promise.all([flushed, outcome])
    expect(rows.get(promise.actionId)).toMatchObject({ status: 'cancelled' })
    expect(work).not.toHaveBeenCalled()
    await provider.close()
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
