import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const [worktree] = process.argv.slice(2)
assert(worktree, 'Pass the pinned SCC worktree')
const load = (name) => import(pathToFileURL(resolve(worktree, 'experiments', 'durable-follow-up', name)))
const { compileStaticGraph, runAsyncGraph } = await load('static-esm-graph.mjs')
const { lowerLinkedModuleEnvelope, runLinkedModuleEnvelope } = await load('linked-module-envelope.mjs')

// The watcher now makes source-order DFS discover PEER before CORE.
// CORE is consequently the first executing member and suspends before PEER.
const src = {
  './entry.js': "import * as view from './watcher.js'; import { count } from './core.js'; import { ready } from './sibling.js'; observe(count);",
  './core.js': "import { pair } from './peer.js'; export let count = 1; observe(count); await pause(1); count = 8; observe(count);",
  './peer.js': "import { count } from './core.js'; export const pair = 2; observe(pair);",
  './watcher.js': "import { pair } from './peer.js'; observe(pair);",
  './sibling.js': 'export const ready = 4; observe(ready);',
}
const expected = { status: 'ok', trace: [
  ['./core.js', 1], ['./sibling.js', 4], ['./core.js', 8], ['./peer.js', 2], ['./watcher.js', 2], ['./entry.js', 8],
] }
const old = compileStaticGraph(src, './entry.js', { asyncDag: 'paired-cycle', namespaces: true })
const linked = lowerLinkedModuleEnvelope(old)
assert.deepEqual(runAsyncGraph(old), expected)
assert.deepEqual(runLinkedModuleEnvelope(linked), expected)
const dir = mkdtempSync(join(tmpdir(), 'paired-root-audit-'))
try {
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}')
  for (const [name, body] of Object.entries(src)) writeFileSync(join(dir, name.slice(2)), body)
  writeFileSync(join(dir, 'native.mjs'), 'const trace = []; globalThis.observe = (v) => trace.push(v); globalThis.pause = () => Promise.resolve(); await import("./entry.js"); console.log(JSON.stringify(trace));')
  const actual = JSON.parse(execFileSync('node', ['--max-old-space-size=32', join(dir, 'native.mjs')], {
    timeout: 2000, maxBuffer: 8192, env: { PATH: process.env.PATH },
  }))
  assert.deepEqual(actual, expected.trace.map(([, value]) => value))
} finally { rmSync(dir, { recursive: true, force: true }) }
console.log('Reordered first discovery changes CycleRoot; native, prior and linked runners agree')
