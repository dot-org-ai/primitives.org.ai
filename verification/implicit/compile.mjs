import { compileStructuredFeature, toGherkin } from '../../packages/digital-specs/src/index.mjs'
import { expand, catalog } from './contract.mjs'

// This host derives the vocabulary from the same definitions as the expected values.
// Only names become operation identifiers. The expanded contract retains typed arguments.
export function compile(source, registry = catalog) {
  const contract = expand(source, registry)
  for (const { use, rule, parent } of contract.conflicts)
    throw Error('Weakened ' + use + '.' + rule + ' cannot claim ' + parent)

  const feature = { feature: 'Resolved obligations', vocabulary: [registry.id], scenarios: [] }
  const steps = new Map()
  const assertions = {}
  function scenario(id, name, conditions) {
    const given = []
    for (const [key, required] of Object.entries(conditions)) {
      if (!required) continue
      const op = id + '.' + key
      given.push(op)
      steps.set(op, { phase: 'given', pattern: op, op })
    }
    steps.set(id, { phase: 'when', pattern: id, op: id })
    const then = []
    for (const [op, value] of Object.entries(contract.obligations[name])) {
      const ref = op + '@1'
      assertions[ref] = { inputs: { value: typeof value }, then: op + ' equals <value>' }
      then.push({ use: ref, with: { value } })
      steps.set(op, { phase: 'then', pattern: op + ' equals {value}', op })
    }
    feature.scenarios.push({ scenario: name, ...(given.length ? { given } : {}), when: id, then })
  }
  for (const [id, use] of Object.entries(contract.uses)) {
    scenario(id, id, { ...use.requires, ...use.guards })
    if (use.otherwise) scenario(id, id + '.denied', { guardFailed: true })
  }
  const vocabulary = { id: registry.id, steps: [...steps.values()] }
  const plan = compileStructuredFeature(feature, { vocabulary, assertions })
  return {
    contract,
    feature,
    assertions,
    vocabulary,
    plan,
    gherkin: toGherkin(feature, { assertions }),
  }
}
