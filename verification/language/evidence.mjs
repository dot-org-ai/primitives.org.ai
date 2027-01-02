import {
  defineOperations,
  evaluateOperations,
} from '../../packages/business-as-code/src/operations.ts'
import { compileStructuredFeature, verify } from '../../packages/digital-specs/src/index.mjs'
import { canonical } from '../../packages/digital-specs/src/verify.mjs'
import { parseDocument } from 'yaml'
import { approveSelection } from './catalog.mjs'

// Steps name the observation to collect. Keep typed expectations in the claims,
// so a promised string can never introduce a step or turn into a number.
const vocabulary = {
  id: 'capabilities@1',
  steps: [
    { phase: 'given', pattern: 'the operation requires {dependency}', op: 'Operation.require' },
    { phase: 'when', pattern: 'I call {operation}', op: 'Operation.call' },
    { phase: 'then', pattern: '{claim} follows {sequence}', op: 'Operation.sequence' },
    {
      phase: 'then',
      pattern: '{claim} confirms a result of type {type}',
      op: 'Operation.returned',
    },
    { phase: 'then', pattern: '{claim} matches its declared value', op: 'Operation.ensure' },
  ],
}

/** Compile the selected, resolved operations of a trusted model. */
export function checks(model) {
  const claims = []
  const parts = {}
  const feature = { feature: 'Capability results', vocabulary: [vocabulary.id], scenarios: [] }
  for (const [id, { requires, ensures, returns, steps }] of Object.entries(model.operations)) {
    if (Object.hasOwn(ensures, 'returned') || Object.hasOwn(ensures, 'steps'))
      throw Error('Reserved observation in ' + id)
    const ids = []
    for (const [key, expected] of Object.entries({ returned: true, ...ensures })) {
      const claim = id + '.' + key
      claims.push({ id: claim, expected })
      ids.push(claim)
    }
    if (steps) {
      claims.push({ id: id + '.steps', expected: [...steps] })
      ids.push(id + '.steps')
    }
    parts[id] = { kind: 'capability', requires, checks: ids }
    feature.scenarios.push({
      scenario: id,
      ...(requires.length && { given: requires.map((dep) => 'the operation requires ' + dep) }),
      when: 'I call ' + id,
      then: [
        ids[0] + ' confirms a result of type ' + returns,
        ...Object.keys(ensures).map((key) => id + '.' + key + ' matches its declared value'),
        ...(steps ? [id + '.steps follows ' + steps.join(',')] : []),
      ],
    })
  }
  const operations = defineOperations({ id: 'capabilities', version: model.revision, parts })
  const plan = compileStructuredFeature(feature, { vocabulary })
  return { feature, plan, operations, claims }
}

// An observer reports returned=true only after checking the promised result.
// A refusal is false. Missing evidence is inconclusive. This replay cannot
// establish who ran the observer or which deployment it contacted.
export function assess(selection, approvedRevision, evidence) {
  const model = approveSelection(selection, approvedRevision)
  const bundle = canonical(evidence)
  if (bundle?.revision !== model.revision) throw Error('Evidence revision mismatch')
  if (Object.keys(bundle).length !== 2 || !Array.isArray(bundle.observations))
    throw Error('Expected only revision and observations')
  for (const row of bundle.observations) {
    if (
      !row ||
      !Object.hasOwn(row, 'id') ||
      !Object.hasOwn(row, 'actual') ||
      Object.keys(row).length !== 2
    )
      throw Error('Expected only id and actual for each observation')
  }
  const { claims, operations } = checks(model)
  const report = verify({ claims, observations: bundle.observations })
  const results = report.checks
    .filter((check) => Object.hasOwn(check, 'actual'))
    .map(({ id, status }) => ({ id, status }))
  return {
    revision: model.revision,
    ...evaluateOperations(operations, results),
    checks: report.checks,
    attested: false,
  }
}

// Node 22 gives the reviver each original token, before conversion can hide
// rounding. JSON.parse alone also silently accepts a repeated object key.
export function parseEvidence(source) {
  const evidence = JSON.parse(source, (key, value, context) => {
    if (
      typeof value === 'number' &&
      (!Number.isSafeInteger(value) || !/^-?(?:0|[1-9][0-9]*)$/.test(context.source))
    )
      throw Error('Evidence requires safe decimal integers')
    return value
  })
  const doc = parseDocument(source, { schema: 'json', uniqueKeys: true })
  if (doc.errors.length) throw doc.errors[0]
  return evidence
}
