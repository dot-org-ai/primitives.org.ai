import assert from 'node:assert/strict'
import test from 'node:test'
import { verify } from 'digital-specs/verify'

const claims = [{ id: 'orders/receipt', expected: { total: 1000, errors: [false, null] } }]
const observations = [{ id: 'orders/receipt', actual: { errors: [false, null], total: 1000 } }]

test('reorders object keys, copies inputs and never accepts an attestation from its caller', () => {
  const data = structuredClone({ claims, observations, attested: true, status: 'fail' })
  const result = verify(data)
  assert.equal(result.attested, false)
  assert.equal(result.status, 'pass')
  assert.equal(result.passed, true)
  data.observations[0].actual.errors[0] = true
  assert.deepEqual(result.checks[0].actual, claims[0].expected)
})

test('arrays, types and extra fields matter', () => {
  for (const actual of [
    { errors: [null, false], total: 1000 },
    { errors: [false, null], total: '1000' },
    { ...claims[0].expected, extra: 0 },
  ]) {
    assert.equal(verify({ claims, observations: [{ id: claims[0].id, actual }] }).status, 'fail')
  }
})

test('wide integer evidence must use strings to preserve distinct values at JSON decode', () => {
  const wire =
    '{"claims":[{"id":"seq","expected":9007199254740992}],"observations":[{"id":"seq","actual":9007199254740993}]}'
  assert.throws(() => verify(JSON.parse(wire)), /unsafe JSON integer/)

  const claims = [{ id: 'seq', expected: '9007199254740992' }]
  const compare = (actual) => verify({ claims, observations: [{ id: 'seq', actual }] })
  assert.throws(() => compare(Number.MIN_SAFE_INTEGER - 1), /unsafe JSON integer/)
  assert.equal(compare('9007199254740992').status, 'pass')
  assert.equal(compare('9007199254740993').status, 'fail')
  assert.equal(compare(Number.MAX_SAFE_INTEGER).status, 'fail')
  assert.equal(compare(0.5).status, 'fail')
})

test('missing evidence is inconclusive, explicit null is evidence and failure dominates', () => {
  const required = [...claims, { id: 'other', expected: null }]
  const run = (rows) => verify({ claims: required, observations: rows })
  assert.equal(run(observations).status, 'inconclusive')
  assert.equal(run(observations).passed, false)
  assert.equal(run([...observations, { id: 'other', actual: null }]).status, 'pass')
  const result = run([{ id: 'other', actual: 0 }])
  assert.equal(result.status, 'fail')
  assert.deepEqual(
    result.checks.map((c) => c.status),
    ['inconclusive', 'fail']
  )
})

test('rejects empty baselines, duplicate IDs, unbound observations and malformed records', () => {
  assert.throws(() => verify({ claims: [], observations: [] }), /No required claims/)
  assert.throws(() => verify({ claims: claims.concat(claims), observations }), /duplicate/)
  assert.throws(
    () => verify({ claims, observations: observations.concat(observations) }),
    /duplicate/
  )
  assert.throws(
    () => verify({ claims, observations: [{ id: 'other', actual: 1 }] }),
    /Unknown observation/
  )
  assert.throws(
    () => verify({ claims, observations: [{ id: claims[0].id, passed: true }] }),
    /Missing actual/
  )
})

test('non-JSON values cannot become silently equal through serialization', () => {
  const cycle = {}
  cycle.self = cycle
  for (const expected of [
    cycle,
    new Date(),
    undefined,
    Infinity,
    NaN,
    1n,
    new Array(1),
    [undefined],
    { x: Symbol() },
  ]) {
    assert.throws(() => verify({ claims: [{ id: 'a', expected }], observations: [] }), /JSON/)
  }
})
