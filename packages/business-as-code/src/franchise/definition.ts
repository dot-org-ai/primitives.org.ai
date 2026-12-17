import { defineOperations, type OperatingModel, type OperatingPartKind } from '../operations.js'
import { defineRole, type RoleContract } from './agents.js'
import { id, list, record } from './validation.js'

export interface FranchiseStep {
  readonly id: string
  readonly role: string
  readonly operation: string
  readonly withinMs: number
  readonly evidence: string
  /** Steps always run in order. Name earlier steps whose outputs are direct inputs. */
  readonly after?: readonly string[]
  /** The executing agent must differ from the agents who performed these earlier steps. */
  readonly independentOf?: readonly string[]
}

export interface FranchiseOffer {
  readonly promise: string
  /** Nonnegative integer minor units, encoded as text to retain precision over JSON. */
  readonly price: { readonly amount: string; readonly currency: string }
  readonly workflow: string
  readonly deadlineMs: number
}

export interface FranchiseObjective {
  /** A role or team accountable for the key result. */
  readonly owner: string
  readonly metric: string
  readonly atLeast: number
  readonly windowMs: number
  readonly minSamples: number
}

export interface FranchiseDefinition {
  readonly model: OperatingModel
  readonly roles: readonly RoleContract[]
  readonly workflows: Readonly<Record<string, readonly FranchiseStep[]>>
  readonly offers: Readonly<Record<string, FranchiseOffer>>
  readonly objectives: Readonly<Record<string, FranchiseObjective>>
}

function positive(value: number, path: string): void {
  if (!Number.isSafeInteger(value) || value <= 0)
    throw Error(`Expected a positive integer at ${path}`)
}

function operatingModel(input: OperatingModel): OperatingModel {
  record(input, 'model', ['id', 'version', 'parts'])
  id(input.id, 'model.id')
  if (typeof input.version !== 'string' || !/^[A-Za-z0-9][\w.-]*$/.test(input.version)) {
    throw Error('Invalid model version')
  }
  record(input.parts, 'model.parts')
  for (const [name, part] of Object.entries(input.parts)) {
    record(part, name, ['kind', 'checks'], ['requires'])
    list(part.checks, `${name}.checks`)
    if (part.requires) list(part.requires, `${name}.requires`, true)
  }
  return defineOperations(input)
}

function checkObligations(profile: OperatingModel, model: OperatingModel) {
  for (const [name, required] of Object.entries(profile.parts)) {
    const part = model.parts[name]
    if (!part || part.kind !== required.kind)
      throw Error(`Missing required ${required.kind} ${name}`)
    for (const check of required.checks) {
      if (!part.checks.includes(check)) throw Error(`Missing required check ${name}.${check}`)
    }
    for (const dependency of required.requires ?? []) {
      if (!part.requires?.includes(dependency)) {
        throw Error(`Missing required dependency ${name} -> ${dependency}`)
      }
    }
  }
  const kinds = new Set(Object.values(model.parts).map((part) => part.kind))
  for (const kind of [
    'system',
    'team',
    'role',
    'process',
    'workflow',
    'function',
    'service',
    'api',
    'capability',
    'offer',
  ] as const) {
    if (!kinds.has(kind)) throw Error(`Missing operating kind ${kind}`)
  }
}

function prerequisites(model: OperatingModel, name: string): Set<string> {
  const dependencies = new Set(model.parts[name]!.requires)
  for (const ref of dependencies) {
    for (const child of model.parts[ref]!.requires ?? []) dependencies.add(child)
  }
  return dependencies
}

function previous(refs: readonly string[], seen: Set<string>, path: string) {
  list(refs, path, true)
  if (new Set(refs).size !== refs.length || refs.some((ref) => !seen.has(ref))) {
    throw Error(`Expected distinct previous steps at ${path}`)
  }
  return Object.freeze([...refs])
}

function bindings<T>(
  values: Readonly<Record<string, T>>,
  label: string,
  prepare: (name: string, value: T) => T
) {
  record(values, label)
  const entries = Object.entries(values)
  if (!entries.length) throw Error(`Missing ${label}`)
  return Object.freeze(
    Object.fromEntries(
      entries.map(([name, value]) => {
        id(name, label)
        return [name, prepare(name, value)]
      })
    )
  )
}

const operations: readonly OperatingPartKind[] = ['function', 'service', 'api']

/** The host supplies an independent applicability profile. A business may add checks
 * and dependencies, but cannot remove obligations by editing its own declaration. */
export function defineFranchise(
  profile: OperatingModel,
  input: FranchiseDefinition
): FranchiseDefinition {
  record(input, 'franchise', ['model', 'roles', 'workflows', 'offers', 'objectives'])
  const model = operatingModel(input.model)
  const required = operatingModel(profile)
  checkObligations(required, model)

  function requirePart(name: string, kinds: readonly OperatingPartKind[]) {
    id(name, 'part')
    if (!Object.hasOwn(model.parts, name) || !kinds.includes(model.parts[name]!.kind)) {
      throw Error(`Expected ${kinds.join(' or ')} part ${name}`)
    }
  }

  // Adding another prerequisite to a candidate must not authorize a substitute
  // for an owner or fulfillment route already pinned by the host.
  function checkBinding(name: string, kind: OperatingPartKind, target: string) {
    const source = Object.hasOwn(required.parts, name) ? required : model
    const refs =
      kind === 'workflow' ? [...prerequisites(source, name)] : source.parts[name]!.requires ?? []
    const pinned = refs.filter((ref) => source.parts[ref]!.kind === kind)
    if (pinned.length && !pinned.includes(target)) throw Error(`Invalid ${kind} for ${name}`)
  }

  list(input.roles, 'roles')
  const roles = new Map<string, RoleContract>()
  for (const value of input.roles) {
    const role = defineRole(value)
    requirePart(role.id, ['role'])
    requirePart(role.team, ['team'])
    checkBinding(role.id, 'team', role.team)
    for (const action of role.actions) {
      requirePart(action, operations)
      checkBinding(action, 'role', role.id)
    }
    if (roles.has(role.id)) throw Error(`Duplicate role ${role.id}`)
    roles.set(role.id, role)
  }

  const workflows = bindings(input.workflows, 'workflows', (name, steps) => {
    requirePart(name, ['workflow'])
    list(steps, name)
    const dependencies = prerequisites(model, name)
    const seen = new Set<string>()
    const executed = new Set<string>()
    const sequence = steps.map((step) => {
      record(
        step,
        name,
        ['id', 'role', 'operation', 'withinMs', 'evidence'],
        ['after', 'independentOf']
      )
      id(step.id, 'step')
      if (seen.has(step.id)) throw Error(`Duplicate step ${step.id}`)
      positive(step.withinMs, `${step.id}.withinMs`)
      id(step.evidence, `${step.id}.evidence`)
      requirePart(step.operation, operations)
      if (!dependencies.has(step.operation))
        throw Error(`Unlinked operation ${step.operation} in ${name}`)
      if (!roles.get(step.role)?.actions.includes(step.operation)) {
        throw Error(`Role cannot execute ${step.operation} at ${step.id}`)
      }
      const copy = Object.freeze({
        ...step,
        ...(step.after !== undefined && { after: previous(step.after, seen, `${step.id}.after`) }),
        ...(step.independentOf !== undefined && {
          independentOf: previous(step.independentOf, seen, `${step.id}.independentOf`),
        }),
      })
      seen.add(step.id)
      executed.add(step.operation)
      return copy
    })
    for (const ref of model.parts[name]!.requires ?? []) {
      if (operations.includes(model.parts[ref]!.kind) && !executed.has(ref)) {
        throw Error(`Missing required operation ${ref} in ${name}`)
      }
    }
    return Object.freeze(sequence)
  })

  const offers = bindings(input.offers, 'offers', (name, offer) => {
    requirePart(name, ['offer'])
    record(offer, name, ['promise', 'price', 'workflow', 'deadlineMs'])
    if (typeof offer.promise !== 'string' || !offer.promise.trim())
      throw Error(`Missing promise for ${name}`)
    positive(offer.deadlineMs, `${name}.deadlineMs`)
    requirePart(offer.workflow, ['workflow'])
    if (!prerequisites(model, name).has(offer.workflow))
      throw Error(`Unlinked workflow for ${name}`)
    checkBinding(name, 'workflow', offer.workflow)
    record(offer.price, `${name}.price`, ['amount', 'currency'])
    const { amount, currency } = offer.price
    if (
      typeof amount !== 'string' ||
      !/^(0|[1-9][0-9]*)$/.test(amount) ||
      typeof currency !== 'string' ||
      !/^[A-Z]{3}$/.test(currency)
    )
      throw Error(`Invalid price for ${name}`)
    return Object.freeze({ ...offer, price: Object.freeze({ amount, currency }) })
  })

  for (const [name, part] of Object.entries(model.parts)) {
    if (
      (part.kind === 'role' && !roles.has(name)) ||
      (part.kind === 'workflow' && !Object.hasOwn(workflows, name)) ||
      (part.kind === 'offer' && !Object.hasOwn(offers, name))
    )
      throw Error(`Missing ${part.kind} binding ${name}`)
  }

  const objectives = bindings(input.objectives, 'objectives', (name, objective) => {
    record(objective, name, ['owner', 'metric', 'atLeast', 'windowMs', 'minSamples'])
    requirePart(objective.owner, ['role', 'team'])
    id(objective.metric, `${name}.metric`)
    positive(objective.windowMs, `${name}.windowMs`)
    positive(objective.minSamples, `${name}.minSamples`)
    const { metric, atLeast } = objective
    if (!Number.isFinite(atLeast) || (metric === 'onTime' && (atLeast < 0 || atLeast > 1))) {
      throw Error(`Invalid target for ${name}`)
    }
    return Object.freeze({ ...objective })
  })

  return Object.freeze({
    model,
    roles: Object.freeze([...roles.values()]),
    workflows,
    offers,
    objectives,
  })
}
