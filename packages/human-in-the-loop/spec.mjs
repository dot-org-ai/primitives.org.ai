import { claim, resolve, startProgress, timeout } from './src/request-lifecycle.ts'

export default [
  {
    id: 'approval-finality',
    given: 'an approval request that may be claimed or already timed out',
    when: 'a reviewer submits a decision and then tries to reverse it',
    then: 'only a claimed active request accepts a decision and the first decision stands',
    domains: {
      stage: ['pending', 'claimed', 'in_progress'],
      expired: [false, true],
      decision: ['approve', 'reject'],
    },
    model: ({ stage, expired, decision }) => ({
      outcomes: [!expired && stage !== 'pending', false],
      status: expired ? 'timeout' : stage === 'pending' ? 'pending' : 'completed',
      decision: expired || stage === 'pending' ? null : decision,
    }),
    observe: async ({ stage, expired, decision }) => {
      let item = {
        id: 'review-1',
        kind: 'approve',
        status: 'pending',
        priority: 'normal',
        title: 'Review release',
        artifact: { kind: 'Release', id: 'one' },
        assignee: 'Jo',
        createdAt: new Date(0),
        updatedAt: new Date(0),
        slaDeadline: new Date(1000),
      }
      if (stage !== 'pending') item = claim(item, { claimedBy: 'Jo', claimedAt: new Date(100) })
      if (stage === 'in_progress') item = startProgress(item, { startedAt: new Date(200) })
      if (expired) item = timeout(item, { timedOutAt: item.slaDeadline })
      if (item instanceof Error) throw item

      const outcomes = []
      for (const verb of [decision, decision === 'approve' ? 'reject' : 'approve']) {
        const next = resolve(item, {
          verb,
          resolvedBy: 'Jo',
          resolvedAt: new Date(expired ? 1100 : 300),
        })
        outcomes.push(!(next instanceof Error))
        if (!(next instanceof Error)) item = next
      }
      return { outcomes, status: item.status, decision: item.resolution?.verb ?? null }
    },
  },
]
