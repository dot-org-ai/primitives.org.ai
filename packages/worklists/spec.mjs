import { worklist } from './src/index.ts'

export default [
  {
    id: 'assignment-and-pool',
    given: 'one task has a tenant, a current assignment and a readiness condition',
    when: 'a human or agent reads their worklist alongside a second tenant with the same task ID',
    then: 'the worker sees their outstanding assignment or eligible pool work only in their tenant',
    domains: {
      worker: ['agent', 'human'],
      assignment: ['mine', 'other-id', 'other-type', 'unassigned'],
      condition: ['ready', 'restricted', 'future', 'dependency', 'blocked', 'closed'],
      reverse: [false, true],
    },
    model({ assignment, condition }) {
      if (condition === 'closed') return { mine: [], pool: [] }
      if (assignment === 'mine') return { mine: ['east'], pool: [] }
      if (assignment === 'unassigned' && condition === 'ready') return { mine: [], pool: ['east'] }
      return { mine: [], pool: [] }
    },
    observe({ worker, assignment, condition, reverse }) {
      const me = { type: worker, id: '7' }
      const other = worker === 'agent' ? 'human' : 'agent'
      const owner = {
        mine: me,
        'other-id': { type: worker, id: '8' },
        'other-type': { type: other, id: me.id },
      }[assignment]
      const base = { id: 'T1', priority: 'high', status: 'queued', createdAt: new Date(0) }
      const east = { ...base, tenant: 'east' }
      if (owner) east.assignment = { worker: owner }
      if (condition === 'closed') east.status = 'completed'
      if (condition === 'restricted') east.allowedWorkers = [other]
      if (condition === 'future') east.scheduledFor = new Date(101)
      if (condition === 'dependency') east.dependencies = [{ type: 'blocked_by' }]
      if (condition === 'blocked') east.status = 'blocked'
      const west = { ...base, tenant: 'west', assignment: { worker: me } }
      const { mine, pool } = worklist(reverse ? [west, east] : [east, west], {
        worker: me,
        tenant: 'east',
        now: new Date(100),
      })
      return { mine: mine.map((task) => task.tenant), pool: pool.map((task) => task.tenant) }
    },
  },
]
