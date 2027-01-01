// Loopback host only. An owner and an outside provider keep separate SQLite files.
// The first process stops around the provider call. The second has only those files.
import { DurableObject } from 'cloudflare:workers'
import { createCloudflareWorkflowsDurableExecution } from '../../packages/ai-workflows/src/durable-execution.ts'
import { canonical, routeKey } from '../../packages/digital-objects/src/durable-contract.ts'
import {
  auditEffects,
  createEffectRunner,
} from '../../packages/digital-objects/src/durable-effects.ts'
import { DurableOwner } from '../../packages/digital-objects/src/durable-worker.ts'

const budget = 'cards/2026-12'

export class CardProvider extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    ctx.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS cards (n INTEGER PRIMARY KEY, key TEXT, body TEXT, amount TEXT)'
    )
  }
  async issue(key, body, amount, dedupes) {
    const { sql } = this.ctx.storage
    const [prior] = dedupes ? sql.exec('SELECT * FROM cards WHERE key=?', key).toArray() : []
    if (prior && prior.body !== body) throw Error('key_reused')
    const { n } =
      prior ??
      sql
        .exec('INSERT INTO cards(key,body,amount) VALUES(?,?,?) RETURNING n', key, body, amount)
        .one()
    return { id: 'card_' + n, amount }
  }
  async statement() {
    const rows = this.ctx.storage.sql.exec('SELECT n,key,amount FROM cards ORDER BY n').toArray()
    return rows.map(({ n, key, amount }) => ({ id: 'card_' + n, key, amount }))
  }
}

export class EffectOwner extends DurableOwner {
  get maxBatchSize() {
    return 2
  }
  async authorize(route) {
    if (routeKey(route) !== routeKey(this.scope)) throw Error('forbidden')
  }

  async observe(cards) {
    const pin = await this.head(this.scope)
    const statement = (await cards.statement()).map(({ id, amount }) => ({ id, amount }))
    const rows = await this.history(this.scope, '0', 1000)
    const { effects, budgets, unmatched } = auditEffects(pin, rows, statement)
    const { held, spent } = budgets.get(budget)
    return {
      cards: statement.length,
      effects: [...effects.values()].map(({ key, version, status, reason }) =>
        [key, version, status, reason].filter(Boolean).join(' ')
      ),
      held,
      spent,
      unmatched: unmatched.length,
    }
  }

  async probe({ provider, stop, retry }, first) {
    this.scope = {
      tenant: 'one',
      env: 'test',
      ns: 'cards',
      branch: 'main',
      variant: 'control',
      owner: 'cards',
      obj: this.ctx.id.toString(),
      gen: 1,
      epoch: 1,
    }
    const cards = this.env.CARDS.getByName(this.scope.obj)
    const dedupes = provider === 'dedupes'
    let dead = false
    const alive = (make) => {
      if (dead) throw Error('process_gone')
      return make()
    }
    const runner = (revoked) =>
      createEffectRunner({
        owner: {
          getMany: (...args) => alive(() => this.getMany(...args)),
          mutateBatch: (...args) => alive(() => this.mutateBatch(...args)),
        },
        route: this.scope,
        replaces: null,
        actor: 'buyer',
        session: first ? 'first' : 'renewed',
        authorize: () => (revoked ? 'denied' : 'granted'),
        provider: () => ({
          idempotentForMs: dedupes ? 86400000 : 0,
          async perform({ key, input, reserve }) {
            if (first && stop === 'unsent') dead = true
            const receipt = await alive(() =>
              cards.issue(key, canonical(input), reserve.amount, dedupes)
            )
            if (first) {
              dead = stop === 'unrecorded'
              throw Error(dead ? 'process_gone' : 'lost_reply')
            }
            return receipt
          },
        }),
      })
    const request = {
      key: retry === 'fresh' && !first ? 'A8' : 'A7',
      operation: 'Card.issue',
      version: first ? 'v1' : 'v2',
      input: { name: retry === 'arguments' && !first ? 'Bob' : 'Ada' },
      reserve: { budget, currency: 'USD', amount: '60' },
    }
    const before = first ? null : await this.observe(cards)
    if (first) await runner().setLimit(budget, { currency: 'USD', amount: '120' })

    // A workflow repeats a step whose result it never stored, so the step itself is no protection.
    let payload
    const adapter = createCloudflareWorkflowsDurableExecution({
      waitForCompletion: false,
      binding: {
        async create({ params }) {
          payload = params
          return { id: 'run' }
        },
      },
    })
    await adapter.run(
      'issue',
      (workflow) =>
        workflow.step('issue', () => runner(!first && retry === 'revoked').run(workflow.input)),
      request
    )
    let outcome
    try {
      const state = await adapter.entrypointHandler(
        { payload, instanceId: 'run' },
        { do: (_name, run) => run() }
      )
      outcome = [state.status, state.reason].filter(Boolean).join(' ')
    } catch (error) {
      if (!['idempotency_conflict', 'lost_reply', 'process_gone'].includes(error.message))
        throw error
      outcome = error.message
    }
    const after = await this.observe(cards)
    if (first) return { outcome, after }

    // Finish the original Action. Evidence comes from the provider's statement, not from us.
    let state = await runner().resume('A7')
    if (state.status === 'active') {
      const card = (await cards.statement()).find(({ key }) => key === state.providerKey)
      state = await runner().reconcile('A7', {
        source: 'statement',
        ...(card
          ? { outcome: 'occurred', receipt: { id: card.id, amount: card.amount } }
          : { outcome: 'absent' }),
      })
    }
    return { before, outcome, after, final: await this.observe(cards) }
  }
}
