import { validateTierEscalation } from './src/capability-tiers.ts'
import {
  calculateBackoff,
  createRetryState,
  getErrorCategory,
  selectFallbackAgent,
  shouldRetry,
} from './src/error-escalation.ts'
import {
  createCascadeContext,
  deserializeContext,
  enrichContext,
  serializeContext,
} from './src/cascade-context.ts'

const tiers = ['code', 'generative', 'agentic', 'human']

export default [
  {
    id: 'worker-recovery',
    given: 'a worker has three retries for transient failures with a capped delay',
    when: 'delivery stalls, a required approval is missing or input validation fails',
    then: 'only a transient failure with remaining attempts can schedule another try',
    domains: {
      problem: ['unavailable', 'approval', 'validation'],
      attempts: [0, 1, 2, 3, 4],
      stopped: [false, true],
    },
    model({ problem, attempts, stopped }) {
      const categories = {
        unavailable: 'transient',
        approval: 'escalatable',
        validation: 'permanent',
      }
      const delays = [100, 200, 300]
      return {
        category: categories[problem],
        delay: !stopped && problem === 'unavailable' ? delays[attempts] ?? null : null,
      }
    },
    async observe({ problem, attempts, stopped }) {
      const failures = {
        unavailable: 'upstream timeout',
        approval: 'owner approval required',
        validation: 'invalid input',
      }
      const category = getErrorCategory(new Error(failures[problem]))
      const policy = {
        maxRetries: 3,
        baseDelayMs: 100,
        maxDelayMs: 300,
        retryableCategories: ['transient'],
      }
      const state = { ...createRetryState(), attemptNumber: attempts, exhausted: stopped }
      return {
        category,
        delay: shouldRetry(policy, state, { category }) ? calculateBackoff(policy, attempts) : null,
      }
    },
  },
  {
    id: 'qualified-fallback',
    given: 'a task needs research and sometimes a second skill',
    when: 'a failed worker is excluded from the candidate pool',
    then: 'fallback requires all requested skills and remains vacant when no qualified worker is available',
    domains: {
      second: [null, 'translation', 'audit'],
      exclude: [[], ['writer'], ['specialist'], ['writer', 'specialist']],
    },
    model({ second, exclude }) {
      if (second === 'audit') return null
      if (!second && !exclude.includes('writer')) return 'writer'
      return exclude.includes('specialist') ? null : 'specialist'
    },
    async observe({ second, exclude }) {
      const candidate = selectFallbackAgent(
        {
          strategy: 'capability-match',
          requiredSkills: second ? ['research', second] : ['research'],
          excludeAgentIds: exclude,
        },
        [
          { id: 'translator', tier: 'agentic', skills: ['translation', 'audit'] },
          { id: 'writer', tier: 'agentic', skills: ['research'] },
          { id: 'specialist', tier: 'human', skills: ['research', 'translation'] },
        ]
      )
      return candidate?.id ?? null
    },
  },
  {
    id: 'handoff-lineage',
    given: 'a coordinator opens work with an original customer and an evidence reference',
    when: 'work passes through zero or more workers and the context is serialized between steps',
    then: 'the task and origin survive, updates retain earlier evidence and the trace identifies every handoff',
    domains: {
      path: [
        [],
        ['writer'],
        ['reviewer'],
        ['writer', 'reviewer'],
        ['writer', 'reviewer', 'writer'],
      ],
    },
    model: ({ path }) => ({
      origin: 'coordinator',
      current: path.at(-1) ?? 'coordinator',
      task: 'delivery',
      customer: 'customer',
      evidence: ['source', ...path].sort(),
      trace: path,
      revision: path.length,
      original: [0, 'coordinator'],
    }),
    async observe({ path }) {
      const original = createCascadeContext({
        originAgent: { id: 'coordinator', tier: 'coordinator' },
        task: {
          id: 'delivery',
          type: 'report',
          priority: 'normal',
          description: 'Deliver a report',
        },
        data: { customer: 'customer', evidence: { source: 'source' } },
      })
      let context = original
      for (const [index, agentId] of path.entries()) {
        const next = enrichContext(context, {
          agentId,
          tier: 'worker',
          timestamp: new Date(index),
          data: { evidence: { [index]: agentId } },
        })
        context = deserializeContext(serializeContext(next))
      }
      return {
        origin: context.originAgent.id,
        current: context.currentAgent.id,
        task: context.task.id,
        customer: context.data.customer,
        evidence: Object.values(context.data.evidence).sort(),
        trace: context.trace.map((step) => step.agentId),
        revision: context.version.patch,
        original: [original.trace.length, original.currentAgent.id],
      }
    },
  },
  {
    id: 'tier-escalation',
    given: 'a worker changing the capability tier for a task',
    when: 'the worker supplies a reason and any required authorization',
    then: 'skipping tiers needs justification and stepping down needs explicit permission',
    domains: {
      fromTier: tiers,
      toTier: tiers,
      reason: ['requires review', '  '],
      skipJustification: ['deadline', ''],
      allowDeescalation: [false, true],
    },
    model: ({ fromTier, toTier, reason, skipJustification, allowDeescalation }) => {
      // Permitted straightforward transitions, indexed by the starting tier.
      const direct = {
        code: ['code', 'generative'],
        generative: ['generative', 'agentic'],
        agentic: ['agentic', 'human'],
        human: ['human'],
      }
      if (!reason.trim()) return false
      if (direct[fromTier].includes(toTier)) return true
      if (tiers.indexOf(toTier) < tiers.indexOf(fromTier)) return allowDeescalation
      return Boolean(skipJustification.trim())
    },
    observe: async (request) => validateTierEscalation(request).valid,
  },
]
