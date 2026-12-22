// Static composition checks against the two actual Builder declarations.
// No requests, publisher data or runtime storage are involved.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { collapse, edit, expand } from '../implicit/contract.mjs'
import { compose } from './compile.mjs'
import catalog from './catalog.json' with { type: 'json' }

const root = resolve(process.env.SB, 'spec/examples/first-five')
const read = (name) => JSON.parse(readFileSync(resolve(root, name + '.json'), 'utf8'))
const npm = read('composition/npm')
const gleif = read('composition/gleif')
const decisions = read('sources/selection')
const id = 'Record.select'
const first = compose(npm, decisions)
const second = compose(gleif, decisions)
const use = first.contract.uses[id]
assert.deepEqual(collapse(first.contract), npm)
assert.equal(use.origins.provider, 'selection@1/Record.select')
assert.equal(second.contract.uses[id].origins.provider, id)
assert.deepEqual(edit(first.contract, id, 'provider', 'gleif'), gleif)
assert.equal(first.program[1], 1)
assert.equal(second.program[1], 2)
assert.deepEqual(first.program.slice(2), second.program.slice(2))
assert.notEqual(first.contract.revision, second.contract.revision)
assert.deepEqual(first.plan, second.plan)

const explicit = edit(first.contract, id, 'provider', 'npm')
const changed = structuredClone(catalog)
changed.operations[id].defaults.provider = 'gleif'
const follows = compose(npm, decisions, changed)
const pinned = compose(explicit, decisions, changed)
assert.equal(pinned.contract.uses[id].origins.provider, id)
assert.notEqual(pinned.contract.revision, first.contract.revision)
assert.deepEqual(pinned.program, first.program)
assert.deepEqual(follows.program, second.program)
assert.notEqual(follows.contract.revision, second.contract.revision)
const reset = edit(pinned.contract, id, 'provider', undefined)
assert.deepEqual(reset, npm)
assert.deepEqual(compose(reset, decisions, changed), follows)
assert.deepEqual(compose(npm, decisions), first)
const weak = edit(first.contract, id, 'originalReceipt', false)
assert.throws(() => compose(weak, decisions), /Weakened Record.select.originalReceipt/)
const optional = structuredClone(catalog)
optional.operations[id].requires.validKey = false
assert.throws(
  () => compose(edit(expand(npm, optional), id, 'validKey', true), decisions, optional),
  /Weakened Record.select.validKey/
)
assert.throws(
  () => compose(edit(first.contract, id, 'provider', 'usgs'), decisions),
  /unsupported composition/
)
assert.throws(
  () => compose({ Record: { ...npm.Record, 'select(key)': 'Selection' } }, decisions),
  /duplicate use/
)
assert.throws(
  () => compose({ Record: { 'lookup(id)': 'Selection' } }, decisions),
  /Unknown operation/
)
console.log(
  'PASS inspect, edit, inheritance, reset, conflict, caller obligations, binding and signature checks'
)
