import { createTaskQueue } from './src/queue.ts'

const task = (id, status, priority) => ({ id, verb: id, status, priority, createdAt: new Date(0) })

export default [
  {
    id: 'review-dependencies',
    given: 'an urgent human review blocked by two tasks and an ordinary task open to anyone',
    when: 'a worker requests the next task after a sequence of completion notices',
    then: 'only a human can take the review and only after both prerequisites finish',
    domains: {
      completions: [
        [],
        ['build'],
        ['test'],
        ['build', 'build'],
        ['test', 'build'],
        ['build', 'test'],
        ['test', 'build', 'test'],
      ],
      worker: ['agent', 'human'],
    },
    model: ({ completions, worker }) => {
      const ready = new Set(completions).size === 2
      return {
        status: ready ? 'queued' : 'blocked',
        unblocks: ready ? 1 : 0,
        next: ready && worker === 'human' ? 'review' : 'report',
      }
    },
    observe: async ({ completions, worker }) => {
      const queue = createTaskQueue()
      const prerequisites = ['build', 'test']
      for (const id of prerequisites) await queue.add(task(id, 'in_progress', 'normal'))
      await queue.add(task('report', 'queued', 'normal'))
      await queue.add({
        ...task('review', 'blocked', 'urgent'),
        allowedWorkers: ['human'],
        dependencies: prerequisites.map((taskId) => ({ taskId, type: 'blocked_by' })),
      })
      for (const id of completions) await queue.complete(id, 'done')
      const review = await queue.get('review')
      const next = await queue.getNextForWorker({ type: worker, id: 'reviewer' })
      return {
        status: review.status,
        unblocks: review.events.filter((event) => event.type === 'unblocked').length,
        next: next?.id ?? null,
      }
    },
  },
]
