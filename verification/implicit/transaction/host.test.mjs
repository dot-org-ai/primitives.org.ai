import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { runTransaction } from './host.mjs'
import { prepareLedger } from '../grant.mjs'
import { expand } from '../contract.mjs'
import source from '../example.json' with { type: 'json' }

const revision = expand(source).revision
const payment = { tenant: 'A', payment: 'P', actorTenant: 'A', authorized: true, settled: true }
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'implicit-transaction-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const file = join(dir, 'ledger.sqlite')
  function send(input = payment, fault, lean = process.env.LEAN ?? 'lean') {
    return spawnSync(process.execPath, ['run.mjs', file, '--transaction'], {
      cwd: new URL('../', import.meta.url),
      env: { PATH: process.env.PATH, LEAN: lean },
      encoding: 'utf8',
      timeout: 20000,
      input: JSON.stringify({ source, revision, op: 'Entitlement.grant', input, fault }),
    })
  }
  function rows() {
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      return db
        .prepare('SELECT tenant,payment FROM grants ORDER BY tenant,payment')
        .all()
        .map((row) => ({ ...row }))
    } finally {
      db.close()
    }
  }
  return { send, rows }
}

test('the selected transaction requires Lean and never substitutes the Node implementation', (t) => {
  const { send } = setup(t)
  const attempt = send(payment, undefined, '/does-not-exist/lean')
  assert.notEqual(attempt.status, 0)
  assert.equal(attempt.stdout, '')
  assert.match(attempt.stderr, /ENOENT|Lean/)
})

test('the running program returns its own receipt and controls SQLite effects across process exits', (t) => {
  const { send, rows } = setup(t)
  const receipt = { tenant: 'A', payment: 'P' }
  const reply = (input, expected) => {
    const proc = send(input)
    assert.equal(proc.status, 0, proc.stderr)
    assert.deepEqual(JSON.parse(proc.stdout), { revision, result: expected })
  }
  const interrupt = (fault, code) => {
    const proc = send(payment, fault)
    assert.equal(proc.status, code, proc.stderr)
    assert.equal(proc.stdout, '')
  }
  reply({ ...payment, actorTenant: 'B' }, { status: 'deny' })
  reply({ ...payment, settled: 'true' }, { status: 'deny' })
  interrupt('before-commit', 75)
  assert.deepEqual(rows(), [])
  interrupt('after-commit', 76)
  assert.deepEqual(rows(), [receipt])
  reply(payment, { status: 'reuse', receipt })
  reply({ ...payment, authorized: false }, { status: 'deny' })
  const second = { tenant: 'B', payment: 'P' }
  reply({ ...payment, ...second, actorTenant: 'B' }, { status: 'insert', receipt: second })
  assert.deepEqual(rows(), [receipt, second])
})

test('a statement error rolls back the owned transaction and permits a fresh retry', async () => {
  const db = new DatabaseSync(':memory:')
  try {
    prepareLedger(db, payment)
    db.exec(
      "CREATE TRIGGER broken AFTER INSERT ON grants BEGIN SELECT RAISE(FAIL,'fixture failure'); END"
    )
    await assert.rejects(runTransaction(db, payment), /fixture failure/)
    assert.equal(db.isTransaction, false)
    assert.equal(db.prepare('SELECT count(*) AS n FROM grants').get().n, 0)
    db.exec('DROP TRIGGER broken')
    assert.equal((await runTransaction(db, payment)).status, 'insert')
    db.exec('BEGIN IMMEDIATE')
    await assert.rejects(runTransaction(db, payment), /private connection/)
    assert.equal(db.isTransaction, true)
    db.exec('ROLLBACK')
  } finally {
    db.close()
  }
})
