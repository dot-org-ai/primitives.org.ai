import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const worktree = process.argv[2]
assert(worktree, 'Pass the pinned overlap worktree')
const load = (file) => import(pathToFileURL(resolve(worktree, 'experiments/durable-follow-up', file)))
const { lowerValues, runValuesFunction } = await load('portable-values.mjs')
const { lowerPause, runStackFunction, startPauseFunction, resumePauseFunction } = await load('portable-pause.mjs')

for (const [left, right] of [[6, 4], [20, 2], [42, 17]]) {
  const expr = left + ' - (cell - ' + right + ')'
  const source = 'export function run(cell) { try { return ' + expr + '; } finally { observe(cell); } }'
  const tree = lowerValues(source, { functionPort: true })
  const stack = lowerPause(source, { functionPort: true, sync: true })
  assert.deepEqual(tree, { format: 'portable-values-function/1', parameter: 'cell', code: [
    ['try', [['return', ['binary', '-', ['lit', left], ['binary', '-', ['get', 'cell'], ['lit', right]]]]],
      null, null, [['observe', ['get', 'cell']]]],
  ] })
  const stackShape = {
    format: 'portable-await-function/1', initial: null, helper: null,
    instructions: [['push', left], ['getCell'], ['push', right], ['-'], ['-'], ['return']],
    cleanup: [['getCell'], ['observe']],
  }
  assert.deepEqual(stack, stackShape)
  const suspension = lowerPause('export async function run(cell) { try { return ' + left +
    " - (cell - await pause('delta')); } finally { observe(cell); } }", { functionPort: true })
  stackShape.instructions[2] = ['await', 'delta']
  assert.deepEqual(suspension, stackShape)
  for (const input of [-9, 0, 3, 19]) {
    const expected = { result: { kind: 'return', value: left - (input - right) }, observations: [input] }
    assert.deepEqual(runValuesFunction(tree, input), expected)
    assert.deepEqual(runStackFunction(stack, input), expected)
    const paused = startPauseFunction(suspension, input)
    assert.equal(paused.kind, 'pause')
    assert(!Object.hasOwn(paused, 'observations'))
    const response = { kind: 'resolve', step: paused.step, value: right }
    const checkpoint = JSON.parse(JSON.stringify(paused.checkpoint))
    // No sink appears in this interface. These are two reconstructions,
    // not evidence of external publication or replay-safe storage.
    assert.deepEqual(resumePauseFunction(suspension, checkpoint, response), expected)
    assert.deepEqual(resumePauseFunction(suspension, checkpoint, response), expected)
  }
}
console.log('3 emitted tree/stack/pause witnesses; 12 input controls and repeated pure tape reconstructions passed')
