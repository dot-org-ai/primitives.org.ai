// Exercise the built public API in fresh processes. Only SQLite survives a handoff.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  openOrganization,
  sqliteJournal,
} from '../../packages/autonomous-startups/dist/franchise/index.js'
import {
  acceptance,
  appointments,
  deployment,
  deskHost,
  fulfill,
  knowledge,
  owner,
} from './desk.mjs'

const count = 2048
const [, script, directory, phase] = process.argv
if (!directory) {
  const temp = mkdtempSync(join(tmpdir(), 'franchise-'))
  try {
    for (const stage of ['start', 'replace', 'audit']) {
      execFileSync(process.execPath, [script, temp, stage], { stdio: 'inherit' })
    }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
} else {
  const db = new DatabaseSync(join(directory, 'organizations.sqlite'))
  const bank = new DatabaseSync(join(directory, 'provider.sqlite'))
  // Batch disk sync in this scale experiment. The workerd test exercises separate durable commits.
  for (const database of [db, bank]) database.exec('BEGIN')
  const journal = sqliteJournal({ exec: (query, ...args) => db.prepare(query).all(...args) })
  bank.exec(
    'CREATE TABLE IF NOT EXISTS effects (key TEXT PRIMARY KEY, startup TEXT, receipt TEXT, charged INTEGER)'
  )
  const get = bank.prepare('SELECT receipt FROM effects WHERE key=?')
  const put = bank.prepare('INSERT INTO effects VALUES (?,?,?,?)')
  const settlement = bank.prepare('SELECT key,receipt FROM effects WHERE startup=? AND charged=1')
  const start = Date.UTC(2026, 0, 5)
  let at = start
  const host = deskHost(() => at, {
    async lookup({ key }) {
      const row = get.get(key)
      return row ? JSON.parse(row.receipt) : 'absent'
    },
    async perform(instruction) {
      const receipt = fulfill(instruction, at)
      // A repeated dispatch is a hard failure, even if a real provider would deduplicate.
      put.run(
        instruction.key,
        instruction.job.owner.startup,
        JSON.stringify(receipt),
        Number(!!receipt.paid)
      )
      if (receipt.paid) throw Error('Lost provider acknowledgement')
      return receipt
    },
  })
  for (let n = 0; n < count; n++) {
    const scope = owner(n)
    const org = openOrganization(journal, scope, host)
    const id = 'order-1' // Every startup shares the same local order ID.
    if (phase === 'start') {
      at = start
      org.deploy(deployment(n))
      org.remember(knowledge(n))
      assert.equal(org.accept(acceptance(id)), start + 300000)
      // Only promote the challenger when it preserves the inquiry and adds the buyer salutation.
      const promoted = await org.improve(id, appointments(n, 3)[0], (job, baseline, trial) => {
        const greeting = 'Hello ' + job.order.customer + ','
        return (
          !baseline.startsWith(greeting) &&
          trial.startsWith(greeting) &&
          trial.includes(job.order.request)
        )
      })
      assert.equal(promoted, true)
      assert.equal(
        bank.prepare('SELECT COUNT(*) AS n FROM effects WHERE startup=?').get(scope.startup).n,
        0
      )
      await assert.rejects(org.run(id), /Lost provider acknowledgement/)
      assert.equal(org.inspect().orders[0].pending.charge.amount, '250')
      assert.equal(org.inspect().books.events.length, 0)
    } else if (phase === 'replace') {
      at = start + 5000
      const before = org.inspect()
      org.appoint(appointments(n, 2))
      for (const [i, seat] of org.inspect().staff.entries()) {
        assert.equal(seat.epoch, before.staff[i].epoch + 1)
        for (const k of ['identity', 'profile', 'persona', 'soul', 'model', 'harness']) {
          assert.notEqual(seat.agent[k], before.staff[i].agent[k])
        }
      }
      // Change the next offer without rewriting the first buyer's contract.
      const release = deployment(n, 2)
      release.definition.offers.help.price.amount = '300'
      release.definition.offers.help.deadlineMs = 600000
      org.deploy(release)
      assert.equal(org.accept(acceptance(id)), start + 300000)
      assert.equal(await org.step(id), 'advanced')
      assert.deepEqual(
        org.inspect().books.balances.map((row) => [row.account, row.amount]),
        [
          ['cash', '250'],
          ['deferred', '-250'],
        ]
      )
      assert.equal(await org.run(id), 'complete')
      at = Date.UTC(2026, 1, 1)
      const transactions = settlement.all(scope.startup).map(({ key, receipt }) => {
        const paid = JSON.parse(receipt)
        return { id: paid.id, cause: key, ...paid.paid }
      })
      assert.equal(transactions.length, 1)
      org.close({ scope, id: 'statement-1', period: '2026-01', transactions })
    } else {
      at = Date.UTC(2026, 1, 2)
      const { orders, books, facts } = org.inspect()
      assert.deepEqual(facts, [knowledge(n)])
      assert.equal(orders.length, 1)
      const [order] = orders
      assert.deepEqual(order.accepted, acceptance(id))
      assert.equal(order.due, start + 300000)
      assert.equal(order.pending, null)
      assert.equal(order.done.length, 5)
      assert.equal(order.done[0].agent.identity, 'desk-' + n + '-intake-v3')
      assert.equal(order.done[2].instruction.author.identity, 'desk-' + n + '-cashier-v1')
      assert.equal(order.done[2].agent.identity, 'desk-' + n + '-cashier-v2')
      assert.match(order.done[3].receipt.output, /^Hello buyer-order-1,/)
      assert.ok(order.done[3].receipt.output.includes(scope.startup + '/shipping-manual.'))
      assert.ok(order.done[4].receipt.output.includes('Track shipment'))
      assert.equal(books.closedThrough, '2026-01')
      assert.deepEqual(
        books.balances.map((row) => [row.account, row.amount]),
        [
          ['cash', '250'],
          ['revenue', '-250'],
        ]
      )
      const result = org.score('v1')
      assert.equal(result.total.agentOnly, 'pass')
      assert.equal(result.objectives.onTime.status, 'pass')
      assert.equal(org.score('v2').total.autonomy, 'inconclusive')
    }
  }
  if (phase === 'audit') {
    assert.equal(bank.prepare('SELECT COUNT(*) AS n FROM effects').get().n, count * 5)
    assert.equal(bank.prepare('SELECT SUM(charged) AS n FROM effects').get().n, count)
  }
  for (const database of [bank, db]) {
    database.exec('COMMIT')
    database.close()
  }
  console.log('PASS', phase, count, 'independent organizations')
}
