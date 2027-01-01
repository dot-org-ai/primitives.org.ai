/** A cascade that runs a second time. For every provider with actions. */
import { expect } from 'vitest'
import { generateCascade } from '../src/cascade-orchestrator.js'
import type { DBProvider, DBProviderSVO } from '../src/db-provider-port.js'

type Provider = DBProvider & DBProviderSVO

const run = (adapter: Provider, name: string, initiator?: string) =>
  generateCascade({
    adapter,
    cascadeId: 'once',
    tenantId: 't', // Postgres and ClickHouse ask for one
    rootNoun: 'Customer',
    ...(initiator && { initiator }),
    children: [
      {
        noun: 'Order',
        count: 2,
        verb: 'placedBy',
        children: [{ noun: 'Item', count: 1, verb: 'partOf' }],
      },
    ],
    generator: async ({ noun, siblingIndex = 0 }) => ({
      name: noun === 'Customer' ? name : `${noun} ${siblingIndex}`,
    }),
  })

const relations = async (provider: Provider) =>
  (await provider.queryActions())
    .map(({ verb, subject, object }) => `${subject} ${verb} ${object}`)
    .sort()

/** The provider must read from the shard of the cascade `once` */
export async function storesRelationsOnce(provider: Provider) {
  const first = await run(provider, 'Ann')
  const stored = await relations(provider)
  expect(stored).toHaveLength(4)
  expect(stored).toEqual(
    first.actions.map(({ verb, subject, object }) => `${subject} ${verb} ${object}`).sort()
  )

  await run(provider, 'Ann')
  await run(provider, 'Ann', 'someone else')
  expect(await relations(provider)).toEqual(stored)

  await run(provider, 'Bob')
  expect(await relations(provider)).toHaveLength(8)
}

/**
 * Older versions gave the entities a short ID, and the actions a random one. The provider must read
 * from the shard of the cascade `c`, which gives these IDs.
 */
export async function findsRelationsOfOlderVersions(provider: Provider) {
  const [customer, order] = ['customer-customer-c1946e7824b39641', 'order-order-bba50d889fc53cc0']
  const old = 'azzggrqntwtqzk'
  await provider.create('Customer', customer, { name: old })
  await provider.create('Order', order, { name: `of ${old}` })
  const repeat = () =>
    generateCascade({
      adapter: provider,
      cascadeId: 'c',
      tenantId: 't',
      rootNoun: 'Customer',
      children: [{ noun: 'Order', count: 1, verb: 'placedBy' }],
      generator: async ({ noun }) => ({ name: noun === 'Customer' ? old : `of ${old}` }),
    })
  const relation = { verb: 'placedBy', subject: order, object: customer }
  // Another verb and another order are other relations
  await provider.recordAction({ ...relation, verb: 'paidBy', status: 'completed' })
  await provider.recordAction({ ...relation, subject: 'order-1', status: 'completed' })
  await repeat()
  expect(await provider.queryActions(relation)).toHaveLength(1)
  await repeat()
  expect(await provider.queryActions(relation)).toHaveLength(1)
}
