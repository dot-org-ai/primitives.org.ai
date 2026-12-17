import { validateTierEscalation } from './src/capability-tiers.ts'

const tiers = ['code', 'generative', 'agentic', 'human']

export default [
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
