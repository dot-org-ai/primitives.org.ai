import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { grant } from './grant.mjs'
import example from './example.json' with { type: 'json' }
import { expand } from './contract.mjs'

test('one durable grant per tenant and payment, with current authority on every retry', () => {
  const db = new DatabaseSync(':memory:')
  try {
    const payment = { tenant: 'A', actorTenant: 'A', authorized: true, payment: 'P', settled: true }
    const receipt = { tenant: 'A', payment: 'P' }
    const send = (edits = {}) => grant(db, { ...payment, ...edits })
    assert.deepEqual(send({ settled: false }), { status: 'deny' })
    assert.deepEqual(send({ actorTenant: 'B' }), { status: 'deny' })
    assert.deepEqual(send(), { status: 'insert', receipt })
    assert.deepEqual(send({ authorized: false }), { status: 'deny' })
    assert.deepEqual(send({ authorized: 'true' }), { status: 'deny' })
    assert.deepEqual(send({ settled: false }), { status: 'deny' })
    assert.deepEqual(send(), { status: 'reuse', receipt })
    assert.equal(send({ tenant: 'B', actorTenant: 'B' }).status, 'insert')
    assert.equal(send({ payment: 'P2' }).status, 'insert')
    assert.throws(() => send({ payment: '' }), /Invalid key/)
    assert.deepEqual(
      db
        .prepare('SELECT tenant,payment FROM grants ORDER BY tenant,payment')
        .all()
        .map((r) => ({ ...r })),
      [receipt, { tenant: 'A', payment: 'P2' }, { tenant: 'B', payment: 'P' }]
    )
  } finally {
    db.close()
  }
})

test('lost acknowledgements survive a real process exit on either side of commit', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'grant-run-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'test.sqlite')
  const revision = expand(example).revision
  const call = (fault, pin = revision) =>
    spawnSync(process.execPath, ['run.mjs', file], {
      input: JSON.stringify({
        source: example,
        revision: pin,
        op: 'Entitlement.grant',
        input: { tenant: 'A', payment: 'P', actorTenant: 'A', authorized: true, settled: true },
        fault,
      }),
      encoding: 'utf8',
      cwd: fileURLToPath(new URL('.', import.meta.url)),
    })
  const count = () => {
    const reader = new DatabaseSync(file, { readOnly: true })
    try {
      return reader.prepare('SELECT count(*) AS n FROM grants').get().n
    } finally {
      reader.close()
    }
  }
  assert.equal(call('before-commit').status, 75)
  assert.equal(count(), 0)
  assert.equal(call(undefined, 'unapproved').status, 1)
  assert.equal(count(), 0)
  const lost = call('after-commit')
  assert.equal(lost.status, 76)
  assert.equal(lost.stdout, '')
  assert.equal(count(), 1)
  assert.deepEqual(JSON.parse(call().stdout), {
    revision,
    result: { status: 'reuse', receipt: { tenant: 'A', payment: 'P' } },
  })
  assert.equal(count(), 1)
})
