import { describe, it, expect } from 'vitest'
import {
  createTask,
  getTask,
  startTask,
  updateProgress,
  completeTask,
  failTask,
  cancelTask,
  addComment,
  createSubtask,
  getSubtasks,
  waitForTask,
  taskQueue,
} from '../src/index.js'
import type { FunctionDefinition, WorkerRef } from '../src/index.js'

describe('Task Management', () => {
  describe('createTask()', () => {
    it('should create a task with a generative function', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'summarize',
        description: 'Summarize text',
        args: { text: 'The text to summarize' },
        output: 'string',
      }

      const task = await createTask({
        tool: func,
        input: { text: 'Long article content...' },
        priority: 'high',
      })

      expect(task).toBeDefined()
      expect(task.id).toMatch(/^task_/)
      expect(task.tool).toEqual(func)
      // Legacy `function` alias still populated during deprecation window
      expect(task.function).toEqual(func)
      expect(task.priority).toBe('high')
      expect(task.status).toBe('queued')
      expect(task.input).toEqual({ text: 'Long article content...' })
      expect(task.createdAt).toBeInstanceOf(Date)
    })

    it('should create a task with a code function', async () => {
      const func: FunctionDefinition = {
        type: 'code',
        name: 'processData',
        args: { data: 'Input data' },
        output: 'object',
        code: 'return data',
        language: 'typescript',
      }

      const task = await createTask({
        tool: func,
        priority: 'normal',
      })

      expect(task.tool?.type).toBe('code')
      expect(task.allowedWorkers).toEqual(['any'])
    })

    it('should set allowedWorkers to human for human functions', async () => {
      const func: FunctionDefinition = {
        type: 'human',
        name: 'review',
        description: 'Review document',
        args: { document: 'Document to review' },
        output: 'object',
        instructions: 'Please review this document',
      }

      const task = await createTask({
        tool: func,
      })

      expect(task.allowedWorkers).toEqual(['human'])
    })

    it('should set allowedWorkers to agent for agentic functions', async () => {
      const func: FunctionDefinition = {
        type: 'agentic',
        name: 'research',
        args: { topic: 'Topic to research' },
        output: 'string',
        tools: [],
      }

      const task = await createTask({
        tool: func,
      })

      expect(task.allowedWorkers).toEqual(['agent'])
    })

    it('should create a task with dependencies', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'task1',
        args: {},
        output: 'string',
      }

      const task1 = await createTask({ tool: func })
      const task2 = await createTask({
        tool: { ...func, name: 'task2' },
        dependencies: [task1.id],
      })

      expect(task2.status).toBe('blocked')
      expect(task2.dependencies).toHaveLength(1)
      expect(task2.dependencies![0].taskId).toBe(task1.id)
      expect(task2.dependencies![0].type).toBe('blocked_by')
      expect(task2.dependencies![0].satisfied).toBe(false)
    })

    it('recognizes a prerequisite completed before the child was created', async () => {
      const tool: FunctionDefinition = {
        type: 'generative',
        name: 'step',
        args: {},
        output: 'string',
      }
      const parent = await createTask({ tool })
      await completeTask(parent.id, 'done')
      const child = await createTask({ tool, dependencies: [parent.id] })
      expect(child.status).toBe('queued')
      expect(child.dependencies?.[0]?.satisfied).toBe(true)
      expect((await startTask(child.id, { type: 'agent', id: 'worker' }))?.status).toBe(
        'in_progress'
      )
    })

    it('should create a task with assignment', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'assigned-task',
        args: {},
        output: 'string',
      }

      const worker: WorkerRef = {
        type: 'agent',
        id: 'agent_123',
        name: 'Test Agent',
      }

      const task = await createTask({
        tool: func,
        assignTo: worker,
      })

      expect(task.status).toBe('assigned')
      expect(task.assignment).toBeDefined()
      expect(task.assignment!.worker).toEqual(worker)
    })

    it('requires a valid scheduled start time', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'scheduled-task',
        args: {},
        output: 'string',
      }

      await expect(createTask({ tool: func, scheduledFor: new Date(NaN) })).rejects.toThrow(
        'Invalid scheduled time'
      )
      const scheduledFor = new Date(Date.now() + 60000)

      const task = await createTask({
        tool: func,
        scheduledFor,
      })

      expect(task.status).toBe('pending')
      expect(task.scheduledFor).toEqual(scheduledFor)
    })

    it('should create a task with metadata and tags', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'tagged-task',
        args: {},
        output: 'string',
      }

      const task = await createTask({
        tool: func,
        tags: ['urgent', 'frontend'],
        metadata: { source: 'api', version: '1.0' },
      })

      expect(task.tags).toEqual(['urgent', 'frontend'])
      expect(task.metadata).toEqual({ source: 'api', version: '1.0' })
    })

    it('should set Action supertype fields ($type, verb, tool alias)', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'summarize',
        args: { text: 'text' },
        output: 'string',
      }

      const task = await createTask({ tool: func })

      // $type discriminator
      expect(task.$type).toBe('Task')
      // verb defaults to underlying function name
      expect(task.verb).toBe('summarize')
      // `tool` is canonical; legacy `function` alias mirrors it during
      // the deprecation window (CONTEXT.md vocabulary migration).
      expect(task.tool).toBe(task.function)
    })

    it('should accept GitHub-issue-shaped fields', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'review-pr',
        args: {},
        output: 'string',
      }

      const assignees: WorkerRef[] = [
        { type: 'human', id: 'user_1', name: 'Alice' },
        { type: 'human', id: 'user_2', name: 'Bob' },
      ]

      const task = await createTask({
        tool: func,
        title: 'Review PR #42',
        body: '## Summary\n\nReview the proposed change to the auth flow.',
        labels: ['review', 'auth'],
        project: 'sprint-12',
        assignees,
      })

      expect(task.title).toBe('Review PR #42')
      expect(task.body).toContain('Review the proposed change')
      expect(task.labels).toEqual(['review', 'auth'])
      expect(task.project).toBe('sprint-12')
      expect(task.assignees).toEqual(assignees)
      // First assignee becomes primary `assignment`
      expect(task.assignment?.worker).toEqual(assignees[0])
      expect(task.status).toBe('assigned')
    })
  })

  describe('getTask()', () => {
    it('should retrieve an existing task', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'test-task',
        args: {},
        output: 'string',
      }

      const created = await createTask({ tool: func })
      const retrieved = await getTask(created.id)

      expect(retrieved).toBeDefined()
      expect(retrieved!.id).toBe(created.id)
    })

    it('should return undefined for non-existent task', async () => {
      const result = await getTask('non_existent_id')
      expect(result).toBeUndefined()
    })
  })

  describe('startTask()', () => {
    const tool: FunctionDefinition = {
      type: 'generative',
      name: 'review',
      args: {},
      output: 'string',
    }
    const owner: WorkerRef = { type: 'human', id: 'reviewer' }
    const other: WorkerRef = { type: 'human', id: 'other' }

    it('keeps a preassigned task with its original worker and checks both identity fields', async () => {
      const task = await createTask({ tool, assignTo: owner })
      expect(await startTask(task.id, other)).toBeUndefined()
      expect(await startTask(task.id, { ...owner, type: 'agent' })).toBeUndefined()
      expect((await getTask(task.id))?.status).toBe('assigned')
      const started = await startTask(task.id, { ...owner, name: 'Updated display name' })
      expect(started?.assignment).toEqual(task.assignment)
      expect(started?.events?.filter((event) => event.type === 'started')).toHaveLength(1)
    })

    it('enforces worker type, schedule and outstanding prerequisites even after preassignment', async () => {
      const restricted = await createTask({ tool, assignTo: owner, allowedWorkers: ['agent'] })
      const future = await createTask({
        tool,
        assignTo: owner,
        scheduledFor: new Date('9999-01-01'),
      })
      const prerequisite = await createTask({ tool, projectId: 'source' })
      const waiting = await createTask({
        tool,
        assignTo: owner,
        projectId: 'delivery',
        dependencies: [prerequisite.id],
      })
      for (const entry of [restricted, future, waiting]) {
        expect(await startTask(entry.id, owner)).toBeUndefined()
        expect((await getTask(entry.id))?.status).toBe(entry.status)
      }
      await taskQueue.complete(prerequisite.id, 'done')
      expect(await startTask(waiting.id, other)).toBeUndefined()
      expect((await startTask(waiting.id, owner))?.status).toBe('in_progress')
    })

    it('starts once when workers race, returns the current task on owner retry and refuses reopening', async () => {
      const task = await createTask({ tool })
      const [started, denied, retried] = await Promise.all([
        startTask(task.id, owner),
        startTask(task.id, other),
        startTask(task.id, owner),
      ])
      expect(denied).toBeUndefined()
      expect(started?.status).toBe('in_progress')
      expect(started?.startedAt).toBeInstanceOf(Date)
      expect(retried).toEqual(started)
      const history = (await getTask(task.id))?.events
      expect(history?.filter((event) => event.type === 'assigned')).toHaveLength(1)
      expect(
        history?.filter((event) => event.type === 'started').map((event) => event.actor)
      ).toEqual([owner])
      await completeTask(task.id, 'done')
      expect(await startTask(task.id, owner)).toBeUndefined()
      expect((await getTask(task.id))?.status).toBe('completed')
    })

    it('should start a task and update status', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'start-test',
        args: {},
        output: 'string',
      }

      const task = await createTask({ tool: func })
      const worker: WorkerRef = { type: 'agent', id: 'agent_1', name: 'Worker' }

      const started = await startTask(task.id, worker)

      expect(started).toBeDefined()
      expect(started!.status).toBe('in_progress')
      expect(started!.assignment?.worker).toEqual(worker)
    })

    it('should return undefined for non-existent task', async () => {
      const worker: WorkerRef = { type: 'agent', id: 'agent_1' }
      const result = await startTask('non_existent', worker)
      expect(result).toBeUndefined()
    })
  })

  describe('updateProgress()', () => {
    it('should update task progress', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'progress-test',
        args: {},
        output: 'string',
      }

      const task = await createTask({ tool: func })
      const updated = await updateProgress(task.id, 50, 'Processing data')

      expect(updated).toBeDefined()
      expect(updated!.progress?.percent).toBe(50)
      expect(updated!.progress?.step).toBe('Processing data')

      for (const invalid of [NaN, Infinity, -1, 101]) {
        await expect(updateProgress(task.id, invalid)).rejects.toThrow(/between 0 and 100/)
      }
      await completeTask(task.id, 'done')
      const done = await getTask(task.id)
      await updateProgress(task.id, 25, 'late update')
      expect(await getTask(task.id)).toEqual(done)
    })
  })

  describe('completeTask()', () => {
    it('preserves raw output on tasks added already complete', async () => {
      const id = 'imported-result'
      await taskQueue.add({
        id,
        verb: 'import',
        createdAt: new Date(),
        status: 'completed',
        priority: 'normal',
        output: 'saved',
      })
      expect((await completeTask(id, 'replacement')).output).toBe('saved')
    })

    it('returns the stored output and timestamps on retries and conflicting outcomes', async () => {
      const { id } = await createTask({
        tool: { type: 'generative', name: 'retry', args: {}, output: 'string' },
      })
      const worker = { type: 'agent', id: 'worker' } as const
      const started = await startTask(id, worker)
      const [result, retry, failure, cancelled] = await Promise.all([
        completeTask(id, 'ok'),
        completeTask(id, 'different'),
        failTask(id, 'too late'),
        cancelTask(id),
      ])
      expect(result.output).toBe('ok')
      expect(retry).toEqual(result)
      expect(failure).toEqual(result)
      expect(cancelled).toBe(false)
      const stored = await getTask(id)
      expect(result.metadata?.startedAt).toBe(started?.startedAt)
      expect(result.metadata?.completedAt).toBe(stored?.completedAt)
      expect(result.metadata?.worker).toEqual(worker)
      expect(await waitForTask(id)).toEqual({ ...result, output: stored?.output })
      expect(stored?.events?.map((event) => event.type)).toEqual([
        'created',
        'assigned',
        'started',
        'completed',
      ])
    })

    it('should complete a task with output', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'complete-test',
        args: {},
        output: 'string',
      }

      const task = await createTask({ tool: func })
      const worker: WorkerRef = { type: 'agent', id: 'agent_1' }
      await startTask(task.id, worker)

      const result = await completeTask(task.id, 'Task completed successfully')

      expect(result.success).toBe(true)
      expect(result.output).toBe('Task completed successfully')
      expect(result.taskId).toBe(task.id)
    })

    it('should return error for non-existent task', async () => {
      const result = await completeTask('non_existent', 'output')

      expect(result.success).toBe(false)
      expect(result.error?.code).toBe('TASK_NOT_FOUND')
    })
  })

  describe('failTask()', () => {
    it('should fail a task with error message', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'fail-test',
        args: {},
        output: 'string',
      }

      const task = await createTask({ tool: func })
      const result = await failTask(task.id, 'Something went wrong')

      expect(result.success).toBe(false)
      expect(result.error?.code).toBe('TASK_FAILED')
      expect(result.error?.message).toBe('Something went wrong')
    })

    it('should fail a task with Error object', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'fail-error-test',
        args: {},
        output: 'string',
      }

      const task = await createTask({ tool: func })
      const error = new Error('Error object message')
      const result = await failTask(task.id, error)

      expect(result.success).toBe(false)
      expect(result.error?.message).toBe('Error object message')
      expect(result.error?.details).toEqual({ stack: error.stack })
      expect(await failTask(task.id, 'different')).toEqual(result)
      expect(await completeTask(task.id, 'too late')).toEqual(result)
      expect(await waitForTask(task.id)).toEqual(result)
      expect(await cancelTask(task.id)).toBe(false)
    })
  })

  describe('cancelTask()', () => {
    it('should cancel a task', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'cancel-test',
        args: {},
        output: 'string',
      }

      const task = await createTask({ tool: func })
      const cancelled = await cancelTask(task.id, 'No longer needed')

      expect(cancelled).toBe(true)

      const updated = await getTask(task.id)
      expect(updated?.status).toBe('cancelled')
      const result = await waitForTask(task.id)
      expect(await completeTask(task.id, 'too late')).toEqual(result)
      expect(await failTask(task.id, 'too late')).toEqual(result)
      await cancelTask(task.id)
      expect(await getTask(task.id)).toEqual(updated)
    })

    it('should return false for non-existent task', async () => {
      const result = await cancelTask('non_existent')
      expect(result).toBe(false)
    })
  })

  describe('addComment()', () => {
    it('should add a comment to a task', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'comment-test',
        args: {},
        output: 'string',
      }

      const task = await createTask({ tool: func })
      const author: WorkerRef = { type: 'human', id: 'user_1', name: 'John' }

      const updated = await addComment(task.id, 'This is a comment', author)

      expect(updated).toBeDefined()
      const commentEvent = updated!.events?.find((e) => e.type === 'comment')
      expect(commentEvent).toBeDefined()
      expect(commentEvent!.message).toBe('This is a comment')
      expect(commentEvent!.actor).toEqual(author)
    })
  })

  describe('createSubtask()', () => {
    it('should create a subtask with parent reference', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'parent-task',
        args: {},
        output: 'string',
      }

      const parent = await createTask({ tool: func })

      const subtask = await createSubtask(parent.id, {
        tool: {
          type: 'generative',
          name: 'subtask',
          args: {},
          output: 'string',
        },
      })

      expect(subtask.parentId).toBe(parent.id)
    })
  })

  describe('getSubtasks()', () => {
    it('should retrieve all subtasks of a parent', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'parent',
        args: {},
        output: 'string',
      }

      const parent = await createTask({ tool: func })

      await createSubtask(parent.id, {
        tool: { type: 'generative', name: 'sub1', args: {}, output: 'string' },
      })
      await createSubtask(parent.id, {
        tool: { type: 'generative', name: 'sub2', args: {}, output: 'string' },
      })

      const subtasks = await getSubtasks(parent.id)
      expect(subtasks).toHaveLength(2)
    })
  })

  describe('waitForTask()', () => {
    it('should return immediately for completed task', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'wait-test',
        args: {},
        output: 'string',
      }

      const task = await createTask({ tool: func })
      await completeTask(task.id, 'done')

      const result = await waitForTask(task.id, { timeout: 1000 })
      expect(result.success).toBe(true)
      // Output is wrapped in { value, producedAt } by queue.complete()
      expect(result.output).toEqual({ value: 'done', producedAt: expect.any(Date) })
    })

    it('should return error for failed task', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'wait-fail-test',
        args: {},
        output: 'string',
      }

      const task = await createTask({ tool: func })
      await failTask(task.id, 'task failed')

      const result = await waitForTask(task.id, { timeout: 1000 })
      expect(result.success).toBe(false)
      expect(result.error?.code).toBe('TASK_FAILED')
    })

    it('should return error for cancelled task', async () => {
      const func: FunctionDefinition = {
        type: 'generative',
        name: 'wait-cancel-test',
        args: {},
        output: 'string',
      }

      const task = await createTask({ tool: func })
      await cancelTask(task.id)

      const result = await waitForTask(task.id, { timeout: 1000 })
      expect(result.success).toBe(false)
      expect(result.error?.code).toBe('TASK_CANCELLED')
    })

    it('should return error for non-existent task', async () => {
      const result = await waitForTask('non_existent', { timeout: 100 })
      expect(result.success).toBe(false)
      expect(result.error?.code).toBe('TASK_NOT_FOUND')
    })
  })
})
