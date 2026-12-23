import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { expect, test } from 'vitest'
import type { Command, Route } from '../src/durable-contract.js'
import type { OwnerReceipt } from '../src/durable-worker.js'
import { canonical, sealVersion, sha256, verifyReceiptPage, verifyVersion, ZERO } from '../src/durable-contract.js'
import { type Directory, TestOwner } from './owner.fixture.js'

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

async function setup(mode?: 'batch' | 'trial') {
  const id = env.WRITERS.newUniqueId()
  const owner = env.WRITERS.get(id)
  if (mode) await owner.enableBatch(mode==='trial')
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

test('using a head or receipt as the route still produces a replayable chain', async () => {
  const { owner, route } = await setup()
  const start = await owner.head(route)
  const initial = await owner.mutate(start, create)
  const sale = await owner.mutate(initial, reserve)
  const rows = await owner.history(route)
  expect(rows.map(row => row.digest)).toEqual([initial.digest, sale.digest])
  expect(rows.map(row => row.prev)).toEqual([ZERO, initial.digest])
  expect(await owner.get(route, create.type, create.id)).toEqual(rows[1])
  verifyReceiptPage(await owner.receiptPage(route, sale), sale, start, rows)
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
  expect((await owner.receiptPage(route,original)).receipts).toEqual([legacy])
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

test.each(['ack', 'audit', 'delivered'] as const)('%s advances delivery with a fresh retry budget', async proof => {
  const { owner, route, directory } = await setup()
  await directory.failThrough(8)
  const initial = await owner.mutate(route, create)
  for (let i = 0; i < 7; i++) expect(await runDurableObjectAlarm(owner)).toBe(true)
  expect(await runDurableObjectAlarm(owner)).toBe(false)
  await owner.publish(route, initial)
  expect((await owner.telemetry(route)).deliveryFailures).toBe(7)

  await owner[proof](route, initial)
  await owner.sweep(route)
  expect((await owner.telemetry(route)).deliveryFailures).toBe(0)
  const sale = await owner.mutate(route, reserve)
  expect(await runDurableObjectAlarm(owner)).toBe(true)
  await owner[proof](route, initial)
  expect((await owner.telemetry(route)).deliveryFailures).toBe(1)
  expect(await runDurableObjectAlarm(owner)).toBe(true)
  expect((await owner.inspect(route)).delivered.seq).toBe(sale.seq)
  expect((await directory.sends()).slice(-2)).toEqual([sale.seq, sale.seq])
})

test.each([true, false])('a lost reply after acknowledgement only wakes remaining work: %s', async more => {
  const { owner, route, directory } = await setup()
  await owner.mutate(route, create)
  if (more) await owner.mutate(route, reserve)
  await owner.ackBeforeReply()
  expect(await runDurableObjectAlarm(owner)).toBe(true)
  expect((await owner.inspect(route)).delivered.seq).toBe('1')
  expect((await owner.telemetry(route)).deliveryFailures).toBe(0)
  expect(await runDurableObjectAlarm(owner)).toBe(more)
  expect(await directory.sends()).toEqual(more ? ['1', '2'] : ['1'])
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

test('rejects invalid journal labels and deltas before migrating claims or arming delivery', async () => {
  const { owner, route } = await setup('batch')
  const extra = { ...link, future: true }
  for (const field of ['act', 'actor', 'type', 'id', 'event']) {
    await expect(owner.mutate(route, { ...create, [field]: 'bad\nlabel' })).rejects.toThrow('invalid_command')
  }
  for (const rels of [
    [{ ...link, verb: 'verb\t' }], [{ ...link, ref: 'x'.repeat(4097) }], [extra], [link, link],
  ]) {
    await expect(owner.mutateBatch(route, [create, command('edit', { rels })], 1)).rejects.toThrow('invalid_command')
  }
  await expect(owner.mutate(route, command('delete', { deleted: 1, rels: [link] }))).rejects.toThrow('invalid_command')
  await expect(owner.mutate(route, command('sale', { reserve: { order: 'bad\norder' } })))
    .rejects.toThrow('invalid_reservation')
  await runInDurableObject(owner, async (_, state) => {
    expect(state.storage.sql.exec('SELECT * FROM owner_claim_migration').toArray()).toEqual([])
    expect(await state.storage.getAlarm()).toBeNull()
  })

  const cmd = { ...create, key: 'key\nwith\ttabs', session: '', content: 'text\nwith\ttabs' }
  const receipt = await owner.mutate(route, cmd)
  expect(await owner.mutate(route, { ...cmd, session: 'renewed' })).toEqual(receipt)
  expect(await owner.get(route, cmd.type, cmd.id)).toMatchObject({ content: cmd.content, session: '' })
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

async function trial(hot:boolean,batch:boolean) {
  const {owner,route} = await setup('trial')
  const commands = Array.from({length:64},(_,i) => command('op-'+i,{
    id:hot?'one':'id-'+i, expected:hot?String(i):'0', data:JSON.stringify({i}),
  }))
  async function measure() {
    const before = await owner.telemetry(route)
    const started = Date.now()
    const receipts: OwnerReceipt[] = batch ? await owner.mutateBatch(route,commands,route.gen) : []
    if (!batch) for (const cmd of commands) receipts.push(await owner.mutate(route,cmd))
    const elapsedMs = Date.now()-started
    const end = await owner.telemetry(route)
    // A second observation against unchanged durable state measures
    // the SQL reads and grant used to collect the end snapshot itself.
    const observer = await owner.telemetry(route)
    const sql = (key:'rowsRead'|'rowsWritten'|'statements') =>
      2*end.sql[key]-before.sql[key]-observer.sql[key]
    const grants = 2*end.usage.grants-before.usage.grants-observer.usage.grants
    const metrics = {statements:sql('statements'),reads:sql('rowsRead'),writes:sql('rowsWritten'),grants,elapsedMs}
    return {metrics,receipts}
  }
  const create = await measure()
  const retry = await measure()
  expect(retry.receipts).toEqual(create.receipts)
  const history = await owner.history(route)
  expect(history.length).toBe(commands.length)
  history.forEach((row,i) => {
    verifyVersion(row)
    expect(row.seq).toBe(String(i+1))
    expect(row.digest).toBe(create.receipts[i]!.digest)
    if (i) expect(row.prev).toBe(history[i-1]!.digest)
  })
  return {create:create.metrics,retry:retry.metrics}
}

test('cursor counts for 64 writes and a full replay',async()=>{
  for (const hot of [false,true]) {
    const serial = await trial(hot,false)
    const batch = await trial(hot,true)
    console.log(JSON.stringify({hot,serial,batch}))
    expect(batch.create.grants).toBe(1)
    expect(batch.retry.grants).toBe(1)
    expect(batch.create.reads).toBeLessThan(serial.create.reads)
    expect(batch.create.writes).toBe(serial.create.writes - (hot ? 63 : 0))
    expect(batch.create.statements).toBeLessThan(serial.create.statements)
    expect(batch.retry.statements).toBeLessThan(serial.retry.statements)
    expect(batch.retry.writes).toBe(0)
  }
})

test('one read grant returns an ordered set of current versions at the same guarded head', async () => {
  const { owner, route } = await setup('trial')
  const first = { type: create.type, id: create.id }
  const second = { ...first, id: 'second' }
  const missing = { type: 'Another', id: first.id }
  const empty = await owner.getMany(route, [first])
  expect(empty).toEqual({ committed: await owner.head(route), rows: [null] })
  await owner.mutateBatch(route, [
    create, command('second', { ...second, data: '{}' }), command('remove', { deleted: 1, expected: '1' }),
  ], route.gen)
  const before = await owner.telemetry(route)
  const { committed, rows } = await owner.getMany(route, [second, missing, first, second])
  const after = await owner.telemetry(route)
  expect(after.usage.grants - before.usage.grants).toBe(2) // read + observer
  expect(after.sql.rowsWritten).toBe(before.sql.rowsWritten)
  expect(committed).toEqual(before.committed)
  const history = await owner.history(route)
  expect(rows).toEqual([history[1], null, history[2], history[1]])
  expect(rows[2]?.deleted).toBe(1)
  await owner.mutate(route, command('new', second))
  await expect(owner.mutate(route, command('late', { expectedHead: committed }))).rejects.toThrow('head_conflict')
})

test('multi-read rejects disabled, malformed, oversized, ungranted and fenced requests', async () => {
  const key = { type: create.type, id: create.id }
  const disabled = await setup()
  await expect(disabled.owner.getMany(disabled.route, [key])).rejects.toThrow('batch_disabled')
  const { owner, route, directory } = await setup('batch')
  const read = (keys: typeof key[]) => owner.getMany(route, keys)
  expect((await read(Array(64).fill(key))).rows).toEqual(Array(64).fill(null))
  for (const malformed of [[], Array(65).fill(key), new Array(1), [key, null], [{ ...key, id: '' }],
    [{ ...key, type: '\u0000' }], [{ ...key, route }]]) {
    await expect(read(malformed)).rejects.toThrow('invalid_batch')
  }
  const receipt = await owner.mutate(route, { ...create, content: '€'.repeat(120_000) })
  await expect(read([key, key, key])).rejects.toThrow('batch_too_large')
  await directory.grant({ ...route, epoch: 2 })
  await expect(read([key])).rejects.toThrow('forbidden')
  await directory.grant(route, { ...receipt, digest: sha256('alternate') })
  await expect(read([key])).rejects.toThrow('owner_rollback')
  await directory.grant(route)
  await owner.ack(route, receipt)
  await owner.fence(route, receipt)
  await expect(read([key])).rejects.toThrow('fenced')
})

test('batch opt-in, explicit generation, bounded inputs and one authenticated session', async () => {
  const disabled = await setup()
  await expect(disabled.owner.mutateBatch(disabled.route,[create],1)).rejects.toThrow('batch_disabled')
  const { owner, route, directory } = await setup('batch')
  const run = (commands: Command[],generation=1) => owner.mutateBatch(route,commands,generation)
  await expect(run([],1)).rejects.toThrow('invalid_batch')
  await expect(run(Array(65).fill(create))).rejects.toThrow('invalid_batch')
  await expect(run(new Array(1))).rejects.toThrow('invalid_command')
  await expect(run([create],2)).rejects.toThrow('stale_generation')
  await expect(run([create,{...reserve,actor:'other'}])).rejects.toThrow('mixed_batch_identity')
  await expect(run([create,{...reserve,session:'other'}])).rejects.toThrow('mixed_batch_identity')
  await expect(run([create,{...reserve,key:'\udfff'}])).rejects.toThrow('invalid_command')
  await expect(run([{...create,content:'€'.repeat(180_000)}])).rejects.toThrow('batch_too_large')
  expect((await owner.inspect(route)).receipts).toBe(0)
  const [receipt] = await run([create])
  await directory.grant({...route,gen:2,epoch:2})
  await expect(run([create])).rejects.toThrow('forbidden')
  await expect(owner.mutateBatch({...route,gen:2,epoch:2},[create],2)).rejects.toThrow('fenced')
  await directory.grant(route)
  await owner.ack(route,receipt!)
  await owner.fence(route,receipt!)
  await expect(run([create])).rejects.toThrow('fenced')
})

test('committed batch retries race at backlog capacity, alarm sends in order, acknowledgements release credit', async () => {
  const { owner, route, directory } = await setup('batch')
  await directory.failThrough(0)
  const run = (commands: Command[]) => owner.mutateBatch(route,commands,route.gen)
  const responses = await Promise.all(Array.from({length:8},()=>run([create,reserve])))
  const result = responses[0]!
  for (const response of responses) expect(response).toEqual(result)
  expect(result.map(r=>r.seq)).toEqual(['1','2'])
  expect(result[1]!.result).toEqual({order:'order:42',print:40})
  expect(await run([create,reserve].map(cmd=>({...cmd,session:'renewed'})))).toEqual(result)
  expect(await owner.mutate(route,reserve)).toEqual(result[1])
  await expect(run([{...reserve,actor:'other'}])).rejects.toThrow('idempotency_conflict')
  await expect(run([create,command('extra')])).rejects.toThrow('backlog_full')
  await runDurableObjectAlarm(owner)
  expect((await owner.inspect(route)).delivered.seq).toBe('1')
  await runDurableObjectAlarm(owner)
  expect(await directory.sends()).toEqual(['1','2'])
  expect((await owner.inspect(route)).pending).toBe(2)
  await owner.audit(route,result[1]!)
  await expect(run([command('extra')])).rejects.toThrow('backlog_full')
  await owner.publish(route,result[1]!)
  await expect(run([command('other',{reserve:{order:'other'}})])).rejects.toThrow('sold_out')
  expect(await owner.telemetry(route)).toMatchObject({receipts:2,pending:0,usage:{commits:2,replays:17}})
})

test('a late batch failure rolls back docs, order claims, links, history, receipts and all new delivery work', async () => {
  const { owner, route, directory } = await setup('batch')
  const run = (commands: Command[]) => owner.mutateBatch(route,commands,route.gen)
  const empty = await owner.inspect(route)
  await expect(run([create,{...reserve,event:'abort'}])).rejects.toThrow('injected_rollback')
  await expect(run([create,reserve,command('third')])).rejects.toThrow('backlog_full')
  await expect(run([create,{...create,content:'other'}])).rejects.toThrow('idempotency_conflict')
  expect(await owner.inspect(route)).toEqual(empty)
  expect(await owner.history(route)).toEqual([])
  expect(await owner.get(route,create.type,create.id)).toBeNull()
  expect(await owner.links(route,create.type,create.id)).toEqual([])
  await runDurableObjectAlarm(owner)
  expect(await directory.sends()).toEqual([])
  const [one,two,replayed] = await run([create,reserve,reserve])
  expect(one!.seq).toBe('1')
  expect(two).toEqual(replayed)
  expect(two!.result).toEqual({order:'order:42',print:40})
  expect((await owner.inspect(route)).receipts).toBe(2)
  expect(await owner.links(route,create.type,create.id)).toHaveLength(2)
})

test('foreground conflicts and tombstones see earlier writes in the same transaction', async () => {
  const { owner, route } = await setup('trial')
  const run = (commands: Command[]) => owner.mutateBatch(route,commands,route.gen)
  const initial = await owner.mutate(route,create)
  const expectedHead = await owner.head(route)
  const edit = command('update',{expected:'1',expectedHead,content:'changed'})
  const deletion = command('delete',{deleted:1,expected:'2'})
  await expect(run([edit,{...deletion,expectedHead}])).rejects.toThrow('head_conflict')
  await expect(run([edit,{...deletion,expected:'1'}])).rejects.toThrow('version_conflict')
  await expect(run([edit,{...create,act:'other'}])).rejects.toThrow('idempotency_conflict')
  expect((await owner.head(route)).digest).toBe(initial.digest)
  const recreate = command('recreate',{expected:'3',data:'{"next":7,"remaining":1}'})
  const first = await run([edit,create,deletion,recreate,reserve])
  expect(first.map(r=>r.seq)).toEqual(['2','1','3','4','5'])
  expect(first.at(-1)!.result).toEqual({order:'order:42',print:7})
  const history = await owner.history(route)
  expect(history[2]!.rels).toEqual([{...link,deleted:1}])
  expect(await owner.links(route,create.type,create.id)).toEqual([{verb:'reservedBy',ref:'order:42',deleted:0}])
  expect(await owner.get(route,create.type,create.id)).toEqual(history[4])
  const current = await owner.head(route)
  const race = await Promise.allSettled(['a','b'].map(key=>run([
    command('begin'+key,{expectedHead:current,content:key}),command('end'+key,{expected:'6',content:key}),
  ])))
  expect(race.filter(r=>r.status==='fulfilled')).toHaveLength(1)
  expect(race.find(r=>r.status==='rejected')).toMatchObject({reason:{message:'head_conflict'}})
  expect((await owner.inspect(route)).receipts).toBe(7)
})

test('small patches that inherit excessive journal payloads abort the entire batch', async () => {
  const {owner,route} = await setup('trial')
  const initial = await owner.mutate(route,{...create,content:'x'.repeat(360_000)})
  await expect(owner.mutateBatch(route,[command('a'),command('b'),command('c')],1))
    .rejects.toThrow('batch_too_large')
  expect(await owner.inspect(route)).toMatchObject({receipts:1,committed:{digest:initial.digest}})
  expect((await owner.get(route,create.type,create.id))!.digest).toBe(initial.digest)
})

test('external floor rejects a missing, stale or divergent prefix before reads, writes, retries and delivery', async () => {
  const {owner,route,directory} = await setup('trial')
  const zero = await owner.head(route)
  await directory.grant(route,null)
  expect(await owner.head(route)).toEqual(zero)
  await directory.grant(route,zero)
  expect(await owner.head(route)).toEqual(zero)
  await directory.grant(route,{...zero,seq:'1',digest:sha256('missing')})
  await expect(owner.head(route)).rejects.toThrow('owner_rollback')
  await expect(owner.mutate(route,create)).rejects.toThrow('owner_rollback')
  await directory.grant(route,zero)
  const first = await owner.mutate(route,create)
  await directory.grant(route,first)
  const sale = await owner.mutate(route,reserve)
  const later = await owner.mutate(route,command('later',{content:'later'}))
  // An older matching floor is valid. Never recurse through authorization
  // to check an indexed digest.
  const before = await owner.telemetry(route)
  expect((await owner.head(route)).digest).toBe(later.digest)
  const after = await owner.telemetry(route)
  expect(after.usage.grants-before.usage.grants).toBe(2)
  for (const invalid of [
    {...sale,digest:sha256('other sale')},
    {...later,digest:sha256('other tip')},
    {...later,seq:'4'},
    {...first,epoch:2},{...first,gen:2},{...first,owner:'other'},
    {...first,branch:'other'},{...first,obj:'other'},{...first,seq:'01'},
    {...zero,digest:first.digest},
  ]) {
    await directory.grant(route,invalid)
    await expect(owner.get(route,create.type,create.id)).rejects.toThrow('owner_rollback')
  }
  await directory.grant(route,{...sale,digest:sha256('alternate history')})
  await expect(owner.history(route)).rejects.toThrow('owner_rollback')
  await expect(owner.mutate(route,reserve)).rejects.toThrow('owner_rollback')
  await expect(owner.mutateBatch(route,[create,reserve],1)).rejects.toThrow('owner_rollback')
  await expect(owner.ack(route,later)).rejects.toThrow('owner_rollback')
  await expect(owner.sweep(route)).rejects.toThrow('owner_rollback')
  await runDurableObjectAlarm(owner)
  expect(await directory.sends()).toEqual([])
  await directory.grant(route,sale)
  expect((await owner.inspect(route)).receipts).toBe(3)
  await owner.ack(route,later)
  await directory.grant(route,later)
  const fenced = await owner.fence(route,later)
  expect(await owner.fence(route,later)).toEqual(fenced)
  await directory.grant(route,{...later,digest:sha256('divergent fence')})
  await expect(owner.fence(route,later)).rejects.toThrow('owner_rollback')
  await expect(owner.get(route,create.type,create.id)).rejects.toThrow('fenced')
})

test('a longer journal with a missing checkpoint position cannot satisfy the registry floor', async () => {
  const {owner,route,directory} = await setup('batch')
  const [first,second] = await owner.mutateBatch(route,[create,reserve],route.gen)
  await directory.grant(route,first!)
  expect((await owner.head(route)).digest).toBe(second!.digest)
  await runInDurableObject(owner, async (_owner,state)=>{
    state.storage.sql.exec('DELETE FROM owner_versions WHERE pos=?',first!.seq.padStart(20,'0'))
  })
  await expect(owner.head(route)).rejects.toThrow('owner_rollback')
})

test('a print stays sold through data reset, unlink and recreation, also within a batch', async () => {
  const {route,owner} = await setup('trial')
  const reset = command('reset',{data:create.data!})
  const deletion = command('delete',{deleted:1})
  const orderB = command('saleB',{reserve:{order:'B'}})
  await expect(owner.mutateBatch(route,[create,reserve,reset,orderB],1)).rejects.toThrow('reservation_conflict')
  expect(await owner.history(route)).toEqual([])
  const [seed,sale] = await owner.mutateBatch(route,[create,reserve],1)
  expect(sale!.result).toEqual({order:'order:42',print:40})
  await expect(owner.mutate(route,reset)).rejects.toThrow('reservation_conflict')
  await expect(owner.mutate(route,command('strip',{data:'{}'}))).rejects.toThrow('invalid_reservation')
  await expect(owner.mutate(route,command('duplicate',{data:'{"remaining":1,"next":40,"next":41}'})))
    .rejects.toThrow('invalid_reservation')
  await owner.mutate(route,command('unlink',{rels:[{verb:'reservedBy',ref:'order:42',deleted:1}]}))
  await owner.mutate(route,deletion)
  await expect(owner.mutate(route,reset)).rejects.toThrow('reservation_conflict')
  expect(await owner.mutate(route,reserve)).toEqual(sale)
  expect(await owner.mutate(route,create)).toEqual(seed)
  await owner.mutate(route,command('refill',{data:'{"remaining":1,"next":41}'}))
  await expect(owner.mutate(route,{...orderB,event:'abort'})).rejects.toThrow('injected_rollback')
  expect((await owner.mutate(route,orderB)).result).toEqual({order:'B',print:41})
  expect(await owner.history(route)).toHaveLength(6)
  for (const change of [{id:'other'},{type:'Other'}]) {
    const key=JSON.stringify(change)
    await owner.mutate(route,command('seed'+key,{...change,data:create.data!}))
    const other=command('sale'+key,{...change,reserve:reserve.reserve!})
    expect((await owner.mutate(route,other)).result).toEqual({order:'order:42',print:40})
  }
})

test('imported claims require safe counters and cannot be reused after later unlink', async () => {
  const {route,owner} = await setup('trial')
  const edge={verb:'reservedBy',ref:'A',deleted:0 as const}
  const claim=command('copy',{event:'restore',data:'{"remaining":1,"next":41}',rels:[edge]})
  await expect(owner.mutate(route,{...claim,data:'{}'})).rejects.toThrow('invalid_reservation')
  await owner.mutate(route,claim)
  await owner.mutate(route,command('unlink',{rels:[{...edge,deleted:1}]}))
  await expect(owner.mutate(route,command('reset',{data:create.data!}))).rejects.toThrow('reservation_conflict')
  await expect(owner.mutate(route,command('claimB',{rels:[{...edge,ref:'B'}]}))).rejects.toThrow('reservation_conflict')
  await owner.mutate(route,command('relink',{rels:[edge]}))
  await expect(owner.mutate(route,command('repeat',{reserve:{order:'A'}}))).rejects.toThrow('order_conflict')
  expect((await owner.mutate(route,command('B',{reserve:{order:'B'}}))).result).toEqual({order:'B',print:41})
})

// Run a new owner over the same durable storage without reusing wake-local
// state. Simulate a pre-upgrade SQLite image by retaining all prior tables.
async function reopenLegacy(owner:DurableObjectStub<TestOwner>, route:Route, cmd:Command) {
  return runInDurableObject(owner,async (_,state)=>{
    const fresh=new TestOwner(state,env)
    fresh.enableBatch(true)
    return await fresh.mutate(route,cmd)
  })
}

test.each(['fresh', 'interrupted'])('relinking consumes no print during writes, replay or a %s upgrade', async mode => {
  const { owner, route } = await setup('trial')
  const edge = { verb: 'reservedBy', ref: 'order:42', deleted: 0 as const }
  const refill = command('refill', { data: '{"remaining":2,"next":41}' })
  await owner.mutateBatch(route, [
    create, reserve,
    command('unlink', { rels: [{ ...edge, deleted: 1 }] }),
    ...Array.from({ length: 61 }, (_, i) => command('pad' + i, { id: 'other', data: '{}' })),
  ], 1)
  const receipts = await owner.mutateBatch(route, [
    command('relink', { rels: [edge], data: '{"remaining":0,"next":80}' }),
    refill, command('saleB', { reserve: { order: 'B' } }),
  ], 1)
  expect(receipts.at(-1)!.result).toEqual({ order: 'B', print: 41 })
  await owner.assertClaimReplay(route, await owner.history(route))
  await runInDurableObject(owner, (_, state) => {
    if (mode === 'interrupted') {
      // An older upgrade stopped after the first page, before the relink.
      state.storage.sql.exec('UPDATE owner_print_floors SET next=41')
      state.storage.sql.exec('UPDATE owner_claim_migration SET pos=?,done=0', '64'.padStart(20, '0'))
    } else {
      state.storage.sql.exec('DROP TABLE owner_print_floors; DROP TABLE owner_claim_migration;')
    }
  })
  const reset = command('reset', { data: refill.data! })
  await expect(reopenLegacy(owner, route, reset)).rejects.toThrow('reservation_migration_pending')
  await expect(reopenLegacy(owner, route, reset)).rejects.toThrow('reservation_conflict')
  const sale = await reopenLegacy(owner, route, command('saleC', { reserve: { order: 'C' } }))
  expect(sale.result).toEqual({ order: 'C', print: 42 })
  await runInDurableObject(owner, (_, state) => {
    expect(state.storage.sql.exec("SELECT name FROM sqlite_master WHERE name='owner_migration_orders'").toArray())
      .toEqual([])
  })
})

test('backfills the first import of each order even if the legacy order index is populated', async () => {
  const { owner, route } = await setup('trial')
  const imported = (ref: string, next: number) => command(ref, {
    data: JSON.stringify({ remaining: 1, next }), rels: [{ verb: 'reservedBy', ref, deleted: 0 }],
  })
  await owner.mutateBatch(route, [imported('A', 41), imported('B', 42)], 1)
  await runInDurableObject(owner, (_, state) => {
    state.storage.sql.exec('DROP TABLE owner_print_floors; DROP TABLE owner_claim_migration;')
  })
  await expect(reopenLegacy(owner, route, command('reset', { data: '{"remaining":1,"next":41}' })))
    .rejects.toThrow('reservation_conflict')
  const sale = await reopenLegacy(owner, route, command('saleC', { reserve: { order: 'C' } }))
  expect(sale.result).toEqual({ order: 'C', print: 42 })
})

test('an interrupted upgrade resumes at the committed prefix before any new write', async () => {
  const {route,owner} = await setup('trial')
  const imported=command('import',{event:'restore',id:'other',data:'{"remaining":1,"next":80}',
    rels:[{verb:'reservedBy',ref:'remote',deleted:0}]})
  await owner.mutateBatch(route,[create,reserve,command('delete',{deleted:1}),
    ...Array.from({length:61},(_,i)=>command('edit'+i,{id:'pad',data:'{}'}))],1)
  await owner.mutateBatch(route,[imported,command('delete2',{id:'other',deleted:1})],1)
  const before = await owner.history(route)
  await runInDurableObject(owner,(_,state)=>{
    state.storage.sql.exec('DROP TABLE owner_print_floors; DROP TABLE owner_claim_migration; DELETE FROM owner_orders;')
  })
  const reset=command('reset',{data:create.data!})
  await expect(reopenLegacy(owner,route,reset)).rejects.toThrow('reservation_migration_pending')
  expect(await owner.history(route)).toEqual(before)
  await runInDurableObject(owner,(_,state)=>{
    expect(state.storage.sql.exec('SELECT pos,done FROM owner_claim_migration').one())
      .toEqual({pos:'64'.padStart(20,'0'),done:0})
    expect(state.storage.sql.exec('SELECT id,next FROM owner_print_floors').toArray())
      .toEqual([{id:create.id,next:41}])
  })
  await expect(reopenLegacy(owner,route,reset)).rejects.toThrow('reservation_conflict')
  await expect(reopenLegacy(owner,route,{...reset,id:'other'})).rejects.toThrow('reservation_conflict')
  expect(await owner.history(route)).toEqual(before)
  const ok=command('safe',{data:'{"remaining":1,"next":41}'})
  expect((await reopenLegacy(owner,route,ok)).seq).toBe('67')
  await expect(reopenLegacy(owner,route,command('again',{reserve:reserve.reserve!}))).rejects.toThrow('order_conflict')
  expect((await reopenLegacy(owner,route,command('new',{reserve:{order:'B'}}))).result).toEqual({order:'B',print:41})
  await runInDurableObject(owner,(_,state)=>{
    expect(state.storage.sql.exec('SELECT pos,done FROM owner_claim_migration').one())
      .toEqual({pos:'66'.padStart(20,'0'),done:1})
  })
})

test('legacy unsafe imports are quarantined while unrelated records still work', async () => {
  const {route,owner} = await setup('trial')
  await owner.mutateBatch(route,[create,reserve],1)
  await runInDurableObject(owner,(_,state)=>{
    // A contradictory pre-upgrade receipt has no safe lower bound.
    state.storage.sql.exec(`UPDATE owner_versions SET receipt=json_set(receipt,'$.result.print',22)
      WHERE act='sale'; DROP TABLE owner_print_floors; DROP TABLE owner_claim_migration;`)
  })
  await expect(reopenLegacy(owner,route,command('refill',{data:'{"remaining":2,"next":41}'})))
    .rejects.toThrow('reservation_conflict')
  expect((await reopenLegacy(owner,route,command('other',{id:'another',data:'{}'}))).seq).toBe('3')
})

test('upgrades enforce the same print floor as replay for a newly imported order', async () => {
  const { owner, route } = await setup('trial')
  const rels = [{ verb: 'reservedBy', ref: 'order:42', deleted: 0 as const }]
  await owner.mutateBatch(route, [create, reserve, command('relink', { rels })], 1)
  const [initial, sale, relink] = await owner.history(route)
  // A legacy writer imported a different order without advancing the next print.
  const { digest: _digest, h: _hash, schema: _schema, ...fields } = relink!
  const imported = sealVersion({ ...fields, rels: [{ ...rels[0]!, ref: 'order:43' }] })
  await expect(owner.assertClaimReplay(route, [initial!, sale!, imported]))
    .rejects.toThrow('reservation_requires_reconciliation')
  await runInDurableObject(owner, (_, state) => {
    state.storage.sql.exec(
      "UPDATE owner_versions SET version=?,digest=?,receipt=json_set(receipt,'$.digest',?) WHERE act='relink'",
      JSON.stringify(imported), imported.digest, imported.digest
    )
    state.storage.sql.exec('DROP TABLE owner_print_floors; DROP TABLE owner_claim_migration;')
  })
  const refill = command('refill', { data: '{"remaining":1,"next":41}' })
  await expect(reopenLegacy(owner, route, refill)).rejects.toThrow('reservation_conflict')
})

test('history and delivery page on serialized UTF-8 bytes before decoding the remaining journal',async()=>{
  const {owner,route,directory}=await setup('trial')
  await owner.enableWideDelivery()
  await directory.failThrough(0)
  const content='🧶'.repeat(115_000)
  for(let i=0;i<6;i++) await owner.mutate(route,command('wide'+i,{data:'{}',content}))
  // An unreadable tail in the next page must not be materialized by the first page.
  const replaceTail=(value:string)=>runInDurableObject(owner,(_,state)=>{
    const prior=state.storage.sql.exec<{version:string}>("SELECT version FROM owner_versions WHERE act='wide4'").one()
    state.storage.sql.exec("UPDATE owner_versions SET version=? WHERE act='wide4'",value)
    return prior.version
  })
  const tail=await replaceTail(content)
  const pin=await owner.head(route)
  const evidence=await owner.receiptPage(route,pin,'0',1000)
  expect(evidence.next).toBe('4')
  await expect(owner.receiptPage(route,pin,'4')).rejects.toThrow('invalid_receipt_evidence')
  const first=await owner.history(route,'0',1000)
  expect(first.map(r=>r.seq)).toEqual(['1','2','3','4'])
  first.forEach(verifyVersion)
  verifyReceiptPage(evidence,pin,{...route,seq:'0',digest:ZERO},first)
  const bytes=(obj:unknown)=>new TextEncoder().encode(JSON.stringify(obj)).byteLength
  expect(bytes(first)).toBeLessThanOrEqual(2<<20)
  expect(bytes([...first,JSON.parse(tail)])).toBeGreaterThan(2<<20)
  await replaceTail(tail)
  const last=await owner.history(route,first.at(-1)!.seq,1000)
  last.forEach(verifyVersion)
  const finalPage=await owner.receiptPage(route,pin,evidence.next!)
  verifyReceiptPage(finalPage,pin,first.at(-1)!,last)
  expect(finalPage.next).toBeNull()
  expect(last.map(r=>r.seq)).toEqual(['5','6'])
  expect(await owner.history(route,'6',1000)).toEqual([])
  expect(await runDurableObjectAlarm(owner)).toBe(true)
  expect(await directory.sends()).toEqual(['1','2','3','4'])
  expect((await owner.inspect(route)).delivered.seq).toBe('4')
  await owner.sweep(route)
  expect(await directory.sends()).toEqual(['1','2','3','4','5','6'])
  expect((await owner.inspect(route)).delivered.seq).toBe('6')
})

test('receipt export pins a read-only prefix across appends and a lost-response retry',async()=>{
  const {owner,route}=await setup('trial')
  const zero=await owner.head(route)
  const empty=await owner.receiptPage(route,zero)
  verifyReceiptPage(empty,zero,zero,[])
  expect(empty).toMatchObject({after:'0',next:null,receipts:[]})
  const first=await owner.mutate(route,create)
  const sold=await owner.mutate(route,reserve)
  const pin=await owner.head(route)
  const before=await owner.telemetry(route)
  const page=await owner.receiptPage(route,sold,'0',1)
  // Strip fields from a richer pin argument. The export has no session,
  // actor, document, payload or gateway credential fields.
  expect(page.pin).toEqual(pin)
  expect(page.receipts).toEqual([first])
  expect(page.next).toBe('1')
  expect(JSON.stringify(page)).not.toMatch(/buyer|remaining|web|gallery-token/)
  expect(page).toEqual(await owner.receiptPage(route,pin,'0',1))
  verifyReceiptPage(page,pin,zero,await owner.history(route,'0',1))
  expect((await owner.telemetry(route)).sql.rowsWritten).toBe(before.sql.rowsWritten)
  expect((await owner.inspect(route)).pending).toBe(2)
  const tail=await owner.mutate(route,command('remove',{event:'delete',deleted:1}))
  expect(await owner.mutate(route,{...reserve,session:'renewed'})).toEqual(sold)
  const last=await owner.receiptPage(route,pin,page.next!)
  expect(last.receipts).toEqual([sold])
  expect(last.next).toBeNull()
  const rows=await owner.history(route,last.after,last.receipts.length)
  verifyReceiptPage(last,pin,first,rows)
  expect(await owner.receiptPage(route,pin,pin.seq)).toMatchObject({receipts:[],next:null})
  const all=await owner.receiptPage(route,tail)
  expect(all.receipts).toEqual([first,sold,tail])
  verifyReceiptPage(all,tail,zero,await owner.history(route))
  expect(()=>verifyReceiptPage(last,tail,first,rows)).toThrow()
  expect(()=>verifyReceiptPage(last,pin,zero,rows)).toThrow()
  expect(()=>verifyReceiptPage(last,pin,first,[])).toThrow()
  expect(()=>verifyReceiptPage({...last,evidenceHash:ZERO},pin,first,rows)).toThrow()
  const {evidenceHash:_,...payload}=last
  const changed={...payload,receipts:[{...sold,result:{order:'order:42',print:39}}]}
  expect(()=>verifyReceiptPage({...changed,evidenceHash:sha256(canonical(changed))},pin,first,rows)).toThrow()
  expect(()=>verifyReceiptPage({...last,next:pin.seq},pin,first,rows)).toThrow()
})

test('receipt pages reject invalid pins, cursors, revocation, stale images and retirement',async()=>{
  const {owner,route,directory}=await setup()
  const pin=await owner.mutate(route,create)
  for(const after of ['01','-1','18446744073709551616','2'])
    await expect(owner.receiptPage(route,pin,after)).rejects.toThrow('invalid_cursor')
  for(const n of [0,-1,1.5,1001])
    await expect(owner.receiptPage(route,pin,'0',n)).rejects.toThrow('invalid_cursor')
  for(const change of [{tenant:'other'},{obj:'other'},{gen:2},{epoch:2},{digest:sha256('bad')},{seq:'2'}])
    await expect(owner.receiptPage(route,{...pin,...change})).rejects.toThrow('invalid_head')
  await directory.grant({...route,gen:2})
  await expect(owner.receiptPage(route,pin)).rejects.toThrow('forbidden')
  await directory.grant(route,{...pin,digest:sha256('different')})
  await expect(owner.receiptPage(route,pin)).rejects.toThrow('owner_rollback')
  await directory.grant(route,pin)
  await owner.ack(route,pin)
  await owner.fence(route,pin)
  await expect(owner.receiptPage(route,pin)).rejects.toThrow('fenced')
})

test('corrupt receipt evidence and holes never produce partial or unfiltered replies',async()=>{
  const {owner,route}=await setup()
  await owner.mutate(route,create)
  const sale=await owner.mutate(route,reserve)
  const replace=async(value:string)=>runInDurableObject(owner,(_,state)=>{
    state.storage.sql.exec("UPDATE owner_versions SET receipt=? WHERE act='sale'",value)
  })
  for(const value of ['unparseable',...[
    {key:'alias'},{act:'alias'},{step:3},{inputHash:'bad'},{digest:sha256('substitute')},
    {result:{print:22,order:'order:42'}},{session:'unexpected-private-value'},
    {result:{...sale.result,credential:'unexpected-private-value'}},
  ].map(patch=>JSON.stringify({...sale,...patch}))]) {
    await replace(value)
    await expect(owner.receiptPage(route,sale)).rejects.toThrow('invalid_receipt_evidence')
  }
  await replace(JSON.stringify(sale))
  await runInDurableObject(owner,(_,state)=>{
    state.storage.sql.exec("DELETE FROM owner_versions WHERE act='setup'")
  })
  await expect(owner.receiptPage(route,sale)).rejects.toThrow('invalid_receipt_evidence')
})

test('large UTF-8 idempotency keys shorten a receipt page even for tiny documents',async()=>{
  const {owner,route}=await setup('trial')
  const key='é'.repeat(205_000)
  for(let i=0;i<3;i++) await owner.mutate(route,command('large-'+i,{key:key+i,data:'{}'}))
  const pin=await owner.head(route)
  const rows=await owner.history(route,'0',3)
  expect(rows).toHaveLength(3)
  const page=await owner.receiptPage(route,pin,'0',1000)
  expect(page.next).toBe('2')
  verifyReceiptPage(page,pin,{...route,seq:'0',digest:ZERO},rows.slice(0,2))
  const last=await owner.receiptPage(route,pin,page.next!,1000)
  expect(last.next).toBeNull()
  verifyReceiptPage(last,pin,page.receipts[1]!,rows.slice(2))
})

test('an unsupported SQLite row stops reads and delivery before the cursor moves', async () => {
  const { owner, route, directory } = await setup()
  await owner.enableWideDelivery()
  await directory.failThrough(0)
  await owner.mutate(route, create)
  const pin = await owner.mutate(route, reserve)
  const [one, two] = await owner.history(route)
  const future = { ...two!, schema: 2 }
  await runInDurableObject(owner, (_, state) => {
    state.storage.sql.exec("UPDATE owner_versions SET version=? WHERE act='sale'", JSON.stringify(future))
  })
  expect(await owner.history(route, '0', 1)).toEqual([one])
  await expect(owner.get(route, 'Edition', 'one')).rejects.toThrow('unknown_sink_schema')
  await expect(owner.history(route)).rejects.toThrow('unknown_sink_schema')
  await expect(owner.sweep(route)).rejects.toThrow('unknown_sink_schema')
  await expect(owner.receiptPage(route, pin)).rejects.toThrow('invalid_receipt_evidence')
  expect(await directory.sends()).toEqual([])
  expect((await owner.inspect(route)).delivered.seq).toBe('0')
})

test('delivery cannot jump a missing first position even when the suffix is valid', async () => {
  const { owner, route, directory } = await setup()
  await directory.failThrough(0)
  await owner.mutate(route, create)
  await owner.mutate(route, reserve)
  await runInDurableObject(owner, (_, state) => {
    state.storage.sql.exec("DELETE FROM owner_versions WHERE act='setup'")
  })
  let failure: unknown
  try { await owner.sweep(route) } catch (error) { failure = error }
  expect({ sends: await directory.sends(), delivered: (await owner.inspect(route)).delivered.seq })
    .toEqual({ sends: [], delivered: '0' })
  expect(failure).toMatchObject({ message: 'journal_history_gap' })
})

test('the next delivery must link to the last delivered digest across page boundaries', async () => {
  const { owner, route, directory } = await setup()
  await directory.failThrough(0)
  await owner.mutate(route, create)
  await owner.mutate(route, reserve)
  await owner.sweep(route)
  const [second] = await owner.history(route, '1')
  const { digest: _digest, ...body } = second!
  const fork = { ...body, prev: 'e'.repeat(64) }
  const row = { ...fork, digest: sha256(canonical(fork)) }
  verifyVersion(row)
  await runInDurableObject(owner, (_, state) => {
    state.storage.sql.exec("UPDATE owner_versions SET version=?,digest=? WHERE act='sale'", JSON.stringify(row), row.digest)
  })
  await expect(owner.sweep(route)).rejects.toThrow('broken_chain')
  expect(await directory.sends()).toEqual(['1'])
  expect((await owner.inspect(route)).delivered.seq).toBe('1')
})

test('refuses a version that is too large for a row, and stores nothing', async () => {
  const { owner, route } = await setup('trial')
  const links = (from: number) => Array.from({ length: 300 }, (_, i) => (
    { verb: 'about', ref: String(from + i).padEnd(4000, '-'), deleted: 0 as const }
  ))
  await owner.mutate(route, command('first', { data: '{}', rels: links(0) }))
  await owner.mutate(route, command('second', { rels: links(300), event: 'link' }))
  const head = await owner.head(route)
  // A deletion records every link of the record
  const remove = command('remove', { deleted: 1, event: 'delete' })
  await expect(owner.mutate(route, remove)).rejects.toThrow('version_too_large')
  const large = command('large', { id: 'two', data: JSON.stringify({ text: 'x'.repeat(9_000_000) }) })
  await expect(owner.mutate(route, large)).rejects.toThrow('version_too_large')
  expect(await owner.head(route)).toEqual(head)
  expect(await owner.links(route, 'Edition', 'one')).toHaveLength(600)
  expect(await owner.get(route, 'Edition', 'two')).toBeNull()

  // Without some of the links there is room for the deletion
  await owner.mutate(route, command('unlink', { rels: links(300).map(link => ({ ...link, deleted: 1 as const })), event: 'unlink' }))
  expect(await owner.mutate(route, remove)).toMatchObject({ result: { id: 'one' } })
})
