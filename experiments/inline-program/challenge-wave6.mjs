import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const modulePath = process.argv[2]
if (!modulePath) throw Error('Usage: bun challenge-wave6.mjs /path/to/portable-pause.mjs')
const { lowerPause, startPause, resumePause } = await import(pathToFileURL(resolve(modulePath)))
const plan = lowerPause("export async function run() { let cell = 3; try { cell = cell + await pause('body'); throw cell; } finally { await pause('cleanup'); } }")
const first = startPause(plan)
assert.equal(first.label, 'body')
const answer = { kind: 'resolve', step: first.step, value: 7 }
const cleanup = resumePause(plan, first.checkpoint, answer)
assert.equal(cleanup.label, 'cleanup')
// Legal deterministic replay of the same input is not authentication,
// durable ownership, prevention of repeated delivery, or exactly-once effects.
assert.deepEqual(resumePause(plan, first.checkpoint, answer), cleanup)
const completion = resumePause(plan, cleanup.checkpoint, { kind: 'reject', step: cleanup.step, value: 'cleanup rejection' })
const order = []
const pause = async (label) => {
  order.push(label)
  if (label === 'cleanup') throw 'cleanup rejection'
  return 7
}
const native = async () => { let cell = 3; try { cell = cell + await pause('body'); throw cell } finally { await pause('cleanup') } }
await assert.rejects(native, (error) => error === 'cleanup rejection')
assert.deepEqual(order, ['body', 'cleanup'])
assert.deepEqual(completion, { kind: 'throw', value: 'cleanup rejection' })
console.log('Deterministic pure replay and cleanup-rejection order matched the authored native control')
