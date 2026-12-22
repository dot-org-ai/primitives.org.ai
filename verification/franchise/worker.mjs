// Loopback test only. Each business has its own SQLite journal. Both use the
// same external provider so an unscoped idempotency key would collide.
import { DurableObject } from 'cloudflare:workers'
import {
  openOrganization,
  sqliteJournal,
  verifyOrganization,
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

export class Provider extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    ctx.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS effects (key TEXT PRIMARY KEY, startup TEXT, receipt TEXT)'
    )
  }

  async lookup(key) {
    const [row] = this.ctx.storage.sql.exec('SELECT receipt FROM effects WHERE key=?', key)
    return row ? JSON.parse(row.receipt) : 'absent'
  }

  async perform(instruction, at) {
    const receipt = fulfill(instruction, at)
    // Even a second attempt would fail this test at the provider's primary key.
    this.ctx.storage.sql.exec(
      'INSERT INTO effects VALUES (?,?,?)',
      instruction.key,
      instruction.job.owner.startup,
      JSON.stringify(receipt)
    )
    return receipt
  }

  async effects() {
    return this.ctx.storage.sql
      .exec('SELECT startup,receipt FROM effects ORDER BY key')
      .toArray()
      .map(({ startup, receipt }) => ({ startup, ...JSON.parse(receipt) }))
  }
}

export class Desk extends DurableObject {
  async advance(n, phase) {
    const at =
      Date.UTC(2026, 0, 5) + { interrupt: 0, replace: 1000, finish: 2000, retry: 300000 }[phase]
    const provider = this.env.PROVIDER.getByName('shared')
    const host = deskHost(() => at, {
      lookup: ({ key }) => provider.lookup(key),
      async perform(instruction) {
        const receipt = await provider.perform(instruction, at)
        // Lose the reply after the separate provider DO has acknowledged its write.
        if (receipt.paid) throw Error('Lost provider reply')
        return receipt
      },
    })
    // Count the events that a new process reads. A short interval exercises snapshots here.
    let reads = 0
    const { sql } = this.ctx.storage
    const counted = {
      exec(query, ...args) {
        const rows = sql.exec(query, ...args).toArray()
        reads += rows.filter((row) => 'event' in row).length
        return rows
      },
    }
    const journal = sqliteJournal(counted, { every: 4 })
    const org = openOrganization(journal, owner(n), host)
    const opened = reads
    const id = 'order-1'
    if (phase === 'interrupt') {
      org.deploy(deployment(n))
      org.remember(knowledge(n))
      org.accept(acceptance(id))
      try {
        await org.run(id)
        throw Error('Expected lost reply')
      } catch (error) {
        if (error.message !== 'Lost provider reply') throw error
      }
    } else if (phase === 'replace') {
      org.appoint(appointments(n, 2))
    } else if ((await org.run(id)) !== 'complete') {
      throw Error('Order was not completed')
    }
    const history = verifyOrganization(journal, owner(n))
    return { state: org.inspect(), score: org.score('v1').total, opened, history }
  }
}

export default {
  async fetch(request, env) {
    const phase = new URL(request.url).pathname.slice(1)
    const desks = await Promise.all(
      [1, 2].map((n) => env.DESKS.getByName(owner(n).startup).advance(n, phase))
    )
    const effects = await env.PROVIDER.getByName('shared').effects()
    return Response.json({ desks, effects })
  },
}
