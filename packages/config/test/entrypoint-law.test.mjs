// Entrypoint law: every WorkerEntrypoint that offers an RPC API returns it from open(). A service
// binding has its own connect(), which opens a TCP socket and hides an RPC method of that name.
// `pnpm verify:entrypoints` calls the built classes over real service bindings.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { entrypoints, entrypointsIn, files, isService, root, violations } from './entrypoints.mjs'

test('every service entrypoint can be opened over a service binding', () => {
  const services = entrypoints.filter(isService).map(({ name }) => name)
  assert.ok(services.includes('DatabaseService'), 'package entrypoints not found')
  assert.deepEqual(entrypoints.flatMap(violations), [])
})

test('no package tells callers to use connect() on a binding', () => {
  const found = files.filter((path) =>
    /\benv\.[A-Z][A-Z0-9_]*\.connect\(/.test(readFileSync(root + path, 'utf8'))
  )
  assert.deepEqual(found, [])
})

test('each kind of violation is recognised', () => {
  const check = (body, parent = 'WorkerEntrypoint<Env>') =>
    entrypointsIn('demo/src/worker.ts', `export class Demo extends ${parent} { ${body} }`).flatMap(
      violations
    )
  const deprecated = '\n/** @deprecated Use open() */\nconnect() { return this.open() }'

  assert.deepEqual(check(`open() {} ${deprecated}`), [])
  assert.deepEqual(check('fetch() {} private helper() {} #secret() {}'), [])
  assert.deepEqual(check('connect() {}', 'RpcTarget'), [])
  assert.equal(check(deprecated).length, 1)
  assert.equal(check('open() {} connect() {}').length, 1)
  assert.equal(check('list() {}', 'cloudflare.WorkerEntrypoint').length, 1)
  assert.equal(check('open() {} alarm() {}').length, 1)
})
