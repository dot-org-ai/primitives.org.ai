/**
 * Worker export tests for digital-tasks
 *
 * Tests for the /worker export that provides TaskService (WorkerEntrypoint)
 * with a connect() method that returns TaskServiceCore (RpcTarget).
 *
 * Uses @cloudflare/vitest-pool-workers for real Cloudflare Workers execution.
 * Task persistence and queues use the local runtime. An injected provider
 * supplies deterministic AI results without contacting a model service.
 *
 * @packageDocumentation
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createExecutionContext, env, runInDurableObject } from 'cloudflare:test'
import { RpcTarget, WorkerEntrypoint } from 'cloudflare:workers'
import DefaultTaskService, {
  TaskService,
  TaskServiceCore,
  TaskStateDO,
  type TaskData,
} from '../src/worker.js'
import { scopeName } from 'digital-objects/scope'

const scope = { tenant: 'one', env: 'test', ns: 'shop', branch: 'main', variant: 'control' }

function reload(taskId: string): Promise<TaskData | null> {
  const stub = env.TASK_STATE.get(env.TASK_STATE.idFromName(scopeName(scope)))
  return runInDurableObject(stub, (_, state) => new TaskStateDO(state, env).getTask(taskId))
}

// Count only the expected state transition denial as a lost race.
async function allowRefusal<T>(attempt: Promise<T>, ...reasons: string[]): Promise<T | null> {
  try {
    return await attempt
  } catch (error) {
    if (
      !(error instanceof Error) ||
      error.constructor !== Error ||
      !reasons.includes(error.message)
    )
      throw error
    return null
  }
}

describe('TaskServiceCore (RpcTarget)', () => {
  let service: TaskServiceCore

  beforeEach(() => {
    service = new TaskServiceCore(env, { scope })
  })

  describe('create()', () => {
    it('creates a new task with minimal options', async () => {
      const task = await service.create({
        name: 'Test Task',
        description: 'A test task for creation',
      })

      expect(task).toBeDefined()
      expect(task.id).toBeDefined()
      expect(task.id.length).toBeGreaterThan(0)
      expect(task.status).toBe('pending')
      expect(task.createdAt).toBeInstanceOf(Date)
    })

    it('creates a task with custom ID', async () => {
      const task = await service.create({
        id: 'custom-task-id',
        name: 'Custom ID Task',
        description: 'Task with custom ID',
      })

      expect(task.id).toBe('custom-task-id')
    })

    it('refuses to replace an existing task or its place in the queue', async () => {
      const options = { id: 'shared', name: 'Original', description: 'Enqueued' }
      await service.create(options)
      const queued = await service.enqueue(options.id)
      await expect(service.create({ ...options, name: 'Replacement' })).rejects.toThrow(
        /already exists/
      )
      expect(await service.getStatus(options.id)).toEqual(queued)
      expect((await service.dequeue())?.name).toBe('Original')
    })

    it('creates a task with priority', async () => {
      const task = await service.create({
        name: 'High Priority Task',
        description: 'An urgent task',
        priority: 'high',
      })

      expect(task.priority).toBe('high')
    })

    it('creates a task with input data', async () => {
      const input = { url: 'https://example.com', method: 'GET' }
      const task = await service.create({
        name: 'Fetch Data',
        description: 'Fetch data from URL',
        input,
      })

      expect(task.input).toEqual(input)
    })

    it('creates a task with scheduled execution time', async () => {
      const scheduledFor = new Date(Date.now() + 3600000) // 1 hour from now
      const task = await service.create({
        name: 'Scheduled Task',
        description: 'Run later',
        scheduledFor,
      })

      expect(task.scheduledFor).toEqual(scheduledFor)
      expect(task.status).toBe('scheduled')
    })

    it('refuses invalid times without claiming the ID or changing the task', async () => {
      const options = { id: 'invalid-time', name: 'Timed task', description: 'Schedule later' }
      const scheduledFor = new Date(NaN)
      await expect(service.create({ ...options, scheduledFor })).rejects.toThrow(
        'Invalid scheduled time'
      )
      const task = await service.create(options)
      await expect(service.schedule(task.id, scheduledFor)).rejects.toThrow(
        'Invalid scheduled time'
      )
      expect(await service.getStatus(task.id)).toEqual(task)
    })

    it('creates a task with deadline', async () => {
      const deadline = new Date(Date.now() + 86400000) // 24 hours
      const task = await service.create({
        name: 'Task with Deadline',
        description: 'Must complete in time',
        deadline,
      })

      expect(task.deadline).toEqual(deadline)
    })

    it('creates a task with tags', async () => {
      const task = await service.create({
        name: 'Tagged Task',
        description: 'Task with tags',
        tags: ['important', 'review'],
      })

      expect(task.metadata?.tags).toContain('important')
      expect(task.metadata?.tags).toContain('review')
    })

    it('creates a task with metadata', async () => {
      const task = await service.create({
        name: 'Task with Metadata',
        description: 'Has extra info',
        metadata: { source: 'api', version: 2 },
      })

      expect(task.metadata?.source).toBe('api')
      expect(task.metadata?.version).toBe(2)
    })

    it('creates a task with dependencies', async () => {
      const dep1 = await service.create({ name: 'Dependency 1', description: 'First' })
      const dep2 = await service.create({ name: 'Dependency 2', description: 'Second' })

      const task = await service.create({
        name: 'Dependent Task',
        description: 'Depends on others',
        dependencies: [dep1.id, dep2.id],
      })

      expect(task.dependencies).toHaveLength(2)
      expect(task.dependencies?.map((d) => d.taskId)).toContain(dep1.id)
      expect(task.dependencies?.map((d) => d.taskId)).toContain(dep2.id)
      expect(task.status).toBe('blocked')
    })
  })

  describe('schedule()', () => {
    it('schedules a task for future execution', async () => {
      const task = await service.create({
        name: 'Task to Schedule',
        description: 'Will be scheduled',
      })

      const scheduledFor = new Date(Date.now() + 3600000)
      const scheduled = await service.schedule(task.id, scheduledFor)

      expect(scheduled.scheduledFor).toEqual(scheduledFor)
      expect(scheduled.status).toBe('scheduled')
    })

    it('schedules with priority override', async () => {
      const task = await service.create({
        name: 'Schedule with Priority',
        description: 'Override priority',
        priority: 'normal',
      })

      const scheduledFor = new Date(Date.now() + 3600000)
      const scheduled = await service.schedule(task.id, scheduledFor, {
        priority: 'urgent',
      })

      expect(scheduled.priority).toBe('urgent')
    })

    it('throws error for non-existent task', async () => {
      const scheduledFor = new Date(Date.now() + 3600000)

      await expect(service.schedule('nonexistent-task', scheduledFor)).rejects.toThrow()
    })

    it('prevents scheduling already completed tasks', async () => {
      const task = await service.create({
        name: 'Completed Task',
        description: 'Already done',
      })
      await service.execute(task.id)
      await service.complete(task.id, { result: 'done' })

      const scheduledFor = new Date(Date.now() + 3600000)

      await expect(service.schedule(task.id, scheduledFor)).rejects.toThrow()
    })

    it('allows rescheduling pending tasks', async () => {
      const task = await service.create({
        name: 'Reschedulable Task',
        description: 'Can be rescheduled',
      })

      const firstSchedule = new Date(Date.now() + 3600000)
      await service.schedule(task.id, firstSchedule)

      const secondSchedule = new Date(Date.now() + 7200000)
      const rescheduled = await service.schedule(task.id, secondSchedule)

      expect(rescheduled.scheduledFor).toEqual(secondSchedule)
    })
  })

  describe('execute()', () => {
    it('starts task execution', async () => {
      const task = await service.create({
        name: 'Task to Execute',
        description: 'Will be executed',
      })

      const executing = await service.execute(task.id)

      expect(executing.status).toBe('in_progress')
      expect(executing.startedAt).toBeInstanceOf(Date)
    })

    it('assigns worker when executing', async () => {
      const task = await service.create({
        name: 'Worker Assigned Task',
        description: 'Assigned to worker',
      })

      const worker = { type: 'agent' as const, id: 'agent_123', name: 'Test Agent' }
      const executing = await service.execute(task.id, { worker })

      expect(executing.assignment?.worker.id).toBe('agent_123')
      expect(executing.assignment?.worker.name).toBe('Test Agent')
    })

    it('throws error for non-existent task', async () => {
      await expect(service.execute('nonexistent-task')).rejects.toThrow()
    })

    it('prevents executing already in-progress tasks', async () => {
      const task = await service.create({
        name: 'Already Running',
        description: 'In progress',
      })

      await service.execute(task.id)

      await expect(service.execute(task.id)).rejects.toThrow()
    })

    it('prevents executing completed tasks', async () => {
      const task = await service.create({
        name: 'Completed Task',
        description: 'Done',
      })
      await service.execute(task.id)
      await service.complete(task.id, { result: 'done' })

      await expect(service.execute(task.id)).rejects.toThrow()
    })

    it('respects dependency blocking', async () => {
      const blocker = await service.create({
        name: 'Blocker Task',
        description: 'Blocks other',
      })

      const blocked = await service.create({
        name: 'Blocked Task',
        description: 'Depends on blocker',
        dependencies: [blocker.id],
      })

      await expect(service.execute(blocked.id)).rejects.toThrow(/blocked/)
    })

    it('executes unblocked tasks after dependency completion', async () => {
      const blocker = await service.create({
        name: 'Blocker',
        description: 'Will complete',
      })

      const blocked = await service.create({
        name: 'Blocked',
        description: 'Waiting',
        dependencies: [blocker.id],
      })

      // Complete the blocker
      await service.execute(blocker.id)
      await service.complete(blocker.id, { result: 'done' })

      // Now blocked should be executable
      const executing = await service.execute(blocked.id)
      expect(executing.status).toBe('in_progress')
    })
  })

  describe('complete()', () => {
    it('accepts one completion when two callers submit different outputs', async () => {
      const { id } = await service.create({ name: 'Draft', description: 'Choose one output' })
      await service.execute(id)
      const submit = (caller: TaskServiceCore, output: string) =>
        allowRefusal(caller.complete(id, output), 'Cannot complete completed task')
      const attempts = await Promise.all([
        submit(service, 'first'),
        submit(new TaskServiceCore(env, { scope }), 'second'),
      ])
      const winners = attempts.filter(Boolean)
      expect(winners).toHaveLength(1)
      expect(await service.getStatus(id)).toEqual(winners[0])
    })

    it('releases dependants only if completion wins a race with cancellation', async () => {
      const { id } = await service.create({ name: 'Draft', description: 'Contested' })
      const review = await service.create({
        name: 'Review',
        description: 'Needs a completed draft',
        dependencies: [id],
      })
      await service.execute(id)
      const [result, cancelled] = await Promise.all([
        allowRefusal(service.complete(id, 'draft'), 'Cannot complete cancelled task'),
        new TaskServiceCore(env, { scope }).cancel(id),
      ])
      const completed = result !== null
      expect(cancelled).toBe(!completed)
      expect((await service.getStatus(id))?.status).toBe(completed ? 'completed' : 'cancelled')
      expect(await service.getStatus(review.id)).toMatchObject({
        status: completed ? 'pending' : 'blocked',
        dependencies: [{ satisfied: completed }],
      })
    })

    it('marks task as completed with output', async () => {
      const task = await service.create({
        name: 'Task to Complete',
        description: 'Will be completed',
      })
      await service.execute(task.id)

      const completed = await service.complete(task.id, {
        result: 'success',
        data: { count: 42 },
      })

      expect(completed.status).toBe('completed')
      expect(completed.output).toEqual({
        result: 'success',
        data: { count: 42 },
      })
      expect(completed.completedAt).toBeInstanceOf(Date)
    })

    it('throws error for non-existent task', async () => {
      await expect(service.complete('nonexistent', { result: 'done' })).rejects.toThrow()
    })

    it('throws error for non-executing task', async () => {
      const task = await service.create({
        name: 'Not Started',
        description: 'Never executed',
      })

      await expect(service.complete(task.id, { result: 'done' })).rejects.toThrow()
    })

    it('unblocks dependent tasks on completion', async () => {
      const blocker = await service.create({
        name: 'Blocker',
        description: 'Unblocks on complete',
      })

      const blocked = await service.create({
        name: 'Blocked',
        description: 'Will be unblocked',
        dependencies: [blocker.id],
      })

      expect(blocked.status).toBe('blocked')

      await service.execute(blocker.id)
      await service.complete(blocker.id, { result: 'done' })

      const updated = await service.getStatus(blocked.id)
      expect(updated.status).not.toBe('blocked')
      expect(updated.dependencies?.[0].satisfied).toBe(true)
    })
  })

  describe('fail()', () => {
    it('marks task as failed with error message', async () => {
      const task = await service.create({
        name: 'Task to Fail',
        description: 'Will fail',
      })
      await service.execute(task.id)

      const failed = await service.fail(task.id, 'Something went wrong')

      expect(failed.status).toBe('failed')
      expect(failed.error).toBe('Something went wrong')
      expect(failed.completedAt).toBeInstanceOf(Date)
    })

    it('marks task as failed with Error object', async () => {
      const task = await service.create({
        name: 'Task with Error',
        description: 'Will fail with Error',
      })
      await service.execute(task.id)

      const error = new Error('Network timeout')
      const failed = await service.fail(task.id, error)

      expect(failed.status).toBe('failed')
      expect(failed.error).toContain('Network timeout')
    })

    it('throws error for non-existent task', async () => {
      await expect(service.fail('nonexistent', 'error')).rejects.toThrow()
    })
  })

  describe('getStatus()', () => {
    it('returns full task status', async () => {
      const task = await service.create({
        name: 'Status Check Task',
        description: 'Check its status',
        priority: 'high',
      })

      const status = await service.getStatus(task.id)

      expect(status.id).toBe(task.id)
      expect(status.status).toBe('pending')
      expect(status.priority).toBe('high')
      expect(status.createdAt).toBeInstanceOf(Date)
    })

    it('returns progress information', async () => {
      const task = await service.create({
        name: 'Progress Task',
        description: 'Has progress',
      })
      await service.execute(task.id)
      await service.updateProgress(task.id, 50, 'Processing data')

      const status = await service.getStatus(task.id)

      expect(status.progress?.percent).toBe(50)
      expect(status.progress?.step).toBe('Processing data')
    })

    it('returns null for non-existent task', async () => {
      const status = await service.getStatus('nonexistent-id')
      expect(status).toBeNull()
    })

    it('includes dependency status', async () => {
      const dep = await service.create({ name: 'Dep', description: 'Dependency' })
      const task = await service.create({
        name: 'Main',
        description: 'Has dependency',
        dependencies: [dep.id],
      })

      const status = await service.getStatus(task.id)

      expect(status.dependencies).toHaveLength(1)
      expect(status.dependencies?.[0].taskId).toBe(dep.id)
      expect(status.dependencies?.[0].satisfied).toBe(false)
    })
  })

  describe('updateProgress()', () => {
    it('updates task progress percentage', async () => {
      const task = await service.create({
        name: 'Progress Update Task',
        description: 'Track progress',
      })
      await service.execute(task.id)

      const updated = await service.updateProgress(task.id, 25)

      expect(updated.progress?.percent).toBe(25)
      expect(updated.progress?.updatedAt).toBeInstanceOf(Date)
    })

    it('updates progress with step description', async () => {
      const task = await service.create({
        name: 'Step Progress Task',
        description: 'With step info',
      })
      await service.execute(task.id)

      const updated = await service.updateProgress(task.id, 50, 'Downloading files')

      expect(updated.progress?.percent).toBe(50)
      expect(updated.progress?.step).toBe('Downloading files')
    })

    it('throws error for non-executing task', async () => {
      const task = await service.create({
        name: 'Not Started',
        description: 'Cannot update progress',
      })

      await expect(service.updateProgress(task.id, 50)).rejects.toThrow()
    })

    it('validates progress percentage range', async () => {
      const task = await service.create({
        name: 'Invalid Progress',
        description: 'Bad percentage',
      })
      await service.execute(task.id)

      for (const percent of [150, -10, NaN, Infinity, -Infinity]) {
        await expect(service.updateProgress(task.id, percent)).rejects.toThrow(/percent/)
      }
      expect((await service.getStatus(task.id))?.progress).toBeUndefined()
    })
  })

  describe('cancel()', () => {
    it.each(['completed', 'failed', 'cancelled'])('preserves a %s outcome', async (status) => {
      const { id } = await service.create({ name: 'Once', description: 'Final outcome' })
      await service.execute(id)
      if (status === 'completed') await service.complete(id, 'accepted')
      if (status === 'failed') await service.fail(id, 'original')
      if (status === 'cancelled') await service.cancel(id, 'stop')
      const outcome = await service.getStatus(id)
      expect(await service.cancel(id, 'again')).toBe(false)
      await expect(service.fail(id, 'late failure')).rejects.toThrow(status)
      await expect(service.complete(id, 'late output')).rejects.toThrow(status)
      await expect(service.updateProgress(id, 90)).rejects.toThrow()
      expect(await service.getStatus(id)).toEqual(outcome)
    })

    it('cancels a pending task', async () => {
      const task = await service.create({
        name: 'Task to Cancel',
        description: 'Will be cancelled',
      })

      const cancelled = await service.cancel(task.id)

      expect(cancelled).toBe(true)

      const status = await service.getStatus(task.id)
      expect(status?.status).toBe('cancelled')
    })

    it('cancels a task with reason', async () => {
      const task = await service.create({
        name: 'Task with Reason',
        description: 'Cancelled with reason',
      })

      await service.cancel(task.id, 'No longer needed')

      const status = await service.getStatus(task.id)
      expect(status?.metadata?.cancellationReason).toBe('No longer needed')
    })

    it('cancels an in-progress task', async () => {
      const task = await service.create({
        name: 'Running Task',
        description: 'Will be cancelled while running',
      })
      await service.execute(task.id)

      const cancelled = await service.cancel(task.id)
      expect(cancelled).toBe(true)

      const status = await service.getStatus(task.id)
      expect(status?.status).toBe('cancelled')
    })

    it('returns false for non-existent task', async () => {
      const cancelled = await service.cancel('nonexistent-id')
      expect(cancelled).toBe(false)
    })

    it('cannot cancel completed tasks', async () => {
      const task = await service.create({
        name: 'Completed Task',
        description: 'Already done',
      })
      await service.execute(task.id)
      await service.complete(task.id, { result: 'done' })

      const cancelled = await service.cancel(task.id)
      expect(cancelled).toBe(false)
    })
  })

  describe('list()', () => {
    beforeEach(async () => {
      // Create some test tasks
      await service.create({ name: 'Task A', description: 'First', priority: 'high' })
      await service.create({ name: 'Task B', description: 'Second', priority: 'normal' })
      await service.create({ name: 'Task C', description: 'Third', priority: 'low' })
    })

    it('lists all tasks', async () => {
      const tasks = await service.list()

      expect(tasks.length).toBeGreaterThanOrEqual(3)
      expect(tasks.some((t) => t.id.includes('Task A') || t.metadata?.['name'] === 'Task A')).toBe(
        true
      )
    })

    it('filters by status', async () => {
      const task = await service.create({ name: 'Running Task', description: 'In progress' })
      await service.execute(task.id)

      const inProgress = await service.list({ status: 'in_progress' })

      expect(inProgress.length).toBeGreaterThanOrEqual(1)
      expect(inProgress.every((t) => t.status === 'in_progress')).toBe(true)
    })

    it('filters by priority', async () => {
      const highPriority = await service.list({ priority: 'high' })

      expect(highPriority.length).toBeGreaterThanOrEqual(1)
      expect(highPriority.every((t) => t.priority === 'high')).toBe(true)
    })

    it('filters by multiple statuses', async () => {
      await service.create({ name: 'Pending', description: 'Pending' })
      const task2 = await service.create({ name: 'Running', description: 'Running' })
      await service.execute(task2.id)

      const filtered = await service.list({ status: ['pending', 'in_progress'] })

      expect(filtered.length).toBeGreaterThanOrEqual(2)
      expect(filtered.every((t) => ['pending', 'in_progress'].includes(t.status))).toBe(true)
    })

    it('supports pagination with limit', async () => {
      const limited = await service.list({ limit: 2 })

      expect(limited).toHaveLength(2)
    })

    it('supports pagination with offset', async () => {
      const all = await service.list()
      const offset = await service.list({ offset: 1, limit: 2 })

      expect(offset).toHaveLength(2)
      expect(offset[0].id).toBe(all[1].id)
    })

    it('sorts by ascending priority by default before taking the page', async () => {
      const page = await service.list({ sortBy: 'priority', offset: 1, limit: 2 })
      expect(page.map((task) => task.name)).toEqual(['Task B', 'Task A'])
    })

    it('sorts by createdAt', async () => {
      const sorted = await service.list({ sortBy: 'createdAt', sortOrder: 'asc' })

      for (let i = 1; i < sorted.length; i++) {
        expect(sorted[i].createdAt.getTime()).toBeGreaterThanOrEqual(
          sorted[i - 1].createdAt.getTime()
        )
      }
    })

    it('sorts by priority', async () => {
      const sorted = await service.list({ sortBy: 'priority', sortOrder: 'desc' })

      const priorityOrder = { critical: 5, urgent: 4, high: 3, normal: 2, low: 1 }
      for (let i = 1; i < sorted.length; i++) {
        expect(priorityOrder[sorted[i].priority as keyof typeof priorityOrder]).toBeLessThanOrEqual(
          priorityOrder[sorted[i - 1].priority as keyof typeof priorityOrder]
        )
      }
    })

    it('filters by tags', async () => {
      await service.create({
        name: 'Tagged Task',
        description: 'Has specific tag',
        tags: ['urgent', 'api'],
      })

      const tagged = await service.list({ tags: ['urgent'] })

      expect(tagged.length).toBeGreaterThanOrEqual(1)
    })

    it('searches by name/description', async () => {
      await service.create({ name: 'Unique Name XYZ', description: 'Searchable task' })

      const results = await service.list({ search: 'XYZ' })

      expect(results.length).toBeGreaterThanOrEqual(1)
    })
  })

  describe('getStats()', () => {
    it('returns task statistics', async () => {
      await service.create({ name: 'Pending 1', description: 'Test' })
      await service.create({ name: 'Pending 2', description: 'Test', priority: 'high' })
      const running = await service.create({ name: 'Running', description: 'Test' })
      await service.execute(running.id)

      const stats = await service.getStats()

      expect(stats.total).toBeGreaterThanOrEqual(3)
      expect(stats.byStatus).toHaveProperty('pending')
      expect(stats.byStatus).toHaveProperty('in_progress')
      expect(stats.byPriority).toHaveProperty('normal')
      expect(stats.byPriority).toHaveProperty('high')
    })
  })

  describe('retry()', () => {
    it('retries a failed task', async () => {
      const task = await service.create({
        name: 'Retry Task',
        description: 'Will fail then retry',
        metadata: { maxRetries: 2, ticket: 'request-1' },
        input: { document: 'source' },
      })
      await service.execute(task.id, { worker: { type: 'agent', id: 'first' } })
      await service.updateProgress(task.id, 50, 'Halfway')
      await service.fail(task.id, 'Initial failure')

      const retried = await service.retry(task.id)

      expect(retried.status).toBe('pending')
      expect(retried.error).toBeUndefined()
      expect(retried.startedAt).toBeUndefined()
      expect(retried.completedAt).toBeUndefined()
      expect(retried.progress).toBeUndefined()
      expect(retried.assignment).toBeUndefined()
      expect(retried.metadata).toEqual({ ...task.metadata, retryCount: 1 })
      expect(retried.input).toEqual(task.input)
      expect(await reload(task.id)).toEqual(retried)
    })

    it('leaves the failed task unchanged when retries are disabled', async () => {
      const task = await service.create({
        name: 'Do once',
        description: 'No retries',
        metadata: { maxRetries: 0 },
      })
      await service.execute(task.id)
      const failed = await service.fail(task.id, 'Cannot repeat')
      await expect(service.retry(task.id)).rejects.toThrow(/max retries/)
      expect(await service.getStatus(task.id)).toEqual(failed)
      expect(await reload(task.id)).toEqual(failed)
    })

    it('allows only one retry to consume the current failure', async () => {
      const task = await service.create({ name: 'Contested retry', description: 'One failure' })
      await service.execute(task.id)
      await service.fail(task.id, 'Transient')
      const retry = () =>
        allowRefusal(
          new TaskServiceCore(env, { scope }).retry(task.id),
          'Cannot retry task that is not failed'
        )
      const attempts = await Promise.all([retry(), retry()])
      expect(attempts.filter(Boolean)).toHaveLength(1)
      expect(await reload(task.id)).toMatchObject({
        status: 'pending',
        metadata: { retryCount: 1 },
      })
    })

    it('rejects invalid retry metadata without overwriting the failure', async () => {
      for (const metadata of [{ maxRetries: '0' }, { retryCount: -1 }, { maxRetries: 1.5 }]) {
        const task = await service.create({
          name: 'Invalid policy',
          description: 'Keep failure',
          metadata,
        })
        const failed = await service.fail(task.id, 'Unavailable')
        await expect(service.retry(task.id)).rejects.toThrow(/Invalid retry metadata/)
        expect(await reload(task.id)).toEqual(failed)
      }
    })

    it('increments retry count on each retry', async () => {
      const task = await service.create({
        name: 'Multi-Retry Task',
        description: 'Fails multiple times',
      })

      // First attempt
      await service.execute(task.id)
      await service.fail(task.id, 'Failure 1')
      const retry1 = await service.retry(task.id)
      expect(retry1.metadata?.retryCount).toBe(1)

      // Second attempt
      await service.execute(task.id)
      await service.fail(task.id, 'Failure 2')
      const retry2 = await service.retry(task.id)
      expect(retry2.metadata?.retryCount).toBe(2)
    })

    it('throws error for non-failed task', async () => {
      const task = await service.create({
        name: 'Not Failed',
        description: 'Cannot retry',
      })

      await expect(service.retry(task.id)).rejects.toThrow()
    })

    it('respects max retry limit', async () => {
      const task = await service.create({
        name: 'Limited Retries',
        description: 'Max 3 retries',
        metadata: { maxRetries: 3 },
      })

      // Fail and retry 3 times
      for (let i = 0; i < 3; i++) {
        await service.execute(task.id)
        await service.fail(task.id, `Failure ${i + 1}`)
        await service.retry(task.id)
      }

      // Fail one more time
      await service.execute(task.id)
      await service.fail(task.id, 'Final failure')

      // Should not be able to retry again
      await expect(service.retry(task.id)).rejects.toThrow(/max retries/)
    })
  })
})

describe('Task Dependencies and Workflows', () => {
  let service: TaskServiceCore

  beforeEach(() => {
    service = new TaskServiceCore(env, { scope })
  })

  describe('dependency resolution', () => {
    it('uses existing parent outcomes when a dependant is created', async () => {
      const { id } = await service.create({ name: 'Draft', description: 'Already done' })
      await service.execute(id)
      await service.complete(id, 'draft')
      const options = { name: 'Review', description: 'Needs a draft', dependencies: [id] }
      expect(await service.create(options)).toMatchObject({
        status: 'pending',
        dependencies: [{ taskId: id, satisfied: true }],
      })
      const scheduledFor = new Date(Date.now() + 60_000)
      const scheduled = await service.create({ ...options, scheduledFor })
      expect(scheduled.status).toBe('scheduled')
      await expect(service.execute(scheduled.id)).rejects.toThrow(/later/)

      const failed = await service.create({ name: 'Proofread', description: 'Unavailable' })
      await service.fail(failed.id, 'offline')
      const both = { ...options, dependencies: [id, failed.id] }
      expect(await service.create(both)).toMatchObject({
        status: 'blocked',
        dependencies: [{ satisfied: true }, { satisfied: false }],
      })
      const strict = await service.create({ ...both, metadata: { failOnDependencyFailure: true } })
      expect(strict.status).toBe('failed')
      expect(strict.error).toContain(failed.id)
    })

    it('blocks tasks with unsatisfied dependencies', async () => {
      const task1 = await service.create({ name: 'First', description: 'Runs first' })
      const task2 = await service.create({
        name: 'Second',
        description: 'Depends on first',
        dependencies: [task1.id],
      })

      expect(task2.status).toBe('blocked')
    })

    it('unblocks tasks when all dependencies complete', async () => {
      const dep1 = await service.create({ name: 'Dep 1', description: 'First dep' })
      const dep2 = await service.create({ name: 'Dep 2', description: 'Second dep' })
      const main = await service.create({
        name: 'Main',
        description: 'Depends on both',
        dependencies: [dep1.id, dep2.id],
      })

      expect(main.status).toBe('blocked')

      // Complete first dependency
      await service.execute(dep1.id)
      await service.complete(dep1.id, { result: 'done' })

      let status = await service.getStatus(main.id)
      expect(status?.status).toBe('blocked') // Still blocked

      // Complete second dependency
      await service.execute(dep2.id)
      await service.complete(dep2.id, { result: 'done' })

      status = await service.getStatus(main.id)
      expect(status?.status).not.toBe('blocked') // Now unblocked
    })

    it('fails dependent tasks when dependency fails', async () => {
      const dep = await service.create({ name: 'Dep', description: 'Will fail' })
      const main = await service.create({
        name: 'Main',
        description: 'Depends on failing task',
        dependencies: [dep.id],
        metadata: { failOnDependencyFailure: true },
      })

      await service.execute(dep.id)
      await service.fail(dep.id, 'Dependency failed')

      const status = await service.getStatus(main.id)
      expect(status?.status).toBe('failed')
      expect(status?.error).toContain('dependency')
    })

    it('propagates opted-in failures without spending retries while the cause persists', async () => {
      const { id } = await service.create({ name: 'Draft', description: 'Unavailable' })
      const options = {
        name: 'Review',
        description: 'Needs a draft',
        metadata: { failOnDependencyFailure: true, maxRetries: 1 },
      }
      const review = await service.create({ ...options, dependencies: [id] })
      const publish = await service.create({ ...options, dependencies: [review.id] })
      await service.enqueue(publish.id)
      await service.fail(id, 'offline')
      expect(await service.getStatus(publish.id)).toMatchObject({
        status: 'failed',
        error: `dependency ${review.id} failed`,
      })
      const failed = await service.getStatus(review.id)
      await expect(service.retry(review.id)).rejects.toThrow(/dependency/)
      expect(await service.getStatus(review.id)).toEqual(failed)

      await service.retry(id)
      await service.execute(id)
      await service.complete(id, 'ready')
      expect(await service.retry(review.id)).toMatchObject({
        status: 'pending',
        dependencies: [{ satisfied: true }],
        metadata: { retryCount: 1 },
      })
    })
  })

  describe('workflow execution', () => {
    it('executes parallel tasks independently', async () => {
      const parallel1 = await service.create({ name: 'Parallel 1', description: 'P1' })
      const parallel2 = await service.create({ name: 'Parallel 2', description: 'P2' })

      // Both can be executed without waiting for each other
      await service.execute(parallel1.id)
      await service.execute(parallel2.id)

      const status1 = await service.getStatus(parallel1.id)
      const status2 = await service.getStatus(parallel2.id)

      expect(status1?.status).toBe('in_progress')
      expect(status2?.status).toBe('in_progress')
    })

    it('executes sequential tasks in order', async () => {
      const first = await service.create({ name: 'First', description: 'Step 1' })
      const second = await service.create({
        name: 'Second',
        description: 'Step 2',
        dependencies: [first.id],
      })
      const third = await service.create({
        name: 'Third',
        description: 'Step 3',
        dependencies: [second.id],
      })

      // Cannot execute second before first
      await expect(service.execute(second.id)).rejects.toThrow()

      // Execute in order
      await service.execute(first.id)
      await service.complete(first.id, { result: '1' })

      await service.execute(second.id)
      await service.complete(second.id, { result: '2' })

      await service.execute(third.id)
      const status = await service.getStatus(third.id)
      expect(status?.status).toBe('in_progress')
    })

    it('supports mixed parallel and sequential execution', async () => {
      // Create parallel tasks
      const p1 = await service.create({ name: 'P1', description: 'Parallel 1' })
      const p2 = await service.create({ name: 'P2', description: 'Parallel 2' })

      // Create sequential task that depends on both parallel tasks
      const sequential = await service.create({
        name: 'Sequential',
        description: 'After parallel',
        dependencies: [p1.id, p2.id],
      })

      expect(sequential.status).toBe('blocked')

      // Complete parallel tasks
      await service.execute(p1.id)
      await service.execute(p2.id)
      await service.complete(p1.id, { result: 'p1' })
      await service.complete(p2.id, { result: 'p2' })

      // Now sequential should be executable
      const status = await service.getStatus(sequential.id)
      expect(status?.status).not.toBe('blocked')
    })
  })

  describe('getReadyTasks()', () => {
    it('returns tasks ready for execution', async () => {
      await service.create({ name: 'Ready 1', description: 'No deps' })
      await service.create({ name: 'Ready 2', description: 'No deps' })

      const blocker = await service.create({ name: 'Blocker', description: 'Blocks other' })
      await service.create({
        name: 'Blocked',
        description: 'Has deps',
        dependencies: [blocker.id],
      })

      const ready = await service.getReadyTasks()

      expect(ready.length).toBeGreaterThanOrEqual(3) // Ready 1, Ready 2, Blocker
      expect(ready.every((t) => t.status !== 'blocked')).toBe(true)
    })
  })

  describe('getDependants()', () => {
    it('returns tasks that depend on a given task', async () => {
      const parent = await service.create({ name: 'Parent', description: 'Has dependants' })
      await service.create({
        name: 'Child 1',
        description: 'Depends on parent',
        dependencies: [parent.id],
      })
      await service.create({
        name: 'Child 2',
        description: 'Also depends on parent',
        dependencies: [parent.id],
      })

      const dependants = await service.getDependants(parent.id)

      expect(dependants).toHaveLength(2)
    })
  })
})

it('exposes a working task RPC target from the default worker entrypoint', async () => {
  expect(DefaultTaskService).toBe(TaskService)
  const worker = new DefaultTaskService(createExecutionContext(), { ...env, TASK_SCOPE: scope })
  expect(worker).toBeInstanceOf(WorkerEntrypoint)

  const service = worker.connect()
  expect(service).toBeInstanceOf(TaskServiceCore)
  expect(service).toBeInstanceOf(RpcTarget)
  const task = await service.create({ name: 'Review', description: 'Review the draft' })
  expect(await service.getStatus(task.id)).toEqual(task)
})

describe('Queue Integration', () => {
  let service: TaskServiceCore

  beforeEach(() => {
    service = new TaskServiceCore(env, { scope })
  })

  describe('enqueue()', () => {
    it('enqueues a task for background processing', async () => {
      const task = await service.create({
        name: 'Queue Task',
        description: 'Will be queued',
      })

      const queued = await service.enqueue(task.id)

      expect(queued.status).toBe('queued')
    })

    it('enforces a queue delay for discovery, dequeue and direct execution', async () => {
      const task = await service.create({
        name: 'Delayed Task',
        description: 'Delayed by 30 seconds',
      })

      const earliest = Date.now() + 30000
      const queued = await service.enqueue(task.id, { delaySeconds: 30 })

      expect(queued.status).toBe('queued')
      expect(queued.metadata?.queueDelay).toBe(30)
      expect(queued.scheduledFor?.getTime()).toBeGreaterThanOrEqual(earliest)
      expect(await service.getReadyTasks()).toEqual([])
      expect(await service.dequeue()).toBeNull()
      await expect(service.execute(task.id)).rejects.toThrow(/scheduled/)
    })

    it('keeps a later schedule and skips deferred work without losing ready work', async () => {
      const scheduledFor = new Date(Date.now() + 3600000)
      const deferred = await service.create({
        name: 'Later',
        description: 'Wait for the opening bell',
        scheduledFor,
        priority: 'critical',
      })
      const ready = await service.create({ name: 'Now', description: 'Ready' })
      const queued = await service.enqueue(deferred.id, { delaySeconds: 1 })
      await service.enqueue(ready.id)

      expect(queued.scheduledFor).toEqual(scheduledFor)
      expect((await service.getReadyTasks()).map((task) => task.id)).toEqual([ready.id])
      expect((await service.dequeue())?.id).toBe(ready.id)
      expect(await service.dequeue()).toBeNull()
    })

    it('keeps queued dependants waiting until the last prerequisite completes', async () => {
      const first = await service.create({ name: 'Draft', description: 'Prepare' })
      const next = await service.create({
        name: 'Publish',
        description: 'Release',
        dependencies: [first.id],
      })
      await service.enqueue(next.id)
      await service.execute(first.id)
      expect(await service.getReadyTasks()).toEqual([])
      expect(await service.dequeue()).toBeNull()
      await expect(service.execute(next.id)).rejects.toThrow(/blocked/)

      await service.complete(first.id, 'Ready')
      expect((await service.dequeue())?.id).toBe(next.id)
    })

    it.each(['in_progress', 'completed', 'failed', 'cancelled'])(
      'cannot reopen a %s task by enqueueing or scheduling it',
      async (status) => {
        const { id } = await service.create({
          name: 'Once',
          description: 'Do not repeat',
          metadata: { maxRetries: 0 },
        })
        await service.execute(id)
        if (status === 'completed') await service.complete(id, 'Done')
        if (status === 'failed') await service.fail(id, 'Failed')
        if (status === 'cancelled') await service.cancel(id)
        await expect(service.enqueue(id)).rejects.toThrow(status)
        await expect(service.schedule(id, new Date())).rejects.toThrow(status)
        expect((await service.getStatus(id))?.status).toBe(status)
        expect(await service.dequeue()).toBeNull()
      }
    )

    it('rejects invalid delays without queueing the task', async () => {
      const { id } = await service.create({ name: 'Later', description: 'Needs a valid delay' })
      for (const delaySeconds of [-1, NaN, Infinity, Number.MAX_VALUE]) {
        await expect(service.enqueue(id, { delaySeconds })).rejects.toThrow(/delay/)
      }
      expect((await service.getStatus(id))?.status).toBe('pending')
      expect(await service.dequeue()).toBeNull()
    })
  })

  describe('dequeue()', () => {
    it('restores enqueue order for ties and waits for the persisted delay', async () => {
      for (const id of ['first', 'second', 'deferred']) {
        await service.create({ id, name: id, description: id })
      }
      await service.enqueue('deferred', { delaySeconds: 60 })
      await service.enqueue('second')
      await service.enqueue('first')

      const stub = env.TASK_STATE.get(env.TASK_STATE.idFromName(scopeName(scope)))
      const results = await runInDurableObject(stub, async (_, state) => {
        const refreshed = new TaskStateDO(state, env)
        return [await refreshed.dequeue(), await refreshed.dequeue(), await refreshed.dequeue()]
      })
      expect(results.map((task) => task?.id)).toEqual(['second', 'first', undefined])
    })

    it('reserves the attempt once when dequeue races direct execution', async () => {
      const { id } = await service.create({ name: 'Contested', description: 'One start' })
      await service.enqueue(id)
      const [dequeued, direct] = await Promise.all([
        service.dequeue(),
        allowRefusal(service.execute(id), `Task ${id} is already in progress`),
      ])
      expect([dequeued, direct]).toContain(null)
      expect((dequeued ?? direct)?.id).toBe(id)
      const stub = env.TASK_STATE.get(env.TASK_STATE.idFromName(scopeName(scope)))
      const stored = await runInDurableObject(stub, async (_, state) => ({
        task: await state.storage.get<TaskData>(`task:${id}`),
        queue: await state.storage.get<string[]>('queue'),
      }))
      expect(stored.task?.status).toBe('in_progress')
      expect(stored.queue).toEqual([])
    })

    it('retrieves next task from queue', async () => {
      await service.create({ name: 'Queued 1', description: 'First' })
      const task2 = await service.create({ name: 'Queued 2', description: 'Second' })

      await service.enqueue(task2.id)

      const next = await service.dequeue()

      expect(next).toBeDefined()
      expect(next?.status).toBe('in_progress')
    })

    it('returns null when queue is empty', async () => {
      const next = await service.dequeue()
      expect(next).toBeNull()
    })

    it('respects task priority in queue', async () => {
      const low = await service.create({
        name: 'Low',
        description: 'Low priority',
        priority: 'low',
      })
      const high = await service.create({
        name: 'High',
        description: 'High priority',
        priority: 'high',
      })

      await service.enqueue(low.id)
      await service.enqueue(high.id)

      const next = await service.dequeue()

      expect(next?.priority).toBe('high')
    })
  })
})

describe('Persistence and Durability', () => {
  it('persists a parent and more dependants than fit in a single storage put', async () => {
    const service = new TaskServiceCore(env, { scope })
    const { id } = await service.create({ name: 'Draft', description: 'Large review' })
    for (let i = 0; i < 128; i++) {
      await service.create({ name: 'Review', description: String(i), dependencies: [id] })
    }
    await service.execute(id)
    await service.complete(id, 'ready')
    const stub = env.TASK_STATE.get(env.TASK_STATE.idFromName(scopeName(scope)))
    const stored = await runInDurableObject(stub, async (_, state) =>
      state.storage.list<TaskData>({ prefix: 'task:' })
    )
    expect(stored.get(`task:${id}`)?.status).toBe('completed')
    const ready = [...stored.values()].filter(
      (task) => task.status === 'pending' && task.dependencies?.[0]?.satisfied
    )
    expect(ready).toHaveLength(128)
  })

  it('repairs missed dependency updates and queue membership when the owner restarts', async () => {
    const service = new TaskServiceCore(env, { scope })
    const draft = await service.create({ name: 'Draft', description: 'Done' })
    const proof = await service.create({ name: 'Proof', description: 'Failed' })
    const review = await service.create({
      name: 'Review',
      description: 'Needs draft',
      dependencies: [draft.id],
    })
    const publish = await service.create({
      name: 'Publish',
      description: 'Requires proof',
      dependencies: [proof.id],
      metadata: { failOnDependencyFailure: true },
    })
    await service.enqueue(publish.id)
    await service.enqueue(review.id)
    const stub = env.TASK_STATE.get(env.TASK_STATE.idFromName(scopeName(scope)))
    const restored = await runInDurableObject(stub, async (_, state) => {
      // Old owners could stop after recording outcomes, before notifying dependants.
      await state.storage.put({
        [`task:${draft.id}`]: { ...draft, status: 'completed', completedAt: new Date() },
        [`task:${proof.id}`]: { ...proof, status: 'failed', completedAt: new Date() },
      })
      const owner = new TaskStateDO(state, env)
      return {
        published: await owner.getTask(publish.id),
        review: await state.storage.get<TaskData>(`task:${review.id}`),
        queue: await state.storage.get<string[]>('queue'),
        next: await owner.dequeue(),
      }
    })
    expect(restored.published?.status).toBe('failed')
    expect(restored.review?.dependencies?.[0]?.satisfied).toBe(true)
    expect(restored.queue).toEqual([review.id])
    expect(restored.next?.id).toBe(review.id)
  })

  it('restores the running task and its progress when the owner restarts', async () => {
    const service = new TaskServiceCore(env, { scope })
    const { id } = await service.create({ name: 'Review', description: 'Review the draft' })
    await service.execute(id)
    await service.updateProgress(id, 50, 'Halfway')

    expect(await reload(id)).toMatchObject({
      id,
      status: 'in_progress',
      startedAt: expect.any(Date),
      progress: { percent: 50, step: 'Halfway', updatedAt: expect.any(Date) },
    })
  })
})

describe('AI-Powered Task Execution', () => {
  // Use real task storage, with only an explicitly supplied local provider.
  function localService(run?: (model: string, input: unknown) => Promise<unknown>, vars = {}) {
    return new TaskServiceCore(
      { TASK_STATE: env.TASK_STATE, ...vars, ...(run && { AI: { run } }) },
      { scope }
    )
  }

  async function workflow(service: TaskServiceCore, input: { text?: string; prompt?: string }) {
    const task = await service.create({
      name: 'Draft',
      description: 'Draft a response',
      input,
      metadata: { functionType: 'generative' },
    })
    const review = await service.create({
      name: 'Review',
      description: 'Review the draft',
      dependencies: [task.id],
    })
    return { task, review }
  }

  it.each([
    [{}, '@cf/meta/llama-3.3-70b-instruct-fp8-fast'],
    [{ WORKERS_AI_MODEL: '@cf/own/model' }, '@cf/own/model'],
  ])('executeWithAI with the variables %j asks %s', async (vars, model) => {
    const run = vi.fn(async () => ({ response: 'Hello' }))
    const service = localService(run, vars)
    const { task } = await workflow(service, { prompt: 'Say hello' })
    await service.executeWithAI(task.id)
    expect(run).toHaveBeenCalledWith(model, expect.anything())
  })

  it('executeWithAI uses the context window of the chosen model', async () => {
    const usage = { completion_tokens: 100, total_tokens: 40_100 }
    const run = vi.fn(async () => ({ response: 'Yes.', usage }))
    const WORKERS_AI_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct'
    const service = localService(run, { WORKERS_AI_MODEL })
    const { task } = await workflow(service, { prompt: 'word '.repeat(12_000) })
    expect(await service.executeWithAI(task.id)).toMatchObject({
      status: 'completed',
      output: 'Yes.',
    })
    expect(run).toHaveBeenCalledWith(
      WORKERS_AI_MODEL,
      expect.objectContaining({ max_tokens: 2048 })
    )
  })

  it('executeWithAI names the model and the variable when the request fails, and nothing of the AI error', async () => {
    const run = async () => Promise.reject(new Error('5007: private detail'))
    const service = localService(run, { WORKERS_AI_MODEL: '@cf/own/model' })
    const { task } = await workflow(service, { prompt: 'Say hello' })
    const { status, error } = await service.executeWithAI(task.id)
    expect(status).toBe('failed')
    expect(error).toMatch(/@cf\/own\/model.*WORKERS_AI_MODEL/)
    expect(error).not.toContain('private')
  })

  it.each([
    { input: { text: 'Summarize the report' }, prompt: 'Summarize the report', output: 'Summary' },
    { input: { prompt: 'Say hello' }, prompt: 'Say hello', output: 'Hello' },
  ])(
    'executeWithAI delivers the response to "$prompt" and releases review',
    async ({ input, prompt, output }) => {
      const run = vi.fn(async () => ({ response: output }))
      const service = localService(run)
      const { task, review } = await workflow(service, input)
      const result = await service.executeWithAI(task.id)
      expect(run).toHaveBeenCalledTimes(1)
      expect(run).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ prompt }))
      expect(result).toMatchObject({ status: 'completed', output })
      expect(await service.getStatus(task.id)).toEqual(result)
      expect(await service.getStatus(review.id)).toMatchObject({
        status: 'pending',
        dependencies: [{ taskId: task.id, satisfied: true }],
      })
    }
  )

  it.each(['missing', 'throw', 'empty', 'cut off', 'cut off without usage'])(
    'executeWithAI fails on a %s provider result and keeps review blocked',
    async (failure) => {
      const service = localService(
        failure === 'missing'
          ? undefined
          : async () => {
              if (failure === 'throw') throw new Error('Provider unavailable')
              if (failure === 'cut off')
                return { response: 'Dear', usage: { completion_tokens: 2048 } }
              if (failure === 'cut off without usage') return { response: 'word '.repeat(2000) }
              return { response: '' }
            }
      )
      const { task, review } = await workflow(service, { text: 'Draft a reply' })
      const result = await service.executeWithAI(task.id)
      expect(result.status).toBe('failed')
      expect(result.error).toMatch(/\S/)
      expect(result.output).toBeUndefined()
      expect(await service.getStatus(task.id)).toEqual(result)
      expect(await service.getStatus(review.id)).toMatchObject({
        status: 'blocked',
        dependencies: [{ taskId: task.id, satisfied: false }],
      })
    }
  )

  it('executeWithAI rejects blocked work before calling the provider', async () => {
    const run = vi.fn(async () => ({ response: 'Unexpected' }))
    const service = localService(run)
    const { review } = await workflow(service, { text: 'Draft a reply' })
    await expect(service.executeWithAI(review.id)).rejects.toThrow()
    expect(run).not.toHaveBeenCalled()
    expect(await service.getStatus(review.id)).toEqual(review)
  })

  it('rejects a provider failure that arrives after cancellation', async () => {
    const operator = localService()
    const { task, review } = await workflow(operator, { text: 'Draft a reply' })
    const service = localService(async () => {
      await operator.cancel(task.id, 'withdrawn')
      throw new Error('late provider error')
    })
    await expect(service.executeWithAI(task.id)).rejects.toThrow(/cancelled|attempt/)
    expect(await operator.getStatus(task.id)).toMatchObject({
      status: 'cancelled',
      metadata: { cancellationReason: 'withdrawn' },
    })
    expect(await operator.getStatus(review.id)).toEqual(review)
  })

  it.each(['success', 'failure'])('rejects late AI %s during a new attempt', async (result) => {
    const operator = localService()
    const { task, review } = await workflow(operator, { text: 'Draft a reply' })
    const service = localService(async () => {
      await operator.fail(task.id, 'timed out')
      await operator.retry(task.id)
      await operator.execute(task.id)
      if (result === 'failure') throw new Error('late provider error')
      return 'obsolete draft'
    })
    await expect(service.executeWithAI(task.id)).rejects.toThrow(/attempt/)
    expect(await operator.getStatus(task.id)).toMatchObject({
      status: 'in_progress',
      metadata: { retryCount: 1 },
    })
    expect(await operator.getStatus(review.id)).toEqual(review)
    expect((await operator.complete(task.id, 'new draft')).output).toBe('new draft')
  })

  it('executeWithAI invokes the provider once when two callers race', async () => {
    const run = vi.fn(async () => ({ response: 'One draft' }))
    const service = localService(run)
    const { task } = await workflow(service, { prompt: 'Draft a reply' })
    const execute = (caller: TaskServiceCore) =>
      allowRefusal(
        caller.executeWithAI(task.id),
        `Task ${task.id} is already in progress`,
        'Cannot execute completed task'
      )
    const attempts = await Promise.all([execute(service), execute(localService(run))])
    expect(attempts.filter(Boolean)).toHaveLength(1)
    expect(run).toHaveBeenCalledTimes(1)
    expect(await service.getStatus(task.id)).toMatchObject({
      status: 'completed',
      output: 'One draft',
    })
  })
})
