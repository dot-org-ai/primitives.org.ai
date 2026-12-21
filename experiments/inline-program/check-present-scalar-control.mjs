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
  readFileSync(resolve(dir, 'lexical-callable-fixtures/scalar-result', name + '.mjs'), 'utf8')]))
const { envelope } = compileNamespaceSourceMapping(sources, entry)
const cell = entry + ':latest'
for (const type of ['null', 'number']) {
  const machine = createLinkedModuleStepper(envelope, {exportRead: {module: entry, export: 'latest', type, cell}})
  const contents = () => machine.snapshot().cells.find(record => record.id === cell).contents
  assert.deepEqual(contents(), {kind: 'uninitialized'})
  assert.throws(() => machine.result(), /queued jobs or suspended owners/)
  while (machine.step()) { /* bounded local fixture */ }
  const expected = {kind: 'null', value: null}
  assert.deepEqual(contents(), expected)
  if (type === 'number') assert.throws(() => machine.result(), /scalar type mismatch/)
  else {
    const result = machine.result()
    assert(Object.hasOwn(result, 'output'))
    assert(Object.hasOwn(result.output, 'value'))
    assert.equal(result.output.value, null)
  }
}
console.log('Same null cell is uninitialized before evaluation, exact present null on success, and never a numeric success')
