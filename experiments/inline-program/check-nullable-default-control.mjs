import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = resolve(process.argv[2], 'experiments/durable-follow-up')
const entry = './entry.mjs'
const { compileNamespaceSourceMapping } = await import(pathToFileURL(resolve(dir, 'linked-source-manifest.mjs')))
const { createLinkedModuleStepper } =
  await import(pathToFileURL(resolve(dir, 'linked-module-envelope.mjs')))
const sources = Object.fromEntries(['entry', 'side'].map(name => ['./' + name + '.mjs',
  readFileSync(resolve(dir, 'lexical-callable-fixtures/nullable-default', name + '.mjs'), 'utf8')]))
sources[entry] = sources[entry].replace('b = true', 'b = false')
  .replace('export const latest = undef(0)', 'export const latest = undef(1)')
const { envelope } = compileNamespaceSourceMapping(sources, entry)
const machine = createLinkedModuleStepper(envelope, {
  exportRead: { module: entry, export: 'latest', type: 'number', cell: entry + ':latest' },
})
const signals = []
for (let row; (row = machine.step());) signals.push(...row.signals)
const native = (b = false) => b === null ? 17 : b === false ? 27 : b === true ? 37 : 47
assert.deepEqual(machine.result().trace.map(([, value]) => value),
  [9, 2, native(), 2, native(null), 2, native(false), 2, native(0), 2])
assert.equal(machine.result().output.value, native(void 0))
const calls = signals.filter(signal => signal.kind === 'bounded-ordinary-call')
assert.deepEqual(calls.map(call => call.events.find(([op]) => op === 'argument-tuple')[2]),
  [[7], [7, null], [7, false], [7, 0], [7]])
assert.deepEqual(calls.map(call => call.events.filter(([op]) => op === 'default-parameter').map(([, , , value]) => value)),
  [[false], [], [], [], [false]])
console.log('Matched results distinguish explicit false from false reached by default')
