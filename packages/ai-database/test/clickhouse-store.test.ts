/** A DurablePromise that saves its action with ClickHouseDurableProvider */
import { afterEach, describe, expect, it } from 'vitest'
import { ClickHouseDurableProvider } from '../src/durable-clickhouse.js'
import { DurablePromise, setBatchScheduler, withContext } from '../src/durable-promise.js'

type Row = Record<string, unknown>

/** Keeps the last row of each ID, as ReplacingMergeTree does */
function open(namespace = 'shop', options: { batchWindow?: number } = {}) {
  const rows = new Map<string, Row>()
  const literal = (sql: string, column: string) =>
    new RegExp(`${column} (?:=|IN \\() ?'([^']*)'`).exec(sql)?.[1]
  const provider = new ClickHouseDurableProvider({
    executor: {
      async query<T>(sql: string) {
        const [id, status] = [literal(sql, 'id'), literal(sql, 'status')]
        return [...rows.values()].filter(
          (row) => (!id || row['id'] === id) && (!status || row['status'] === status)
        ) as T[]
      },
      async insert<T>(_table: string, values: T[]) {
        for (const row of structuredClone(values) as Row[]) rows.set(String(row['id']), row)
      },
      command: async () => {},
      close: async () => {},
    },
    namespace,
    autoRecover: false,
    ...options,
  })
  return { provider, rows }
}

describe('DurablePromise with ClickHouseDurableProvider', () => {
  afterEach(() => setBatchScheduler(null))

  it('does its work and records it, given directly, by context and by createPromise()', async () => {
    const { provider, rows } = open()
    const work = {
      method: 'report.write',
      args: ['q3'],
      priority: 'flex' as const,
      dependsOn: ['none'],
      meta: { source: 'test' },
      executor: async () => 'done',
    }
    const promises = [
      new DurablePromise({ ...work, provider, actor: 'ann' }),
      provider.createPromise({ ...work, actor: 'ann' }),
    ]
    await withContext({ provider, actor: 'ann' }, async () => {
      promises.push(new DurablePromise(work))
    })

    for (const promise of promises) {
      expect(await promise).toBe('done')
      expect(promise.status).toBe('completed')
      expect(rows.get(promise.actionId)).toMatchObject({
        id: promise.actionId,
        ns: 'shop',
        actor: 'ann',
        act: 'write',
        object: 'report.write',
        objectData: { method: 'report.write', args: ['q3'] },
        status: 'completed',
        result: { value: 'done' },
        priority: 7,
        dependencies: ['none'],
        meta: { source: 'test' },
        startedAt: expect.any(String),
        completedAt: expect.any(String),
      })
    }
    expect(rows.size).toBe(3)
  })

  it('records a failure, the retry after it, and a cancelled promise', async () => {
    const { provider, rows } = open()
    let runs = 0
    const promise = provider.createPromise({
      method: 'a.b',
      executor: async () => {
        if (++runs === 1) throw new Error('no paper')
        return runs
      },
    })
    await expect(promise.then()).rejects.toThrow('no paper')
    expect(rows.get(promise.actionId)).toMatchObject({ status: 'failed', error: 'no paper' })
    await promise.retry()
    expect(await promise).toBe(2)
    expect(rows.get(promise.actionId)).toMatchObject({ status: 'completed', error: '' })

    const cancelled = provider.createPromise({ method: 'a.c', executor: async () => runs++ })
    await cancelled.cancel()
    expect(cancelled.status).toBe('cancelled')
    expect(rows.get(cancelled.actionId)).toMatchObject({ status: 'cancelled' })
    expect(runs).toBe(2)
    await expect(provider.cancelAction(cancelled.actionId)).rejects.toThrow('finished action')
    await expect(provider.retryAction(cancelled.actionId)).rejects.toThrow('only retry failed')
    await expect(provider.cancelAction('nobody')).rejects.toThrow('not found')
  })
})
