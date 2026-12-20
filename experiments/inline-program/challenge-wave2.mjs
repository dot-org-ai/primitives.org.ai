import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const [values, modules] = process.argv.slice(2)
if (!values || !modules) throw Error('Usage: bun challenge-wave2.mjs /path/to/portable-values.mjs /path/to/static-esm-graph.mjs')
const { lowerValues, runValues } = await import(pathToFileURL(resolve(values)))
const { compileStaticGraph, runAsyncGraph } = await import(pathToFileURL(resolve(modules)))
const run = (body) => runValues(lowerValues('export function run() { ' + body + ' }'))
for (const [fixture, expected] of [
 ['return undefined;', undefined],
 ['try { { let a = a; } } catch (e) { return 7; } return 8;', 7],
 ['const make = (x) => { return () => { x = x + 1; return x; }; }; const a = make(1); const b = make(8); b(); a(); return a() * 10 + b();', 40],
]) assert.deepEqual(run(fixture), { kind: 'return', value: expected })
const makeGraph = (outcome) => ({
 './root.js': "import { a } from './left.js'; import { b } from './right.js'; observe(a); observe(b);",
 './left.js': "import { s } from './shared.js'; observe(s); export let a = 3;",
 './right.js': "import { s } from './shared.js'; observe(s); export let b = 4;",
 './shared.js': "observe(1); await pause(" + outcome + "); export let s = 2;",
})
const runAsync = (graph) => runAsyncGraph(compileStaticGraph(graph, './root.js', { asyncDag: true }))
assert.deepEqual(runAsync(makeGraph(1)), { status: 'ok',
  trace: [['./shared.js', 1], ['./left.js', 2], ['./right.js', 2], ['./root.js', 3], ['./root.js', 4]] })
assert.deepEqual(runAsync(makeGraph(0)), { status: 'FixtureRejection', trace: [['./shared.js', 1]] })
const invalid = compileStaticGraph(makeGraph(1), './root.js', { asyncDag: true })
invalid.modules.at(-1).steps.push(['unknown'])
assert.throws(() => runAsyncGraph(invalid))
console.log('Wave 2 passed exact values regressions, isolated closure cells, async shared suspension and rejection, and late opcode validation')
