/** What happens when an entry of the task Durable Object no longer fits into storage. */
import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import type { Scope } from 'digital-objects/scope'
import { TaskServiceCore } from '../src/worker.js'

const scope: Scope = { tenant: 'one', env: 'test', ns: 'shop', branch: 'large', variant: 'control' }
const open = (scope: Scope) => new TaskServiceCore(env, { scope })

describe('an entry that is too large', () => {
  it('is named when a task does not fit, and the scope goes on', async () => {
    const tasks = open(scope)
    const text = 'x'.repeat(9_000_000)
    await tasks.create({ id: 'small', name: 'small', description: 'Fits' })
    await expect(tasks.create({ id: 'big', name: 'big', description: text })).rejects.toThrow(
      'The stored entry "task:big" would be too large'
    )
    await tasks.execute('small')
    await expect(tasks.complete('small', text)).rejects.toThrow('"task:small" would be too large')
    expect((await tasks.list()).map(({ id, status }) => [id, status])).toEqual([
      ['small', 'in_progress'],
    ])
    expect(await tasks.complete('small', 'done')).toMatchObject({ status: 'completed' })
  })

  it('is named when the queue does not fit', async () => {
    const tasks = open({ ...scope, tenant: 'two' })
    const ids = Array.from({ length: 6 }, (_, i) => String(i).padEnd(500_000, '-'))
    let refused = 0
    for (const id of ids) {
      await tasks.create({ id, name: 'task', description: 'Long ID' })
      await tasks.enqueue(id).catch((error: Error) => {
        refused++
        expect(error.message).toContain('The stored entry "queue" would be too large')
      })
    }
    expect(refused).toBeGreaterThan(0)
    expect((await tasks.list({ status: 'queued' })).length).toBe(6 - refused)
    expect((await tasks.list({ status: 'pending' })).length).toBe(refused)
    // The queue has room again after a task has left it
    await tasks.dequeue()
    await tasks.enqueue(ids[5]!)
    expect(await tasks.list({ status: 'pending' })).toHaveLength(refused - 1)
  })
})
