import assert from 'node:assert/strict'
import test from 'node:test'
import { compile } from './compile.mjs'
import { edit } from './contract.mjs'
import { readData } from './data.mjs'
import example from './example.json' with { type: 'json' }

const base = compile(example)
const address = 'hello@fern.example'
const evidence = { address, deliverable: true, day: 70, source: 'mail-7' }
const request = { address, day: 100, mail: evidence }

test('email acceptance requires a positive, current observation about the exact address', () => {
  const read = (changes, profile = base) =>
    readData(profile, 'Company.email', { ...request, ...changes })
  assert.deepEqual(read({}), { status: 'ok', address, evidence })
  assert.equal(read({ address: 'broken' }).status, 'invalid')
  assert.equal(read({ mail: null }).status, 'unknown')
  assert.equal(read({ mail: { ...evidence, source: null } }).status, 'unknown')
  assert.equal(read({ mail: { ...evidence, deliverable: false } }).status, 'rejected')
  assert.equal(read({ mail: { ...evidence, deliverable: 'true' } }).status, 'unknown')
  assert.equal(read({ mail: { ...evidence, address: 'other@fern.example' } }).status, 'conflict')
  assert.equal(read({ day: 69 }).status, 'conflict')
  assert.equal(read({ day: 101 }).status, 'stale')
  const local = compile(edit(base.contract, 'Company.email', 'maxAge', '7d'))
  assert.equal(read({}, local).status, 'stale')
  assert.equal(read({ day: 77 }, local).status, 'ok')
})

test('enrichment normalizes a selected provider and composes both evidence clocks', () => {
  const enrich = (changes = {}, profile = base) =>
    readData(profile, 'Company.enrich', {
      ...request,
      domain: 'fern.example',
      directory,
      ...changes,
    })
  const directory = {
    domain: 'fern.example',
    employees: 0,
    email: address,
    day: 10,
    source: 'filing-15',
  }
  const expected = {
    status: 'ok',
    company: { domain: 'fern.example', employees: 0, email: address },
    provider: 'directory',
    source: 'filing-15',
    day: 10,
    mail: evidence,
  }
  assert.deepEqual(enrich(), expected)
  const other = compile(edit(base.contract, 'Company.enrich', 'provider', 'index'))
  const index = { host: 'fern.example', size: 3, contact: address, asOf: 21, ref: 'index-3' }
  assert.deepEqual(enrich({ index }, other), {
    ...expected,
    company: { ...expected.company, employees: 3 },
    provider: 'index',
    day: 21,
    source: 'index-3',
  })
  assert.equal(enrich({}, other).status, 'unknown')
  assert.equal(enrich({ domain: 'elm.example' }).status, 'conflict')
  assert.equal(enrich({ directory: { ...directory, day: 9 } }).status, 'stale')
  assert.equal(enrich({ directory: { ...directory, source: '' } }).status, 'unknown')
  assert.equal(enrich({ directory: { ...directory, employees: -1 } }).status, 'invalid')
  assert.equal(enrich({ mail: null }).status, 'unknown')
  const weekly = compile(edit(base.contract, 'Company.email', 'maxAge', '7d'))
  assert.equal(enrich({}, weekly).status, 'stale')
  assert.equal(enrich({ mail: { ...evidence, day: 93 } }, weekly).status, 'ok')
})

test('the example adapter refuses declarations it cannot implement', () => {
  const changes = [
    { Company: { 'enrich(domain)': 'Company' } },
    { Company: { ...example.Company, email: 'EmailAddress' } },
    { Company: { ...example.Company, extra: 'string' } },
    edit(base.contract, 'Company.enrich', 'validDomain', false),
    edit(base.contract, 'Company.enrich', 'provider', 'unregistered'),
  ]
  for (const source of changes)
    assert.throws(() => readData(compile(source), 'Company.enrich', request), /Unsupported/)
})
