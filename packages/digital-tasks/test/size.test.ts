/**
 * What happens when an entry of the task Durable Object no longer fits into storage. Refusals are
 * caught inside the object: a method that throws across RPC leaves the storage open, and the test
 * pool cannot reset it.
 */
import { describe, expect, it } from 'vitest'
import { env, runInDurableObject } from 'cloudflare:test'
import { scopeName, type Scope } from 'digital-objects/scope'
import { TaskServiceCore, type TaskStateDO } from '../src/worker.js'

const scope: Scope = { tenant: 'one', env: 'test', ns: 'shop', branch: 'large', variant: 'control' }
const open = (scope: Scope) => new TaskServiceCore(env, { scope })
type Owner = Omit<TaskStateDO, 'queue'> & { queue: Set<string> }
const inOwner = (scope: Scope, use: (owner: Owner) => Promise<void>) =>
  runInDurableObject(env.TASK_STATE.get(env.TASK_STATE.idFromName(scopeName(scope))), (owner) =>
    use(owner as unknown as Owner)
  )

describe('an entry that is too large', () => {
  it('is named when a task does not fit, and the scope goes on', async () => {
    const tasks = open(scope)
    const text = 'x'.repeat(9_000_000)
    await tasks.create({ id: 'small', name: 'small', description: 'Fits' })
    await tasks.execute('small')
    await inOwner(scope, async (owner) => {
      const big = owner.createTask({ id: 'big', name: 'big', description: text })
      await expect(big).rejects.toThrow('The stored entry "task:big" would be too large')
      const small = owner.finishTask('small', { status: 'completed', output: text })
      await expect(small).rejects.toThrow('"task:small" would be too large')
    })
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

    await inOwner(other, async (owner) => {
      // As if thousands of tasks were queued
      const many = 'x'.repeat(9_000_000)
      owner.queue.add(many)
      await expect(owner.enqueue('second')).rejects.toThrow(
        'The stored entry "queue" would be too large'
      )
      owner.queue.delete(many)
    })
    expect((await tasks.list({ status: 'pending' })).map(({ id }) => id)).toEqual(['second'])

    // The queue has room again after tasks have left it
    await tasks.enqueue('second')
    expect((await tasks.list({ status: 'queued' })).map(({ id }) => id)).toEqual([
      'first',
      'second',
    ])
  })
})
