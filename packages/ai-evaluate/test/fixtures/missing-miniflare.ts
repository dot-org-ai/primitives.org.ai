/**
 * Fixture for test/node.test.ts ("miniflare availability"): run the local
 * runtime in a process where `miniflare` cannot be resolved, as when the
 * optional dependency was skipped at install time. Prints the two
 * `evaluate()` results (shared runtime, then an explicit `createLocalRuntime`)
 * as a JSON report on its last stdout line.
 *
 * Spawned as `node --import tsx <this file>`.
 */

import { register, syncBuiltinESMExports } from 'node:module'
import zlib from 'node:zlib'

if (process.env['NODE_VERSION_SHOWN']) {
  const versions = { ...process.versions, node: process.env['NODE_VERSION_SHOWN'] }
  Object.defineProperty(process, 'versions', { value: versions })
}
if (process.env['MINIFLARE_FAILURE'] === 'no-zstd') {
  // As in Node before 22.15 and 23.8
  for (const name of Object.keys(zlib)) if (/zstd/i.test(name)) Reflect.deleteProperty(zlib, name)
  syncBuiltinESMExports()
}
register('./hide-miniflare-hooks.mjs', import.meta.url)

const { evaluate, createLocalRuntime, dispose, MINIFLARE_UNAVAILABLE_ERROR } = await import(
  '../../src/node.js'
)

const shared = await evaluate({ script: 'return 1 + 1' })
const runtime = createLocalRuntime()
const explicit = await runtime.evaluate({ script: 'return 1 + 1' })
// A failed start is not a host: there is nothing to release
await runtime.dispose()
await dispose()

console.log(JSON.stringify({ shared, explicit, message: MINIFLARE_UNAVAILABLE_ERROR }))
