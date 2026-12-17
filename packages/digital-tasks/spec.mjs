import { createTaskQueue, taskQueue } from './src/queue.ts'
import { createTask, startTask } from './src/task.ts'

const task = (id, status, priority) => ({ id, verb: id, status, priority, createdAt: new Date(0) })

export default [
  {
    id: 'start-authority',
    given: 'an unclaimed or preassigned task has a schedule, worker policy and lifecycle state',
    when: 'a worker tries to start it twice while another worker also tries to start it',
    then: 'only an eligible owner may run it and retries leave exactly one start without reopening closed work',
    domains: {
      assignment: ['unclaimed', 'owner', 'other-id', 'other-type'],
      condition: [
        'ready',
        'scheduled',
        'restricted',
        'dependency',
        'completed',
        'failed',
        'cancelled',
        'review',
      ],
      worker: ['agent', 'human'],
    },
    model({ assignment, condition, worker }) {
      const owner = worker + '/primary'
      const original = {
        unclaimed: null,
        owner,
        'other-id': worker + '/other',
        'other-type': (worker === 'human' ? 'agent' : 'human') + '/primary',
      }[assignment]
      const ready = condition === 'ready'
      const permitted = ready && (original === null || original === owner)
      const initial = original ? 'assigned' : 'queued'
      const deniedStatus = {
        ready: initial,
        scheduled: original ? 'assigned' : 'pending',
        restricted: initial,
        dependency: 'blocked',
        completed: 'completed',
        failed: 'failed',
        cancelled: 'cancelled',
        review: 'review',
      }[condition]
      return {
        accepted: [permitted, false, permitted],
        owner: permitted ? owner : original,
        status: permitted ? 'in_progress' : deniedStatus,
        starts: permitted ? [owner] : [],
      }
    },
    async observe({ assignment, condition, worker }) {
      const primary = { type: worker, id: 'primary' }
      const different = worker === 'human' ? 'agent' : 'human'
      const assignee = {
        unclaimed: undefined,
        owner: primary,
        'other-id': { type: worker, id: 'other' },
        'other-type': { type: different, id: 'primary' },
      }[assignment]
      const entry = await createTask({
        tool: { type: 'generative', name: 'prepare', args: {}, output: 'string' },
        assignTo: assignee,
        allowedWorkers: condition === 'restricted' ? [different] : ['any'],
        ...(condition === 'scheduled' && { scheduledFor: new Date('9999-01-01') }),
        ...(condition === 'dependency' && { dependencies: ['pending-check'] }),
      })
      try {
        if (['completed', 'failed', 'cancelled', 'review'].includes(condition))
          await taskQueue.update(entry.id, { status: condition })
        const results = await Promise.all(
          [primary, { type: worker, id: 'rival' }, primary].map((claimant) =>
            startTask(entry.id, claimant)
          )
        )
        const after = await taskQueue.get(entry.id)
        const identity = (actor) => (actor ? actor.type + '/' + actor.id : null)
        return {
          accepted: results.map(Boolean),
          owner: identity(after.assignment?.worker),
          status: after.status,
          starts: after.events
            .filter((event) => event.type === 'started')
            .map((event) => identity(event.actor)),
        }
      } finally {
        await taskQueue.remove(entry.id)
      }
    },
  },
  {
    id: 'claim-eligibility',
    given: 'two workers know the same task ID and may both try to claim it',
    when: 'both inspect availability and submit claims together without waiting for a reply',
    then: 'the first eligible claimant wins once and ineligible requests leave no assignment event',
    domains: {
      status: [
        'pending',
        'queued',
        'blocked',
        'in_progress',
        'review',
        'failed',
        'completed',
        'cancelled',
      ],
      constraint: ['none', 'future', 'dependency', 'satisfied', 'owned'],
      allowed: ['agent', 'human', 'any', 'unspecified'],
      workers: [
        ['agent', 'human'],
        ['human', 'agent'],
        ['human', 'human'],
      ],
    },
    model({ status, constraint, allowed, workers }) {
      const open =
        ['pending', 'queued'].includes(status) && ['none', 'satisfied'].includes(constraint)
      const available = workers.map(
        (type) => open && ['any', 'unspecified', type].includes(allowed)
      )
      const winner = available.indexOf(true)
      const owner = constraint === 'owned' ? 'previous' : winner === -1 ? null : String(winner)
      return {
        available,
        claims: [winner === 0, winner === 1],
        owner,
        status: winner === -1 ? status : 'assigned',
        events: winner === -1 ? [] : [owner],
      }
    },
    async observe({ status, constraint, allowed, workers }) {
      const queue = createTaskQueue()
      const entry = task('review', status, 'high')
      if (allowed !== 'unspecified') entry.allowedWorkers = [allowed]
      if (constraint === 'future') entry.scheduledFor = new Date('9999-01-01T00:00:00Z')
      if (constraint === 'owned')
        entry.assignment = {
          worker: { type: 'human', id: 'previous' },
          assignedAt: new Date(0),
        }
      if (['dependency', 'satisfied'].includes(constraint))
        entry.dependencies = [
          { taskId: 'evidence', type: 'blocked_by', satisfied: constraint === 'satisfied' },
        ]
      await queue.add(entry)
      const candidates = workers.map((type, i) => ({ type, id: String(i) }))
      const available = await Promise.all(
        candidates.map(async (worker) => (await queue.getNextForWorker(worker))?.id === entry.id)
      )
      const claims = await Promise.all(candidates.map((worker) => queue.claim(entry.id, worker)))
      const after = await queue.get(entry.id)
      return {
        available,
        claims,
        owner: after.assignment?.worker.id ?? null,
        status: after.status,
        events: after.events
          .filter((event) => event.type === 'assigned')
          .map((event) => event.actor.id),
      }
    },
  },
  {
    id: 'work-ownership',
    given: 'a worker claims a prerequisite and a second claimant follows before it finishes',
    when: 'the first worker finishes or fails and another project has a similar task',
    then: 'sequential claims retain one owner, failure blocks release and the outcome records the owner',
    domains: {
      first: ['agent', 'human'],
      claimant: ['same', 'other'],
      outcome: ['success', 'failure'],
    },
    model({ first, outcome }) {
      const completed = outcome === 'success'
      return {
        claims: [true, false],
        owner: first,
        status: completed ? 'completed' : 'failed',
        actors: [first],
        release: completed ? 'queued' : 'blocked',
        assigned: ['prepare'],
      }
    },
    async observe({ first, claimant, outcome }) {
      const queue = createTaskQueue()
      const worker = { type: first, id: first }
      const rival = { type: 'human', id: 'reviewer' }
      await queue.add({ ...task('prepare', 'queued', 'high'), projectId: 'one' })
      await queue.add({ ...task('unrelated', 'queued', 'normal'), projectId: 'two' })
      await queue.add({
        ...task('release', 'blocked', 'high'),
        projectId: 'one',
        dependencies: [{ type: 'blocked_by', taskId: 'prepare' }],
      })
      await queue.claim('unrelated', worker)
      const claims = [
        await queue.claim('prepare', worker),
        await queue.claim('prepare', claimant === 'same' ? worker : rival),
      ]
      if (outcome === 'success') await queue.complete('prepare', 'prepared')
      else await queue.fail('prepare', 'checks failed')
      const prepared = await queue.get('prepare')
      const assigned = await queue.query({ assignedTo: worker.id, projectId: 'one' })
      return {
        claims,
        owner: prepared.assignment.worker.id,
        status: prepared.status,
        actors: prepared.events
          .filter((event) => event.type === prepared.status && event.actor)
          .map((event) => event.actor.id),
        release: (await queue.get('release')).status,
        assigned: assigned.map((entry) => entry.id),
      }
    },
  },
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
