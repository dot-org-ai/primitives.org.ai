import assert from 'node:assert/strict'
import test from 'node:test'
import { compileCases, compileFeature } from 'digital-specs'

const vocabulary = {
  id: 'orders@1',
  steps: [
    { phase: 'given', pattern: 'order {order} is paid', op: 'Order.paid' },
    { phase: 'when', pattern: 'I retry', op: 'Order.retry' },
    { phase: 'then', pattern: 'the total is {amount} (USD)', op: 'Order.total' },
    { phase: 'then', pattern: 'I see one charge', op: 'Order.count' },
  ],
}

const source = `@vocabulary(orders:1)
Feature: Repeat orders
  Background:
    Given order A is paid
  Scenario Outline: Retry <total>
    When I retry
    Then the total is <total> (USD)
    And I see one charge
    Examples:
      | total |
      | 50    |
      | 75    |`

const compile = (s = source, v = vocabulary) =>
  compileFeature(s, { uri: 'retry.feature', vocabulary: v })

test('expands background, outline and conjunction with source lines', () => {
  const plan = compile()
  assert.equal(plan.uri, 'retry.feature')
  assert.equal(plan.vocabulary, 'orders@1')
  assert.deepEqual(
    plan.cases.map((c) => [c.name, c.exampleLine]),
    [
      ['Retry 50', 11],
      ['Retry 75', 12],
    ]
  )
  assert.deepEqual(
    plan.cases[1].steps.map((s) => [s.phase, s.op, s.line, s.args]),
    [
      ['given', 'Order.paid', 4, { order: 'A' }],
      ['when', 'Order.retry', 6, {}],
      ['then', 'Order.total', 7, { amount: '75' }],
      ['then', 'Order.count', 8, {}],
    ]
  )
  assert.equal('passed' in plan, false)
})

test('a policy proposal retains every case, source location and operation', () => {
  const required = compile().cases
  const warnings = compile('@warn\n' + source).cases
  assert.deepEqual(
    required.map((c) => c.proposedPolicy),
    ['required', 'required']
  )
  assert.deepEqual(
    warnings.map((c) => c.proposedPolicy),
    ['warn', 'warn']
  )
  assert.deepEqual(
    warnings.map((c) => c.name),
    required.map((c) => c.name)
  )
  assert.deepEqual(
    warnings.map((c) => c.scenarioLine),
    [6, 6]
  )
  assert.deepEqual(
    warnings.map((c) => c.exampleLine),
    [12, 13]
  )
  assert.equal(warnings[0].steps.length, required[0].steps.length)
  assert.ok(warnings[0].tags.includes('@warn'))
  assert.equal('approvedPolicy' in warnings[0], false)
  assert.equal('passed' in warnings[0], false)
})

test('only the exact @warn tag proposes a warning', () => {
  for (const tag of ['@Warn', '@warning', '@warn(1)', '@skip']) {
    assert.equal(compile(tag + '\n' + source).cases[0].proposedPolicy, 'required')
  }
})

test('supports expanded cases from an embedding host with original source locations', () => {
  const doc = {
    uri: 'order.mdx',
    cases: [
      {
        name: 'Charge once',
        line: 29,
        tags: ['@vocabulary(orders:1)'],
        steps: [{ phase: 'then', text: 'I see one charge', line: 31 }],
      },
    ],
  }
  assert.equal(compileCases(doc, { vocabulary }).cases[0].steps[0].line, 31)
  doc.cases[0].proposedPolicy = 'warn'
  assert.equal(compileCases(doc, { vocabulary }).cases[0].proposedPolicy, 'required')
  doc.cases[0].tags.push('@warn')
  assert.equal(compileCases(doc, { vocabulary }).cases[0].proposedPolicy, 'warn')
  doc.cases[0].steps[0].docString = ''
  assert.throws(() => compileCases(doc, { vocabulary }), /order.mdx:31: unsupported/)
})

test('vocabularies are explicitly selected and cannot be shadowed', () => {
  const second = { ...vocabulary, id: 'other@1' }
  assert.equal(compile(source, [vocabulary, second]).cases[0].steps[0].vocabulary, 'orders@1')
  assert.throws(
    () => compile('@vocabulary(other:1)\n' + source, [vocabulary, second]),
    /ambiguous step/
  )
  assert.throws(() => compile(source, [vocabulary, vocabulary]), /duplicate vocabulary/)
  assert.throws(() => compile(source.replace('orders:1', 'orders:2')), /unknown vocabulary/)
  assert.throws(() => compile(source.slice(source.indexOf('Feature:'))), /missing vocabulary/)
})

test('a scenario can use the named operations of two independent vocabularies', () => {
  const price = { id: 'price@1', steps: [vocabulary.steps[2]] }
  const orders = { ...vocabulary, steps: vocabulary.steps.filter((s) => s.op !== 'Order.total') }
  const plan = compile('@vocabulary(price:1)\n' + source, [price, orders])
  assert.deepEqual(
    plan.cases[0].steps.map((s) => s.vocabulary),
    ['orders@1', 'orders@1', 'price@1', 'orders@1']
  )
})

test('literal punctuation is significant and unrecognized steps fail closed', () => {
  assert.throws(() => compile(source.replace('(USD)', 'USD')), /retry.feature:7: unknown step/)
  assert.throws(() => compile(source.replace('I retry', 'I pay')), /retry.feature:6: unknown step/)
  assert.throws(
    () => compile(source, { ...vocabulary, steps: [...vocabulary.steps, vocabulary.steps[1]] }),
    /ambiguous/
  )
  assert.throws(
    () =>
      compile(source, { ...vocabulary, steps: [{ phase: 'when', pattern: '{a}{b}', op: 'x' }] }),
    /placeholder/
  )
})

test('rejects unsupported arguments, stray declarations and unexercised scenarios', () => {
  assert.throws(
    () => compile(source.replace('| total |', '| typo  |')),
    /unresolved example placeholder/
  )
  assert.throws(
    () => compile(source.replace('When I retry', 'When I retry\n      | 3 |')),
    /unsupported step argument/
  )
  assert.throws(
    () => compile(source.replace('Background:', 'Promise: one charge\n  Background:')),
    /unhandled description/
  )
  assert.throws(() => compile('Feature: No cases'), /no executable examples/)
  assert.throws(
    () => compile(source + '\n  Scenario Outline: skipped\n    Then I see one charge'),
    /missing Examples/
  )
  assert.throws(
    () => compile(source + '\n  Scenario: incomplete\n    When I retry'),
    /Then assertion/
  )
})
