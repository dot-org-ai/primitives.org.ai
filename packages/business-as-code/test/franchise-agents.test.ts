import { describe, expect, it } from 'vitest'
import {
  actingAgent,
  assignAgent,
  authorizeAgent,
  defineAgent,
  defineAssignment,
  defineRole,
  replaceAgent,
} from '../src/franchise/agents.js'
import type { Appointment, AssignmentScope, RoleContract } from '../src/franchise/agents.js'

const scope = {
  tenant: 'portfolio',
  startup: 'https://desk.example',
  company: 'company-1',
  environment: 'live',
  release: 'support@1',
} as const satisfies AssignmentScope

const role = {
  id: 'responder',
  team: 'support',
  skills: ['intake@1'],
  actions: ['respond', 'escalate'],
} as const satisfies RoleContract

const appointment = {
  seat: 'support-west',
  agent: {
    identity: 'agent:alex',
    profile: 'support@3',
    persona: 'guide@2',
    soul: 'charter@2',
    model: 'provider/model@5',
    harness: 'worker@1',
    skills: ['intake@1', 'refunds@2'],
  },
  grants: ['respond'],
  from: 10,
  until: 20,
} as const satisfies Appointment

const first = assignAgent(scope, role, appointment)
const actor = actingAgent(first)

describe('role appointments', () => {
  it('captures a portable snapshot without freezing caller data', () => {
    const input = JSON.parse(JSON.stringify({ scope, role, appointment }))
    const seat = assignAgent(input.scope, input.role, input.appointment)
    input.scope.tenant = 'other'
    input.role.actions.pop()
    input.appointment.grants.push('escalate')
    input.appointment.agent.skills.pop()
    expect(seat).toEqual(first)
    const restored = defineAssignment(JSON.parse(JSON.stringify(seat)))
    expect(restored).toEqual(first)
    for (const item of [
      restored,
      restored.scope,
      restored.role,
      restored.role.skills,
      restored.role.actions,
      restored.agent,
      restored.agent.skills,
      restored.grants,
      actor,
      actor.scope,
    ])
      expect(Object.isFrozen(item)).toBe(true)
  })

  it('allows multiple seats per role and one principal in compatible roles', () => {
    const east = assignAgent(scope, role, {
      ...appointment,
      seat: 'support-east',
      agent: { ...appointment.agent, identity: 'agent:sam' },
      grants: ['escalate'],
    })
    const reviewer = assignAgent(
      scope,
      {
        id: 'reviewer',
        team: 'billing',
        skills: ['refunds@2'],
        actions: ['approve'],
      },
      { ...appointment, seat: 'refunds', grants: ['approve'] }
    )
    authorizeAgent(scope, east, actingAgent(east), 'escalate', 10)
    authorizeAgent(scope, reviewer, actingAgent(reviewer), 'approve', 10, [east.agent.identity])
    expect(() => authorizeAgent(scope, first, actor, 'escalate', 10)).toThrow(/granted/)
    expect(() => authorizeAgent(scope, reviewer, actor, 'approve', 10)).toThrow(/seat/)
    const swapped = replaceAgent(first, {
      ...appointment,
      agent: east.agent,
    })
    // Independence is evaluated against the original participant even after the handoff.
    const history = [actor.identity, swapped.agent.identity]
    expect(() =>
      authorizeAgent(scope, reviewer, actingAgent(reviewer), 'approve', 10, history)
    ).toThrow(/Independent/)
  })

  it('fences a model change and a return to the old model while preserving the role', () => {
    const second = replaceAgent(first, {
      ...appointment,
      agent: { ...appointment.agent, model: 'provider/model@6' },
      grants: ['escalate'],
    })
    expect(second.epoch).toBe(2)
    expect(second.role).toEqual(first.role)
    expect(second.agent.model).toBe('provider/model@6')
    expect(() => authorizeAgent(scope, second, actor, 'escalate', 10)).toThrow(/Stale/)
    expect(() => authorizeAgent(scope, second, actingAgent(second), 'respond', 10)).toThrow(
      /granted/
    )
    const restored = replaceAgent(second, appointment)
    expect(restored).toEqual({ ...first, epoch: 3 })
    expect(() => authorizeAgent(scope, restored, actor, 'respond', 10)).toThrow(/Stale/)
    authorizeAgent(scope, restored, actingAgent(restored), 'respond', 10)
  })

  it('rejects a new seat, missing skill, excessive grant and epoch overflow without mutating the incumbent', () => {
    expect(() => replaceAgent(first, { ...appointment, seat: 'east' })).toThrow(/seat/)
    expect(() =>
      replaceAgent(first, { ...appointment, agent: { ...first.agent, skills: [] } })
    ).toThrow(/skill/)
    expect(() => replaceAgent(first, { ...appointment, grants: ['pay'] })).toThrow(/Grant/)
    expect(() => replaceAgent({ ...first, epoch: Number.MAX_SAFE_INTEGER }, appointment)).toThrow(
      /epoch/
    )
    authorizeAgent(scope, first, actor, 'respond', 10)
  })

  it.each([
    { id: 'invalid id' },
    { team: '' },
    { actions: [] },
    { actions: ['*'] },
    { actions: ['read', 'read'] },
    { skills: [' ', 'ledger'] },
    { skills: Array(1) },
    { skills: ['read', 'read'] },
    { occupant: 'agent:alex' },
  ])('rejects invalid role declarations %#', (change) => {
    expect(() => defineRole({ ...role, ...change })).toThrow()
  })

  it.each(['identity', 'profile', 'persona', 'soul', 'model', 'harness'])(
    'requires a concrete agent reference for %s',
    (name) => {
      expect(() => defineAgent({ ...appointment.agent, [name]: '' })).toThrow(name)
    }
  )
})

describe('execution authority', () => {
  it.each([9, 20, -1, 10.5, Infinity, NaN])('rejects inactive or invalid times %s', (at) => {
    expect(() => authorizeAgent(scope, first, actor, 'respond', at)).toThrow()
  })

  it.each([10, 19])('admits delegated actions in the half-open window at %s', (at) => {
    authorizeAgent(scope, first, actor, 'respond', at)
  })

  it.each(['tenant', 'startup', 'company', 'environment', 'release'])(
    'binds both the dispatch and current seat to the host %s',
    (key) => {
      const foreign = { ...scope, [key]: key === 'environment' ? 'test' : 'other' }
      const remoteActor = { ...actor, scope: foreign }
      expect(() => authorizeAgent(scope, first, remoteActor, 'respond', 10)).toThrow(/scope/)
      expect(() => authorizeAgent(foreign, first, remoteActor, 'respond', 10)).toThrow(/scope/)
    }
  )

  it('checks the caller identity and treats missing history entries as invalid', () => {
    const other = { ...actor, identity: 'agent:other' }
    expect(() => authorizeAgent(scope, first, other, 'respond', 10)).toThrow(/identity/)
    expect(() => authorizeAgent(scope, first, actor, 'respond', 10, Array(1))).toThrow()
  })

  it.each([
    { grants: ['respond', 'pay'] },
    { grants: ['respond', 'respond'] },
    { agent: { ...first.agent, skills: [] } },
    { epoch: 0 },
    { epoch: 1.5 },
    { from: -1 },
    { from: 20 },
    { until: 9 },
    { until: NaN },
  ])('revalidates stored assignments at execution %#', (change) => {
    expect(() => authorizeAgent(scope, { ...first, ...change }, actor, 'respond', 10)).toThrow()
  })
})
