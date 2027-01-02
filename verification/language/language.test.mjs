import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { define, read } from './definition.mjs'
import { catalog, approveSelection } from './catalog.mjs'
import { assess, checks } from './evidence.mjs'

const text = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')
const examples = readdirSync(new URL('./examples/', import.meta.url))
  .filter((name) => name.endsWith('.mdx'))
  .map((name) => read(text('examples/' + name)))
const moduleAt = (name) =>
  examples.find((m) => m.header.$id === 'https://example.org/' + name + '/v1')
const graph = catalog(examples)
const short = {
  $context: 'https://schema.org.ai',
  $id: 'https://example.org/labels/v1',
  $type: 'Module',
  provides: { 'Label.print(text)': 'string' },
}

test('CL-01 · code and MDXLD share one validator, prose is never executable', () => {
  const doc = text('held-out/poster-pickup.mdx')
  const parsed = read(doc)
  assert.deepEqual(define(parsed.header, parsed.body), parsed)
  const edited = read(doc + '\nprovides:\n  Fake.publish(): Paid\n')
  assert.deepEqual(parsed.operations, edited.operations)
  assert.notEqual(
    catalog([parsed]).resolve('Poster.fulfill').revision,
    catalog([edited]).resolve('Poster.fulfill').revision
  )
  assert.throws(() => read(doc.replace('provides:', 'provides: {}\nprovides:')), /unique/)
  assert.throws(
    () => read(doc.replace('readyForPickup: true', 'readyForPickup: &a true')),
    /anchors/
  )
  assert.throws(
    () => read(doc.replace('replayEffectCount: 0', 'replayEffectCount: 1.00000000000000001')),
    /integer/
  )
  assert.throws(() => define({ ...short, provides: {} }), /at least one/)
  assert.throws(() => define({ ...short, types: { Label: { value: '->Absent' } } }), /Absent/)
  assert.throws(() => define({ ...short, privateKey: 'unused' }), /Unknown field/)
  assert.throws(() => define({ ...short, $id: 'local' }), /HTTPS/)
})

test('CL-02 · shorthand and long form agree, name collisions and ambiguous arguments fail', () => {
  const withOp = (provides) => define({ ...short, provides })
  const op = withOp({ 'Label.print(text)': { returns: 'string' } })
  assert.deepEqual(op.operations, define(short).operations)
  assert.deepEqual(
    withOp({ 'Label.print(text, copies)': 'string[]' }).operations['Label.print'].params,
    ['text', 'copies']
  )
  assert.throws(() => withOp({ 'Label.print(text, text)': 'string' }), /Duplicate/)
  assert.throws(() => withOp({ 'Label.print()': 'Job', ...short.provides }), /Duplicate capability/)
  assert.throws(() => withOp({ 'Label.print': 'string' }), /Noun.verb/)
  assert.throws(() => withOp({ 'Label.print()': { returns: 'string', ensure: {} } }), /Unknown/)
  assert.throws(() => withOp({ 'Label.print()': 'strnig' }), /result/)
})

test('CL-03 · static declarations compose without loading a source or running work', () => {
  const model = graph.resolve('Desk.fulfill')
  assert.deepEqual(model.pending, [])
  assert.equal(model.sources.length, 6)
  assert.equal(Object.keys(model.operations).length, 12)
  assert.deepEqual(model.operations['Desk.fulfill'].steps, [
    'Lead.qualify',
    'Market.research',
    'Brief.deliver',
  ])
  assert.deepEqual(model.operations['Desk.fulfill'].requires, [
    'Brief.deliver',
    'Lead.qualify',
    'Market.research',
  ])
  assert.deepEqual(model.operations['Contact.enrich'].ensures, {
    tenantIsolated: true,
    privateNotesPreserved: true,
  })
  assert.deepEqual(model.operations['Contact.enrich'].inherited.ensures, ['tenantIsolated'])
  assert(!Object.hasOwn(model.operations, 'Careers.scrape'))
  assert.deepEqual(graph.resolve('Hiring.refresh').operations['Hiring.refresh'].steps, [
    'Careers.scrape',
    'Hiring.publish',
  ])
  const info = graph.overview().find((m) => m.kind === 'Business')
  assert.deepEqual(info.offers, ['Single'])
  assert.equal(checks(model).claims.length, 26)
  assert.equal(catalog([...examples].reverse()).resolve('Desk.fulfill').revision, model.revision)
  model.operations['Desk.fulfill'].steps.reverse()
  assert.throws(() => approveSelection(model, model.revision), /approved/)
  assert.equal(graph.resolve('Desk.fulfill').operations['Desk.fulfill'].steps[0], 'Lead.qualify')
})

test('CL-04 · missing inputs stay visible, and adding one provider unblocks both branches', () => {
  const partial = catalog(examples.filter((m) => m !== moduleAt('countries')))
  assert.equal(partial.resolve('Desk.fulfill').pending[0].reason, 'missing')
  assert.equal(partial.resolve('Desk.fulfill').pending[0].path.at(-1), 'Country.lookup')
  assert.equal(partial.resolve('Desk.fulfill').revision, undefined)
  assert.deepEqual(partial.affected('Country.lookup'), [
    'Company.enrich',
    'Contact.enrich',
    'Desk.fulfill',
    'Lead.qualify',
    'Market.research',
  ])
  for (const op of ['Lead.qualify', 'Market.research']) {
    assert.equal(partial.resolve(op).pending.length, 1)
    assert.deepEqual(graph.resolve(op).pending, [])
  }
  for (const op of ['Contact.get', 'Desk.review'])
    assert.equal(partial.resolve(op).revision, graph.resolve(op).revision)
})

test('CL-04 · alternatives need an explicit selection, even when one came first', () => {
  const original = moduleAt('countries')
  const second = define({ ...original.header, $id: 'https://example.org/alternative' })
  const bindings = { 'Country.lookup': original.header.$id }
  for (const items of [
    [...examples, second],
    [second, ...examples],
  ]) {
    const view = catalog(items)
    assert.equal(view.resolve('Desk.fulfill').pending[0].reason, 'ambiguous')
    assert.equal(
      view.resolve('Desk.fulfill', bindings).revision,
      graph.resolve('Desk.fulfill').revision
    )
    const other = view.resolve('Desk.fulfill', { 'Country.lookup': second.header.$id })
    assert.notEqual(other.revision, graph.resolve('Desk.fulfill').revision)
    assert.throws(() => approveSelection(other, graph.resolve('Desk.fulfill').revision), /approved/)
  }
  const absent = catalog([second]).resolve('Country.lookup', bindings)
  assert.equal(absent.pending[0].reason, 'unavailable binding')
  assert.throws(() => catalog([...examples, original]), /Duplicate module/)
  assert.throws(() => graph.resolve('Desk.review', bindings), /Unused binding/)
})

test('CL-04 · cycles block only the affected operation', () => {
  const loop = define({
    ...short,
    provides: {
      'Label.print(text)': { returns: 'Job', requires: ['Queue.add'] },
      'Queue.add(job)': { returns: 'Job', requires: ['Label.print'] },
      'Queue.count()': 'number',
    },
  })
  const view = catalog([loop])
  assert.deepEqual(view.resolve('Queue.add').pending, [
    { reason: 'cycle', path: ['Queue.add', 'Label.print', 'Queue.add'] },
  ])
  assert.deepEqual(view.affected('Queue.add'), ['Label.print'])
  assert.deepEqual(view.resolve('Queue.count').pending, [])
})

test('CL-05 · required guarantees survive expansion and cannot be weakened', () => {
  const base = { ...short, requires: ['Queue.add'], ensures: { copies: 1 } }
  const expand = (op) =>
    define({ ...base, provides: { 'Label.print(text)': { returns: 'Job', ...op } } })
  const operation = expand({ steps: ['Queue.add'], ensures: { copies: 1, legible: true } })
    .operations['Label.print']
  assert.deepEqual(operation.requires, ['Queue.add'])
  assert.deepEqual(operation.ensures, { copies: 1, legible: true })
  assert.throws(() => expand({ ensures: { copies: 2 } }), /Conflicting/)
  assert.throws(() => expand({ ensures: { returned: true } }), /Reserved/)
  assert.throws(() => expand({ steps: [] }), /Empty steps/)
})

test('CL-06 · roles limit direct dependencies, terms only include local operations', () => {
  const alter = (mutate) => {
    const doc = structuredClone(moduleAt('research-desk').header)
    mutate(doc)
    return define(doc)
  }
  assert.throws(() => alter((d) => d.roles.Operator.may.pop()), /cannot invoke/)
  assert.throws(() => alter((d) => delete d.provides['Desk.fulfill(order)'].by), /needs a role/)
  assert.throws(() => alter((d) => (d.roles.Operator.budget.amount = -10)), /minor units/)
  assert.throws(() => alter((d) => (d.offers.Single.price.amount = 1.5)), /minor units/)
  assert.throws(() => alter((d) => (d.offers.Single.includes = ['Market.research'])), /undeclared/)
  assert.throws(() => alter((d) => (d.offers.Single.price.currency = 'usd')), /currency/)
  assert.equal(
    graph.resolve('Desk.fulfill').sources.find((s) => s.offers.Single).offers.Single.price.amount,
    2500
  )
})

test('CL-07 · held-out physical handoff distinguishes preparation, delivery and retries', () => {
  const raw = text('held-out/README.md').split('```text\n')[1].split('```')[0]
  assert.equal(
    createHash('sha256').update(raw).digest('hex'),
    '6b3a05c418ae376c6c17c2d80c9700fb215faeeac6c8ebd6f2572a5463c047d8'
  )
  const pickup = read(text('held-out/poster-pickup.mdx'))
  const selection = catalog([pickup]).resolve('Poster.fulfill')
  const { revision, operations } = selection
  assert.deepEqual(operations['Poster.fulfill'].steps, ['PrintJob.prepare', 'Poster.handOver'])
  assert.equal(operations['Poster.fulfill'].returns, 'PickupReceipt')
  const received = [
    ['PrintJob.prepare.returned', true],
    ['PrintJob.prepare.readyForPickup', true],
    ['Poster.handOver.returned', true],
    ['Poster.handOver.collectorAuthorized', true],
    ['Poster.fulfill.returned', true],
    ['Poster.fulfill.receiptMatchesOrder', true],
    ['Poster.fulfill.receiptMatchesApprovedRevision', true],
    ['Poster.fulfill.receiptMatchesAuthorizedCollector', true],
    ['Poster.fulfill.receiptMatchesHandoff', true],
    ['Poster.fulfill.replayEffectCount', 0],
    ['Poster.fulfill.steps', ['PrintJob.prepare', 'Poster.handOver']],
  ]
  const compare = (rows) =>
    assess(selection, revision, {
      revision,
      observations: rows.map(([id, actual]) => ({ id, actual })),
    })
  assert.equal(compare(received).status, 'pass')
  const reversed = structuredClone(received)
  reversed.at(-1)[1].reverse()
  assert.equal(compare(reversed).status, 'fail')
  const wrongOrder = structuredClone(pickup.header)
  wrongOrder.provides['Poster.fulfill(orderId, fileRevision, collectorId)'].steps.reverse()
  const reordered = catalog([define(wrongOrder)]).resolve('Poster.fulfill')
  assert.notDeepEqual(checks(reordered).plan, checks(selection).plan)
  assert.notEqual(reordered.revision, revision)
  assert.equal(compare(received.slice(0, 2)).status, 'inconclusive')
  for (const i of [3, 5, 6, 7, 8, 9]) {
    const bad = structuredClone(received)
    bad[i][1] = i === 9 ? 1 : false
    assert.equal(compare(bad).status, 'fail')
    assert.equal(compare(received.filter((_, k) => k !== i)).status, 'inconclusive')
  }
  const next = structuredClone(pickup.header)
  delete next.provides['PrintJob.prepare(orderId, fileRevision)']
  assert.equal(catalog([define(next)]).resolve('Poster.fulfill').pending[0].reason, 'missing')
  next.provides['PrintJob.print(orderId, fileRevision)'] = 'PrintJob'
  next.provides['Poster.fulfill(orderId, fileRevision, collectorId)'].steps[0] = 'PrintJob.print'
  const replacement = catalog([define(next)]).resolve('Poster.fulfill')
  assert.deepEqual(
    replacement.operations['Poster.fulfill'].ensures,
    operations['Poster.fulfill'].ensures
  )
  assert.throws(
    () => assess(replacement, replacement.revision, { revision, observations: [] }),
    /revision mismatch/
  )
})
