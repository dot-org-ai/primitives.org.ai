import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
assert(process.argv[2], 'Pass pinned values worktree')
const load = (f) => import(pathToFileURL(resolve(process.argv[2], 'experiments/durable-follow-up', f)))
const { lowerPause } = await load('portable-pause.mjs')
const { startExplicitState, stepExplicitState } = await load('portable-step-state.mjs')
const plan = lowerPause("export async function run(cell) { try { observe(cell); return await pause('owned'); } finally { observe(cell + 2); } }", { functionPort: true })
const clone = (state) => JSON.parse(JSON.stringify(state))
function edge(s) {
  let result
  for (let n = 0; n < 32; n++) {
    result = stepExplicitState(plan, clone(s))
    if (result.kind !== 'continue') return result
    s = result.state
  }
  throw Error('fixture did not reach edge')
}
const start = edge(startExplicitState(plan, 12))
assert.equal(start.kind, 'pause')
assert.equal(start.label, 'owned')
assert.deepEqual(start.state.tape, [12])
assert.throws(() => stepExplicitState(plan, clone(start.state), { kind: 'resolve', step: start.step + 1, value: 99 }), /Outside/)
assert.deepEqual(edge(start.state), start)
const outcome = edge(stepExplicitState(plan, clone(start.state), { kind: 'resolve', step: start.step, value: 7 }).state)
assert.deepEqual(outcome.state.outcome, { result: { kind: 'return', value: 7 }, observations: [12, 14] })
assert.throws(() => stepExplicitState(plan, clone(outcome.state), { kind: 'resolve', step: start.step, value: 7 }), /Outside/)
assert(!Object.hasOwn(start.state, 'owner'), 'Review the ownership evidence again if this changes')
console.log('Stepped fixture: wrong instruction does not advance, correct reply produces expected tape, terminal replay rejects')
