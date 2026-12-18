// Trusted local host. The operating model and expected results belong to
// the reviewer. A replaceable playbook supplies only named observations.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  bindStartupOperations,
  defineStartup,
} from '../../packages/autonomous-startups/src/index.ts'
import { proposeFeature } from '../../packages/digital-specs/src/finite.mjs'
import { checkSubject } from '../../packages/digital-specs/src/subject.mjs'
import { prepareOperations, replayOperations } from './operations.mjs'
import { model, requirements } from './support.mjs'
import { playbook } from './playbook.mjs'

// Independent terms approved for each startup. The two instances can share
// one set of operating requirements even though they charge different fees.
const prices = { basic: 99, plus: 199 }
function bind(name, variant, cents = prices[name]) {
  const startup = defineStartup({
    name,
    homepage: 'https://' + name + '.example.test/',
    business: { name },
    offers: [
      {
        name: 'Ticket resolution',
        version: '1',
        pricing: { model: 'per-use', pricePerUnit: cents / 100, currency: 'USD' },
        endpoints: [],
      },
    ],
  })
  return bindStartupOperations(startup, model, {
    environment: 'test',
    tenant: name,
    release: 'build-1',
    playbook: variant + '@1',
    offers: { helpdesk: 'Ticket resolution' },
  })
}

function properties(name, observers) {
  const offerChecks = model.parts.helpdesk.checks
  const contracts = requirements(prices[name]).filter(
    ({ id }) => offerChecks.includes(id) === (name !== 'support')
  )
  return prepareOperations(model, name, contracts, observers)
}

function approved(name) {
  return Object.fromEntries(
    ['support', name].map((key) => [
      key,
      readFileSync(new URL(key + '.feature', import.meta.url), 'utf8'),
    ])
  )
}

async function exercise(name, variant, { omit, cents } = {}) {
  const subject = bind(name, variant, cents)
  const price = subject.offers.helpdesk.pricing
  const observers = playbook(variant, Math.round(price.pricePerUnit * 100))
  if (omit) delete observers[omit]
  const profiles = approved(name)
  const examples = []
  const evidence = {}
  for (const [key, profile] of Object.entries(profiles)) {
    const run = await checkSubject(profile, await properties(key, observers), subject)
    examples.push(...run.counterexamples)
    evidence[key] = JSON.parse(JSON.stringify(run.replay))
  }
  const report = replayOperations(subject, profiles, evidence)
  return { subject, report, examples, evidence }
}

const [flag, key, ...extra] = process.argv.slice(2)
if (extra.length || (flag !== '--propose' && (key || (flag && flag !== '--json'))))
  throw Error('Usage: pnpm verify:business [--json | --propose support|basic|plus]')
if (flag === '--propose') {
  if (key !== 'support' && !Object.hasOwn(prices, key))
    throw Error('Expected support, basic or plus')
  process.stdout.write(proposeFeature(await properties(key, {})))
} else {
  const runs = []
  for (const name of Object.keys(prices)) {
    for (const variant of ['internal', 'partner']) {
      const run = await exercise(name, variant)
      assert.equal(run.report.status, 'pass')
      runs.push(run)
    }
  }

  // A passing price check cannot make a broken capability sellable.
  const early = await exercise('basic', 'early')
  assert.equal(early.report.status, 'fail')
  assert.deepEqual(early.report.parts.resolve.failed, ['durable-credit'])
  assert.equal(early.report.parts.helpdesk.own, 'pass')
  assert.equal(early.report.parts.helpdesk.status, 'fail')
  assert.deepEqual(early.report.parts.helpdesk.blockedBy, ['resolve'])
  assert.equal(early.examples[0].expected[0], 'pending')
  assert.equal(early.examples[0].actual[0], 'earned')

  const incomplete = await exercise('basic', 'partner', { omit: 'specialist-review' })
  assert.equal(incomplete.report.parts.helpdesk.status, 'inconclusive')
  assert.equal(incomplete.report.parts.helpdesk.own, 'pass')
  const repriced = await exercise('basic', 'internal', { cents: prices.plus })
  assert.deepEqual(repriced.report.parts.helpdesk.failed, ['customer-fee'])
  assert.equal(repriced.report.parts.resolve.status, 'pass')

  const { subject, evidence } = runs[0]
  const profiles = approved('basic')
  for (const other of [
    runs[1].subject,
    runs[2].subject,
    repriced.subject,
    { ...subject, release: 'build-2' },
  ])
    assert.throws(() => replayOperations(other, profiles, evidence), /Mismatched/)
  assert.throws(
    () => replayOperations(subject, profiles, { ...evidence, extra: evidence.support }),
    /Unexpected profile/
  )
  // A new bundle can have a matching subject but a stale approved model.
  // Removing the human review dependency must require a new review.
  const weakened = structuredClone(subject)
  weakened.model.parts.review.requires = []
  const stale = await checkSubject(
    profiles.support,
    await properties('support', playbook('internal', prices.basic)),
    weakened
  )
  // A second read must not substitute different prerequisites after replay.
  let reads = 0
  const changing = {
    ...stale.replay,
    get claims() {
      if (++reads > 1) throw Error('Reread claims')
      return stale.replay.claims
    },
  }
  assert.throws(
    () => replayOperations(weakened, profiles, { support: changing }),
    /Mismatched operating requirement/
  )

  const partial = replayOperations(subject, profiles, { basic: evidence.basic })
  assert.equal(partial.parts.helpdesk.own, 'pass')
  assert.equal(partial.parts.helpdesk.status, 'inconclusive')

  if (flag === '--json') {
    console.log(
      JSON.stringify({ attested: false, runs, controls: { early, incomplete, repriced } })
    )
  } else {
    for (const { subject, evidence } of runs) {
      const count = Object.values(evidence).reduce((n, e) => n + e.claims.length, 0)
      console.log('PASS', subject.tenant, subject.playbook, count, 'comparisons')
    }
    console.log(
      'Detected early credit, absent review evidence, changed pricing and foreign replay.'
    )
  }
}
