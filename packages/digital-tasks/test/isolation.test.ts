/** Partition checks against real task Durable Objects in the Workers runtime. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createExecutionContext, env, runInDurableObject } from 'cloudflare:test'
import { scopeName, type Scope } from 'digital-objects/scope'
import {
  TaskService,
  TaskServiceCore,
  TaskStateDO,
  type Env,
  type TaskData,
} from '../src/worker.js'

const base: Scope = { tenant: 'one', env: 'test', ns: 'shop', branch: 'main', variant: 'one/two' }
const others: [string, Scope][] = [
  ['tenant', { ...base, tenant: 'two' }],
  ['env', { ...base, env: 'live' }],
  ['ns', { ...base, ns: 'other' }],
  ['branch', { ...base, branch: 'preview' }],
  ['variant', { ...base, variant: 'control' }],
  ['separator', { ...base, branch: 'main/one', variant: 'two' }],
]
const human = { type: 'human', id: 'reviewer' } as const

const open = (scope: Scope, host: Env = env) => new TaskServiceCore(host, { scope })
const owner = (name: string) => env.TASK_STATE.get(env.TASK_STATE.idFromName(name))

// Construct a second owner over the same storage, as eviction and restart do.
function restarted<T>(scope: Scope, use: (owner: TaskStateDO) => Promise<T>): Promise<T> {
  return runInDurableObject(owner(scopeName(scope)), (_, state) => use(new TaskStateDO(state, env)))
}

async function seed(service: TaskServiceCore) {
  await service.create({ id: 'review', name: 'review', description: 'Review the release' })
  await service.create({
    id: 'publish',
    name: 'publish',
    description: 'Publish the release',
    dependencies: ['review'],
  })
  await service.enqueue('review')
}

const snapshot = async (service: TaskServiceCore) => ({
  tasks: await service.list({ sortBy: 'createdAt' }),
  stats: await service.getStats(),
  ready: (await service.getReadyTasks()).map((task) => task.id),
})

describe.each(others)('two scopes that differ in %s', (_, second) => {
  it('keep identical task IDs apart for every operation', async () => {
    const [mine, theirs] = [open(base), open(second)]
    await seed(mine)
    await seed(theirs)
    const untouched = await snapshot(theirs)

    // get, claim, complete and the dependency release
    expect((await mine.dequeue())?.id).toBe('review')
    await mine.updateProgress('review', 50)
    await mine.complete('review', 'approved')
    expect(await mine.getStatus('publish')).toMatchObject({ status: 'pending' })
    expect(await snapshot(theirs)).toEqual(untouched)

    // fail and retry
    await mine.execute('publish', { worker: human })
    await mine.fail('publish', 'offline')
    await mine.retry('publish')
    await mine.schedule('publish', new Date(Date.now() + 60_000))
    await mine.cancel('publish')
    expect(await snapshot(theirs)).toEqual(untouched)

    // The same claim is still available to the other scope, exactly once.
    expect(await theirs.execute('review')).toMatchObject({ status: 'in_progress' })
    expect(await theirs.dequeue()).toBeNull()

    // Restart both owners. Each restores only its own work.
    expect(await restarted(base, (state) => state.getTask('review'))).toMatchObject({
      status: 'completed',
      output: 'approved',
    })
    expect(await restarted(second, (state) => state.getTask('review'))).toMatchObject({
      status: 'in_progress',
    })
    expect(await restarted(second, (state) => state.getTask('publish'))).toMatchObject({
      status: 'blocked',
    })
  })
})

describe('an owner whose first read of storage fails', () => {
  it.each(['list', 'get'] as const)('reads again on the next call, after %s()', async (read) => {
    const tasks = open(base)
    const { id } = await tasks.create({ name: 'Later', description: 'Keep me' })
    await tasks.enqueue(id)
    await runInDurableObject(owner(scopeName(base)), async (_, state) => {
      vi.spyOn(state.storage, read).mockRejectedValueOnce(new Error('storage is down'))
      const started = new TaskStateDO(state, env)
      await expect(started.getTask(id)).rejects.toThrow('storage is down')
      expect(await started.getTask(id)).toMatchObject({ id, status: 'queued' })
    })
  })
})

describe('cross-tenant references', () => {
  let mine: TaskServiceCore
  let theirs: TaskServiceCore

  beforeEach(() => {
    mine = open(base)
    theirs = open(others[0]![1])
  })

  it('cannot read, claim or finish a task that exists only in another scope', async () => {
    await theirs.create({ id: 'private', name: 'Private', description: 'Theirs' })
    await theirs.enqueue('private')
    expect(await mine.getStatus('private')).toBeNull()
    expect(await mine.list()).toEqual([])
    expect(await mine.dequeue()).toBeNull()
    expect(await mine.cancel('private')).toBe(false)
    for (const attempt of [
      () => mine.execute('private'),
      () => mine.executeWithAI('private'),
      () => mine.complete('private', 'stolen'),
      () => mine.fail('private', 'broken'),
      () => mine.retry('private'),
      () => mine.enqueue('private'),
      () => mine.updateProgress('private', 1),
      () => mine.schedule('private', new Date()),
    ]) {
      await expect(attempt()).rejects.toThrow('Task private not found')
    }
    expect(await theirs.getStatus('private')).toMatchObject({ status: 'queued' })
  })

  it('leaves a dependency on a foreign task waiting and unlisted', async () => {
    await theirs.create({ id: 'foreign', name: 'Foreign', description: 'Theirs' })
    await theirs.execute('foreign')
    await theirs.complete('foreign', 'secret')
    const create = (id: string, dependency: string) =>
      mine.create({ id, name: 'Publish', description: 'Waits', dependencies: [dependency] })
    // A foreign ID is indistinguishable from one that never existed.
    for (const [id, dependency] of [
      ['a', 'foreign'],
      ['b', 'never-created'],
    ] as const) {
      expect(await create(id, dependency)).toMatchObject({
        status: 'blocked',
        dependencies: [{ taskId: dependency, satisfied: false }],
      })
      await expect(mine.execute(id)).rejects.toThrow('blocked by dependencies')
    }
    expect(await theirs.getDependants('foreign')).toEqual([])
    expect(await restarted(base, (state) => state.getTask('a'))).toMatchObject({
      status: 'blocked',
    })
    // Only the local task with that ID can satisfy the reference.
    await mine.create({ id: 'foreign', name: 'Local', description: 'Ours' })
    await mine.execute('foreign')
    await mine.complete('foreign', 'ours')
    expect(await mine.getStatus('a')).toMatchObject({ status: 'pending' })
    expect(await theirs.getStatus('foreign')).toMatchObject({ output: 'secret' })
  })
})

describe('claims', () => {
  it('has one winner per scope when owners compete for the same ID', async () => {
    const second = others[0]![1]
    await seed(open(base))
    await seed(open(second))
    const race = (scope: Scope) =>
      Promise.all(
        ['a', 'b', 'c'].map((id) =>
          open(scope)
            .execute('review', { worker: { type: 'agent', id } })
            .catch((error: Error) => {
              if (!/already in progress/.test(error.message)) throw error
              return null
            })
        )
      )
    for (const attempts of await Promise.all([race(base), race(second)])) {
      expect(attempts.filter(Boolean)).toHaveLength(1)
    }
  })

  // The first worker stalls, an operator retries the task and a second worker claims it.
  async function moved() {
    const [stale, operator, current] = [open(base), open(base), open(base)]
    await operator.create({ id: 'work', name: 'Work', description: 'Contested' })
    const first = await stale.execute('work', { worker: { type: 'agent', id: 'first' } })
    await operator.fail('work', 'timed out')
    await operator.retry('work')
    const second = await current.execute('work', { worker: { type: 'agent', id: 'second' } })
    return { stale, current, first, second }
  }
  const attemptOf = (task: TaskData) => ({ attempt: Number(task.metadata?.['retryCount'] ?? 0) })

  it('rejects late results from the connection that lost its claim', async () => {
    const { stale, current, second } = await moved()
    await expect(stale.complete('work', 'late')).rejects.toThrow('no longer active')
    await expect(stale.fail('work', 'late')).rejects.toThrow('no longer active')
    await expect(stale.updateProgress('work', 99)).rejects.toThrow('no longer active')
    expect(await current.getStatus('work')).toEqual(second)
    expect(await current.complete('work', 'fresh')).toMatchObject({ output: 'fresh' })
  })

  it('requires a reconnected worker to identify its attempt once the claim has moved', async () => {
    const { first, second } = await moved()
    const reconnected = open(base)
    await expect(reconnected.complete('work', 'unknown')).rejects.toThrow('Pass its attempt')
    await expect(reconnected.fail('work', 'unknown')).rejects.toThrow('Pass its attempt')
    await expect(reconnected.complete('work', 'late', attemptOf(first))).rejects.toThrow(
      'no longer active'
    )
    expect(await reconnected.updateProgress('work', 5, 'Resumed', attemptOf(second))).toMatchObject(
      { progress: { percent: 5 } }
    )
    expect(await reconnected.complete('work', 'fresh', attemptOf(second))).toMatchObject({
      status: 'completed',
      output: 'fresh',
    })
  })

  it('keeps rejecting the stale attempt after the owner restarts', async () => {
    await moved()
    const result = await restarted(base, (state) =>
      state.finishTask('work', { status: 'completed', output: 'late' }, 0)
    )
    expect(result).toMatchObject({ denied: expect.stringContaining('no longer active') })
  })

  it('does not let a stale worker fail the retried task before it is claimed', async () => {
    const [stale, operator] = [open(base), open(base)]
    await operator.create({ id: 'work', name: 'Work', description: 'Contested' })
    await stale.execute('work')
    await operator.fail('work', 'timed out')
    await operator.retry('work')
    await expect(stale.fail('work', 'late')).rejects.toThrow('no longer active')
    expect(await operator.getStatus('work')).toMatchObject({ status: 'pending' })
  })
})

describe('a session', () => {
  it.each([
    ['own', env],
    ['earlier', { ...env, TASK_GLOBAL_SCOPE: base }],
  ])('works again after its %s object resets, and repeats no call', async (_, host) => {
    const service = open(base, host)
    await service.create({ id: 'first', name: 'first', description: 'First' })
    const name = host === env ? scopeName(base) : 'global'
    await runInDurableObject(owner(name), (_, state) => state.abort('deployed')).catch(() => {})

    const create = (id: string) => service.create({ id, name: id, description: id })
    await expect(create('lost')).rejects.toThrow()
    await create('second')
    expect((await service.list()).map(({ id }) => id).sort()).toEqual(['first', 'second'])
  })
})

describe('storage', () => {
  it('holds all of a change or none of it', async () => {
    await restarted(base, async (tasks) => {
      const add = (id: string, size: number, parent?: string) =>
        tasks.createTask({
          id,
          name: 'task',
          description: 'x'.repeat(size),
          ...(parent && {
            dependencies: [parent],
            metadata: { failOnDependencyFailure: true },
          }),
        })
      // The largest child that fits. When its parent fails, it gets an error it has no room for.
      let [fits, fails] = [0, 3_000_000]
      while (fails - fits > 1) {
        const size = Math.floor((fits + fails) / 2)
        await add(`child${size}`.padEnd(12, '-'), size, 'absent').then(
          () => (fits = size),
          () => (fails = size)
        )
      }
      await add('parent', 1)
      expect(await add('child'.padEnd(12, '-'), fits, 'parent')).toMatchObject({
        status: 'blocked',
      })
      await expect(
        tasks.finishTask('parent', { status: 'failed', error: 'offline' })
      ).rejects.toThrow('The stored entry "task:child')
    })
    await restarted(base, async (tasks) => {
      expect(await tasks.getTask('parent')).toMatchObject({ status: 'pending' })
      expect(await tasks.getTask('child'.padEnd(12, '-'))).toMatchObject({ status: 'blocked' })
    })
  })

  it('starts when an older release stored a failed parent beside a child it cannot fail', async () => {
    const scope = { ...base, branch: 'damaged' }
    const failOnDependencyFailure = { failOnDependencyFailure: true }
    await restarted(scope, async (tasks) => {
      await tasks.createTask({ id: 'parent', name: 'parent' })
      for (const id of ['full', 'small'])
        await tasks.createTask({
          id,
          name: id,
          dependencies: ['parent'],
          metadata: failOnDependencyFailure,
        })
    })
    await runInDurableObject(owner(scopeName(scope)), async (_, state) => {
      const read = async (id: string) => (await state.storage.get<TaskData>(`task:${id}`))!
      // Fill the child until its record has no room for an error
      const child = await read('full')
      let [fits, fails] = [0, 3_000_000]
      while (fails - fits > 1) {
        const size = Math.floor((fits + fails) / 2)
        await state.storage.put('task:full', { ...child, description: 'x'.repeat(size) }).then(
          () => (fits = size),
          () => (fails = size)
        )
      }
      // The write of the older release: it kept the parent and lost the child
      const failed = { status: 'failed' as const, completedAt: new Date() }
      const full = { ...(await read('full')), ...failed, error: 'dependency parent failed' }
      await expect(
        state.storage.put({
          'task:parent': { ...(await read('parent')), ...failed, error: 'offline' },
          'task:full': full,
        })
      ).rejects.toThrow('TOOBIG')
      expect(await read('parent')).toMatchObject({ status: 'failed' })
      expect(await read('full')).toMatchObject({ status: 'blocked' })
    })

    // Every start, not only the first
    for (let start = 0; start < 2; start++) {
      await restarted(scope, async (tasks) => {
        expect(await tasks.getTask('parent')).toMatchObject({ status: 'failed', error: 'offline' })
        expect(await tasks.getTask('full')).toMatchObject({ status: 'blocked' })
        expect(await tasks.getTask('small')).toMatchObject({
          status: 'failed',
          error: 'dependency parent failed',
        })
        await tasks.createTask({ id: `new${start}`, name: 'new' })
      })
    }

    // The way out for that child
    await restarted(scope, async (tasks) => {
      await tasks.transitionAttempt('parent', 'retry')
      await tasks.transitionAttempt('parent', 'execute')
      await tasks.finishTask('parent', { status: 'completed', output: 'done' }, 1)
      expect(await tasks.getTask('full')).toMatchObject({ status: 'pending' })
    })
  })
})

describe('trusted scope', () => {
  const service = (host: Partial<Env>) =>
    new TaskService(createExecutionContext(), { ...env, ...host })

  it('refuses to connect without a complete configured scope', () => {
    expect(() => service({ TASK_SCOPE: undefined }).connect()).toThrow('missing_scope')
    expect(() => service({ TASK_SCOPE: { tenant: 'one' } as Scope }).connect()).toThrow(
      'invalid_scope'
    )
    expect(() => new TaskServiceCore(env, undefined as never)).toThrow('missing_scope')
    expect(() => new TaskServiceCore(env, {} as never)).toThrow('missing_scope')
  })

  it('ignores a scope supplied by the caller', async () => {
    const second = others[0]![1]
    await open(second).create({ id: 'private', name: 'Private', description: 'Theirs' })
    const host = service({ TASK_SCOPE: base })
    const connect = host.connect.bind(host) as (...args: unknown[]) => TaskServiceCore
    const tasks = connect(second, { scope: second })
    expect(await tasks.getStatus('private')).toBeNull()
    expect(await tasks.list({ scope: second, tenant: 'two' } as never)).toEqual([])
    const forged = { id: 'mine', name: 'Mine', description: 'Mine', metadata: { scope: second } }
    await tasks.create({ ...forged, scope: second } as never)
    expect(await open(second).getStatus('mine')).toBeNull()
    expect(await open(base).getStatus('mine')).toMatchObject({ status: 'pending' })
  })

  it('denies every operation on a held connection after access is revoked', async () => {
    let granted = true
    const held = new TaskServiceCore(env, { scope: base, authorize: async () => granted })
    await held.create({ id: 'work', name: 'Work', description: 'Held' })
    const running = await held.execute('work')
    granted = false
    const operations = Object.getOwnPropertyNames(TaskServiceCore.prototype).filter(
      (name) => name !== 'constructor'
    )
    expect(operations.length).toBeGreaterThanOrEqual(16)
    for (const name of operations) {
      const call = held[name as 'getStatus'].bind(held)
      await expect(call('work'), name).rejects.toThrow('scope_denied')
    }
    expect(await open(base).getStatus('work')).toEqual(running)
  })

  it('discards an AI result when access is revoked during the request', async () => {
    let granted = true
    const run = async () => {
      granted = false
      return { response: 'late' }
    }
    const held = new TaskServiceCore(
      { TASK_STATE: env.TASK_STATE, AI: { run } },
      { scope: base, authorize: () => granted }
    )
    await held.create({ id: 'draft', name: 'Draft', description: 'Draft' })
    await expect(held.executeWithAI('draft')).rejects.toThrow('scope_denied')
    const task = await open(base).getStatus('draft')
    expect(task).toMatchObject({ status: 'in_progress' })
    expect(task?.output).toBeUndefined()
  })
})

describe('tasks stored before scopes', () => {
  let host: Env

  beforeEach(async () => {
    // A new binding object stands in for a fresh isolate.
    host = {
      TASK_STATE: {
        idFromName: (name) => env.TASK_STATE.idFromName(name),
        idFromString: (id) => env.TASK_STATE.idFromString(id),
        newUniqueId: () => env.TASK_STATE.newUniqueId(),
        get: (id) => env.TASK_STATE.get(id),
      },
    }
    await owner('global').createTask({ id: 'old', name: 'Old', description: 'Unscoped' })
  })

  it('stops with instructions until the existing tasks are assigned', async () => {
    const tasks = open(base, host)
    await expect(tasks.list()).rejects.toThrow('TASK_GLOBAL_SCOPE')
    await expect(tasks.create({ name: 'New', description: 'New' })).rejects.toThrow(
      'TASK_GLOBAL_SCOPE'
    )
    expect(await owner(scopeName(base)).getStats()).toMatchObject({ total: 0 })
  })

  it('gives the existing tasks to the one configured scope and to no other', async () => {
    const assigned = { ...host, TASK_GLOBAL_SCOPE: base }
    const tasks = open(base, assigned)
    await tasks.execute('old')
    expect(await tasks.complete('old', 'done')).toMatchObject({ status: 'completed' })
    expect(await owner('global').getTask('old')).toMatchObject({ output: 'done' })
    for (const [, scope] of others) expect(await open(scope, assigned).list()).toEqual([])
  })

  it.each([null, {}, 'global'])('refuses a malformed assignment %j', async (value) => {
    const assigned = { ...host, TASK_GLOBAL_SCOPE: value as never }
    await expect(open(base, assigned).list()).rejects.toThrow(/(missing|invalid)_scope/)
  })
})
