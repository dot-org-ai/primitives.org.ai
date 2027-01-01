import { requiresReverify } from './src/v3/service/reverify-policy.ts'
import { evaluatePredicate } from './src/v3/service/predicate-eval.ts'
import { ServiceDefineError, validateTriggers } from './src/v3/binding.ts'
import { canTransition, isWaitingOnCustomer } from './src/v3/invoke/invocation-state.ts'

const executing = [
  'ORDERED',
  'ONBOARDING',
  'ACTIVE',
  'DELIVERING',
  'NEEDS_CLARIFICATION',
  'QUALITY_REVIEW',
]
const resolving = ['DELIVERED', 'ACCEPTED', 'DISPUTED', 'ESCALATED_TO_HUMAN_REVIEW']
const closed = ['CANCELLED', 'FAILED', 'CLOSED', 'REFUNDED']

export default [
  {
    id: 'service-delivery',
    given: 'an order may require clarification, quality review or a dispute decision',
    when: 'a worker proposes the next state before or after delivery',
    then: 'delivery requires review, disputes require a human decision, an expired review reopens the dispute and failures cannot become deliveries',
    domains: {
      from: [...executing, ...resolving, ...closed],
      to: [...executing, ...resolving, ...closed],
    },
    model({ from, to }) {
      const path = [
        'ORDERED',
        'ONBOARDING',
        'ACTIVE',
        'DELIVERING',
        'QUALITY_REVIEW',
        'DELIVERED',
        'ACCEPTED',
      ]
      const customer = ['NEEDS_CLARIFICATION', 'DELIVERED'].includes(from)
      const ordinary = path.includes(from) && path[path.indexOf(from) + 1] === to
      const cancel = executing.includes(from) && ['CANCELLED', 'FAILED'].includes(to)
      const clarify =
        [from, to].includes('NEEDS_CLARIFICATION') &&
        [from, to].some((state) => ['ACTIVE', 'DELIVERING'].includes(state))
      const retry = from === 'QUALITY_REVIEW' && to === 'DELIVERING'
      const dispute = ['DELIVERED', 'ACCEPTED'].includes(from) && to === 'DISPUTED'
      const escalate = from === 'DISPUTED' && to === 'ESCALATED_TO_HUMAN_REVIEW'
      const expired = from === 'ESCALATED_TO_HUMAN_REVIEW' && to === 'DISPUTED'
      const ruling = from === 'ESCALATED_TO_HUMAN_REVIEW' && ['REFUNDED', 'CLOSED'].includes(to)
      return {
        customer,
        allowed: ordinary || cancel || clarify || retry || dispute || escalate || expired || ruling,
      }
    },
    async observe({ from, to }) {
      return { customer: isWaitingOnCustomer(from), allowed: canTransition(from, to) }
    },
  },
  {
    id: 'service-handoff',
    given: 'a delivery plan may bind an automatic review and can escalate to a human',
    when: 'the service author adds a routing instruction before or after a valid instruction',
    then: 'every route must name a bound function or recognized handoff even if earlier routes are valid',
    domains: {
      bound: [false, true],
      target: ['review', 'human-agent', 'unregistered', null],
      first: [false, true],
    },
    model: ({ bound, target }) => target === 'human-agent' || (bound && target === 'review'),
    async observe({ bound, target, first }) {
      const cascade = [{ name: 'deliver' }]
      if (bound) cascade.push({ name: 'review' })
      const route = { action: 'route-to', ...(target !== null && { target }) }
      const valid = { action: 'route-to', target: 'deliver' }
      try {
        validateTriggers(cascade, first ? [route, valid] : [valid, route], 'delivery')
        return true
      } catch (error) {
        if (!(error instanceof ServiceDefineError)) throw error
        return false
      }
    },
  },
  {
    id: 'service-verification-scope',
    given: 'a verified service requires reviewer signoff and read access only',
    when: 'a publisher edits its description, permissions or signoff requirement',
    then: 'changing permissions or signoff invalidates verification even alongside a copy edit',
    domains: {
      copyEdit: [false, true],
      permission: ['unchanged', 'remove', 'extend'],
      signer: ['reviewer', 'seller'],
    },
    model: ({ permission, signer }) => permission !== 'unchanged' || signer !== 'reviewer',
    observe: async ({ copyEdit, permission, signer }) => {
      const verified = {
        description: 'Check a listing',
        binding: { cascade: [], toolPermissions: ['listings.read'] },
        outcomeContract: { predicate: { kind: 'human-sign', signerRoles: ['reviewer'] } },
      }
      const proposed = structuredClone(verified)
      if (copyEdit) proposed.description = 'Review one listing'
      if (permission === 'remove') proposed.binding.toolPermissions = []
      if (permission === 'extend') proposed.binding.toolPermissions.push('listings.write')
      proposed.outcomeContract.predicate.signerRoles = [signer]
      return requiresReverify(verified, proposed)
    },
  },
  {
    id: 'independent-delivery-evidence',
    given:
      'a delivery requires controller and reviewer signoff plus evidence from the named verifier',
    when: 'a seller submits signatures and verification results for acceptance',
    then: 'duplicate roles and seller evidence cannot replace a missing approval or independent proof',
    domains: {
      roles: [
        [],
        ['controller'],
        ['reviewer'],
        ['controller', 'controller'],
        ['reviewer', 'seller'],
        ['reviewer', 'controller'],
        ['controller', 'seller', 'reviewer'],
      ],
      proof: ['missing', 'seller-only', 'failed', 'malformed', 'verified'],
    },
    model: ({ roles, proof }) => {
      const approved = roles.includes('controller') && roles.includes('reviewer')
      const verified = proof === 'verified'
      return { approved, verified, accepted: approved && verified }
    },
    observe: async ({ roles, proof }) => {
      const signatures = { kind: 'human-sign', signerRoles: ['controller', 'reviewer'] }
      const evidence = {
        kind: 'external',
        verifier: 'independent-auditor',
        spec: { delivered: true },
      }
      const externalResults = {}
      if (proof !== 'missing') externalResults.seller = { passed: true }
      if (proof === 'malformed') externalResults['independent-auditor'] = { passed: 'false' }
      if (proof === 'failed' || proof === 'verified') {
        externalResults['independent-auditor'] = { passed: proof === 'verified' }
      }
      const context = {
        humanSignatures: roles.map((signerRole) => ({ signerRole })),
        externalResults,
      }
      const passes = async (predicate) => (await evaluatePredicate(predicate, context)).passed
      return {
        approved: await passes(signatures),
        verified: await passes(evidence),
        accepted: await passes({ kind: 'and', predicates: [signatures, evidence] }),
      }
    },
  },
]
