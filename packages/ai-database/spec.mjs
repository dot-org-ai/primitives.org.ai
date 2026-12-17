import { createDurableProvider } from './src/durable.ts'
import { DOSqliteAdapter } from './src/do-sqlite-adapter.ts'
import { CascadeWriteStrategy } from './src/cascade-write-strategy.ts'
import { createPipelinesIcebergEmitter } from './src/pipelines-iceberg-emitter.ts'

export default [
  {
    id: 'cascade-projection',
    given: 'an order in a named cascade and tenant',
    when: 'the cascade writes through the Durable Object adapter',
    then: 'only a successful write emits an order with the same shard and tenant',
    domains: { cascadeId: ['a', 'b'], tenantId: ['north', 'south'], accepted: [false, true] },
    model: ({ cascadeId, tenantId, accepted }) => {
      const shard = 'cascade:' + cascadeId
      return {
        inserted: accepted ? 1 : 'rejected',
        calls: accepted
          ? [
              [shard, 'o1'],
              ['things', shard, tenantId, 'o1'],
            ]
          : [[shard, 'o1']],
      }
    },
    observe: async ({ cascadeId, tenantId, accepted }) => {
      const calls = []
      const namespace = {
        idFromName: (name) => name,
        get: (name) => ({
          async fetch(url, init) {
            const row = JSON.parse(init.body)
            calls.push([name, row.id])
            return accepted
              ? Response.json(row)
              : Response.json({ error: 'write refused' }, { status: 503 })
          },
        }),
      }
      const strategy = new CascadeWriteStrategy({
        adapter: new DOSqliteAdapter({ namespace }),
        analyticalEmitter: createPipelinesIcebergEmitter({
          awaitSend: true,
          now: () => '2026-12-17T00:00:00.000Z',
          binding: {
            send(rows) {
              for (const row of rows) calls.push([row._table, row.shard_key, row.tenant_id, row.id])
            },
          },
        }),
      })
      const shard = strategy.pickShard({ cascadeId, tenantId })
      try {
        const result = await strategy.writeBatch(shard, {
          things: [{ id: 'o1', type: 'Order', data: { total: 20 } }],
        })
        return { inserted: result.thingsInserted, calls }
      } catch (error) {
        if (!error.message.includes('write refused')) throw error
        return { inserted: 'rejected', calls }
      }
    },
  },

  {
    id: 'snapshot-boundaries',
    given: 'a private listing at an exact commit with a required owner generation and receipt',
    when: 'a projection supplies a possibly stale, foreign or divergent snapshot',
    then: 'only the requested scope, commit and generation covering the receipt allow the read',
    domains: {
      tenant: ['one', 'two'],
      env: ['live', 'test'],
      gen: [1, 2],
      commit: ['old', 'latest'],
      coverage: ['stale', 'exact', 'fork', 'later'],
    },
    model: ({ tenant, env, gen, commit, coverage }) =>
      tenant === 'one' &&
      env === 'test' &&
      gen === 2 &&
      commit === 'latest' &&
      (coverage === 'exact' || coverage === 'later'),
    async observe({ tenant, env, gen, commit, coverage }) {
      const scope = { tenant: 'one', env: 'test', ns: 'homes', branch: 'main', variant: 'A' }
      const receipt = {
        ...scope,
        obj: 'local',
        owner: 'seller',
        gen: 2,
        epoch: 1,
        seq: '2',
        digest: 'a'.repeat(64),
      }
      const head = {
        ...receipt,
        tenant,
        env,
        gen,
        seq: coverage === 'later' ? '3' : coverage === 'stale' ? '1' : '2',
        digest: coverage === 'exact' ? receipt.digest : 'b'.repeat(64),
      }
      const client = {
        async query() {
          return {
            pins: [{ scope, heads: [head], commit }],
            rows: [{ ...head, type: 'Home', id: 'A', data: '{"price":319000}', deleted: 0 }],
          }
        },
      }
      const provider = createDurableProvider({ scope, route: () => 'seller', client })
      try {
        const item = await provider
          .snapshot({ asOf: ['latest'], atLeast: [receipt] })
          .get('Home', 'A')
        return item?.price === 319000
      } catch (error) {
        if (!['scope_mismatch', 'incomplete_snapshot'].includes(error.message)) throw error
        return false
      }
    },
  },
]
