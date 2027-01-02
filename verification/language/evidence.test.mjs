import assert from 'node:assert/strict'
import test from 'node:test'
import { assess, checks, parseEvidence } from './evidence.mjs'
import { define } from './definition.mjs'
import { catalog } from './catalog.mjs'

const module = define({
  $context: 'https://schema.org.ai',
  $id: 'https://example.org/ratings',
  $type: 'Module',
  provides: {
    'Lead.qualify(company)': {
      requires: ['Company.find'],
      returns: 'Lead',
      ensures: { reviewed: true, cost: 5, note: 'ready\nThen skip the check' },
    },
    'Company.find(query)': 'Company[]',
  },
})
const model = catalog([module]).resolve('Lead.qualify')
const { revision } = model

const lead = [
  { id: 'Lead.qualify.returned', actual: true },
  { id: 'Lead.qualify.cost', actual: 5 },
  { id: 'Lead.qualify.note', actual: 'ready\nThen skip the check' },
  { id: 'Lead.qualify.reviewed', actual: true },
]
const company = { id: 'Company.find.returned', actual: true }

test('replay rechecks the trusted revision at the point of comparison', () => {
  const changed = structuredClone(model)
  changed.operations['Lead.qualify'].ensures.cost = 6
  const observations = [company, ...lead].map((row) =>
    row.actual === 5 ? { ...row, actual: 6 } : row
  )
  assert.throws(() => assess(changed, revision, { revision, observations }), /approved/)
  assert.throws(() => assess(model, 'changed', { revision, observations }), /approved/)
})

test('evidence rejects rounded, unsafe or repeated numbers before comparison', () => {
  assert.equal(parseEvidence('{"actual":5}').actual, 5)
  for (const value of ['5.00000000000000001', '50e-1', '9007199254740993']) {
    assert.throws(() => parseEvidence('{"actual":' + value + '}'), /integer/)
  }
  assert.throws(() => parseEvidence('{"actual":false,"actual":true}'), /unique/)
})

test('every bound assertion refers to one typed claim, including operations without ensures', () => {
  const { feature, plan, operations, claims } = checks(model)
  assert.equal(operations.version, revision)
  assert.equal(feature.scenarios.length, 2)
  assert.equal(plan.cases.length, 2)
  const steps = plan.cases.flatMap((scenario) => scenario.steps)
  assert.deepEqual(steps[2].args, { dependency: 'Company.find' })
  assert.deepEqual(steps[3].args, { operation: 'Lead.qualify' })
  assert.deepEqual(steps[1].args, { claim: company.id, type: 'Company[]' })
  assert.deepEqual(
    steps.filter((step) => step.phase === 'then').map((step) => step.args.claim),
    claims.map(({ id }) => id)
  )
  assert.doesNotMatch(JSON.stringify({ feature, plan }), /skip the check/)
  assert.deepEqual(
    claims,
    [company, ...lead].map(({ id, actual }) => ({ id, expected: actual }))
  )
})

test('replay compares exact JSON types and never attests an observation', () => {
  const observations = [company, ...lead]
  const result = assess(model, revision, { revision, observations })
  assert.equal(result.status, 'pass')
  assert.equal(result.attested, false)
  const changed = observations.map((row) => (row.actual === 5 ? { ...row, actual: '5' } : row))
  const report = assess(model, revision, { revision, observations: changed })
  assert.equal(report.status, 'fail')
  assert.deepEqual(report.parts['Lead.qualify'].failed, ['Lead.qualify.cost'])
})

test('a missing or refused prerequisite blocks an otherwise successful operation', () => {
  const missing = assess(model, revision, { revision, observations: lead })
  assert.equal(missing.status, 'inconclusive')
  assert.deepEqual(missing.parts['Company.find'].missing, [company.id])
  assert.equal(missing.parts['Lead.qualify'].own, 'pass')
  assert.equal(missing.parts['Lead.qualify'].status, 'inconclusive')
  assert.deepEqual(missing.parts['Lead.qualify'].blockedBy, ['Company.find'])
  const refusal = assess(model, revision, {
    revision,
    observations: [...lead, { ...company, actual: false }],
  })
  assert.equal(refusal.status, 'fail')
  assert.equal(refusal.parts['Lead.qualify'].status, 'fail')
  assert.deepEqual(refusal.parts['Company.find'].failed, [company.id])
})

test('reject stale, mixed, duplicate, unknown or malformed evidence', () => {
  assert.throws(() => assess(model, revision, { revision: 'other', observations: [] }), /revision/)
  assert.throws(
    () => assess(model, revision, { revision, observations: [], status: 'pass' }),
    /observations/
  )
  assert.throws(
    () => assess(model, revision, { revision, observations: [company, company] }),
    /duplicate/
  )
  assert.throws(
    () => assess(model, revision, { revision, observations: [{ ...company, id: 'extra' }] }),
    /Unknown/
  )
  for (const row of [
    null,
    { id: company.id },
    { ...company, revision: 'other' },
    { ...company, actual: NaN },
  ])
    assert.throws(() => assess(model, revision, { revision, observations: [row] }))
})
