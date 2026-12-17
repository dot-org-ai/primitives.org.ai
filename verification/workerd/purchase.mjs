// Loopback host only. The driver keeps the workflow envelope and independent
// observations between processes. The owner must recover solely from SQLite.
import { createCloudflareWorkflowsDurableExecution } from '../../packages/ai-workflows/src/durable-execution.ts'
import { DurableOwner } from '../../packages/digital-objects/src/durable-worker.ts'
import { routeKey } from '../../packages/digital-objects/src/durable-contract.ts'

const types = ['Order', 'Event', 'Meter', 'Audit']

export class PurchaseOwner extends DurableOwner {
  get maxBatchSize() {
    return 4
  }
  async authorize(route, operation) {
    if (routeKey(route) !== routeKey(this.scope) || (operation === 'write' && this.revoked))
      throw Error('forbidden')
  }
  beforeCommit(row) {
    if (this.abort && row.type === 'Audit') throw Error('aborted')
  }
  async snapshot() {
    const current = []
    for (const type of types) {
      const row = await this.get(this.scope, type, 'A')
      current.push(row ? JSON.parse(row.data) : null)
    }
    const rows = await this.history(this.scope)
    return {
      current,
      history: rows.map(({ seq, env, type, act, session }) => [seq, env, type, act, session]),
      receipts: (await this.inspect(this.scope)).receipts,
    }
  }
  async probe({ env, attempt }, saved) {
    const route = {
      tenant: 'one',
      env,
      ns: 'orders',
      branch: 'main',
      variant: 'control',
      owner: 'orders',
      obj: this.ctx.id.toString(),
      gen: 1,
      epoch: 1,
    }
    this.scope = route
    const first = saved === undefined
    const reloaded = first ? null : await this.snapshot()
    const change = first ? 'none' : attempt.retry
    this.abort = first && attempt.first === 'abort'
    const alternate = {
      tenant: { tenant: 'two' },
      environment: { env: env === 'test' ? 'live' : 'test' },
      generation: { gen: 2 },
    }
    let payload = saved
    const binding = {
      async create({ params }) {
        payload = params
        return { id: 'run' }
      },
    }
    const adapter = createCloudflareWorkflowsDurableExecution({ binding, waitForCompletion: false })
    if (!first && attempt.first === 'advanced') {
      await this.mutate(route, {
        type: 'Order',
        id: 'A',
        event: 'approve',
        expected: '1',
        data: '{"state":"approved"}',
        actor: 'reviewer',
        session: 'later',
        act: 'review',
        key: 'review',
        step: 0,
      })
    }
    this.revoked = change === 'revoked'
    const submit = (workflow) =>
      workflow.step('save', async () => {
        const { id, units } = workflow.input
        const data = [
          { state: 'submitted' },
          { event: 'submitted', order: id },
          { units: change === 'payload' ? units + 1 : units, order: id },
          { actor: 'buyer', order: id },
        ]
        const commands = types.map((type, step) => ({
          type,
          id,
          step,
          actor: change === 'actor' ? 'other' : 'buyer',
          session: first ? 'first' : 'renewed',
          act: workflow.instanceId,
          key: workflow.instanceId + '/save',
          event: 'submit',
          expected: first && attempt.first === 'stale' && type === 'Meter' ? '1' : '0',
          data: JSON.stringify(data[step]),
        }))
        const requested = { ...route, ...alternate[change] }
        return this.mutateBatch(requested, commands, requested.gen)
      })
    if (first) await adapter.run('submit', submit, { id: 'A', units: 1 })
    else adapter.register('submit', submit)

    let outcome
    try {
      outcome = await adapter.entrypointHandler(
        { payload, instanceId: 'run' },
        {
          async do(_name, run) {
            const receipts = await run()
            if (first) throw Error('lost_reply')
            return receipts
          },
        }
      )
    } catch (error) {
      if (
        ![
          'aborted',
          'version_conflict',
          'lost_reply',
          'idempotency_conflict',
          'forbidden',
          'fenced',
        ].includes(error.message)
      )
        throw error
      outcome = error.message
    }
    const state = await this.snapshot()
    if (!first) return { outcome, state, reloaded }
    const page = await this.receiptPage(route, await this.head(route))
    return { payload, outcome, state, originals: page.receipts }
  }
}
