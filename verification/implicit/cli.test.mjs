import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

function run(args, input) {
  return spawnSync(process.execPath, ['cli.mjs', ...args], {
    input,
    encoding: 'utf8',
    cwd: fileURLToPath(new URL('.', import.meta.url)),
  })
}

test('inspect, edit just one field, compile, reset, and replay the original source', () => {
  const inline = 'Company:\n  email: VerifiedEmailAddress\n'
  const inspect = run(['expand', '-'], inline)
  assert.equal(inspect.status, 0, inspect.stderr)
  const saved = run(['edit', '-', 'Company.email', 'maxAge', '7d'], inline)
  assert.equal(saved.status, 0, saved.stderr)
  assert.match(saved.stdout, /maxAge: 7d/)
  assert.doesNotMatch(saved.stdout, /deliverable|provider/)
  const gherkin = run(['feature', '-'], saved.stdout)
  assert.match(gherkin.stdout, /Company.email.maxAge equals 7d/)
  const reset = run(['reset', '-', 'Company.email', 'maxAge'], saved.stdout)
  assert.equal(reset.stdout, inline)
  assert.deepEqual(
    JSON.parse(run(['expand', '-'], reset.stdout).stdout),
    JSON.parse(inspect.stdout)
  )
})

test('bad overrides remain inspectable but cannot silently compile, duplicate YAML keys fail', () => {
  const bad = run(
    ['edit', '-', 'Company.email', 'maxAge', '90d'],
    'Company: {email: VerifiedEmailAddress}'
  )
  assert.equal(JSON.parse(run(['expand', '-'], bad.stdout).stdout).conflicts.length, 1)
  assert.equal(run(['feature', '-'], bad.stdout).status, 1)
  assert.equal(run(['expand', '-'], 'Company: {email: string, email: EmailAddress}').status, 1)
})

test('the expanded document can be edited without freezing any untouched defaults', () => {
  const original = 'Company:\n  email: VerifiedEmailAddress\n'
  const view = run(['expand', '-'], original).stdout
  assert.equal(run(['collapse', '-'], view).stdout, original)
  const saved = run(['edit', '-', 'Company.email', 'maxAge', '30d'], view)
  assert.equal(saved.status, 0, saved.stderr)
  assert.match(saved.stdout, /maxAge: 30d/)
  assert.doesNotMatch(saved.stdout, /deliverable|provider|format/)
  const revised = run(['expand', '-'], saved.stdout).stdout
  assert.equal(JSON.parse(revised).uses['Company.email'].origins.maxAge, 'Company.email')
  assert.equal(run(['reset', '-', 'Company.email', 'maxAge'], revised).stdout, original)
  const inconsistent = JSON.parse(view)
  inconsistent.uses['Company.email'].ensures.maxAge = '180d'
  assert.match(run(['collapse', '-'], JSON.stringify(inconsistent)).stderr, /stale|inconsistent/i)
  assert.equal(
    run(['edit', '-', 'Company.email', 'maxAge', '7d'], JSON.stringify(inconsistent)).status,
    1
  )
})

test('graph inspection separates reference, scalar and behavior', () => {
  const doc =
    'Company: {email: VerifiedEmailAddress, owner: Person, enrich(domain): Company}\nPerson: {name: string}'
  const result = run(['graph', '-'], doc)
  assert.equal(result.status, 0, result.stderr)
  const graph = JSON.parse(result.stdout)
  assert.equal(graph.entities.Company.email.type, 'string')
  assert.equal(graph.entities.Company.email.scalarType, 'VerifiedEmailAddress')
  assert.deepEqual(
    graph.edges.map((e) => e.to),
    ['Person']
  )
  assert.deepEqual(Object.keys(graph.entities.Company), ['email', 'owner'])
})
