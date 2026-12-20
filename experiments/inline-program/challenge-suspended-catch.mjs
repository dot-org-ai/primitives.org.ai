import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

assert(process.argv[2], 'Provide pinned portable-pause.mjs')
const { lowerPause, startPauseFunction, resumePauseFunction } = await import(pathToFileURL(resolve(process.argv[2])))
const source = "export async function run(cell) { try { throw await pause('body'); } catch { observe(cell + 10); cell = cell + await pause('handler'); return cell + 20; } finally { observe(cell + 30); await pause('cleanup'); } }"
const plan = lowerPause(source, { functionPort: true })
async function compare(failCleanup) {
  const plans = { body: 2, handler: 7, cleanup: 4 }
  const nativeOrder = [], observations = []
  const observe = (value) => observations.push(value)
  const pause = async (label) => {
    nativeOrder.push(label)
    if (failCleanup && label === 'cleanup') throw 'cleanup failed'
    return plans[label]
  }
  async function native(cell) {
    try { throw await pause('body') }
    catch { observe(cell + 10); cell = cell + await pause('handler'); return cell + 20 }
    finally { observe(cell + 30); await pause('cleanup') }
  }
  let result
  try { result = { kind: 'return', value: await native(1) } }
  catch (value) { result = { kind: 'throw', value } }
  let current = startPauseFunction(plan, 1)
  const actualOrder = []
  while (current.kind === 'pause') {
    const { label, step, checkpoint } = current
    assert(!Object.hasOwn(current, 'observations'))
    assert(actualOrder.length < 3, 'unexpected extra pause')
    actualOrder.push(label)
    current = resumePauseFunction(plan, JSON.parse(JSON.stringify(checkpoint)),
      failCleanup && label === 'cleanup' ? { kind: 'reject', step, value: 'cleanup failed' } :
        { kind: 'resolve', step, value: plans[label] })
  }
  assert.deepEqual(actualOrder, ['body', 'handler', 'cleanup'])
  assert.deepEqual(actualOrder, nativeOrder)
  assert.deepEqual(current, { result, observations })
  assert.deepEqual(observations, [11, 38])
}
await compare(false)
await compare(true)
console.log('Independent three-pause semantic-order control: catch capture, cleanup, and overridden return match native')
