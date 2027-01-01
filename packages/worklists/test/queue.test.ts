import { expect, it } from 'vitest'
import { createTaskQueue } from '../../digital-tasks/src/queue.js'
import type { AnyTask, WorkerRef } from '../../digital-tasks/src/types.js'
import { worklist } from '../src/index.js'

it('reflects claims by the task owner even when several workers saw the same candidate', async () => {
  const queue = createTaskQueue()
  const human: WorkerRef = { type: 'human', id: 'inspector' }
  const agent: WorkerRef = { type: 'agent', id: 'assistant' }
  const review: AnyTask = {
    id: 'R7',
    verb: 'review',
    status: 'pending',
    priority: 'normal',
    createdAt: new Date(0),
  }
  await queue.add(review)
  await queue.add({ ...review, id: 'photo', priority: 'high', allowedWorkers: ['human'] })
  await queue.add({
    ...review,
    id: 'owner',
    priority: 'critical',
    scheduledFor: new Date('9999-01-01'),
  })
  await queue.add({
    ...review,
    id: 'send',
    priority: 'urgent',
    dependencies: [{ type: 'blocked_by', taskId: 'R7' }],
  })

  const snapshot = await queue.query({})
  for (const worker of [human, agent]) {
    const { pool } = worklist(snapshot, { worker })
    expect(pool[0]).toEqual(await queue.getNextForWorker(worker))
    expect(pool.map((task) => task.id)).toEqual(worker === human ? ['photo', 'R7'] : ['R7'])
  }
  expect(await queue.claim('R7', agent)).toBe(true)
  expect(await queue.claim('R7', human)).toBe(false)

  const after = await queue.query({})
  expect(worklist(after, { worker: agent }).mine.map((task) => task.id)).toEqual(['R7'])
  expect(worklist(after, { worker: human }).pool.map((task) => task.id)).toEqual(['photo'])
  await queue.complete('R7', 'reviewed')
  const final = worklist(await queue.query({}), { worker: agent })
  expect(final.mine).toEqual([])
  expect(final.pool.map((task) => task.id)).toEqual(['send'])
})
