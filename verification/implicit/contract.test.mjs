import assert from 'node:assert/strict'
import test from 'node:test'
import { buildDependencyGraph, validateGraph } from '../../packages/graphdl/dist/index.js'
import { dataGraph, expand, edit, collapse, catalog } from './contract.mjs'
import example from './example.json' with { type: 'json' }
import { compile } from './compile.mjs'

const compact = { Company: { email: 'VerifiedEmailAddress' } }
const email = (view) => view.uses['Company.email']

test('inspection follows a changed parent, while an intentional same-value edit stays local', () => {
  const inspected = expand(compact)
  assert.equal(email(inspected).ensures.maxAge, '30d')
  assert.deepEqual(collapse(inspected), compact)
  const saved = edit(inspected, 'Company.email', 'maxAge', '30d')
  assert.equal(email(expand(saved)).origins.maxAge, 'Company.email')
  assert.notEqual(expand(saved).revision, inspected.revision)

  const next = structuredClone(catalog)
  next.types.VerifiedEmailAddress.ensures.maxAge = '14d'
  assert.equal(email(expand(collapse(inspected), next)).ensures.maxAge, '14d')
  assert.equal(email(expand(saved, next)).ensures.maxAge, '30d')
  assert.deepEqual(edit(expand(saved), 'Company.email', 'maxAge', undefined), compact)
  assert.deepEqual(inspected, expand(compact))
})

test('a 7-day guarantee refines the 30-day promise, 90 days loses it and a provider is a default', () => {
  const base = expand(compact)
  const local = expand(edit(base, 'Company.email', 'maxAge', '7d'))
  const weaker = expand(edit(base, 'Company.email', 'maxAge', '90d'))
  const other = expand(edit(base, 'Company.email', 'provider', 'other'))
  assert.deepEqual(local.conflicts, [])
  assert.deepEqual(other.conflicts, [])
  assert.deepEqual(email(other).ensures, email(base).ensures)
  assert.equal(email(other).origins.provider, 'Company.email')
  assert.deepEqual(weaker.conflicts, [
    {
      use: 'Company.email',
      parent: 'VerifiedEmailAddress',
      rule: 'maxAge',
      required: '30d',
      actual: '90d',
    },
  ])
  const registry = structuredClone(catalog)
  registry.types.LastWeek = { base: 'VerifiedEmailAddress', ensures: { maxAge: '7d' } }
  const named = expand({ Company: { email: 'LastWeek' } }, registry)
  assert.deepEqual(email(named).ensures, email(local).ensures)
  assert.equal(email(named).origins.maxAge, 'LastWeek')
  assert.deepEqual(named.conflicts, [])
})

test('operation guarantees follow the declared result fields and retain the particular use', () => {
  const base = expand(example)
  const enriched = base.uses['Company.enrich']
  assert.equal(enriched.type, 'Company')
  assert.deepEqual(enriched.input, { domain: 'Domain' })
  assert.equal(enriched.ensures.maxAge, '90d')
  assert.equal(enriched.ensures.sourced, true)
  assert.deepEqual(enriched.includes, ['Company.email'])
  const updated = expand(edit(base, 'Company.email', 'maxAge', '7d'))
  assert.deepEqual(updated.obligations['Company.enrich']['Company.email.maxAge'], '7d')
  assert.deepEqual(updated.obligations['Company.enrich']['Company.enrich.maxAge'], '90d')
  assert.equal(updated.obligations['Entitlement.grant']['Entitlement.grant.retrySafe'], true)
  assert.deepEqual(base, expand(JSON.parse(JSON.stringify(example))))
  assert.notEqual(updated.revision, base.revision)
})

test('requiring an account narrows eligible callers, while an adapter choice keeps the promise', () => {
  const update = (key, value) => expand(edit(expand(example), 'Company.enrich', key, value))
  assert.deepEqual(update('provider', 'index').conflicts, [])
  assert.equal(update('account', true).conflicts[0].rule, 'account')
  assert.deepEqual(update('validDomain', false).conflicts, [])
  assert.equal(update('sourced', false).conflicts[0].rule, 'sourced')
})

test('unknown declarations, unsupported modifiers and partial edits cannot silently lose obligations', () => {
  for (const declaration of [
    {},
    { Company: {} },
    { Company: { email: 'Missing' } },
    { Company: { email: 'VerifiedEmailAddress!' } },
    { Company: { email: { type: 'VerifiedEmailAddress', maxAge: '7d' } } },
    { Company: { email: { type: 'VerifiedEmailAddress', with: { maxAge: '-1d' } } } },
    { Company: { email: { type: 'VerifiedEmailAddress', with: { deliverable: 'yes' } } } },
    { Company: { 'enrich(wrong)': 'Company' } },
    { Company: { 'enrich(domain)': 'Anything' } },
    { Company: { 'enrich(domain)': 'Company', enrich: 'EmailAddress' } },
    { Company: { 'enrich(domain)': 'Company', 'enrich(other)': 'Company' } },
    { Company: { 'email.x': 'EmailAddress' } },
    { Company: { email: 'toString' } },
    { Company: { email: { type: 'VerifiedEmailAddress', with: [] } } },
  ])
    assert.throws(() => expand(declaration), Error, JSON.stringify(declaration))
  const cyclic = structuredClone(catalog)
  cyclic.types.EmailAddress.base = 'VerifiedEmailAddress'
  assert.throws(() => expand(compact, cyclic), /cyclic/)
  assert.throws(() => edit(expand(compact), 'Company.email', 'unknown', 'bad'), /edit/)
})

test('a generated Feature binds the actual operation and every obligation once, preserving typed values', () => {
  const { contract, feature, plan } = compile(example)
  assert.deepEqual(feature.vocabulary, ['implicit@1'])
  assert.equal(plan.cases.length, 4)
  const steps = plan.cases.find((c) => c.name === 'Company.enrich').steps
  assert.deepEqual(
    steps.filter((s) => s.phase === 'given').map((s) => s.op),
    ['Company.enrich.validDomain']
  )
  assert.equal(steps.find((s) => s.phase === 'when').op, 'Company.enrich')
  assert.deepEqual(
    steps
      .filter((s) => s.phase === 'then')
      .map((s) => s.op)
      .sort(),
    [
      'Company.email.deliverable',
      'Company.email.format',
      'Company.email.maxAge',
      'Company.email.type',
      'Company.enrich.maxAge',
      'Company.enrich.sameDomain',
      'Company.enrich.sourced',
      'Company.enrich.type',
    ]
  )
  assert.equal(contract.obligations['Company.email']['Company.email.deliverable'], true)
  const weaker = edit(contract, 'Company.email', 'maxAge', '90d')
  assert.equal(expand(weaker).conflicts.length, 1)
  assert.throws(() => compile(weaker), /weakened.*Company.email.maxAge/i)
})

test('denial is a separate obligation, without assuming a settled and authorized payment', () => {
  const { contract, plan } = compile(example)
  const denial = plan.cases.find((c) => c.name === 'Entitlement.grant.denied')
  assert.deepEqual(
    denial.steps.map((s) => s.op),
    ['Entitlement.grant.guardFailed', 'Entitlement.grant', 'Entitlement.grant.deniedNoEffect']
  )
  assert.equal(
    contract.obligations['Entitlement.grant.denied']['Entitlement.grant.deniedNoEffect'],
    true
  )
  assert.equal(
    Object.hasOwn(contract.obligations['Entitlement.grant'], 'Entitlement.grant.deniedNoEffect'),
    false
  )
  assert.throws(() => compile(edit(contract, 'Entitlement.grant', 'authorized', false)), /Weakened/)
})

test('a named scalar spec cannot silently capture a Noun with the same name', () => {
  assert.throws(
    () => expand({ ...compact, VerifiedEmailAddress: { address: 'string' } }),
    /ambiguous/i
  )
})

test('a partial type cannot redefine an inherited guarantee as a default', () => {
  const changed = structuredClone(catalog)
  changed.types.VerifiedEmailAddress.defaults.format = 'plain'
  assert.throws(() => expand(compact, changed), /ambiguous/i)
})

test('an unchanged local edit can lose a tightened parent claim, and reset restores it', () => {
  const changed = structuredClone(catalog)
  const local = edit(expand(compact), 'Company.email', 'maxAge', '30d')
  changed.types.VerifiedEmailAddress.ensures.maxAge = '14d'
  const next = expand(local, changed)
  assert.equal(next.conflicts[0].rule, 'maxAge')
  assert.throws(() => compile(local, changed), /Weakened/)
  const reset = edit(next, 'Company.email', 'maxAge', undefined)
  assert.equal(
    compile(reset, changed).contract.obligations['Company.email']['Company.email.maxAge'],
    '14d'
  )
})

test('one GraphDL graph resolves declared scalars, genuine Noun edges and separate operations', () => {
  const mixed = {
    ...example,
    Company: { ...example.Company, owner: 'Person' },
    Person: { name: 'string' },
  }
  const graph = dataGraph(mixed)
  assert.equal(validateGraph(graph).valid, true)
  const fields = graph.entities.get('Company').fields
  assert.equal(fields.get('email').scalarType, 'VerifiedEmailAddress')
  assert.equal(fields.get('email').type, 'string')
  assert.equal(fields.get('owner').relatedType, 'Person')
  assert.equal(fields.has('enrich(domain)'), false)
  assert.equal(graph.entities.get('Entitlement').fields.size, 0)
  assert.deepEqual(
    buildDependencyGraph(graph).edges.map((e) => [e.from, e.to]),
    [['Company', 'Person']]
  )
  const { contract } = compile(mixed)
  assert.equal(contract.uses['Company.owner'].relation, 'Person')
  assert.equal(contract.obligations['Company.enrich']['Company.owner.type'], 'Person')
  assert.equal(contract.obligations['Company.enrich']['Company.email.maxAge'], '30d')
  assert.equal(buildDependencyGraph(dataGraph(example)).edges.length, 0)
  assert.equal(
    expand(example).revision,
    'c7320bcae1ba094c5dc8e7c9554f77de41986f4d957ef3543a1561f77238d7d1'
  )
})
