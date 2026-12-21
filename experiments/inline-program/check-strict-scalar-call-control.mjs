import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = resolve(process.argv[2], 'experiments/durable-follow-up')
const load = name => import(pathToFileURL(resolve(dir, name)))
const { compileNamespaceSourceMapping } = await load('linked-source-manifest.mjs')
const { createLinkedModuleStepper } = await load('linked-module-envelope.mjs')
const entry = './entry.mjs'
const sources = Object.fromEntries(['entry', 'side'].map(name => ['./' + name + '.mjs',
  readFileSync(resolve(dir, 'lexical-callable-fixtures/typed-caller', name + '.mjs'), 'utf8')]))
const variant = condition => ({
  ...sources, [entry]: sources[entry].replace('absent(n + 3) === null', condition),
})
const source = variant('decide(n + 0) === false')
const { envelope } = compileNamespaceSourceMapping(source, entry)
const key = 'eligible'
const machine = createLinkedModuleStepper(envelope, {exportRead: {module: entry, export: key, type: 'boolean', cell: entry + ':' + key}})
while (machine.step()) { /* bounded fixture */ }
const trace = [9]
const decide = n => { trace.push(n); return n < 2 }
const absent = n => { trace.push(n); return null }
const combined = n => decide(n + 0) === false ? decide(n + 0) === false : false
trace.push(combined(1))
trace.push(combined(2))
absent(0)
const eligible = combined(2)
assert.deepEqual(machine.result().trace.map(([, value]) => value), trace)
assert.equal(machine.result().output.value, eligible)
assert.equal(eligible, true)
assert.equal(false === null, false)
assert.throws(() => compileNamespaceSourceMapping(variant('decide(n + 3) === null'), entry), /typed Boolean or null result/)
console.log('Boolean guard selects native arm; null comparison is explicitly outside this typed profile')
