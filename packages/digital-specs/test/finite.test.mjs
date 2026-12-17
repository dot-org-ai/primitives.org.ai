import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assignments,
  transitions,
  checkFeature,
  prepareProperties,
  proposeFeature,
  replayFeature,
  MISSING,
} from 'digital-specs/finite'
import { verify } from 'digital-specs/verify'

const contract = {
  id: 'and',
  given: 'two booleans',
  when: 'both are checked',
  then: 'only two true values pass',
  domains: { b: [false, true], a: [false, true] },
  model: ({ a, b }) => a && b,
  observe: ({ a, b }) => Number(a) + Number(b) === 2,
}
const prepare = (changes = {}) =>
  prepareProperties([{ name: 'bool', contracts: [{ ...contract, ...changes }] }])

test('all assignments, independent inputs, a concrete counterexample and unsigned replay', async () => {
  const baseline = await prepare()
  const source = proposeFeature(baseline)
  const good = await checkFeature(source, baseline)
  assert.equal(good.passed, true)
  assert.equal(good.replay.claims.length, 4)
  const broken = await prepare({
    observe: (x) => {
      x.a = true
      return x.b
    },
  })
  const result = await checkFeature(source, broken)
  assert.equal(result.status, 'fail')
  assert.deepEqual(result.counterexamples[0].input, { a: false, b: true })
  assert.equal(verify(result.replay).status, 'fail')
  assert.equal(result.attested, false)
  const missing = await prepare({ observe: () => MISSING })
  assert.equal((await checkFeature(source, missing)).status, 'inconclusive')
})

test('replay compares the same expected value that the approved model contained', async () => {
  const properties = await prepare()
  const source = proposeFeature(properties)
  const { replay } = await checkFeature(source, properties)
  let reads = 0
  replay.claims[0] = {
    ...replay.claims[0],
    get expected() {
      return reads++ > 0
    },
  }
  replay.observations[0].actual = true

  const result = replayFeature(source, replay)
  assert.equal(result.status, 'fail')
  assert.equal(result.checks[0].expected, false)
  assert.equal(reads, 1)
})

test('rejects weakened policy, changed laws, smaller bounds, missing and duplicate scenarios before running', async () => {
  let called = false
  const observe = () => {
    called = true
    return true
  }
  const properties = await prepare({ observe })
  const source = proposeFeature(properties)
  for (const altered of [
    source.replace('  Scenario:', '  @warn\n  Scenario:'),
    source.replace('two booleans', 'other values'),
    source + source.slice(source.indexOf('  @model')),
  ])
    await assert.rejects(checkFeature(altered, properties), /unapproved/)
  for (const changes of [{ model: () => true }, { domains: { a: [true], b: [true] } }])
    await assert.rejects(checkFeature(source, await prepare({ ...changes, observe })), /unapproved/)
  const extra = new Map(properties)
  extra.set('bool/or', properties.get('bool/and'))
  await assert.rejects(checkFeature(source, extra), /Missing/)
  assert.equal(called, false)
})

test('rejects a prepared input that would serialize as a different approved value', async () => {
  let calls = 0
  const properties = await prepare({
    domains: { limit: [null] },
    model: () => true,
    observe: () => ++calls > 0,
  })
  const source = proposeFeature(properties)
  properties.get('bool/and').rows[0].input.limit = NaN
  await assert.rejects(checkFeature(source, properties), /JSON/)
  assert.equal(calls, 0)
})

test('the approved table is checked at execution and isolated from observer changes', async () => {
  let calls = 0
  const properties = await prepare({
    observe({ a, b }) {
      calls++
      properties.get('bool/and').rows.pop()
      return a && b
    },
  })
  const source = proposeFeature(properties)
  const report = await checkFeature(source, properties)
  assert.equal(calls, 4)
  assert.equal(report.replay.claims.length, 4)
  assert.equal(report.status, 'pass')
  await assert.rejects(checkFeature(source, properties), /unapproved/)
  assert.equal(calls, 4)
})

test('overall status reflects every property and agrees with standalone replay', async () => {
  const missing = { ...contract, id: 'missing', observe: () => MISSING }
  const wrong = { ...contract, id: 'wrong', observe: () => false }
  for (const [contracts, status] of [
    [[missing, contract], 'inconclusive'],
    [[missing, wrong, contract], 'fail'],
  ]) {
    const properties = await prepareProperties([{ name: 'bool', contracts }])
    const result = await checkFeature(proposeFeature(properties), properties)
    assert.equal(result.status, status)
    assert.equal(result.status, verify(result.replay).status)
    assert.equal(result.counterexamples.length, contracts.length - 1)
    assert.equal(result.passed, false)
  }
})

test('bad data, unbounded work, missing models and implementation exceptions fail closed', async () => {
  for (const domains of [{}, { x: [] }, { x: [null, null] }, { x: [undefined] }, { x: [NaN] }])
    assert.throws(() => assignments(domains))
  const large = Array.from({ length: 320 }, (_, i) => i)
  assert.throws(() => assignments({ a: large, b: large }), /exceeds/)
  await assert.rejects(prepare({ model: undefined }))
  const failed = await prepare({
    observe: () => {
      throw Error('offline')
    },
  })
  await assert.rejects(checkFeature(proposeFeature(failed), failed), /bool\/and\/0.*offline/)
})

test('a mismatch produces a concrete failure even when earlier evidence is missing', async () => {
  for (const id of [undefined, null, ['id'], 10]) await assert.rejects(prepare({ id }))
  const properties = await prepare({ observe: ({ a }) => (a ? false : MISSING) })
  const result = await checkFeature(proposeFeature(properties), properties)
  assert.equal(result.status, 'fail')
  assert.equal(result.counterexamples[0].status, 'fail')
  assert.deepEqual(result.counterexamples[0].input, { a: true, b: true })
})

test('reachability closes cycles with shortest traces and never truncates a model', () => {
  const machine = { initial: 0, events: [1, 2], next: (n, increment) => (n + increment) % 4 }
  const edges = transitions(machine)
  assert.equal(edges.length, 8)
  assert.deepEqual(edges.find((edge) => edge.state === 3).trace, [1, 2])
  assert.throws(() => transitions({ ...machine, maxStates: 3 }), /State limit/)
  assert.throws(() => transitions({ ...machine, events: [] }), /domain/)
})
