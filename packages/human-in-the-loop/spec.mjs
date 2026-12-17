import { claim, resolve, startProgress, timeout } from './src/request-lifecycle.ts'
import { LifecycleStoreMemory } from './src/lifecycle-store-memory.ts'

const terminalActions = ['approve', 'reject', 'escalate', 'cancel']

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
  {
    id: 'review-queue-finality',
    given: 'a reviewer has claimed requests in multiple businesses and studios',
    when: 'a decision or handoff is followed by another terminal action on one request',
    then: 'the first action stands and only its assignee sees it in the matching scoped list',
    domains: { first: terminalActions, second: terminalActions },
    model: ({ first }) => {
      const decision = first === 'approve' || first === 'reject'
      return {
        blocked: true,
        status: decision ? 'completed' : first === 'cancel' ? 'cancelled' : 'escalated',
        resolution: decision ? [first, 'Jo'] : null,
        jo: first === 'escalate' ? [] : ['review'],
        mae: first === 'escalate' ? ['review'] : [],
      }
    },
    observe: async ({ first, second }) => {
      const store = new LifecycleStoreMemory()
      const scope = { studioId: 'north', businessId: 'shop' }
      const request = {
        ...scope,
        id: 'review',
        kind: 'approve',
        status: 'claimed',
        assignee: 'Jo',
        claimedBy: 'Jo',
        priority: 'normal',
        title: 'Release funds',
        artifact: { kind: 'Invoice', id: 'one' },
        createdAt: new Date(0),
        updatedAt: new Date(100),
        claimedAt: new Date(100),
        slaDeadline: new Date('2100-01-01'),
      }
      await store.create(request)
      await store.create({ ...request, id: 'foreign-business', businessId: 'supplier' })
      await store.create({ ...request, id: 'foreign-studio', studioId: 'south' })
      const actions = {
        approve: () => store.complete('review', { verb: 'approve', resolvedBy: 'Jo' }),
        reject: () => store.reject('review', 'wrong amount', 'Jo'),
        escalate: () => store.escalate('review', 'Mae'),
        cancel: () => store.cancel('review'),
      }
      await actions[first]()
      let blocked = false
      try {
        await actions[second]()
      } catch (error) {
        if (!error.message.startsWith('request-lifecycle: cannot ')) throw error
        blocked = true
      }
      const { status, resolution } = await store.get('review')
      const queue = async (assignee) =>
        (await store.list({ ...scope, assignee })).map((item) => item.id)
      return {
        blocked,
        status,
        resolution: resolution ? [resolution.verb, resolution.resolvedBy] : null,
        jo: await queue('Jo'),
        mae: await queue('Mae'),
      }
    },
  },
]
