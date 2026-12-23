/** What happens when an entry of the task Durable Object no longer fits into storage. */
import { describe, expect, it } from 'vitest'
import { env, runInDurableObject } from 'cloudflare:test'
import { scopeName, type Scope } from 'digital-objects/scope'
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
    const other = { ...scope, tenant: 'two' }
    const tasks = open(other)
    for (const id of ['first', 'second']) await tasks.create({ id, name: id, description: id })
    await tasks.enqueue('first')

    // As if thousands of tasks were queued
    const many = 'x'.repeat(9_000_000)
    const owner = env.TASK_STATE.get(env.TASK_STATE.idFromName(scopeName(other)))
    const change = (work: (queue: Set<string>) => void) =>
      runInDurableObject(owner, (o) => work((o as unknown as { queue: Set<string> }).queue))
    await change((queue) => queue.add(many))
    await expect(tasks.enqueue('second')).rejects.toThrow(
      'The stored entry "queue" would be too large'
    )
    expect((await tasks.list({ status: 'pending' })).map(({ id }) => id)).toEqual(['second'])

    // The queue has room again after tasks have left it
    await change((queue) => queue.delete(many))
    await tasks.enqueue('second')
    expect((await tasks.list({ status: 'queued' })).map(({ id }) => id)).toEqual([
      'first',
      'second',
    ])
  })
})
