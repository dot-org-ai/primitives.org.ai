import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const [modules, values] = process.argv.slice(2)
if (!modules || !values) throw Error('Usage: bun challenge-wave1.mjs /path/to/static-esm-graph.mjs /path/to/portable-values.mjs')
const { compileStaticGraph, runStaticGraph } = await import(pathToFileURL(resolve(modules)))
const { lowerValues, runValues } = await import(pathToFileURL(resolve(values)))
const graph = {
  './main.js': "import { state } from './other.js'; observe(state); export let later = 8;",
  './other.js': "import { later } from './main.js'; export let state = 4; observe(state); observe(later);",
}
assert.deepEqual(runStaticGraph(compileStaticGraph(graph, './main.js')),
  { status: 'ReferenceError', trace: [['./other.js', 4]] })
const c = compileStaticGraph(graph, './main.js')
c.modules.at(-1).steps.push(['unimplemented'])
assert.throws(() => runStaticGraph(c))

assert.deepEqual(runValues(lowerValues('export function run() { let x = 0; (false && (x = 1)); { let x = 5; x = 7; } return x; }')),
  { kind: 'return', value: 0 })
const mismatch = runValues(lowerValues('export function run() { try { { let a = a; } } catch (error) { return 7; } return 8; }'))
assert.deepEqual(mismatch, { kind: 'ReferenceError', value: undefined })
assert.equal((() => { try { { let a = a; } } catch (error) { return 7; } return 8; })(), 7)
assert.equal(runValues(lowerValues('export function run() { return undefined; }')).kind, 'ReferenceError')
console.log('Independent static graph TDZ prefix and artifact rejection passed; two accepted-source values divergences reproduced')
