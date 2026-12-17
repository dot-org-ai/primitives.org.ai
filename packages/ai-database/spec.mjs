import { createDurableProvider } from './src/durable.ts'
import { DOSqliteAdapter } from './src/do-sqlite-adapter.ts'
import { CascadeWriteStrategy } from './src/cascade-write-strategy.ts'
import { createPipelinesIcebergEmitter } from './src/pipelines-iceberg-emitter.ts'

const testScope = { tenant: 'one', env: 'test', ns: 'homes', branch: 'main', variant: 'A' }
const sellerHead = {
  ...testScope,
  obj: 'local',
  owner: 'seller',
  gen: 2,
  epoch: 1,
  seq: '2',
  digest: 'a'.repeat(64),
}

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
      const scope = testScope
      const receipt = sellerHead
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
  {
    id: 'relationship-snapshot',
    given: 'a saved home linking to a listing on a second owner and a minimum seller receipt',
    when: 'a snapshot retries after lag and follows the typed link at its first successful commit',
    then: 'the receipt survives lag and only a live target on the pinned route and commit is returned',
    domains: {
      env: ['test', 'live'],
      lag: [false, true],
      target: [
        'present',
        'absent',
        'deleted',
        'external',
        'commit',
        'owner',
        'branch',
        'variant',
        'generation',
        'epoch',
        'object',
        'fork',
        'environment',
        'foreign-receipt',
      ],
    },
    model({ env, lag, target }) {
      if (target === 'foreign-receipt')
        return { calls: [], results: Array(lag ? 2 : 1).fill('scope_mismatch') }
      const outgoing = [env, 'outgoing', 'Home', 'A', 'listing', 'minimum:2']
      const calls = [outgoing]
      if (lag) calls.push(outgoing)
      if (target !== 'external') calls.push([env, 'point', 'Listing', 'mls:12/3', null, 'asOf:R2'])
      const outcome =
        {
          present: [{ $type: 'Listing', $id: 'mls:12/3', price: 319000 }],
          absent: [],
          deleted: 'unexpected_row',
          external: 'external_reference_use_query',
          commit: 'scope_mismatch',
          owner: 'scope_mismatch',
          branch: 'scope_mismatch',
          variant: 'scope_mismatch',
          environment: 'scope_mismatch',
        }[target] ?? 'incomplete_snapshot'
      return { calls, results: lag ? ['incomplete_snapshot', outcome] : [outcome] }
    },
    async observe({ env, lag, target }) {
      const scope = { ...testScope, env }
      const seller = { ...sellerHead, env }
      const other = env === 'live' ? 'test' : 'live'
      const calls = []
      const listing = { ...seller, owner: 'catalog', obj: 'listings', digest: 'b'.repeat(64) }
      const client = {
        async query(scopes, query, options) {
          const { kind, type, id, verb } = query
          const pin = options.asOf
            ? 'asOf:' + options.asOf.join()
            : 'minimum:' + options.atLeast?.[0]?.seq
          calls.push([scopes.map((item) => item.env).join(), kind, type, id, verb ?? null, pin])
          const stale = lag && calls.length === 1
          const head = stale ? { ...seller, seq: '1', digest: 'c'.repeat(64) } : seller
          const commit = stale ? 'R1' : kind === 'point' && target === 'commit' ? 'R3' : 'R2'
          const pins = [{ scope, commit, heads: [head, listing] }]
          if (kind === 'outgoing') {
            const ref =
              target === 'external' ? 'https://homes.example/A' : 'entity:Listing:mls%3A12%2F3'
            return {
              pins,
              rows: [{ ...head, type: 'Home', id: 'A', verb: 'listing', deleted: 0, ref }],
            }
          }
          const changes = {
            deleted: { deleted: 1 },
            owner: { owner: 'seller' },
            branch: { branch: 'preview' },
            variant: { variant: 'B' },
            environment: { env: other },
            generation: { gen: 1 },
            epoch: { epoch: 2 },
            object: { obj: 'old' },
            fork: { digest: 'f'.repeat(64) },
          }
          const row = {
            ...listing,
            type: 'Listing',
            id: 'mls:12/3',
            deleted: 0,
            data: '{"price":319000}',
            ...changes[target],
          }
          return { pins, rows: target === 'absent' ? [] : [row] }
        },
      }
      const route = (type) => (type === 'Home' ? 'seller' : 'catalog')
      const minimum = target === 'foreign-receipt' ? { ...seller, env: other } : seller
      const snapshot = createDurableProvider({ scope, route, client }).snapshot({
        atLeast: [minimum],
      })
      const results = []
      for (let attempt = 0; attempt < (lag ? 2 : 1); attempt++) {
        try {
          results.push(await snapshot.related('Home', 'A', 'listing'))
        } catch (error) {
          if (
            ![
              'scope_mismatch',
              'incomplete_snapshot',
              'unexpected_row',
              'external_reference_use_query',
            ].includes(error.message)
          )
            throw error
          results.push(error.message)
        }
      }
      return { calls, results }
    },
  },
  {
    id: 'generation-retry',
    given:
      'a conditional write and an owner whose configured generation can rotate after a lost reply',
    when: 'the caller retries with the same action, step and key on the same provider',
    then: 'a stale condition never reaches the owner and retries accept only the original generation and action',
    domains: {
      env: ['test', 'live'],
      generation: [1, 2],
      expected: ['none', 'current', 'stale', 'foreign'],
      reply: ['valid', 'generation', 'tenant', 'owner', 'key', 'act', 'step', 'environment'],
    },
    model({ env, generation, expected, reply }) {
      if (expected === 'foreign') return { calls: [], result: 'scope_mismatch' }
      if (expected === 'stale') return { calls: [], result: 'stale_generation' }
      const result =
        {
          valid: '3',
          generation: 'stale_generation',
          tenant: 'scope_mismatch',
          owner: 'scope_mismatch',
          environment: 'scope_mismatch',
        }[reply] ?? 'unexpected_receipt'
      return {
        calls: Array(2).fill(['one', env, 'seller', generation, 'save', 'request', 1]),
        result,
      }
    },
    async observe({ env, generation, expected, reply }) {
      const scope = { ...testScope, env }
      const seller = { ...sellerHead, env }
      const other = env === 'live' ? 'test' : 'live'
      const generations = { seller: generation }
      const calls = []
      const client = {
        owner({ tenant, env }, owner) {
          return {
            async mutate({ act, key, step }, gen) {
              calls.push([tenant, env, owner, gen, act, key, step])
              if (calls.length === 1) throw Error('lost_reply')
              const changes = {
                generation: { gen: generation + 1 },
                tenant: { tenant: 'two' },
                environment: { env: other },
                owner: { owner: 'other' },
                key: { key: 'unrelated' },
                act: { act: 'delete' },
                step: { step: 2 },
              }
              return {
                ...seller,
                gen,
                seq: '3',
                digest: 'd'.repeat(64),
                act,
                key,
                step,
                ...changes[reply],
              }
            },
          }
        },
      }
      const provider = createDurableProvider({ scope, client, route: () => 'seller', generations })
      const input = {
        type: 'Home',
        id: 'A',
        event: 'save',
        data: '{}',
        act: 'save',
        key: 'request',
        step: 1,
      }
      if (expected !== 'none')
        input.expectedHead = {
          ...seller,
          env: expected === 'foreign' ? other : env,
          gen: expected === 'stale' ? generation + 1 : generation,
        }
      try {
        try {
          await provider.mutate(input)
        } catch (error) {
          if (error.message !== 'lost_reply') throw error
        }
        generations.seller++
        return { calls, result: (await provider.mutate(input)).seq }
      } catch (error) {
        if (!['scope_mismatch', 'stale_generation', 'unexpected_receipt'].includes(error.message))
          throw error
        return { calls, result: error.message }
      }
    },
  },
]
