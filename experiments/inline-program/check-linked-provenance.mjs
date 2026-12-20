import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [fixturePath, linkerPath, envelopePath, valuesPath] = process.argv.slice(2)
assert(fixturePath && linkerPath && envelopePath && valuesPath, 'Provide fixture, linker, envelope and Function paths')
const foreign = (path) => import(pathToFileURL(resolve(path)))
const { compileStaticGraph, runAsyncGraph } = await foreign(linkerPath)
const { lowerLinkedModuleEnvelope, runLinkedModuleEnvelope } = await foreign(envelopePath)
const { lowerValues, runValuesFunction } = await foreign(valuesPath)
const { entry, javascript } = JSON.parse(readFileSync(fixturePath, 'utf8'))
const baseline = compileStaticGraph(javascript, entry, { asyncDag: 'queued', namespaces: true })

const count = './state.js:count', ready = './sibling.js:ready'
function checkProvenance(plan) {
  // Independent authored expectation for the exact fixture, not a runtime
  // read from the observation log. Every source/target ID is intentional.
  assert.equal(plan.format, 'portable-linked-module/1')
  assert.equal(plan.entry, './entry.js')
  const { modules } = plan
  assert.deepEqual(modules.map((m) => m.url), ['./entry.js', './sibling.js', './state.js'])
  const [root, sibling, state] = modules
  assert.deepEqual(root.requests, ['./state.js', './sibling.js'])
  assert.deepEqual(root.cells, [])
  assert.deepEqual(root.aliases, [['live', count], ['ready', ready]])
  assert.deepEqual(root.steps, [['observe', ['cell', count]], ['observe', ['cell', count]], ['observe', ['cell', ready]]])
  for (const m of [state, sibling]) {
    assert.deepEqual(m.requests, [])
    assert.deepEqual(m.aliases, [])
    assert.deepEqual(m.namespaces, [])
  }
  assert.deepEqual(state.cells, [[count, true]])
  assert.deepEqual(sibling.cells, [[ready, false]])
  assert.deepEqual(state.exports, [['count', count]])
  assert.deepEqual(sibling.exports, [['ready', ready]])
  assert.deepEqual(state.steps, [
    ['init', count, ['number', 1]], ['observe', ['cell', count]],
    ['pause', 1], ['write', count, ['number', 8]], ['observe', ['cell', count]],
  ])
  assert.deepEqual(sibling.steps, [['init', ready, ['number', 3]], ['observe', ['cell', ready]]])
  // This known fixture's abstract state proof: admitted success executes
  // the single initializer and single post-pause update of the exported cell.
  // This is an oracle independent of the Module export port.
  return { exportName: 'count', cell: count, type: 'bounded-int', expectedValue: state.steps[3][2][1] }
}

const linked = lowerLinkedModuleEnvelope(baseline)
const expected = [['./state.js', 1], ['./sibling.js', 3], ['./state.js', 8],
  ['./entry.js', 8], ['./entry.js', 8], ['./entry.js', 3]]
assert.deepEqual(runAsyncGraph(baseline), { status: 'ok', trace: expected })
assert.deepEqual(runLinkedModuleEnvelope(linked), { status: 'ok', trace: expected })
const exportExpectation = checkProvenance(linked)
const descriptor = { module: './state.js', export: 'count', cell: count, type: 'number' }
const actual = runLinkedModuleEnvelope(linked, { exportRead: descriptor })
assert.deepEqual(actual, { status: 'ok', trace: expected, output: { ...descriptor, value: exportExpectation.expectedValue } })
assert.throws(() => runLinkedModuleEnvelope(linked, { exportRead: { ...descriptor, cell: ready } }), /provenance mismatch/)
const forged = structuredClone(linked)
forged.modules[0].aliases[0][1] = ready
assert.throws(() => checkProvenance(forged))

const fn = lowerValues('export function run(input) { observe(99); return input + 2; }', { functionPort: true })
function bindExpectedExport(output, binding) {
  assert.deepEqual(binding, { from: 'count', to: fn.parameter, type: 'bounded-int' })
  assert.equal(output.exportName, binding.from)
  assert.equal(output.cell, count)
  assert.equal(output.type, binding.type)
  assert(Number.isSafeInteger(output.expectedValue) && output.expectedValue >= 0 && output.expectedValue <= 99)
  return runValuesFunction(fn, output.expectedValue)
}
const binding = { from: 'count', to: 'input', type: 'bounded-int' }
assert.deepEqual(bindExpectedExport({ ...exportExpectation, expectedValue: actual.output.value }, binding), {
  result: { kind: 'return', value: 10 }, observations: [99],
})
assert.throws(() => bindExpectedExport({ ...exportExpectation, cell: ready }, binding))
assert.throws(() => bindExpectedExport({ ...exportExpectation, expectedValue: '8' }, binding))
assert.throws(() => bindExpectedExport(exportExpectation, { ...binding, to: 'observe' }))
console.log('Canonical alias provenance, typed input binding and separate observations checked; actual Module export port feeds Function separately from both trace channels')
