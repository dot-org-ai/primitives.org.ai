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

test('separate profile pins every input and claim even when the report agrees with itself', async () => {
  const { checkFeature, prepareProperties, proposeFeature } = await import('digital-specs/finite')
  const contract = {
    id: 'positive',
    given: 'an integer',
    when: 'its sign is read',
    then: 'only positive integers pass',
    domains: { n: [-1, 0, 1] },
    model: ({ n }) => n > 0,
    observe: ({ n }) => Math.sign(n) === 1,
  }
  const properties = await prepareProperties([{ name: '@demo/number', contracts: [contract] }])
  const source = proposeFeature(properties)
  const profile = fixture('approved.feature', source)
  const { replay } = await checkFeature(source, properties)
  const check = (exit, data) =>
    run(exit, fixture('finite.json', { replay: data, status: 'pass' }), '--profile', profile)
  assert.match(check(0, replay).stdout, /PASS 3\/3/)
  const wrong = structuredClone(replay)
  wrong.observations[0].actual = true
  assert.match(check(1, wrong).stdout, /FAIL 2\/3/)
  wrong.claims[0].expected = true
  assert.match(check(2, wrong).stderr, /unapproved model table/)
  const missing = structuredClone(replay)
  missing.observations.pop()
  assert.match(check(2, missing).stdout, /INCONCLUSIVE/)
  missing.claims.pop()
  assert.match(check(2, missing).stderr, /unapproved model table/)
  const altered = structuredClone(replay)
  altered.claims[0].input.n = -100
  assert.match(check(2, altered).stderr, /unapproved model table/)
  altered.claims.reverse()
  assert.match(check(2, altered).stderr, /out-of-order claim/)
})

test('scoped evidence needs an independent matching subject and profile on every replay path', async () => {
  const { prepareProperties, proposeFeature } = await import('digital-specs/finite')
  const { checkSubject } = await import('digital-specs/subject')
  const contract = {
    id: 'release',
    given: 'a proposed release',
    when: 'publication is requested',
    then: 'only a signed release is published',
    domains: { signed: [false, true] },
    model: ({ signed }) => signed,
    observe: ({ signed }) => signed === true,
  }
  const properties = await prepareProperties([{ name: 'publishing', contracts: [contract] }])
  const source = proposeFeature(properties)
  const target = { owner: 'publisher', release: 7 }
  const report = await checkSubject(source, properties, target)
  const file = fixture('scoped-report.json', report)
  const profile = fixture('publication.feature', source)
  const subject = fixture('subject.json', target)
  const flags = ['--profile', profile, '--subject', subject]
  const checked = JSON.parse(run(0, file, ...flags, '--json').stdout)
  assert.equal(checked.attested, false)
  assert.deepEqual(checked.coverage, report.coverage)
  const { claims, observations } = report.replay
  const stripped = fixture('stripped.json', { claims, observations })
  const control = fixture('control.json', { ...report.replay, staleControl: data })
  const other = fixture('wrong-subject.json', { ...target, release: 8 })
  for (const args of [
    [file],
    [file, '--profile', profile],
    [stripped, '--profile', profile],
    [control, '--stale-control'],
    [file, '--subject', subject],
    [file, '--profile', profile, '--subject', other],
  ]) {
    const { stdout, stderr } = run(2, ...args)
    assert.equal(stdout, '')
    assert.match(stderr, /subject/)
  }
  const missing = fixture('scoped-partial.json', {
    ...report.replay,
    observations: observations.slice(1),
  })
  assert.match(run(2, missing, ...flags).stdout, /^INCONCLUSIVE 1\/2/)
})
