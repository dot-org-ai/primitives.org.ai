import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [wire, modules, values] = process.argv.slice(2)
assert(wire && modules && values, 'Pass pinned wire, Module, and values worktrees')
const importAt = (dir, file) => import(pathToFileURL(resolve(dir, file)))
const rpcRoot = 'experiments/durable-follow-up/'
const requireFromWire = createRequire(resolve(wire, 'package.json'))
const { RpcTarget, newHttpBatchRpcResponse } = await import(pathToFileURL(requireFromWire.resolve('capnweb')))
const { RPC } = await importAt(wire, 'src/index.ts')
const { http } = await importAt(wire, 'src/transports.ts')
const { createLinkedFunctionComposition, linkedCompositionFormat } = await importAt(wire, rpcRoot + 'linked-function-composition.mjs')
const { compileStaticGraph } = await importAt(modules, rpcRoot + 'static-esm-graph.mjs')
const { runLinkedModuleEnvelope, lowerLinkedModuleEnvelope } = await importAt(modules, rpcRoot + 'linked-module-envelope.mjs')
const { lowerValues, runValuesFunction } = await importAt(values, rpcRoot + 'portable-values.mjs')

// Independent authored variant uses renamed aliases, a different lexical value,
// a non-commutative Function, and observations different from both result ports.
const fixture = {
  './owner.js': 'export let score = 14; await pause(1); score = 12;',
  './side.js': 'export const ready = 2; observe(ready);',
  './main.js': "import { score as reading } from './owner.js'; import { ready } from './side.js'; observe(reading); observe(ready);",
}
const lower = (src) => lowerLinkedModuleEnvelope(compileStaticGraph(src, './main.js', { asyncDag: 'queued', namespaces: true }))
const module = lower(fixture)
const rejected = lower({ ...fixture, './owner.js': fixture['./owner.js'].replace('pause(1)', 'pause(0)') })
const fn = lowerValues('export function run(input) { observe(77); return 20 - input; }', { functionPort: true })
const exportRead = { module: './owner.js', export: 'score', cell: './owner.js:score', type: 'number' }
const calls = []
const compose = createLinkedFunctionComposition({
  entries: [module, rejected], fn, exportRead,
  runModule(...args) { calls.push('module'); return runLinkedModuleEnvelope(...args) },
  runFunction(...args) { calls.push('function'); return runValuesFunction(...args) },
})
const binding = { exportRead, parameter: 'input', type: 'number' }
const envelope = (module) => ({ format: linkedCompositionFormat, scope: 'linked-function-fixture', fn, binding, module })
const accepted = {
  completion: ['function', 'return', 8],
  trace: [
    ['module.observe', './side.js', 2], ['module.observe', './main.js', 12],
    ['module.observe', './main.js', 2], ['module.output', './owner.js:score', 12],
    ['function.input', 'input', 12], ['function.observe', 77], ['function.return', 8],
  ],
}
let batches = 0
class Endpoint extends RpcTarget {
  run(version, plan) { return compose.run(version, plan) }
}
const endpoint = new Endpoint()
const saved = globalThis.fetch
globalThis.fetch = (url, init) => {
  assert.equal(String(url), 'https://fixture.invalid/audit-linked-function')
  batches++
  return newHttpBatchRpcResponse(new Request(url, init), endpoint)
}
try {
  const rpc = RPC(http('https://fixture.invalid/audit-linked-function'))
  const bad = structuredClone(envelope(module))
  bad.binding.exportRead.type = 'string'
  const results = await Promise.allSettled([
    rpc.run(linkedCompositionFormat, bad), rpc.run(linkedCompositionFormat, envelope(module)),
    rpc.run(linkedCompositionFormat, envelope(rejected)),
  ])
  assert.equal(batches, 1)
  assert.match(String(results[0].reason), /unapproved explicit port/)
  assert.deepEqual(results[1], { status: 'fulfilled', value: accepted })
  assert.deepEqual(results[2], { status: 'fulfilled', value: {
    completion: ['module', 'FixtureRejection'], trace: [['module.observe', './side.js', 2]],
  } })
  assert.deepEqual(calls, ['module', 'function', 'module'])
} finally {
  globalThis.fetch = saved
}
console.log('Independent alternate wire composition, malformed typed port, and rejected Module passed')
