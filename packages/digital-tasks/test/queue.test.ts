import { describe, it, expect, beforeEach } from 'vitest'
import { createTaskQueue } from '../src/index.js'
import type { FunctionDefinition, WorkerRef, AnyTask, TaskQueue } from '../src/index.js'

describe('TaskQueue', () => {
  let queue: TaskQueue

  const createTestFunc = (name: string): FunctionDefinition => ({
    type: 'generative',
    name,
    args: {},
    output: 'string',
  })

  beforeEach(() => {
    queue = createTaskQueue({ name: 'test-queue' })
  })

  describe('add() and get()', () => {
    it.each(['before', 'after'])(
      'queues a dependant added %s its completed prerequisite',
      async (order) => {
        const prerequisite: AnyTask = {
          id: 'imported',
          verb: 'import',
          status: 'completed',
          priority: 'normal',
          createdAt: new Date(),
          output: 'saved',
        }
        const child: AnyTask = {
          id: 'child',
          verb: 'process',
          status: 'blocked',
          priority: 'normal',
          createdAt: new Date(),
          dependencies: [{ type: 'blocked_by', taskId: prerequisite.id }],
        }
        if (order === 'before') await queue.add(child)
        await queue.add(prerequisite)
        if (order === 'after') await queue.add(child)

        const released = await queue.get(child.id)
        expect(released).toMatchObject({ status: 'queued', dependencies: [{ satisfied: true }] })
        await queue.complete(prerequisite.id, 'replacement')
        expect(await queue.get(child.id)).toEqual(released)
        expect((await queue.get(prerequisite.id))?.output).toBe('saved')
      }
    )

    it('resolves completed prerequisites in this queue and preserves remaining links', async () => {
      const step: AnyTask = {
        id: 'first',
        verb: 'build',
        status: 'queued',
        priority: 'normal',
        createdAt: new Date(),
      }
      await queue.add(step)
      await queue.complete('first', 'ok')
      await queue.add({ ...step, id: 'second' })
      await queue.add({
        ...step,
        id: 'last',
        status: 'blocked',
        dependencies: [
          { type: 'blocked_by', taskId: 'first' },
          { type: 'related_to', taskId: 'first' },
          { type: 'blocked_by', taskId: 'second' },
        ],
      })
      expect((await queue.get('last'))?.dependencies).toEqual([
        { type: 'blocked_by', taskId: 'first', satisfied: true },
        { type: 'related_to', taskId: 'first' },
        { type: 'blocked_by', taskId: 'second' },
      ])
      expect((await queue.get('last'))?.status).toBe('blocked')
      await queue.update('second', { status: 'completed' })
      expect((await queue.get('last'))?.status).toBe('queued')
    })

    it('should add and retrieve a task', async () => {
      const task: AnyTask = {
        id: 'test_task_1',
        tool: createTestFunc('test'),
        status: 'queued',
        priority: 'normal',
        createdAt: new Date(),
        events: [],
      }

      await queue.add(task)
      const retrieved = await queue.get('test_task_1')

      expect(retrieved).toBeDefined()
      expect(retrieved!.id).toBe('test_task_1')
      expect(retrieved!.events?.length).toBeGreaterThan(0) // Should have 'created' event
    })

    it('should return undefined for non-existent task', async () => {
      const result = await queue.get('non_existent')
      expect(result).toBeUndefined()
    })
  })

  describe('update()', () => {
    it('keeps terminal outcomes when updating or re-adding the same ID', async () => {
      const task: AnyTask = {
        id: 'stop',
        verb: 'stop',
        status: 'queued',
        priority: 'normal',
        createdAt: new Date(),
      }
      await queue.add(task)
      const cancelled = await queue.update(task.id, { status: 'cancelled' })
      await queue.update(task.id, { status: 'queued' })
      await queue.add(task)
      await queue.complete(task.id, 'too late')
      await queue.fail(task.id, 'too late')
      expect(await queue.get(task.id)).toEqual(cancelled)
    })

    it('should update task status', async () => {
      const task: AnyTask = {
        id: 'update_test',
        tool: createTestFunc('update'),
        status: 'queued',
        priority: 'normal',
        createdAt: new Date(),
        events: [],
      }

      await queue.add(task)
      const updated = await queue.update('update_test', { status: 'in_progress' })

      expect(updated).toBeDefined()
      expect(updated!.status).toBe('in_progress')
    })

    it('should update task priority', async () => {
      const task: AnyTask = {
        id: 'priority_test',
        tool: createTestFunc('priority'),
        status: 'queued',
        priority: 'normal',
        createdAt: new Date(),
        events: [],
      }

      await queue.add(task)
      const updated = await queue.update('priority_test', { priority: 'urgent' })

      expect(updated!.priority).toBe('urgent')
    })

    it('should update task progress', async () => {
      const task: AnyTask = {
        id: 'progress_test',
        tool: createTestFunc('progress'),
        status: 'in_progress',
        priority: 'normal',
        createdAt: new Date(),
        events: [],
      }

      await queue.add(task)
      const updated = await queue.update('progress_test', {
        progress: { percent: 50, step: 'Processing' },
      })

      expect(updated!.progress?.percent).toBe(50)
      expect(updated!.progress?.step).toBe('Processing')
      expect(updated!.progress?.updatedAt).toBeInstanceOf(Date)
    })

    it('should add events to task history', async () => {
      const task: AnyTask = {
        id: 'event_test',
        tool: createTestFunc('event'),
        status: 'queued',
        priority: 'normal',
        createdAt: new Date(),
        events: [],
      }

      await queue.add(task)
      await queue.update('event_test', {
        event: {
          type: 'comment',
          message: 'Test comment',
        },
      })

      const updated = await queue.get('event_test')
      const commentEvent = updated!.events?.find((e) => e.type === 'comment')
      expect(commentEvent).toBeDefined()
      expect(commentEvent!.message).toBe('Test comment')
    })

    it('should return undefined for non-existent task', async () => {
      const result = await queue.update('non_existent', { status: 'completed' })
      expect(result).toBeUndefined()
    })
  })

  describe('remove()', () => {
    it('should remove a task', async () => {
      const task: AnyTask = {
        id: 'remove_test',
        tool: createTestFunc('remove'),
        status: 'queued',
        priority: 'normal',
        createdAt: new Date(),
        events: [],
      }

      await queue.add(task)
      const removed = await queue.remove('remove_test')
      expect(removed).toBe(true)

      const retrieved = await queue.get('remove_test')
      expect(retrieved).toBeUndefined()
    })

    it('should return false for non-existent task', async () => {
      const result = await queue.remove('non_existent')
      expect(result).toBe(false)
    })
  })

  describe('query()', () => {
    beforeEach(async () => {
      // Add test tasks
      const tasks: AnyTask[] = [
        {
          id: 'query_1',
          verb: 'task1',
          tool: createTestFunc('task1'),
          status: 'queued',
          priority: 'high',
          tags: ['frontend'],
          projectId: 'proj_1',
          createdAt: new Date('2024-01-01'),
          deadline: new Date(1),
          events: [],
        },
        {
          id: 'query_2',
          verb: 'task2',
          tool: createTestFunc('task2'),
          status: 'in_progress',
          priority: 'normal',
          tags: ['backend'],
          projectId: 'proj_1',
          createdAt: new Date('2024-01-02'),
          deadline: new Date(2),
          events: [],
        },
        {
          id: 'query_3',
          verb: 'task3',
          tool: createTestFunc('task3'),
          status: 'completed',
          priority: 'low',
          tags: ['frontend', 'ui'],
          projectId: 'proj_2',
          createdAt: new Date('2024-01-03'),
          deadline: new Date(0),
          events: [],
        },
      ]

      for (const task of tasks) {
        await queue.add(task)
      }
    })

    it('should filter by status', async () => {
      const results = await queue.query({ status: 'queued' })
      expect(results).toHaveLength(1)
      expect(results[0].id).toBe('query_1')
    })

    it('should filter by multiple statuses', async () => {
      const results = await queue.query({ status: ['queued', 'in_progress'] })
      expect(results).toHaveLength(2)
    })

    it('should filter by priority', async () => {
      const results = await queue.query({ priority: 'high' })
      expect(results).toHaveLength(1)
      expect(results[0].id).toBe('query_1')
    })

    it('should filter by tags', async () => {
      const results = await queue.query({ tags: ['frontend'] })
      expect(results).toHaveLength(2)
    })

    it('should filter by projectId', async () => {
      const results = await queue.query({ projectId: 'proj_1' })
      expect(results).toHaveLength(2)
    })

    it('should sort by priority descending', async () => {
      const results = await queue.query({ sortBy: 'priority', sortOrder: 'desc' })
      expect(results[0].priority).toBe('high')
      expect(results[results.length - 1].priority).toBe('low')
    })

    it('should sort by createdAt ascending', async () => {
      const results = await queue.query({ sortBy: 'createdAt', sortOrder: 'asc' })
      expect(results[0].id).toBe('query_1')
      expect(results[2].id).toBe('query_3')
    })

    it('compares the full status and keeps equal statuses in insertion order', async () => {
      await queue.update('query_1', { status: 'completed' })
      await queue.update('query_2', { status: 'cancelled' })

      const results = await queue.query({ sortBy: 'status' })
      expect(results.map((task) => task.id)).toEqual(['query_2', 'query_1', 'query_3'])
    })

    it('sorts an epoch deadline before later and missing deadlines', async () => {
      await queue.add({
        id: 'undated',
        verb: 'task4',
        status: 'queued',
        priority: 'normal',
        createdAt: new Date(),
      })

      const results = await queue.query({ sortBy: 'deadline' })
      expect(results.map((task) => task.deadline?.getTime())).toEqual([0, 1, 2, undefined])
    })

    it('should support pagination', async () => {
      const page1 = await queue.query({ limit: 2, offset: 0 })
      expect(page1).toHaveLength(2)

      const page2 = await queue.query({ limit: 2, offset: 2 })
      expect(page2).toHaveLength(1)
    })

    it('should search by name', async () => {
      const results = await queue.query({ search: 'task2' })
      expect(results).toHaveLength(1)
      expect(results[0].id).toBe('query_2')
    })
  })

  describe('getNextForWorker()', () => {
    it('should return highest priority available task', async () => {
      const tasks: AnyTask[] = [
        {
          id: 'next_1',
          tool: createTestFunc('low'),
          status: 'queued',
          priority: 'low',
          createdAt: new Date(),
          events: [],
        },
        {
          id: 'next_2',
          tool: createTestFunc('high'),
          status: 'queued',
          priority: 'high',
          createdAt: new Date(),
          events: [],
        },
      ]

      for (const task of tasks) {
        await queue.add(task)
      }

      const worker: WorkerRef = { type: 'agent', id: 'agent_1' }
      const next = await queue.getNextForWorker(worker)

      expect(next).toBeDefined()
      expect(next!.id).toBe('next_2') // Higher priority
    })

    it('should respect allowedWorkers', async () => {
      const task: AnyTask = {
        id: 'worker_type_test',
        tool: {
          type: 'human',
          name: 'human-task',
          args: {},
          output: 'object',
          instructions: 'Do something',
        },
        status: 'queued',
        priority: 'high',
        allowedWorkers: ['human'],
        createdAt: new Date(),
        events: [],
      }

      await queue.add(task)

      const agentWorker: WorkerRef = { type: 'agent', id: 'agent_1' }
      const agentNext = await queue.getNextForWorker(agentWorker)
      expect(agentNext).toBeUndefined()

      const humanWorker: WorkerRef = { type: 'human', id: 'human_1' }
      const humanNext = await queue.getNextForWorker(humanWorker)
      expect(humanNext).toBeDefined()
      expect(humanNext!.id).toBe('worker_type_test')
    })

    it.each(['code', 'generative'] as const)('offers %s work only to that type', async (type) => {
      const task: AnyTask = {
        id: `${type}_only`,
        tool: createTestFunc('typed'),
        status: 'queued',
        priority: 'high',
        allowedWorkers: [type],
        createdAt: new Date(),
        events: [],
      }
      await queue.add(task)
      expect(await queue.getNextForWorker({ type: 'agent', id: 'a' })).toBeUndefined()
      expect((await queue.getNextForWorker({ type, id: 'w' }))?.id).toBe(task.id)
    })

    it('should skip scheduled tasks not yet due', async () => {
      const futureDate = new Date(Date.now() + 60000) // 1 minute in future
      const task: AnyTask = {
        id: 'scheduled_test',
        tool: createTestFunc('scheduled'),
        status: 'pending',
        priority: 'high',
        scheduledFor: futureDate,
        createdAt: new Date(),
        events: [],
      }

      await queue.add(task)

      const worker: WorkerRef = { type: 'agent', id: 'agent_1' }
      const next = await queue.getNextForWorker(worker)
      expect(next).toBeUndefined()
    })

    it('should skip blocked tasks', async () => {
      const task: AnyTask = {
        id: 'blocked_test',
        tool: createTestFunc('blocked'),
        status: 'queued',
        priority: 'high',
        dependencies: [{ type: 'blocked_by', taskId: 'other_task', satisfied: false }],
        createdAt: new Date(),
        events: [],
      }

      await queue.add(task)

      const worker: WorkerRef = { type: 'agent', id: 'agent_1' }
      const next = await queue.getNextForWorker(worker)
      expect(next).toBeUndefined()
      expect(await queue.claim(task.id, worker)).toBe(false)
      expect((await queue.get(task.id))?.status).toBe('queued')
    })
  })

  describe('claim()', () => {
    it('enforces worker eligibility on direct claims without changing the task on denial', async () => {
      await queue.add({
        id: 'release',
        verb: 'release',
        tool: createTestFunc('release'),
        status: 'queued',
        priority: 'normal',
        allowedWorkers: ['human'],
        createdAt: new Date(),
        events: [],
      })
      const agent: WorkerRef = { type: 'agent', id: 'agent' }
      expect(await queue.getNextForWorker(agent)).toBeUndefined()
      expect(await queue.claim('release', agent)).toBe(false)
      const after = await queue.get('release')
      expect(after?.status).toBe('queued')
      expect(after?.assignment).toBeUndefined()
      expect(after?.events?.map((event) => event.type)).toEqual(['created'])
      expect(await queue.claim('release', { type: 'human', id: 'owner' })).toBe(true)
    })

    it('assigns a contested task exactly once and exposes no stale offer', async () => {
      await queue.add({
        id: 'review',
        verb: 'review',
        tool: createTestFunc('review'),
        status: 'queued',
        priority: 'normal',
        createdAt: new Date(),
        events: [],
      })
      const workers: WorkerRef[] = [
        { type: 'human', id: 'a' },
        { type: 'human', id: 'b' },
      ]
      const discovery = queue.getNextForWorker(workers[1]!)
      const claims = await Promise.all(workers.map((worker) => queue.claim('review', worker)))
      expect(claims).toEqual([true, false])
      expect(await discovery).toBeUndefined()
      const after = await queue.get('review')
      expect(after?.assignment?.worker).toEqual(workers[0])
      expect(
        after?.events?.filter((event) => event.type === 'assigned').map((event) => event.actor)
      ).toEqual([workers[0]])
    })

    it('should claim a task and assign it to worker', async () => {
      const task: AnyTask = {
        id: 'claim_test',
        tool: createTestFunc('claim'),
        status: 'queued',
        priority: 'normal',
        createdAt: new Date(),
        events: [],
      }

      await queue.add(task)

      const worker: WorkerRef = { type: 'agent', id: 'agent_1', name: 'Agent 1' }
      const claimed = await queue.claim('claim_test', worker)

      expect(claimed).toBe(true)

      const updated = await queue.get('claim_test')
      expect(updated!.status).toBe('assigned')
      expect(updated!.assignment?.worker).toEqual(worker)
    })

    it('should not claim already assigned task', async () => {
      const task: AnyTask = {
        id: 'claim_assigned',
        tool: createTestFunc('claim'),
        status: 'assigned',
        priority: 'normal',
        assignment: {
          worker: { type: 'agent', id: 'other_agent' },
          assignedAt: new Date(),
        },
        createdAt: new Date(),
        events: [],
      }

      await queue.add(task)

      const worker: WorkerRef = { type: 'agent', id: 'agent_1' }
      const claimed = await queue.claim('claim_assigned', worker)

      expect(claimed).toBe(false)
    })

    it('should return false for non-existent task', async () => {
      const worker: WorkerRef = { type: 'agent', id: 'agent_1' }
      const claimed = await queue.claim('non_existent', worker)
      expect(claimed).toBe(false)
    })
  })

  describe('complete()', () => {
    it('should mark task as completed', async () => {
      const task: AnyTask = {
        id: 'complete_test',
        tool: createTestFunc('complete'),
        status: 'in_progress',
        priority: 'normal',
        createdAt: new Date(),
        events: [],
      }

      await queue.add(task)
      await queue.complete('complete_test', 'Result data')

      const updated = await queue.get('complete_test')
      expect(updated!.status).toBe('completed')
      expect(updated!.events?.map((event) => event.type)).toEqual(['created', 'completed'])
      expect(updated!.output).toEqual({ value: 'Result data', producedAt: updated!.completedAt })
    })

    it('should satisfy dependencies in other tasks', async () => {
      const task1: AnyTask = {
        id: 'dep_complete_1',
        tool: createTestFunc('task1'),
        status: 'in_progress',
        priority: 'normal',
        createdAt: new Date(),
        events: [],
      }

      const task2: AnyTask = {
        id: 'dep_complete_2',
        tool: createTestFunc('task2'),
        status: 'blocked',
        priority: 'normal',
        dependencies: [{ type: 'blocked_by', taskId: 'dep_complete_1', satisfied: false }],
        createdAt: new Date(),
        events: [],
      }

      await queue.add(task1)
      await queue.add(task2)
      await queue.complete('dep_complete_1', 'done')

      const updated = await queue.get('dep_complete_2')
      expect(updated!.dependencies![0].satisfied).toBe(true)
      expect(updated!.status).toBe('queued')
      expect(updated!.events?.map((event) => event.type)).toEqual(['created', 'unblocked'])
    })
  })

  describe('fail()', () => {
    it('should mark task as failed', async () => {
      const task: AnyTask = {
        id: 'fail_test',
        tool: createTestFunc('fail'),
        status: 'in_progress',
        priority: 'normal',
        createdAt: new Date(),
        events: [],
      }

      await queue.add(task)
      await queue.fail('fail_test', 'Error message')

      const updated = await queue.get('fail_test')
      expect(updated!.status).toBe('failed')
      expect(updated!.events?.map((event) => event.type)).toEqual(['created', 'failed'])
      expect(updated!.error).toBe('Error message')
      expect(updated!.completedAt).toBeInstanceOf(Date)
    })
  })

  describe('stats()', () => {
    it('should return queue statistics', async () => {
      const tasks: AnyTask[] = [
        {
          id: 's1',
          tool: createTestFunc('t1'),
          status: 'queued',
          priority: 'high',
          createdAt: new Date(),
          events: [],
        },
        {
          id: 's2',
          tool: createTestFunc('t2'),
          status: 'queued',
          priority: 'normal',
          createdAt: new Date(),
          events: [],
        },
        {
          id: 's3',
          tool: createTestFunc('t3'),
          status: 'completed',
          priority: 'low',
          createdAt: new Date(),
          events: [],
        },
      ]

      for (const task of tasks) {
        await queue.add(task)
      }

      const stats = await queue.stats()

      expect(stats.total).toBe(3)
      expect(stats.byStatus.queued).toBe(2)
      expect(stats.byStatus.completed).toBe(1)
      expect(stats.byPriority.high).toBe(1)
      expect(stats.byPriority.normal).toBe(1)
      expect(stats.byPriority.low).toBe(1)
    })
  })
})
