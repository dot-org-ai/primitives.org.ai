import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runWorkerd } from '../workerd/run.mjs'

const config = new URL('./wrangler.jsonc', import.meta.url)
const directory = await mkdtemp(join(tmpdir(), 'franchise-restart-'))
const run = (phase) => runWorkerd(config, directory, (request) => request('/' + phase, 'POST'))
try {
  // Each phase runs in a new process with only workerd's data directory in common.
  const interrupted = await run('interrupt')
  assert.equal(interrupted.desks.length, 2)
  assert.equal(interrupted.effects.length, 6)
  const replaced = await run('replace')
  assert.deepEqual(replaced.effects, interrupted.effects)
  const finished = await run('finish')
  const retried = await run('retry')
  assert.deepEqual(retried.effects, finished.effects)
  assert.equal(finished.effects.length, 10)

  for (const [index, { state }] of interrupted.desks.entries()) {
    const startup = 'desk-' + (index + 1)
    const [order] = state.orders
    assert.equal(state.owner.startup, startup)
    assert.equal(order.accepted.id, 'order-1')
    assert.equal(order.pending.job.step.id, 'collect')
    assert.equal(state.books.events.length, 0)
    const charges = interrupted.effects.filter((e) => e.startup === startup && e.paid)
    assert.equal(charges.length, 1)
    assert.equal(charges[0].key, order.pending.key)
    assert.deepEqual(charges[0].paid, { amount: '250', currency: 'USD' })

    const handoff = replaced.desks[index].state
    assert.deepEqual(handoff.orders, state.orders)
    assert.deepEqual(handoff.facts, state.facts)
    assert.equal(handoff.staff.length, 5)
    for (const seat of handoff.staff) assert.equal(seat.epoch, 2)

    const after = finished.desks[index].state
    assert.deepEqual(after.staff, handoff.staff)
    const [complete] = after.orders
    assert.equal(complete.due, order.due)
    assert.equal(complete.pending, null)
    assert.deepEqual(
      complete.done.map((step) => step.instruction.job.step.id),
      ['acquire', 'review', 'collect', 'deliver', 'support']
    )
    const [, , payment, delivery] = complete.done
    for (const { receipt } of complete.done) {
      const observed = finished.effects.find((effect) => effect.key === receipt.key)
      assert.deepEqual(observed, { startup, ...receipt })
    }
    assert.deepEqual(payment.instruction, order.pending)
    assert.equal(payment.receipt.id, charges[0].id)
    assert.equal(payment.instruction.author.identity, startup + '-cashier-v1')
    assert.equal(payment.agent.identity, startup + '-cashier-v2')
    assert.equal(delivery.agent.identity, startup + '-advisor-v2')
    assert.ok(delivery.receipt.output.includes(startup + '/shipping-manual'))
    assert.deepEqual(
      after.books.balances.map((b) => [b.account, b.amount]),
      [
        ['cash', '250'],
        ['revenue', '-250'],
      ]
    )
    assert.deepEqual(retried.desks[index].state, after)
    const { due, onTime, autonomy, agentOnly } = retried.desks[index].score
    assert.deepEqual([due, onTime, autonomy, agentOnly], [1, 1, 'pass', 'pass'])
  }
  // Later processes restore from a snapshot and still match a full replay.
  for (const { desks } of [interrupted, replaced, finished, retried]) {
    for (const { state, opened, history } of desks) {
      assert.ok(opened <= 4, 'Unbounded replay')
      assert.equal(history.revision, state.revision)
      assert.equal(history.unreadable, 0)
      assert.equal(history.snapshots.length, Math.min(2, Math.floor(state.revision / 4)))
    }
  }
  for (const index of [0, 1])
    assert.equal(retried.desks[index].history.digest, finished.desks[index].history.digest)
  console.log('PASS workerd recovered both desks after lost charge replies and agent handoffs')
} finally {
  await rm(directory, { recursive: true, force: true })
}
