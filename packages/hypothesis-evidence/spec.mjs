import { typeProbe } from '../digital-specs/test/type-probe.mjs'

// StageGate is a declaration. Check what consumers can assign with the real compiler.
const declarations = {
  passed: '{ id: "launch", hypothesisId: "demand", cleared: true }',
  blocked: '{ id: "launch", hypothesisId: "demand", cleared: false }',
  unlinked: '{ id: "launch", cleared: true }',
  undecided: '{ id: "launch", hypothesisId: "demand" }',
  text: '{ id: "launch", hypothesisId: "demand", cleared: "false" }',
}
const accepts = typeProbe(
  import.meta.url,
  Object.fromEntries(
    Object.entries(declarations).map(([key, value]) => [
      key,
      `import type { StageGate } from './src/index.js'
       const gate: StageGate = ${value}`,
    ])
  ),
  { rejectionCodes: [2322, 2741] }
)

const records = {
  FoundingHypothesis: ['statement', "'edited'"],
  Experiment: ['hypothesisId', "'other'"],
  EvidenceScaffold: ['experimentIds[0]', "'other'"],
  StageGate: ['cleared', 'true'],
}
const examples = {}
for (const [kind, [field, value]] of Object.entries(records)) {
  const base = `import type { ${kind} } from './src/index.js'
     declare const record: ${kind}\n`
  examples[kind + 'read'] = base + `const field = record.${field}`
  examples[kind + 'overwrite'] = base + `record.${field} = ${value}`
}
const allows = typeProbe(import.meta.url, examples, { rejectionCodes: [2540, 2542] })

export default [
  {
    id: 'evidence-history',
    given: 'a recorded founding hypothesis, experiment, evidence list or stage decision',
    when: 'a consumer reads a fact or tries to revise it in place',
    then: 'the typed consumer may read the record and cannot overwrite its evidence or decision',
    domains: { kind: Object.keys(records), action: ['read', 'overwrite'] },
    model: ({ action }) => action === 'read',
    observe: ({ kind, action }) => allows(kind + action),
  },
  {
    id: 'stage-gate-declaration',
    given: 'a founder records the decision on a launch hypothesis',
    when: 'a TypeScript consumer declares the stage gate',
    then: 'the gate requires a hypothesis reference and an explicit boolean decision',
    domains: { example: Object.keys(declarations) },
    model: ({ example }) => example === 'passed' || example === 'blocked',
    observe: async ({ example }) => accepts(example),
  },
]
