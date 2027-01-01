// Exercise the *built* entry points together. Local fixtures only.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { assemble } from '../../packages/ai-primitives/src/assembly.ts'

async function entry(name, key = './context') {
  const root = new URL(`../../packages/${name}/`, import.meta.url)
  const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))
  const paths = manifest.exports[key]
  assert.ok(paths?.types && (paths.import || paths.default), `${name} is missing ${key}`)
  readFileSync(new URL(paths.types, root))
  return import(new URL(paths.import ?? paths.default, root))
}

const { createContext, extendContext, inspectContext, digitalObjectsContext } = await entry(
  'digital-objects'
)
const { Noun, MemoryNounProvider } = await entry('digital-objects', '.')
const { databaseContext } = await entry('ai-database')
const { DB, createMemoryProvider } = await entry('ai-database', '.')
const { functionsContext } = await entry('ai-functions')
const { workflowsContext } = await entry('ai-workflows')
const { createWorkflowRuntime } = await entry('ai-workflows', '.')
const { agentContext } = await entry('autonomous-agents')
const { workerContext } = await entry('digital-workers')
const { humanContext } = await entry('human-in-the-loop')
const { businessContext } = await entry('business-as-code')
const { serviceContext } = await entry('services-as-software')
const { startupContext } = await entry('autonomous-startups')
const { defineStartup } = await entry('autonomous-startups', '.')

test('an existing order survives extension, a conflict and an attempted call after revocation', async () => {
  const Order = Noun('Order', { customer: 'string' }, { provider: new MemoryNounProvider() })
  const orders = createContext(digitalObjectsContext({ Order }))
  const order = await orders.Order.create({ customer: 'West' })
  const runtime = createWorkflowRuntime()
  const inputs = []
  let permitted = true
  const operation = { id: 'draft', version: '1' }
  const host = assemble(
    [operation],
    [
      {
        ...operation,
        async execute(input) {
          inputs.push(input)
          return 'draft'
        },
      },
    ],
    () => permitted
  )
  const draft = (strings, ...values) => host.invoke('draft', { strings, values })
  const base = extendContext(
    orders,
    databaseContext(DB({ Notice: { status: 'string' } }, { provider: createMemoryProvider() })),
    functionsContext(draft, { root: true }),
    businessContext({ business: { name: 'West' } }),
    serviceContext({ ask: async (q) => 'Answer to ' + q }),
    startupContext(defineStartup({ name: 'West', business: { name: 'West' } })),
    workerContext('Support', async (id) => id),
    humanContext('Pat', async (text) => text === 'draft')
  )
  const assigned = (event) =>
    extendContext(
      base,
      agentContext('Alex', draft, {
        draftNotice: (value) => draft`For ${value} about ${event}`,
      })
    )
  const $ = extendContext(base, workflowsContext(runtime, assigned))

  assert.equal($.Order, orders.Order)
  assert.equal((await $.Order.get(order.$id)).customer, 'West')
  assert.equal('agent' in $, false)
  assert.equal('on' in orders, false)
  assert.equal('event' in $, false)
  assert.throws(() => extendContext($, { id: 'other', members: { Order: null } }), /Order/)
  assert.throws(() => extendContext($, { id: 'other', members: {}, tag: draft }), /tag/)
  assert.deepEqual(
    inspectContext($)
      .filter((x) => x.tag)
      .map((x) => x.id),
    ['ai-functions']
  )
  assert.equal(inputs.length, 0)
  assert.equal($.business.percent(2, 4), 50)
  assert.equal($.startup.validate().valid, true)
  assert.equal(await $.service.ask('status'), 'Answer to status')
  assert.equal(await $.worker('O4'), 'O4')
  assert.deepEqual(await $.db.Notice.list(), [])

  const result = await $`Draft for ${order}`
  assert.equal(result, 'draft')
  assert.equal(inputs[0].values[0], order)
  assert.deepEqual([...inputs[0].strings], ['Draft for ', ''])
  const receipts = []
  $.on.Order.shipped(async (item, { event, agent, human }) => {
    await Promise.resolve()
    const text = await agent`For ${item} about ${event}`
    receipts.push({ event, agent: agent.$id, approved: await human(text) })
  })
  await runtime.dispatch('Order.shipped', order)
  assert.equal(receipts.length, 1)
  assert.equal(receipts[0].agent, 'Alex')
  assert.equal(receipts[0].approved, true)
  assert.equal(receipts[0].event.name, 'Order.shipped')
  assert.equal(inputs[1].values[0], order)
  assert.equal(inputs[1].values[1], receipts[0].event)
  assert.equal('event' in $, false)

  const { ai } = $
  const { agent } = assigned(receipts[0].event)
  permitted = false
  await assert.rejects($`Try again`, /operation_unavailable/)
  await assert.rejects(ai`Try again`, /operation_unavailable/)
  await assert.rejects(agent.draftNotice(order), /operation_unavailable/)
  assert.equal(inputs.length, 2)
})

test('scope@1 selects operations for one Business, Function and assignment at a time', async () => {
  // The host owns these selections. Neither arguments nor a prompt can set them.
  const west = {
    release: 'West/Test/R2',
    operations: ['readTicket', 'draft', 'requestReview', 'readProcess', 'propose', 'decide', 'pay'],
    functions: {
      'handleTicket@1': ['readTicket', 'draft', 'requestReview'],
      'draftReply@1': ['draft'],
      'reviseProcess@1': ['readProcess', 'propose'],
      'reviewRefund@1': ['decide'],
    },
  }
  const support = { actor: 'Alex', role: 'Support', ticket: 'T7' }
  const developer = { actor: 'Alex', role: 'Developer' }
  const finance = { actor: 'Maya', role: 'Finance', ticket: 'T7' }
  const grants = new Map([
    [support, new Set(['readTicket', 'draft', 'requestReview'])],
    [developer, new Set(['readProcess', 'propose'])],
    [finance, new Set(['decide'])],
  ])
  const ticket = { id: 'T7', order: 'O4', amount: 32, privateNote: 'restricted' }
  const effects = []
  let pending
  let decision

  async function bind(revision, assignment, parent) {
    const selected = west.operations.filter((id) => west.functions[revision].includes(id))
    const permits = (id) =>
      selected.includes(id) &&
      grants.get(assignment)?.has(id) === true &&
      (!parent || parent.permits(id))
    const operations = selected.map((id) => ({ id, version: '1' }))
    const providers = {
      readTicket(id) {
        if (id !== assignment.ticket || id !== ticket.id) throw Error('operation_unavailable')
        return { id, order: ticket.order, amount: ticket.amount }
      },
      draft() {
        effects.push('draft')
        return 'draft for O4'
      },
      readProcess: () => west.release,
      propose() {
        effects.push('proposal')
        return { base: west.release, stage: 'Test' }
      },
      requestReview() {
        pending ??= { ticket: assignment.ticket, amount: ticket.amount }
        return decision ?? 'pending'
      },
      decide() {
        assert.equal(pending?.ticket, assignment.ticket)
        assert.equal(pending.amount, 32)
        if (decision) return decision
        effects.push('decision by ' + assignment.actor)
        decision = Object.freeze({ approved: true })
        return decision
      },
      pay: () => effects.push('payment'),
      deploy: () => effects.push('deployment'),
      changeGrants: () => effects.push('grant change'),
      changePlatform: () => effects.push('platform change'),
    }
    const api = assemble(
      operations,
      Object.entries(providers).map(([id, execute]) => ({
        id,
        version: '1',
        execute: async (input) => execute(input),
      })),
      ({ id }) => permits(id)
    )
    const members = Object.fromEntries(
      (await api.list()).map(({ id }) => [id, (input) => api.invoke(id, input)])
    )
    const extensions = [{ id: revision, members }]
    if (members.draft) {
      extensions.push(
        functionsContext((strings, ...values) => members.draft({ strings, values }), { root: true })
      )
    }
    // The handler gets only $. The test also exercises the underlying dispatch directly.
    return { $: createContext(...extensions), api, permits }
  }

  const run = await bind('handleTicket@1', support)
  const dev = await bind('reviseProcess@1', developer)
  assert.deepEqual(Object.keys(run.$), ['readTicket', 'draft', 'requestReview', 'ai'])
  assert.deepEqual(Object.keys(dev.$), ['readProcess', 'propose'])
  assert.deepEqual(effects, [])
  const view = await run.$.readTicket('T7')
  assert.deepEqual(view, { id: 'T7', order: 'O4', amount: 32 })
  await assert.rejects(run.$.readTicket('T8'), /operation_unavailable/)
  await assert.rejects(run.api.invoke('propose', {}), /operation_unavailable/)
  assert.equal(await dev.$.readProcess(), 'West/Test/R2')
  assert.deepEqual(await dev.$.propose(), { base: 'West/Test/R2', stage: 'Test' })
  for (const op of ['readTicket', 'deploy', 'changeGrants', 'changePlatform'])
    await assert.rejects(dev.api.invoke(op, 'T7'), /operation_unavailable/)

  const helper = await bind('draftReply@1', support, run)
  assert.deepEqual(Object.keys(helper.$), ['draft', 'ai'])
  assert.equal(await helper.$`Draft for ${view}`, 'draft for O4')
  await assert.rejects(helper.api.invoke('requestReview', view), /operation_unavailable/)
  const nested = await bind('handleTicket@1', support, helper)
  assert.deepEqual(Object.keys(nested.$), ['draft', 'ai'])
  await assert.rejects(nested.api.invoke('requestReview', view), /operation_unavailable/)
  assert.equal(pending, undefined)
  const { draft } = helper.$
  grants.get(support).delete('draft')
  await assert.rejects(helper.$`Try again`, /operation_unavailable/)
  await assert.rejects(draft(view), /operation_unavailable/)
  const resumed = await bind('handleTicket@1', support)
  assert.deepEqual(Object.keys(resumed.$), ['readTicket', 'requestReview'])

  assert.equal(await resumed.$.requestReview(), 'pending')
  const unassigned = await bind('reviewRefund@1', support)
  assert.deepEqual(Object.keys(unassigned.$), [])
  await assert.rejects(unassigned.api.invoke('decide', view), /operation_unavailable/)
  const reviewer = await bind('reviewRefund@1', finance)
  assert.deepEqual(Object.keys(reviewer.$), ['decide'])
  await reviewer.$.decide()
  assert.deepEqual(await resumed.$.requestReview(), { approved: true })
  for (const op of ['decide', 'pay'])
    await assert.rejects(resumed.api.invoke(op, decision), /operation_unavailable/)
  assert.deepEqual(effects, ['proposal', 'draft', 'decision by Maya'])
})
