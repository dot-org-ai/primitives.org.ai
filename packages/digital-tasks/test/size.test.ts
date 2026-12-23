/** What happens when an entry of the task Durable Object no longer fits into storage. */
import { describe, expect, it } from 'vitest'
import { env, runInDurableObject } from 'cloudflare:test'
import { scopeName, type Scope } from 'digital-objects/scope'
import { TaskServiceCore, TaskStateDO } from '../src/worker.js'

const scope: Scope = { tenant: 'one', env: 'test', ns: 'shop', branch: 'large', variant: 'control' }
const owner = (scope: Scope) => env.TASK_STATE.get(env.TASK_STATE.idFromName(scopeName(scope)))
const open = (scope: Scope) => new TaskServiceCore(env, { scope })

/**
 * Use a service within the object that it calls. A method that throws across RPC leaves the storage
 * open until the garbage collector runs, and then the test pool cannot reset it and stops the file.
 */
function inOwner(
  scope: Scope,
  use: (tasks: TaskServiceCore, object: { queue: Set<string> }) => Promise<void>
): Promise<void> {
  return runInDurableObject(owner(scope), (object) => {
    // The service also asks the object of tasks without a scope
    const owners = {
      idFromName: (name: string) => name,
      get: (name: string) =>
        name === scopeName(scope) ? object : env.TASK_STATE.get(env.TASK_STATE.idFromName(name)),
    }
    const tasks = new TaskServiceCore({ ...env, TASK_STATE: owners } as unknown as typeof env, {
      scope,
    })
    return use(tasks, object as unknown as { queue: Set<string> })
  })
}

describe('an entry that is too large', () => {
  it('is named when a task does not fit, and the scope goes on', async () => {
    const statuses = async (tasks: TaskServiceCore) =>
      (await tasks.list()).map(({ id, status }) => [id, status])
    await inOwner(scope, async (tasks) => {
      const text = 'x'.repeat(9_000_000)
      await tasks.create({ id: 'small', name: 'small', description: 'Fits' })
      await expect(tasks.create({ id: 'big', name: 'big', description: text })).rejects.toThrow(
        'The stored entry "task:big" would be too large'
      )
      await tasks.execute('small')
      await expect(tasks.complete('small', text)).rejects.toThrow('"task:small" would be too large')
      expect(await statuses(tasks)).toEqual([['small', 'in_progress']])
    })
    expect(await statuses(open(scope))).toEqual([['small', 'in_progress']])
    expect(await open(scope).complete('small', 'done')).toMatchObject({ status: 'completed' })
  })

  it('is named when the queue does not fit', async () => {
    const other = { ...scope, tenant: 'two' }
    await inOwner(other, async (tasks, object) => {
      for (const id of ['first', 'second']) await tasks.create({ id, name: id, description: id })
      await tasks.enqueue('first')

      // As if thousands of tasks were queued
      const many = 'x'.repeat(9_000_000)
      object.queue.add(many)
      await expect(tasks.enqueue('second')).rejects.toThrow(
        'The stored entry "queue" would be too large'
      )
      expect((await tasks.list({ status: 'pending' })).map(({ id }) => id)).toEqual(['second'])

      // The queue has room again after tasks have left it
      object.queue.delete(many)
    })
    // The refused call stored nothing, not even the task without the queue
    const stored = await runInDurableObject(owner(other), (_, state) =>
      new TaskStateDO(state, env).getTask('second')
    )
    expect(stored).toMatchObject({ id: 'second', status: 'pending' })
    const tasks = open(other)
    await tasks.enqueue('second')
    expect((await tasks.list({ status: 'queued' })).map(({ id }) => id)).toEqual([
      'first',
      'second',
    ])
  })
})
