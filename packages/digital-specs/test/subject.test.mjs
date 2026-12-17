import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { MISSING, prepareProperties, proposeFeature, replayFeature } from 'digital-specs/finite'
import { verify } from 'digital-specs'
import { checkSubject, replaySubject } from 'digital-specs/subject'

const subject = { startup: 'seller', release: 4, playbook: ['review', 'ship'], terms: { limit: 5 } }

async function fixture(observe = ({ units }) => units <= 5) {
  const terms = {
    id: 'limit',
    given: 'a spending limit',
    when: 'a worker requests a purchase',
    then: 'the purchase stays within the limit',
    domains: { units: [4, 5, 6] },
    model: ({ units }) => units !== 6,
    observe,
  }
  const receipt = {
    ...terms,
    id: 'receipt',
    then: 'the receipt is empty until settlement',
    model: () => null,
    observe: () => null,
  }
  const properties = await prepareProperties([
    { name: '@org/checkout', contracts: [terms, receipt] },
  ])
  return { properties, profile: proposeFeature(properties) }
}

test('the subject is copied before observers run and replay uses data alone', async () => {
  const input = structuredClone(subject)
  let calls = 0
  const { properties, profile } = await fixture(({ units }) => {
    calls++
    input.terms.limit = 0
    input.playbook.reverse()
    return units <= 5
  })
  const report = await checkSubject(profile, properties, input)
  assert.deepEqual(report.replay.subject, subject)
  assert.deepEqual(report.counterexamples, [])
  assert.equal(report.attested, false)
  const replay = JSON.parse(JSON.stringify(report.replay))
  const reordered = {
    terms: { limit: 5 },
    release: 4,
    startup: 'seller',
    playbook: ['review', 'ship'],
  }
  const result = replaySubject(profile, reordered, replay)
  assert.equal(calls, 3)
  assert.equal(result.passed, true)
  assert.equal(result.attested, false)
  assert.deepEqual(result.coverage, report.coverage)
  assert.deepEqual(
    result.coverage.map((row) => row.assignments),
    [3, 3]
  )
})

test('changing any subject dimension or profile cannot relabel or splice evidence', async () => {
  const { properties, profile } = await fixture()
  const { replay } = await checkSubject(profile, properties, subject)
  for (const change of [
    { startup: 'another' },
    { release: '4' },
    { playbook: ['ship', 'review'] },
    { terms: { limit: 6 } },
  ]) {
    const other = { ...subject, ...change }
    const foreign = (await checkSubject(profile, properties, other)).replay
    assert.throws(() => replaySubject(profile, other, replay), /Mismatched/)
    assert.throws(
      () => replaySubject(profile, subject, { ...replay, subject: other }),
      /Mismatched/
    )
    for (const key of ['claims', 'observations']) {
      const mixed = structuredClone(replay)
      mixed[key][0] = foreign[key][0]
      assert.throws(() => replaySubject(profile, subject, mixed), /binding/)
    }
  }
  const revised = profile.replace('Feature: Primitive contracts', 'Feature: Different obligations')
  assert.throws(() => replaySubject(revised, subject, replay), /Mismatched/)
  const other = (await checkSubject(revised, properties, subject)).replay
  other.observations = replay.observations
  assert.throws(() => replaySubject(revised, subject, other), /binding/)
})

test('replay recomputes coverage, handles missing observations and preserves failures', async () => {
  const { properties, profile } = await fixture(({ units }) => (units === 4 ? MISSING : false))
  const report = await checkSubject(profile, properties, subject)
  assert.equal(report.status, 'fail')
  assert.deepEqual(report.counterexamples[0].input, { units: 5 })
  const replay = { ...report.replay, passed: true, status: 'pass', coverage: [], attested: true }
  const result = replaySubject(profile, subject, replay)
  assert.equal(result.status, 'fail')
  assert.equal(result.passed, false)
  assert.equal(result.attested, false)
  assert.deepEqual(result.coverage, report.coverage)
  replay.observations = replay.observations.slice(1).reverse()
  const partial = replaySubject(profile, subject, replay)
  assert.equal(partial.status, 'inconclusive')
  assert.deepEqual(
    partial.coverage.map((c) => c.status),
    ['inconclusive', 'pass']
  )
  replay.observations = []
  assert.equal(replaySubject(profile, subject, replay).status, 'inconclusive')
})

test('duplicate, incomplete, unbound or altered records cannot pass replay', async () => {
  const { properties, profile } = await fixture()
  const { replay } = await checkSubject(profile, properties, subject)
  assert.throws(() => replaySubject(profile, subject, Object.create(replay)))
  for (const alter of [
    (r) => r.claims.push(r.claims[0]),
    (r) => r.observations.push(r.observations[0]),
    (r) => r.claims.pop(),
    (r) => delete r.observations,
    (r) => delete r.observations[0].binding,
    (r) => delete r.observations[0].actual,
    (r) => (r.observations[0].id = 'other/0'),
    (r) => (r.observations[0].actual = false),
    (r) => (r.claims[0].input.units = 8),
    (r) => (r.claims[0].expected = false),
    (r) => (r.observations[0] = null),
  ]) {
    const copy = structuredClone(replay)
    alter(copy)
    assert.throws(() => replaySubject(profile, subject, copy))
  }
})

test('a freshly checksummed claim still has to satisfy the approved model table', async () => {
  const { properties, profile } = await fixture()
  const { replay } = await checkSubject(profile, properties, subject)
  const { id, input } = replay.claims[0]
  const changed = { expected: false, id, input }
  const binding = createHash('sha256')
    .update(JSON.stringify([replay.scope, 'claims', changed]))
    .digest('hex')
  replay.claims[0] = { ...changed, binding }
  assert.throws(() => replaySubject(profile, subject, replay), /unapproved model table/)
})

test('malformed subjects are rejected before the first observation', async () => {
  let called = false
  const { properties, profile } = await fixture(() => {
    called = true
  })
  for (const value of [
    null,
    0,
    'seller',
    [],
    {},
    { limit: NaN },
    { release: undefined },
    new Date(),
  ]) {
    await assert.rejects(checkSubject(profile, properties, value))
    assert.throws(() => replaySubject(profile, value, {}))
  }
  assert.equal(called, false)
})

test('ordinary comparison and finite replay refuse scoped evidence even without its header', async () => {
  const { properties, profile } = await fixture()
  const { replay } = await checkSubject(profile, properties, subject)
  const { claims, observations } = replay
  for (const bundle of [replay, { claims, observations }]) {
    assert.throws(() => verify(bundle), /replaySubject/)
    assert.throws(() => replayFeature(profile, bundle), /replaySubject/)
  }
})
