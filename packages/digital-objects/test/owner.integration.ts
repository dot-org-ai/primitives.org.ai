import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { expect, test } from 'vitest'
import type { Command, Route } from '../src/durable-contract.js'
import { canonical, sha256, verifyVersion } from '../src/durable-contract.js'
import type { Directory, TestOwner } from './owner.fixture.js'

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    WRITERS: DurableObjectNamespace<TestOwner>
    DIRECTORY: DurableObjectNamespace<Directory>
  }
}

const link = { verb: 'about', ref: 'https://schema.org.ai/Dataset', deleted: 0 as const }
function command(key: string, overrides: Partial<Command> = {}): Command {
  return {
    actor: 'buyer', session: 'web', act: key, step: 1, key,
    type: 'Edition', id: 'one', event: 'create', ...overrides,
  }
}
const create = command('setup', {
  expected: '0', data: '{ "remaining":1, "next":40, "wide":18446744073709551615 }',
  content: 'Print', rels: [link],
})
const reserve = command('sale', { event: 'reserve', reserve: { order: 'order:42' } })

async function setup() {
  const id = env.WRITERS.newUniqueId()
  const owner = env.WRITERS.get(id)
  const directory = env.DIRECTORY.getByName(id.toString())
  const route: Route = {
    tenant: 'shop', env: 'test', ns: 'prints.example/gallery', branch: 'main',
    variant: 'control', owner: 'one', gen: 1, epoch: 1, obj: id.toString(),
  }
  await directory.grant(route)
  return { owner, route, directory }
}

test('one immutable receipt across races, preserving raw payloads and wide numbers', async () => {
  const { owner, route } = await setup()
  const initial = await owner.mutate(route, create)
  const sales = await Promise.all(Array.from({ length: 6 }, () => owner.mutate(route, reserve)))
  const first = sales[0]!
  expect(sales.every(s => s.digest === first.digest)).toBe(true)
  expect(first.result).toEqual({ order: 'order:42', print: 40 })
  expect(await owner.mutate(route, { ...reserve, session: 'renewed' })).toEqual(first)
  await owner.ack(route, initial)
  const latest = await owner.get(route, create.type, create.id)
  expect(latest?.data).toContain('18446744073709551615')
  expect(JSON.parse(latest!.data)).toMatchObject({ remaining: 0, next: 41 })
  await expect(owner.mutate(route, { ...reserve, key: 'another' })).rejects.toThrow('idempotency_conflict')
  await expect(owner.mutate(route, { ...reserve, actor: 'other' })).rejects.toThrow('idempotency_conflict')
  await expect(owner.mutate(route, { ...reserve, act: 'other' })).rejects.toThrow('idempotency_conflict')
  await expect(owner.mutate(route, { ...reserve, reserve: { order: 'other' }, key: 'other', act: 'other' })).rejects.toThrow('sold_out')
  const rows = await owner.history(route, '0', 100)
  rows.forEach(verifyVersion)
  expect(rows).toHaveLength(2)
  expect(rows[0]!.data).toBe(create.data)
  expect(rows[1]!.prev).toBe(initial.digest)
  expect(await owner.links(route, create.type, create.id)).toEqual([
    link, { verb: 'reservedBy', ref: 'order:42', deleted: 0 },
  ])
})

test('fault after state, receipt, edges and journal insert aborts everything', async () => {
  const { owner, route } = await setup()
  const before = await owner.inspect(route)
  await expect(owner.mutate(route, { ...create, event: 'abort' })).rejects.toThrow('injected_rollback')
  expect(await owner.inspect(route)).toEqual(before)
  expect(await owner.history(route)).toEqual([])
  expect(await owner.links(route, create.type, create.id)).toEqual([])
  expect(await owner.get(route, create.type, create.id)).toBeNull()
  // A pre-armed wake with no committed state has nothing to deliver.
  await runDurableObjectAlarm(owner)
  expect(await owner.mutate(route, create)).toMatchObject({ seq: '1' })
})

test('renewed sessions also recover old preview receipts, without changing the actor', async () => {
  const { owner, route } = await setup()
  const original = await owner.mutate(route, create)
  const legacy = { ...original, inputHash: sha256(canonical(create)) }
  await runInDurableObject(owner, (_, state) => {
    state.storage.sql.exec('UPDATE owner_versions SET receipt=?', JSON.stringify(legacy))
  })
  expect(await owner.mutate(route, { ...create, session: 'renewed' })).toEqual(legacy)
  await expect(owner.mutate(route, { ...create, actor: 'another' })).rejects.toThrow('idempotency_conflict')
  expect((await owner.history(route))[0]!.session).toBe(create.session)
})

test('alarm retries a lost send, backpressure waits for both audit and publication', async () => {
  const { owner, route, directory } = await setup()
  const initial = await owner.mutate(route, create)
  const sale = await owner.mutate(route, reserve)
  const del = command('remove', { deleted: 1, expected: sale.seq, event: 'delete' })
  expect(await runDurableObjectAlarm(owner)).toBe(true)
  expect((await owner.inspect(route)).delivered.seq).toBe('0')
  expect(await runDurableObjectAlarm(owner)).toBe(true)
  expect((await owner.inspect(route)).delivered.seq).toBe('1')
  expect(await runDurableObjectAlarm(owner)).toBe(true)
  expect(await directory.sends()).toEqual(['1', '1', '2'])
  expect((await owner.inspect(route)).delivered.seq).toBe('2')
  expect(await owner.mutate(route, reserve)).toEqual(sale)
  await expect(owner.mutate(route, del)).rejects.toThrow('backlog_full')
  await expect(owner.ack(route, { ...sale, seq: '1' })).rejects.toThrow('invalid_head')
  await expect(owner.ack(route, { ...sale, gen: 2 })).rejects.toThrow('invalid_head')
  await owner.audit(route, sale)
  await expect(owner.mutate(route, del)).rejects.toThrow('backlog_full')
  await owner.publish(route, initial)
  await owner.ack(route, initial)
  const deleted = await owner.mutate(route, del)
  expect((await owner.inspect(route))).toMatchObject({
    committed: { seq: '3' }, delivered: { seq: '2' }, published: { seq: '1' },
    audited: { seq: '2' }, pending: 2, receipts: 3,
  })
  expect(await owner.links(route, create.type, create.id)).toEqual([])
  const tombstone = await owner.get(route, create.type, create.id)
  expect(tombstone?.rels).toEqual([
    { ...link, deleted: 1 }, { verb: 'reservedBy', ref: 'order:42', deleted: 1 },
  ])
  expect(tombstone?.digest).toBe(deleted.digest)
  expect(tombstone?.deleted).toBe(1)
  expect(await owner.history(route, '1', 1)).toHaveLength(1)
  await owner.ack(route, deleted)
  expect((await owner.inspect(route)).pending).toBe(0)
  expect(await owner.history(route)).toHaveLength(3)
})

test('version checks, explicit unlink and record type isolation', async () => {
  const { owner, route } = await setup()
  await owner.mutate(route, create)
  const unlink = command('unlink', { rels: [{ ...link, deleted: 1 }], event: 'unlink' })
  await expect(owner.mutate(route, { ...unlink, expected: '0' })).rejects.toThrow('version_conflict')
  const removed = await owner.mutate(route, { ...unlink, expected: '1' })
  expect(await owner.links(route, create.type, create.id)).toEqual([])
  expect(await owner.get(route, 'DifferentType', create.id)).toBeNull()
  const latest = await owner.get(route, create.type, create.id)
  expect(latest?.data).toBe(create.data)
  expect(latest?.rels).toEqual(unlink.rels)
  await owner.ack(route, removed)
  await owner.mutate(route, command('other', { ...create, type: 'Another', key: 'other', act: 'other' }))
  expect((await owner.get(route, 'Another', create.id))?.seq).toBe('3')
  expect(await owner.links(route, create.type, create.id)).toEqual([])
})

test('an external generation change denies stale reads, sends, retries and a restored copy', async () => {
  const { owner, route, directory } = await setup()
  const initial = await owner.mutate(route, create)
  const restored = { ...route, epoch: 2, gen: 2 }
  await directory.grant(restored)
  await expect(owner.get(route, create.type, create.id)).rejects.toThrow('forbidden')
  await expect(owner.mutate(route, create)).rejects.toThrow('forbidden')
  await expect(owner.mutate(restored, reserve)).rejects.toThrow('fenced')
  await expect(owner.ack(route, initial)).rejects.toThrow('forbidden')
  expect(await runDurableObjectAlarm(owner)).toBe(true)
  expect(await directory.sends()).toEqual([])
  await directory.grant(route)
  await expect(owner.fence(route, initial)).rejects.toThrow('invalid_head')
  await owner.ack(route, initial)
  await owner.fence(route, initial)
  await expect(owner.mutate(route, reserve)).rejects.toThrow('fenced')
  await expect(owner.get(route, create.type, create.id)).rejects.toThrow('fenced')
  const wrongObject = { ...route, obj: env.WRITERS.newUniqueId().toString() }
  await directory.grant(wrongObject)
  await expect(owner.mutate(wrongObject, create)).rejects.toThrow('fenced')
})

test('a sweep recovers a durable suffix after the bounded alarm retry budget', async () => {
  const { owner, route, directory } = await setup()
  await directory.failThrough(7)
  await owner.mutate(route, create)
  for (let i = 0; i < 7; i++) expect(await runDurableObjectAlarm(owner)).toBe(true)
  const next = await runInDurableObject(owner, (_, state) => state.storage.getAlarm())
  expect(next).toBeNull()
  expect((await owner.inspect(route)).delivered.seq).toBe('0')
  await owner.sweep(route)
  expect((await owner.inspect(route)).delivered.seq).toBe('1')
  expect((await owner.inspect(route)).pending).toBe(1)
})

test('a second action cannot reserve another print for the same order', async () => {
  const { owner, route } = await setup()
  const initial = await owner.mutate(route, { ...create, data: '{"remaining":2,"next":10}' })
  await owner.ack(route, initial)
  await owner.mutate(route, reserve)
  await expect(owner.mutate(route, { ...reserve, key: 'again', act: 'new' })).rejects.toThrow('order_conflict')
  expect((await owner.inspect(route)).receipts).toBe(2)
})

test('imported reservations keep their order claim even after unlink', async () => {
  const { owner, route } = await setup()
  const edge = { verb: 'reservedBy', ref: 'order:42', deleted: 0 as const }
  const initial = await owner.mutate(route, { ...create, rels: [edge] })
  await owner.ack(route, initial)
  await owner.mutate(route, command('unlink', { rels: [{ ...edge, deleted: 1 }] }))
  await expect(owner.mutate(route, reserve)).rejects.toThrow('order_conflict')
  expect(await owner.links(route, create.type, create.id)).toEqual([])
  expect(JSON.parse((await owner.get(route, create.type, create.id))!.data).remaining).toBe(1)
})

test('a lost response retries before checking the prior owner head, intervening edits conflict', async () => {
  const { owner, route } = await setup()
  const empty = await owner.head(route)
  const command = { ...create, expectedHead: empty }
  const receipt = await owner.mutate(route, command)
  const other = { ...command, id: 'other', act: 'new', key: 'new' }
  await expect(owner.mutate(route, other)).rejects.toThrow('head_conflict')
  await expect(owner.mutate(route, { ...other, expectedHead: { ...receipt, owner: 'new' } }))
    .rejects.toThrow('head_conflict')
  await owner.mutate(route, { ...other, expectedHead: receipt })
  expect(await owner.mutate(route, command)).toEqual(receipt)
})

test('no malformed UTF-16 aliases at SQL boundaries and an empty route can be frozen', async () => {
  const { owner, route } = await setup()
  for (const field of ['id', 'type', 'key', 'act', 'session', 'actor', 'content']) {
    await expect(owner.mutate(route, { ...create, [field]: '\ud800' })).rejects.toThrow('invalid_command')
  }
  await expect(owner.get(route, 'Edition', '\ud800')).rejects.toThrow('invalid_command')
  await expect(owner.links(route, '\ud800', 'id')).rejects.toThrow('invalid_command')
  await owner.fence(route, await owner.head(route))
  await expect(owner.mutate(route, create)).rejects.toThrow('fenced')
})

test('wake counters include attempted SQL and retries while only audited and published heads release backlog age', async () => {
  const { owner, route, directory } = await setup()
  const initial = await owner.telemetry(route)
  const first = await owner.mutate(route, create)
  const committed = await owner.telemetry(route)
  expect(committed.sql.instance).toBe(initial.sql.instance)
  expect(committed.sql.rowsWritten).toBeGreaterThan(initial.sql.rowsWritten)
  expect(committed.sql.rowsRead).toBeGreaterThan(initial.sql.rowsRead)
  expect(committed.sql.databaseBytes).toBeGreaterThan(0)
  expect(await owner.mutate(route, create)).toEqual(first)
  const retry = await owner.telemetry(route)
  expect(retry.sql.rowsWritten).toBe(committed.sql.rowsWritten)
  await expect(owner.mutate(route, command('rollback',{event:'abort'}))).rejects.toThrow('injected_rollback')
  const rolledBack = await owner.telemetry(route)
  expect(rolledBack.sql.rowsWritten).toBeGreaterThan(retry.sql.rowsWritten)
  expect(rolledBack.receipts).toBe(1)
  const second = await owner.mutate(route, reserve)
  const history = await owner.history(route)
  const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength
  await runDurableObjectAlarm(owner)
  const failure = await owner.telemetry(route)
  expect(failure).toMatchObject({
    receipts:2, pending:2, backlogCap:2, oldestPendingAt:history[0]!.ts, deliveryFailures:1,
    usage:{ attempts:4, commits:2, failures:1, replays:1, alarms:1, sends:1, sendErrors:1, sendRows:1,
      linkChanges:2, peakPending:2, historyReads:2, historyRows:3,
      receiptBytes:bytes(first)+bytes(second), versionBytes:bytes(history[0])+bytes(history[1]) },
  })
  expect(failure.oldestPendingMs).toBe(failure.seen-history[0]!.ts)
  expect(failure.usage.intentBytes).toBeGreaterThan(0)
  await owner.audit(route, second)
  expect((await owner.telemetry(route)).oldestPendingAt).toBe(history[0]!.ts)
  await owner.publish(route, first)
  expect((await owner.telemetry(route)).oldestPendingAt).toBe(history[1]!.ts)
  await owner.publish(route, second)
  expect(await owner.telemetry(route)).toMatchObject({pending:0, oldestPendingAt:null, oldestPendingMs:0})
  await directory.grant({...route,epoch:2})
  await expect(owner.telemetry(route)).rejects.toThrow('forbidden')
})
