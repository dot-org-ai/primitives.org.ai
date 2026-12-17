import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const cwd = new URL('../', import.meta.url)
const temp = mkdtempSync(join(tmpdir(), 'digital-specs-replay-'))
after(() => rmSync(temp, { recursive: true, force: true }))

const claims = [{ id: 'price', expected: 319000 }]
const data = {
  claims,
  observations: [{ id: 'price', actual: 319000 }],
  staleControl: { claims, observations: [{ id: 'price', actual: 325000 }] },
}

function fixture(name, value) {
  const path = join(temp, name)
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value))
  return path
}

function run(exit, ...args) {
  const child = spawnSync(process.execPath, ['bin/replay.mjs', ...args], { cwd, encoding: 'utf8' })
  if (child.error) throw child.error
  assert.equal(child.status, exit, child.stderr || child.stdout)
  return child
}

test('replays a direct bundle in plain text and recomputes an unsigned JSON result', () => {
  const path = fixture('direct.json', { ...data, passed: false, attested: true, status: 'fail' })
  const { stdout, stderr } = run(0, path)
  assert.equal(stdout, 'PASS 1/1 checks  |  unsigned replay\n')
  assert.equal(stderr, '')
  assert.deepEqual(JSON.parse(run(0, path, '--json').stdout), {
    status: 'pass',
    passed: true,
    attested: false,
    checks: [{ id: 'price', expected: 319000, actual: 319000, status: 'pass' }],
  })
})

test('a nested report selects the stale control only on request and exits 1', () => {
  const path = fixture('report.json', { replay: data, status: 'pass' })
  assert.equal(JSON.parse(run(0, path, '--json').stdout).status, 'pass')
  const { stdout, stderr } = run(1, path, '--stale-control')
  assert.match(stdout, /^FAIL 0\/1 checks/)
  assert.match(stdout, /fail\s+"price"\s+expected\s+319000\s+observed\s+325000/)
  assert.equal(stderr, '')
  const result = JSON.parse(run(1, path, '--json', '--stale-control').stdout)
  assert.equal(result.status, 'fail')
  assert.equal(result.passed, false)
  assert.equal(result.attested, false)
  assert.equal(result.checks[0].actual, 325000)
})

test('valid missing evidence returns an inconclusive result with exit 2', () => {
  const path = fixture('empty.json', { claims, observations: [] })
  assert.match(run(2, path).stdout, /^INCONCLUSIVE 0\/1 checks.*\ninconclusive\s+"price"/)
  const { stdout, stderr } = run(2, path, '--json')
  assert.equal(stderr, '')
  assert.deepEqual(JSON.parse(stdout), {
    status: 'inconclusive',
    passed: false,
    attested: false,
    checks: [{ id: 'price', expected: 319000, status: 'inconclusive' }],
  })
})

test('invalid files, arguments and absent controls yield only a diagnostic on exit 2', () => {
  const valid = fixture('normal.json', { claims, observations: data.observations })
  for (const args of [
    [],
    ['--json'],
    [valid, '--unknown'],
    [valid, '--stale-control', '--json'],
    [join(temp, 'missing.json')],
    [fixture('broken.json', '{'), '--json'],
    [fixture('invalid.json', { claims: [], observations: [] }), '--json'],
  ]) {
    const { stdout, stderr } = run(2, ...args)
    assert.equal(stdout, '')
    assert.match(stderr, /^Cannot replay /)
  }
})
