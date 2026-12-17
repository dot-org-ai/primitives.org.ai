import { defineOperations, type OperatingModel } from '../operations.js'
import { defineScope, type AssignmentScope } from './agents.js'
import { id, record } from './validation.js'

/** The host reviews the baseline and all conditional obligations together. */
export interface ApplicabilityInventory<Fact extends string = string> {
  readonly base: OperatingModel
  readonly rules: Readonly<
    Record<
      string,
      {
        readonly fact: Fact
        readonly equals: boolean
        /** Delegated work remains an obligation, with service and evidence checks. */
        readonly parts: OperatingModel['parts']
      }
    >
  >
}

/** Evidence covers every predicate, including those that exclude obligations.
 * The host authenticates the review and checks that it has not been revoked. */
export interface ApplicabilityFacts<Fact extends string = string> {
  readonly scope: AssignmentScope
  readonly version: string
  readonly from: number
  readonly until: number
  readonly evidence: string
  readonly values: Readonly<Record<Fact, boolean>>
}

/** Derive the required profile before validating a candidate with defineFranchise.
 * Re-evaluate on scope, inventory or fact changes and at the review deadline. */
export function deriveApplicability<Fact extends string>(
  inventory: ApplicabilityInventory<Fact>,
  scope: AssignmentScope,
  facts: ApplicabilityFacts<NoInfer<Fact>>,
  at: number
): OperatingModel {
  record(inventory, 'inventory', ['base', 'rules'])
  record(inventory.rules, 'rules')
  const base = defineOperations(inventory.base)
  record(facts, 'facts', ['scope', 'version', 'from', 'until', 'evidence', 'values'])
  const expected = defineScope(scope)
  const actual = defineScope(facts.scope)
  for (const key of Object.keys(expected) as (keyof AssignmentScope)[]) {
    if (actual[key] !== expected[key]) throw Error(`Applicability scope mismatch: ${key}`)
  }
  if (facts.version !== base.version) throw Error('Applicability version mismatch')
  if (typeof facts.evidence !== 'string' || !facts.evidence.trim())
    throw Error('Missing review evidence')
  if (
    ![at, facts.from, facts.until].every(Number.isSafeInteger) ||
    facts.from < 0 ||
    at < facts.from ||
    at >= facts.until
  )
    throw Error('Applicability review outside its validity window')

  record(facts.values, 'facts.values')
  const known = new Set<string>()
  const all = new Map(Object.entries(base.parts))
  const required = new Map(all)
  for (const [name, rule] of Object.entries(inventory.rules)) {
    id(name, 'rule')
    record(rule, name, ['fact', 'equals', 'parts'])
    id(rule.fact, `${name}.fact`)
    if (typeof rule.equals !== 'boolean') throw Error(`Invalid predicate for ${name}`)
    if (!Object.hasOwn(facts.values, rule.fact) || typeof facts.values[rule.fact] !== 'boolean') {
      throw Error(`Unknown fact ${rule.fact}`)
    }
    known.add(rule.fact)
    record(rule.parts, `${name}.parts`)
    const parts = Object.entries(rule.parts)
    if (!parts.length) throw Error(`Empty rule ${name}`)
    for (const [part, obligation] of parts) {
      if (all.has(part)) throw Error(`Duplicate obligation ${part}`)
      all.set(part, obligation)
      if (facts.values[rule.fact] === rule.equals) required.set(part, obligation)
    }
  }
  for (const fact of Object.keys(facts.values)) {
    if (!known.has(fact)) throw Error(`Unrecognized fact ${fact}`)
  }
  // Check inactive declarations too. Filtering must never leave dangling prerequisites.
  defineOperations({ ...base, parts: Object.fromEntries(all) })
  return defineOperations({ ...base, parts: Object.fromEntries(required) })
}
