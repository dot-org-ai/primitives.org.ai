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

export default [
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
