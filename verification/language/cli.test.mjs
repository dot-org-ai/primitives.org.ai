import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function cli(status, ...args) {
  const run = spawnSync(process.execPath, ['--import', 'tsx', 'cli.mjs', ...args], {
    cwd: new URL('.', import.meta.url),
    encoding: 'utf8',
    timeout: 15000,
  })
  assert.equal(run.status, status, run.stderr || run.stdout)
  return run.stdout + run.stderr
}

test('overview and drill-down describe modules, shared work and unresolved needs', () => {
  assert.match(cli(0, 'overview', 'held-out'), /Poster.fulfill/)
  assert.match(
    cli(0, 'explain', 'Poster.fulfill', 'held-out'),
    /PrintJob.prepare → Poster.handOver/
  )
  assert.match(cli(2, 'explain', 'Poster.unknown', 'held-out'), /missing/)
  const blocked = JSON.parse(cli(2, 'plan', 'Desk.fulfill', 'examples/desk.mdx'))
  assert.ok(blocked.pending.some((item) => item.path.at(-1) === 'Lead.qualify'))
  assert.equal(blocked.plan, undefined)
})

test('CLI compares against a pin and rejects lossy evidence or a different plan', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'capability-replay-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'evidence.json')
  const root = 'PrintJob.prepare'
  const { revision } = JSON.parse(cli(0, 'plan', root, 'held-out'))
  const replay = (status, approved = revision) =>
    cli(status, 'replay', root, approved, path, 'held-out')
  const observations = [
    { id: root + '.returned', actual: true },
    { id: root + '.readyForPickup', actual: true },
  ]
  writeFileSync(path, JSON.stringify({ revision, observations }))
  assert.equal(JSON.parse(replay(0)).attested, false)
  assert.match(replay(1, 'wrong'), /approved/)
  writeFileSync(path, JSON.stringify({ revision, observations: [] }))
  assert.equal(JSON.parse(replay(2)).status, 'inconclusive')
  writeFileSync(
    path,
    JSON.stringify({ revision, observations }).replace('true', '1.00000000000000001')
  )
  assert.match(replay(1), /integer/)
  observations[1].actual = false
  writeFileSync(path, JSON.stringify({ revision, observations }))
  assert.equal(JSON.parse(replay(1)).status, 'fail')
})
