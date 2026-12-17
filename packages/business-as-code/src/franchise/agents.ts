import { id, list, record } from './validation.js'

/** The team owns the work and decides what a qualified occupant may do. */
export interface RoleContract {
  readonly id: string
  readonly team: string
  readonly skills: readonly string[]
  readonly actions: readonly string[]
}

/** Identity is a stable principal. The host resolves the other references to immutable revisions. */
export interface AgentProfile {
  readonly identity: string
  readonly profile: string
  readonly persona: string
  readonly soul: string
  readonly model: string
  readonly harness: string
  readonly skills: readonly string[]
}

export interface AssignmentScope {
  readonly tenant: string
  readonly startup: string
  readonly company: string
  readonly environment: 'test' | 'live'
  readonly release: string
}

/** An explicit delegation during [from, until), in host clock ticks. */
export interface Appointment {
  readonly seat: string
  readonly agent: AgentProfile
  readonly grants: readonly string[]
  readonly from: number
  readonly until: number
}

export interface Assignment extends Appointment {
  readonly scope: AssignmentScope
  readonly role: RoleContract
  readonly epoch: number
}

/** The host authenticates the identity and binds the other fields when dispatching work. */
export interface ActingAgent {
  readonly scope: AssignmentScope
  readonly seat: string
  readonly identity: string
  readonly epoch: number
}

const scopeFields = ['tenant', 'startup', 'company', 'environment', 'release'] as const
const appointmentFields = ['seat', 'agent', 'grants', 'from', 'until']
const agentRefs = ['identity', 'profile', 'persona', 'soul', 'model', 'harness'] as const

function reference(value: string, label: string): void {
  if (typeof value !== 'string' || !value || /\s/.test(value)) throw Error(`Invalid ${label}`)
}

function unique(values: readonly string[], label: string, allowEmpty = true): readonly string[] {
  list(values, label, allowEmpty)
  const result = [...values]
  for (const value of result) reference(value, label)
  if (new Set(result).size !== result.length) throw Error(`Duplicate entry in ${label}`)
  return Object.freeze(result)
}

export function defineRole(role: RoleContract): RoleContract {
  record(role, 'role', ['id', 'team', 'skills', 'actions'])
  id(role.id, 'role.id')
  id(role.team, 'role.team')
  const skills = unique(role.skills, 'role.skills')
  const actions = unique(role.actions, 'role.actions', false)
  for (const action of actions) id(action, 'role.actions')
  return Object.freeze({ ...role, skills, actions })
}

export function defineAgent(agent: AgentProfile): AgentProfile {
  record(agent, 'agent', [...agentRefs, 'skills'])
  for (const key of agentRefs) reference(agent[key], `agent.${key}`)
  return Object.freeze({ ...agent, skills: unique(agent.skills, 'agent.skills') })
}

export function defineScope(scope: AssignmentScope): AssignmentScope {
  record(scope, 'scope', scopeFields)
  for (const key of scopeFields) reference(scope[key], `scope.${key}`)
  if (scope.environment !== 'test' && scope.environment !== 'live')
    throw Error('Invalid environment')
  return Object.freeze({ ...scope })
}

function checkTime(time: number): void {
  if (!Number.isSafeInteger(time) || time < 0) throw Error('Invalid assignment time')
}

/** Revalidate even stored assignments after a JSON round trip. */
export function defineAssignment(value: Assignment): Assignment {
  record(value, 'assignment', [...appointmentFields, 'scope', 'role', 'epoch'])
  const scope = defineScope(value.scope)
  const role = defineRole(value.role)
  const agent = defineAgent(value.agent)
  const grants = unique(value.grants, 'grants')
  id(value.seat, 'seat')
  checkTime(value.from)
  checkTime(value.until)
  if (value.from >= value.until) throw Error('Empty assignment window')
  if (!Number.isSafeInteger(value.epoch) || value.epoch < 1) throw Error('Invalid assignment epoch')
  for (const skill of role.skills) {
    if (!agent.skills.includes(skill)) throw Error(`Missing required skill ${skill}`)
  }
  for (const action of grants) {
    if (!role.actions.includes(action)) throw Error(`Grant outside role: ${action}`)
  }
  return Object.freeze({ ...value, scope, role, agent, grants })
}

/** For a new seat only. The host must keep each seat unique within its release. */
export function assignAgent(
  scope: AssignmentScope,
  role: RoleContract,
  appointment: Appointment
): Assignment {
  record(appointment, 'appointment', appointmentFields)
  return defineAssignment({ ...appointment, scope, role, epoch: 1 })
}

/** Commit atomically against the stored epoch, including for a model-only change. */
export function replaceAgent(previous: Assignment, appointment: Appointment): Assignment {
  const { seat, role, scope, epoch } = defineAssignment(previous)
  record(appointment, 'appointment', appointmentFields)
  if (appointment.seat !== seat) throw Error('Cannot change seat on replacement')
  return defineAssignment({ ...appointment, role, scope, epoch: epoch + 1 })
}

/** Snapshot a dispatch binding. The host must still authenticate the principal at execution. */
export function actingAgent(assignment: Assignment): ActingAgent {
  const { scope, seat, agent, epoch } = defineAssignment(assignment)
  return Object.freeze({ scope, seat, identity: agent.identity, epoch })
}

/**
 * Check against the host's current seat and clock before committing the effect.
 * Supply prior participants' original identities for work requiring independent review.
 */
export function authorizeAgent(
  scope: AssignmentScope,
  current: Assignment,
  actor: ActingAgent,
  action: string,
  at: number,
  independentOf: readonly string[] = []
): void {
  const assignment = defineAssignment(current)
  record(actor, 'actor', ['scope', 'seat', 'identity', 'epoch'])
  defineScope(scope)
  defineScope(actor.scope)
  for (const key of scopeFields) {
    if (assignment.scope[key] !== scope[key] || actor.scope[key] !== scope[key])
      throw Error(`Assignment scope mismatch: ${key}`)
  }
  if (actor.seat !== assignment.seat || actor.epoch !== assignment.epoch)
    throw Error('Stale or mismatched seat assignment')
  if (actor.identity !== assignment.agent.identity) throw Error('Agent identity mismatch')
  checkTime(at)
  if (at < assignment.from || at >= assignment.until) throw Error('Assignment inactive')
  if (!assignment.grants.includes(action)) throw Error(`Action not granted: ${action}`)
  list(independentOf, 'independentOf', true)
  for (const participant of independentOf) {
    reference(participant, 'participant identity')
    if (participant === actor.identity) throw Error('Independent agent required')
  }
}
