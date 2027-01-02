import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { read, define } from './definition.mjs'
import { catalog } from './catalog.mjs'
import { assess } from './evidence.mjs'

// Conformance against the two worked examples in the portable draft. The
// expected signatures and observations are fixed here, outside the MDX.
if (!process.argv[2]) throw Error('Supply the path to capability-language.md')
const source = readFileSync(process.argv[2], 'utf8').replace(/\r\n/g, '\n')
const modules = [...source.matchAll(/^\x60{3}mdx\n([\s\S]*?)^\x60{3}$/gm)].map((m) => read(m[1]))
assert.equal(modules.length, 2)
const [places, business] = modules
const selected = catalog(modules).resolve('Report.prepare')
assert.deepEqual(selected.pending, [])
assert.deepEqual(places.header.types.Place, { code: 'string', name: 'string' })
assert.deepEqual(
  places.operations,
  define({
    ...places.header,
    provides: { 'Place.lookup(code)': { returns: 'Place' } },
  }).operations
)
const report = selected.operations['Report.prepare']
assert.deepEqual(report.steps, ['Place.lookup', 'Report.format'])
assert.deepEqual(report.requires, ['Place.lookup', 'Report.format'])
assert.deepEqual(report.ensures, { sourceNamed: true, sameCode: true })
assert.equal(business.header.roles.Analyst.budget.amount, 500)
assert.equal(business.header.offers.Basic.price.amount, 800)
assert.equal(catalog([business]).resolve('Report.prepare').pending[0].reason, 'missing')

const observations = [
  { id: 'Place.lookup.returned', actual: true },
  { id: 'Report.format.returned', actual: true },
  { id: 'Report.format.sourceNamed', actual: true },
  { id: 'Report.prepare.returned', actual: true },
  { id: 'Report.prepare.steps', actual: ['Place.lookup', 'Report.format'] },
  { id: 'Report.prepare.sourceNamed', actual: true },
]
const { revision } = selected
const check = (...rows) =>
  assess(selected, revision, { revision, observations: [...observations, ...rows] })
assert.equal(check({ id: 'Report.prepare.sameCode', actual: true }).status, 'pass')
assert.equal(check({ id: 'Report.prepare.sameCode', actual: false }).status, 'fail')
assert.equal(check().status, 'inconclusive')
console.log('Portable examples agree. Wrong code failed. Missing observation was inconclusive.')
