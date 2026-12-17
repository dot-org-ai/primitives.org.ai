import { defineFranchise } from './src/franchise/definition.ts'

const profile = {
  id: 'dispatch',
  version: '1',
  parts: {
    records: { kind: 'system', checks: ['retention'] },
    desk: { kind: 'team', checks: ['staffed'] },
    operator: { kind: 'role', checks: ['trained'], requires: ['desk'] },
    build: { kind: 'function', checks: ['complete'], requires: ['operator'] },
    inspect: { kind: 'service', checks: ['approved'] },
    deliver: { kind: 'api', checks: ['received'], requires: ['records'] },
    run: { kind: 'workflow', checks: ['timely'], requires: ['build', 'inspect', 'deliver'] },
    order: { kind: 'process', checks: ['accepted'], requires: ['run'] },
    dispatch: { kind: 'capability', checks: ['ready'], requires: ['order'] },
    report: { kind: 'offer', checks: ['priced'], requires: ['dispatch'] },
  },
}

function candidate() {
  return {
    model: globalThis.structuredClone(profile),
    roles: [{ id: 'operator', team: 'desk', skills: [], actions: ['build', 'inspect', 'deliver'] }],
    workflows: {
      run: [
        { id: 'a', role: 'operator', operation: 'build', withinMs: 4, evidence: 'artifact' },
        { id: 'b', role: 'operator', operation: 'inspect', withinMs: 4, evidence: 'approval' },
        { id: 'c', role: 'operator', operation: 'deliver', withinMs: 2, evidence: 'receipt' },
      ],
    },
    offers: {
      report: {
        promise: 'Reviewed report',
        price: { amount: '50', currency: 'USD' },
        deadlineMs: 10,
        workflow: 'run',
      },
    },
    objectives: {
      speed: { owner: 'desk', metric: 'onTime', atLeast: 0.9, windowMs: 100, minSamples: 5 },
    },
  }
}

function accepted(required, draft) {
  try {
    defineFranchise(required, draft)
    return true
  } catch (error) {
    if (error.constructor !== Error) throw error
    return false
  }
}

export default [
  {
    id: 'franchise-obligations',
    given: 'an independent operating profile adds an applicable obligation to a complete business',
    when: 'the candidate extends, removes, reclassifies or weakens that obligation',
    then: 'only the original scope and extensions retaining every required check and dependency pass',
    domains: {
      kind: [
        'system',
        'team',
        'role',
        'function',
        'service',
        'api',
        'workflow',
        'process',
        'capability',
        'offer',
      ],
      change: ['keep', 'extend', 'omit', 'reclassify', 'replace-check', 'drop-edge'],
    },
    model({ change }) {
      return change === 'keep' || change === 'extend'
    },
    observe({ kind, change }) {
      const required = globalThis.structuredClone(profile)
      required.parts.extra = { kind, checks: ['mandatory'], requires: ['dispatch', 'records'] }
      const draft = candidate()
      // Omitting everything related to the obligation leaves a valid, fully bound graph.
      if (change === 'omit') return accepted(required, draft)
      const part = globalThis.structuredClone(required.parts.extra)
      if (change === 'extend') part.checks.push('additional')
      if (change === 'replace-check') part.checks = ['replacement']
      if (change === 'drop-edge') part.requires.pop()
      if (change === 'reclassify') part.kind = kind === 'system' ? 'team' : 'system'
      draft.model.parts.extra = part
      if (part.kind === 'role')
        draft.roles.push({ ...draft.roles[0], id: 'extra', actions: ['inspect'] })
      if (part.kind === 'workflow') draft.workflows.extra = draft.workflows.run
      if (part.kind === 'offer') draft.offers.extra = draft.offers.report
      return accepted(required, draft)
    },
  },
  {
    id: 'franchise-execution',
    given: 'an independent review is required between building and delivering a report',
    when: 'the review step, its action grant, inputs and independent reviewer constraints vary',
    then: 'the workflow must execute every mandatory operation with authority and only earlier references',
    domains: {
      review: ['present', 'skipped', 'ungranted'],
      input: ['a', 'b', 'c', 'missing'],
      independent: ['a', 'b', 'c', 'missing'],
    },
    model({ review, input, independent }) {
      return review === 'present' && input === 'a' && independent === 'a'
    },
    observe({ review, input, independent }) {
      const draft = candidate()
      draft.workflows.run[1].after = [input]
      draft.workflows.run[1].independentOf = [independent]
      if (review === 'skipped') draft.workflows.run.splice(1, 1)
      if (review === 'ungranted') draft.roles[0].actions.splice(1, 1)
      return accepted(profile, draft)
    },
  },
  {
    id: 'franchise-terms',
    given: 'a customer offer with explicit terms and an accountable on-time objective',
    when: 'its fulfillment route, minor-unit price and objective owner vary',
    then: 'only a profile-linked route, exact nonnegative price and accountable team or role pass',
    domains: {
      route: ['run', 'shortcut'],
      amount: ['0', '125', '9007199254740993', '1.5', '-1', '01'],
      owner: ['desk', 'operator', 'records'],
    },
    model({ route, amount, owner }) {
      return (
        route === 'run' && ['0', '125', '9007199254740993'].includes(amount) && owner !== 'records'
      )
    },
    observe({ route, amount, owner }) {
      const draft = candidate()
      draft.model.parts.shortcut = { kind: 'workflow', checks: ['fast'], requires: ['deliver'] }
      draft.workflows.shortcut = [draft.workflows.run[2]]
      draft.model.parts.report.requires.push('shortcut')
      draft.offers.report.workflow = route
      draft.offers.report.price.amount = amount
      draft.objectives.speed.owner = owner
      return accepted(profile, draft)
    },
  },
]
