// Adapter law (R16): packages depend on a transport port. Only <pkg>/src/transports/rpc.ts may
// import rpc.do, and only the compatibility entry <pkg>/src/client.ts may import that adapter.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = fileURLToPath(new URL('../../', import.meta.url))

const importsOf = (source) =>
  ts.preProcessFile(source, true, true).importedFiles.map((file) => file.fileName)

function violation(path, specifier) {
  const file = path.replace(/^[^/]+\/src\//, '').replace(/\.[^.]+$/, '')
  if (/^rpc\.do(\/|$)/.test(specifier) && file !== 'transports/rpc') {
    return `${path} imports ${specifier}`
  }
  if (/(^|\/)transports\/rpc(\.[jt]s)?$/.test(specifier) && file !== 'client') {
    return `${path} imports ${specifier}`
  }
}

const sources = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap(({ name }) => {
    try {
      return readdirSync(`${root}${name}/src`, { recursive: true }).map((f) => `${name}/src/${f}`)
    } catch (error) {
      if (error.code === 'ENOENT') return []
      throw error
    }
  })
  .filter((path) => /\.[cm]?[jt]sx?$/.test(path) && !/\.(test|spec)\./.test(path))

test('only transport adapters import rpc.do', () => {
  assert.ok(sources.includes('digital-tools/src/transports/rpc.ts'), 'package sources not found')
  const found = sources.flatMap((path) =>
    importsOf(readFileSync(root + path, 'utf8')).flatMap((name) => violation(path, name) ?? [])
  )
  assert.deepEqual(found, [])
})

test('every import form is recognised', () => {
  for (const source of [
    "import { RPC } from 'rpc.do'",
    "import type { RPCProxy } from 'rpc.do'",
    "export { http } from 'rpc.do/transports'",
    "const rpc = await import('rpc.do')",
    "const rpc = require('rpc.do')",
    "type Proxy = import('rpc.do').RPCProxy<object>",
    "export { rpcTransport } from './transports/rpc.js'",
  ]) {
    const [specifier] = importsOf(source)
    assert.ok(specifier && violation('demo/src/index.ts', specifier), source)
  }
  assert.equal(violation('demo/src/transports/rpc.ts', 'rpc.do'), undefined)
  assert.equal(violation('demo/src/client.ts', './transports/rpc.js'), undefined)
  assert.ok(violation('demo/src/client.ts', 'rpc.do'))
})
