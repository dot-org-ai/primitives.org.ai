import { mock } from 'node:test'
import {
  CircularDependencyError,
  DependencyGraph,
  MissingDependencyError,
} from './src/dependency-graph.ts'
import {
  createInMemoryDurableExecution,
  createCloudflareWorkflowsDurableExecution,
  DurableStepError,
  WaitForEventTimeoutError,
} from './src/durable-execution.ts'
import { StateMachineDurableObject } from './src/state-machine/durable-object-adapter.ts'

const steps = ['build', 'verify', 'publish']

class PurchaseReview extends StateMachineDurableObject {
  describeMachine() {
    return {
      machineId: 'purchase-1',
      machine: {
        id: 'review',
        initial: 'draft',
        states: {
          draft: { on: { submit: 'pending' } },
          pending: {
            on: { approve: 'approved', reject: 'rejected', cancel: 'cancelled' },
            after: { 60000: 'expired' },
          },
          approved: { type: 'final' },
          rejected: { type: 'final' },
          cancelled: { type: 'final' },
          expired: { type: 'final' },
        },
      },
    }
  }
}

// Every request gets a fresh actor. Only the serialized rows and alarm survive.
function reviewStorage() {
  const rows = new Map()
  let alarm = null
  return {
    get: async (key) => structuredClone(rows.get(key)),
    put: async (key, value) => {
      rows.set(key, structuredClone(value))
    },
    delete: async (key) => rows.delete(key),
    getAlarm: async () => alarm,
    setAlarm: async (time) => {
      alarm = Number(time)
    },
    deleteAlarm: async () => {
      alarm = null
    },
  }
}

export default [
  {
    id: 'release-dependencies',
    given: 'a release must build before verification and pass verification before publication',
    when: 'an operator adds a prerequisite to a release step',
    then: 'only forward dependencies are accepted and rejected changes leave the graph intact',
    domains: { prerequisite: [...steps, 'unknown'], step: steps },
    model: ({ prerequisite, step }) => {
      const distance = steps.indexOf(step) - steps.indexOf(prerequisite)
      const result = prerequisite === 'unknown' ? 'missing' : distance <= 0 ? 'cycle' : 'accepted'
      return {
        result,
        dependencies: [
          [],
          ['build'],
          result === 'accepted' && distance === 2 ? ['build', 'verify'] : ['verify'],
        ],
      }
    },
    observe: async ({ prerequisite, step }) => {
      const graph = new DependencyGraph()
      graph.addNode('build')
      graph.addNode('verify', { dependsOn: 'build' })
      graph.addNode('publish', { dependsOn: 'verify' })
      let result = 'accepted'
      try {
        graph.addEdge(prerequisite, step)
      } catch (error) {
        if (error instanceof CircularDependencyError) result = 'cycle'
        else if (error instanceof MissingDependencyError) result = 'missing'
        else throw error
      }
      return { result, dependencies: steps.map((id) => graph.getDependencies(id).sort()) }
    },
  },
  {
    id: 'bounded-step-recovery',
    given: 'a supplier fails a bounded number of attempts before confirming a reservation',
    when: 'a run retries with exponential backoff and revisits the named step',
    then: 'only success is reused and a separate run must obtain its own reservation',
    domains: { limit: [1, 2, 4], failures: [0, 1, 2, 3, 4] },
    model: ({ limit, failures }) => {
      const attempts = Math.min(limit, failures + 1)
      const exhausted = failures >= limit
      return {
        attempts,
        waits: [10, 20, 40].slice(0, attempts - 1),
        exhaustedAt: exhausted ? limit : null,
        result: exhausted ? 'recovered' : 'confirmed',
        newRun: 'independent',
      }
    },
    observe: async ({ limit, failures }) => {
      const waits = []
      const workflow = createInMemoryDurableExecution({ delay: async (ms) => waits.push(ms) })
      const offline = Error('supplier offline')
      let attempts = 0
      let exhaustedAt = null
      const result = await workflow.run('purchase', async (ctx) => {
        const retries = { limit, delay: '10ms', backoff: 'exponential' }
        try {
          await ctx.step('reserve', { retries }, async () => {
            if (++attempts <= failures) throw offline
            return 'confirmed'
          })
        } catch (error) {
          if (!(error instanceof DurableStepError) || error.cause !== offline) throw error
          exhaustedAt = error.attempts
        }
        return ctx.step('reserve', async () => 'recovered')
      })
      const newRun = await workflow.run('purchase', (ctx) =>
        ctx.step('reserve', async () => 'independent')
      )
      return { attempts, waits, exhaustedAt, result, newRun }
    },
  },
  {
    id: 'review-event-replay',
    given: 'two independent reviews of the same purchase use the same event type',
    when: 'the Cloudflare workflow entrypoint runs twice against recorded events',
    then: 'each review has a stable distinct wait and a timeout cannot become a decision',
    domains: { first: ['approve', 'reject'], second: ['approve', 'reject', 'timeout'] },
    model: ({ first, second }) => ({
      results: [
        [first, second],
        [first, second],
      ],
      distinct: 2,
      stable: true,
      waits: Array(4).fill(['review', '5 minutes']),
    }),
    observe: async ({ first, second }) => {
      let payload
      const workflow = createCloudflareWorkflowsDurableExecution({
        waitForCompletion: false,
        binding: {
          async create({ params }) {
            payload = structuredClone(params)
            return { id: 'purchase-1' }
          },
        },
      })
      await workflow.run(
        'review-purchase',
        async (ctx) => {
          const decisions = []
          for (let index = 0; index < 2; index++) {
            try {
              decisions.push(await ctx.waitForEvent(ctx.input.event, '5 minutes'))
            } catch (error) {
              if (!(error instanceof WaitForEventTimeoutError) || error.eventName !== 'review')
                throw error
              decisions.push('timeout')
            }
          }
          return decisions
        },
        { event: 'review' }
      )
      const names = []
      const waits = []
      const history = new Map()
      const step = {
        async waitForEvent(name, { type, timeout }) {
          names.push(name)
          waits.push([type, timeout])
          if (!history.has(name)) history.set(name, [first, second][history.size])
          const decision = history.get(name)
          if (decision === 'timeout') throw Error('timed out')
          return { type, payload: decision }
        },
      }
      const replay = () => workflow.entrypointHandler({ payload, instanceId: 'purchase-1' }, step)
      const results = [await replay(), await replay()]
      return {
        results,
        distinct: history.size,
        stable: names[0] === names[2] && names[1] === names[3],
        waits,
      }
    },
  },
  {
    id: 'durable-review-deadline',
    given: 'a submitted purchase has one minute for review and its Durable Object is reconstructed',
    when: 'a decision, cancellation or deadline is followed by late events and repeated alarms',
    then: 'reconstruction preserves the original deadline and the first terminal outcome clears the alarm permanently',
    domains: {
      resumeAfter: [1000, 59999],
      first: ['approve', 'reject', 'cancel', 'deadline'],
      late: ['approve', 'reject', 'cancel'],
    },
    model: ({ first }) => {
      const outcome = {
        approve: 'approved',
        reject: 'rejected',
        cancel: 'cancelled',
        deadline: 'expired',
      }[first]
      return {
        pending: 'pending',
        deadlines: [60000, 60000, null, null],
        outcomes: [outcome, outcome],
      }
    },
    observe: async ({ resumeAfter, first, late }) => {
      const storage = reviewStorage()
      const host = () => new PurchaseReview({ storage }, {})
      const request = async (type) => {
        const init = type ? { method: 'POST', body: JSON.stringify({ type }) } : {}
        const response = await host().fetch(new globalThis.Request('https://review.test/', init))
        if (!response.ok) throw Error('Unexpected review status ' + response.status)
        return (await response.json()).state
      }
      let now = 0
      const clock = mock.method(Date, 'now', () => now)
      try {
        await request('submit')
        const deadlines = [await storage.getAlarm()]
        now = resumeAfter
        const pending = await request()
        deadlines.push(await storage.getAlarm())
        if (first === 'deadline') {
          now = 60000
          await host().alarm()
        } else {
          await request(first)
        }
        deadlines.push(await storage.getAlarm())
        const outcomes = [await request()]
        now = 61000
        await request(late)
        await host().alarm()
        await host().alarm()
        outcomes.push(await request())
        deadlines.push(await storage.getAlarm())
        return { pending, deadlines, outcomes }
      } finally {
        clock.mock.restore()
      }
    },
  },
]
