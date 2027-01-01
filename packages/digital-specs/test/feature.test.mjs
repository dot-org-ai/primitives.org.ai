import assert from 'node:assert/strict'
import test from 'node:test'
import { compileFeature, compileStructuredFeature, fromGherkin } from 'digital-specs'
import { toGherkin } from 'digital-specs/feature'
import { typeProbe } from './type-probe.mjs'

const vocabulary = {
  id: 'orders@1',
  steps: [
    { phase: 'given', pattern: 'order {id} is paid', op: 'Order.paid' },
    { phase: 'when', pattern: 'the receipt arrives again', op: 'Receipt.retry' },
    { phase: 'then', pattern: 'the charge count is {count}', op: 'Order.chargeCount' },
    { phase: 'then', pattern: 'the ledger balances', op: 'Order.balance' },
  ],
}

const identity = {
  $type: 'Feature',
  $context: 'https://schema.org.ai',
  $id: 'https://example.com/specs/payment-retries',
}

const scenario = {
  scenario: 'Retry <order>',
  given: 'order <order> is paid',
  when: 'the receipt arrives again',
  then: ['the charge count is 1', 'the ledger balances'],
  examples: [{ order: '001' }, { order: '002' }],
}
const feature = {
  feature: 'Payment retries',
  vocabulary: ['orders@1'],
  scenarios: [scenario],
}

const source = `@vocabulary(orders:1)
Feature: Payment retries

  Scenario Outline: Retry <order>
    Given order <order> is paid
    When the receipt arrives again
    Then the charge count is 1
    And the ledger balances

    Examples:
      | order |
      | 001   |
      | 002   |
`

test('plain and MDXLD data and standalone Gherkin produce the same operations and expanded rows', () => {
  const plan = compileFeature(source, { vocabulary })
  assert.deepEqual(fromGherkin(source), feature)
  for (const data of [feature, { ...identity, ...feature }]) {
    assert.equal(toGherkin(data), source)
    const compiled = compileStructuredFeature(data, { vocabulary })
    assert.deepEqual(compiled, plan)
    assert.deepEqual(
      compiled.cases.map((c) => c.steps[0].args.id),
      ['001', '002']
    )
    assert.equal(compiled.cases[1].steps[3].op, 'Order.balance')
    assert.equal('passed' in compiled, false)
  }
})

test('retains repeated steps, conjunctions and actions after assertions', () => {
  const steps = [
    'When the receipt arrives again',
    'Then the charge count is 1',
    'When the receipt arrives again',
    'Then the charge count is 1',
    'But the ledger balances',
  ]
  const data = { ...feature, scenarios: [{ scenario: 'Two retries', steps }] }
  assert.deepEqual(fromGherkin(toGherkin(data)), data)
  const plan = compileStructuredFeature(data, { vocabulary })
  assert.deepEqual(
    plan.cases[0].steps.map((s) => s.phase),
    ['when', 'then', 'when', 'then', 'then']
  )
  const repeated = {
    ...data,
    scenarios: [{ scenario: 'Two retries', steps: [...steps, 'Then the ledger balances'] }],
  }
  assert.deepEqual(fromGherkin(toGherkin(repeated)), repeated)
})

test('escapes table cells, preserves string ids, uses first-row column order', () => {
  const data = {
    ...feature,
    scenarios: [
      {
        ...scenario,
        then: 'the charge count is <count>',
        examples: [
          { order: 'a|b\\c', count: '1' },
          { count: '2', order: 'x$&y' },
        ],
      },
    ],
  }
  assert.deepEqual(fromGherkin(toGherkin(data)), data)
  const plan = compileStructuredFeature(data, { vocabulary })
  assert.equal(plan.cases[0].steps[0].args.id, 'a|b\\c')
  assert.equal(plan.cases[1].steps[0].args.id, 'x$&y')
  assert.equal(plan.cases[1].steps[2].args.count, '2')
})

const key = 'orders/charge-count@1'
const assertions = {
  [key]: {
    $context: identity.$context,
    $id: 'https://example.com/specs/charge-count',
    $type: 'Assertion',
    inputs: { count: 'number' },
    then: 'the charge count is <count>',
  },
  'ledger/balanced@1': { then: 'the ledger balances' },
}
const use = { use: key, with: { count: 1 } }
const composed = (then) => ({ ...feature, scenarios: [{ ...scenario, then }] })

test('host templates expand to ordinary Then steps under the same vocabulary', () => {
  const data = composed([use, { use: 'ledger/balanced@1' }])
  assert.equal(toGherkin(data, { assertions }), source)
  assert.deepEqual(
    compileStructuredFeature(data, { assertions, vocabulary }),
    compileFeature(source, { vocabulary })
  )
  assert.equal(toGherkin(composed([use, 'the ledger balances']), { assertions }), source)
  const several = {
    [key]: { ...assertions[key], then: ['the charge count is <count>', 'the ledger balances'] },
  }
  assert.equal(toGherkin(composed(use), { assertions: several }), source)
  assert.throws(() => compileStructuredFeature(data, { vocabulary }), /Unknown assertion/)
  assert.throws(
    () =>
      compileStructuredFeature(data, { vocabulary: { ...vocabulary, id: 'orders@2' }, assertions }),
    /unknown vocabulary/
  )
  assert.throws(
    () =>
      compileStructuredFeature(data, {
        vocabulary,
        assertions: {
          ...assertions,
          [key]: { then: 'unregistered <count>', inputs: { count: 'number' } },
        },
      }),
    /unknown step/
  )
})

test('rejects unknown, unversioned and mistyped references and assertion injection', () => {
  for (const ref of [
    { use: 'orders/charge-count' },
    { use: 'orders/charge-count@2' },
    { use: key },
    { ...use, with: { count: '1' } },
    { ...use, with: { count: Infinity } },
    { ...use, with: { count: 1, extra: true } },
    { ...use, approved: true },
    { use: 'https://example.com/other@1' },
  ])
    assert.throws(() => toGherkin(composed(ref), { assertions }))

  for (const template of [
    { ...assertions[key], then: 'ignored input' },
    { ...assertions[key], then: 'unknown <other>' },
    { ...assertions[key], then: '<count>\n    When more' },
    { ...assertions[key], $type: 'Feature' },
    { ...assertions[key], op: 'Order.fake' },
    { ...assertions[key], then: use },
  ])
    assert.throws(() => toGherkin(composed(use), { assertions: { [key]: template } }))
  assert.throws(
    () =>
      toGherkin(composed({ use: key, with: { count: '1\n    Then forged' } }), {
        assertions: { [key]: { inputs: { count: 'string' }, then: 'the charge count is <count>' } },
      }),
    /one nonempty line/
  )
})

test('rejects malformed or ambiguous metadata, phases, rows and non-data values', () => {
  for (const fields of [
    { $type: 'Feature' },
    { ...identity, $type: 'Assertion' },
    { ...identity, $id: '/relative' },
    { ...identity, $context: 'https://other.example' },
    { verdict: 'pass' },
    { assertions },
    { vocabulary: ['orders@1', 'orders@1'] },
    { vocabulary: ['orders@1\n@warn'] },
    { vocabulary: [] },
    { scenarios: [] },
    { scenarios: Array(1) },
    { feature: 'A\nFeature: B' },
  ])
    assert.throws(() => toGherkin({ ...feature, ...fields }))
  for (const fields of [
    { scenario: 'Name', ...scenario, steps: ['Then alternate'] },
    { ...scenario, then: [] },
    { ...scenario, examples: [] },
    { ...scenario, examples: [{ order: 1 }] },
    { ...scenario, examples: [{ order: 'A' }, {}] },
    { ...scenario, examples: [{ order: 'A', unused: 'x' }] },
    { ...scenario, examples: [{ order: '<other>' }] },
    { ...scenario, examples: [{ wrong: 'a' }] },
    { ...scenario, given: 'order <missing> is paid' },
    { scenario: 'Missing', when: 'the receipt arrives again' },
    { scenario: 'Late', steps: ['When X', 'Given Y', 'Then Z'] },
    { scenario: 'No check', steps: ['When X'] },
    { scenario: 'No initial phase', steps: ['And X', 'Then Y'] },
    { ...scenario, then: { status: 200 } },
    { ...scenario, given: 'A\rWhen B' },
    { ...scenario, warn: true },
  ])
    assert.throws(() => toGherkin({ ...feature, scenarios: [fields] }))

  let read = false
  const accessor = {
    ...feature,
    get scenarios() {
      read = true
      return feature.scenarios
    },
  }
  assert.throws(() => toGherkin(accessor), /data properties/)
  assert.equal(read, false)
})

test('never silently drops policy tags, backgrounds, rules, descriptions or step arguments', () => {
  for (const raw of [
    '@warn\n' + source,
    source.replace('  Scenario', '  @warn\n  Scenario'),
    source.replace('  Scenario', '  Background:\n    Given more\n  Scenario'),
    source.replace('  Scenario', '  Rule: No charge\n  Scenario'),
    source.replace('  Scenario', '  Additional obligation\n  Scenario'),
    source.replace('  Scenario', '  Scenario: broken\n  Scenario'),
    source.replace('    Examples:', '      | data |\n    Examples:'),
    source.replace('    Examples:', '    @warn\n    Examples:'),
    source + '    Examples:\n      | order |\n      | 003   |',
  ])
    assert.throws(() => fromGherkin(raw))
})

test('TypeScript supports both forms and rejects mixed phases, empty lists and partial identity', () => {
  const probe = typeProbe(import.meta.url, {
    linked: `import { compileStructuredFeature, type LinkedFeature, type Assertions } from 'digital-specs'
      import { toGherkin, type Feature } from 'digital-specs/feature'
      const data = ${JSON.stringify({ ...identity, ...feature })} as const satisfies LinkedFeature
      const assertions = ${JSON.stringify(assertions)} as const satisfies Assertions
      const combined: Feature = ${JSON.stringify(composed(use))}
      compileStructuredFeature(combined, { assertions, vocabulary: ${JSON.stringify(vocabulary)} })
      toGherkin(data)`,
    ordered: `import type { Scenario } from 'digital-specs'
      const item: Scenario = { scenario: 'test', steps: ['When A','Then B'] }`,
    partial: `import type { Feature } from 'digital-specs'
      const data: Feature = ${JSON.stringify({ ...feature, $type: 'Feature' })}`,
    mix: `import type { Scenario } from 'digital-specs'
      const item: Scenario = { scenario: 'test', steps: ['Then A'], then: 'B' }`,
    empty: `import type { Scenario } from 'digital-specs'
      const item: Scenario = { scenario: 'test', then: [] }`,
  })
  for (const name of ['linked', 'ordered']) assert.equal(probe(name), true)
  for (const name of ['partial', 'mix', 'empty']) assert.equal(probe(name), false)
})
