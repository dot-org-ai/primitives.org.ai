import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const file = (name) => pathToFileURL(resolve(process.argv[2], 'experiments/durable-follow-up', name))
const { lowerPause } = await import(file('portable-pause.mjs'))
const { startSteppedPauseFunction, resumeSteppedPauseFunction } = await import(file('portable-step-state.mjs'))
const plan = lowerPause("export async function run(cell) { const helper = async () => { observe(cell); cell = cell + await pause('delta'); return cell; }; return await helper() + await helper(); }", { functionPort: true })
const start = startSteppedPauseFunction(plan, 3)
const second = resumeSteppedPauseFunction(plan, start.checkpoint, { kind: 'resolve', step: start.step, value: 4 })
const result = resumeSteppedPauseFunction(plan, second.checkpoint, { kind: 'reject', step: second.step, value: 'second rejected' })
const observations = []
let calls = 0
const native = async () => {
  let cell = 3
  const pause = async () => { if (++calls === 1) return 4; throw 'second rejected' }
  const helper = async () => { observations.push(cell); cell += await pause(); return cell }
  return await helper() + await helper()
}
let outcome
try { outcome = { kind: 'return', value: await native() } }
catch (value) { outcome = { kind: 'throw', value } }
assert.deepEqual(result, { result: outcome, observations })
assert.deepEqual(observations, [3, 7])
assert.equal(calls, 2)
console.log('second sequential helper rejection matches native ordered tape')
