import { actingAgent, assignAgent, authorizeAgent, replaceAgent } from './src/franchise/agents.ts'

const scope = {
  tenant: 'portfolio',
  startup: 'https://billing.example',
  company: 'company-1',
  environment: 'test',
  release: 'franchise@1',
}
const role = {
  id: 'controller',
  team: 'finance',
  skills: ['ledger@1', 'policy@1'],
  actions: ['prepare', 'approve'],
}
const agent = {
  identity: 'alex',
  profile: 'finance@1',
  persona: 'controller@1',
  soul: 'values@1',
  model: 'reasoner@1',
  harness: 'worker@1',
  skills: ['ledger@1', 'policy@1'],
}
const appointment = { seat: 'west', agent, grants: ['approve'], from: 10, until: 20 }

function admitted(check) {
  try {
    check()
    return true
  } catch (error) {
    if (!(error instanceof Error) || error.constructor !== Error) throw error
    return false
  }
}

export default [
  {
    id: 'role-qualifications',
    given:
      'a finance role requires two qualified skills and permits preparing and approving entries',
    when: 'a new or replacement occupant brings a skill set and receives explicit grants',
    then: 'every required revision must be present and no delegation may exceed the contract',
    domains: {
      operation: ['assign', 'replace'],
      skills: ['none', 'ledger', 'policy', 'outdated', 'both', 'extra'],
      grants: [[], ['prepare'], ['approve', 'prepare'], ['approve', 'pay']],
    },
    model({ skills, grants }) {
      return (skills === 'both' || skills === 'extra') && !grants.includes('pay')
    },
    observe({ operation, skills, grants }) {
      const candidate = {
        none: [],
        ledger: ['ledger@1'],
        policy: ['policy@1'],
        outdated: ['ledger@1', 'policy@0'],
        both: ['ledger@1', 'policy@1'],
        extra: ['policy@1', 'audit@1', 'ledger@1'],
      }
      const next = { ...appointment, grants, agent: { ...agent, skills: candidate[skills] } }
      const first = assignAgent(scope, role, appointment)
      return admitted(() =>
        operation === 'assign' ? assignAgent(scope, role, next) : replaceAgent(first, next)
      )
    },
  },
  {
    id: 'delegated-actions',
    given: 'a qualified occupant may prepare and approve only during the appointment',
    when: 'delegation, action, clock and prior participation vary across an identity change',
    then: 'only granted actions in the half-open window by an independent principal can proceed',
    domains: {
      grants: [[], ['prepare'], ['approve'], ['approve', 'prepare']],
      action: ['prepare', 'approve', 'pay'],
      time: [9, 10, 19, 20],
      participant: ['none', 'former', 'current'],
    },
    model({ grants, action, time, participant }) {
      return grants.includes(action) && [10, 19].includes(time) && participant !== 'current'
    },
    observe({ grants, action, time, participant }) {
      const first = assignAgent(scope, role, appointment)
      const next = replaceAgent(first, {
        ...appointment,
        agent: { ...agent, identity: 'sam' },
        grants,
      })
      const history = { none: [], former: ['alex'], current: ['alex', 'sam'] }
      return admitted(() =>
        authorizeAgent(scope, next, actingAgent(next), action, time, history[participant])
      )
    },
  },
  {
    id: 'assignment-fencing',
    given: 'a seat changes its occupant or one aspect of the agent implementation',
    when: 'work arrives with a current, stale, foreign or mismatched dispatch binding',
    then: 'only the current binding can act even if the original occupant returns to the seat',
    domains: {
      change: ['identity', 'profile', 'persona', 'soul', 'model', 'harness', 'skills', 'return'],
      binding: [
        'current',
        'initial',
        'previous',
        'future',
        'seat',
        'principal',
        'tenant',
        'startup',
        'company',
        'environment',
        'release',
      ],
      host: ['local', 'foreign'],
    },
    model({ change, binding, host }) {
      return {
        epoch: change === 'return' ? 3 : 2,
        changed: change === 'return' ? [] : [change],
        allowed: host === 'local' && binding === 'current',
      }
    },
    observe({ change, binding, host }) {
      const first = assignAgent(scope, role, appointment)
      const key = change === 'return' ? 'identity' : change
      const value = key === 'skills' ? [...agent.skills, 'audit@1'] : 'replacement@2'
      const second = replaceAgent(first, { ...appointment, agent: { ...agent, [key]: value } })
      const current = change === 'return' ? replaceAgent(second, appointment) : second
      const actor = actingAgent(current)
      const attempts = {
        current: actor,
        initial: actingAgent(first),
        previous: actingAgent(change === 'return' ? second : first),
        future: { ...actor, epoch: current.epoch + 1 },
        seat: { ...actor, seat: 'east' },
        principal: { ...actor, identity: 'other' },
      }
      const other = { ...scope, [binding]: binding === 'environment' ? 'live' : 'foreign' }
      const presented = attempts[binding] ?? { ...actor, scope: other }
      const expected = host === 'local' ? scope : { ...scope, tenant: 'foreign' }
      return {
        epoch: current.epoch,
        changed: Object.keys(current.agent).filter(
          (field) => JSON.stringify(current.agent[field]) !== JSON.stringify(agent[field])
        ),
        allowed: admitted(() => authorizeAgent(expected, current, presented, 'approve', 10)),
      }
    },
  },
]
