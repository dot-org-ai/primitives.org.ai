import { createRequire } from 'node:module'
import type * as SQLite from 'node:sqlite'
import { sha256 } from 'digital-objects/durable-contract'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  openOrganization,
  sqliteJournal,
  verifyOrganization,
  type FranchiseHost,
  type FranchiseJournal,
  type FranchiseSql,
  type Instruction,
  type Receipt,
} from '../src/franchise/index.js'
import {
  acceptance,
  appointments,
  deployment,
  deskHost,
  fulfill,
  knowledge,
  owner,
} from '../../../verification/franchise/desk.mjs'

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof SQLite
const day = 86_400_000
const scope = owner(1)
const key = JSON.stringify([scope.tenant, scope.company, scope.startup, scope.environment])

/** One database seen through a journal with snapshots and through one that has none. */
function desk(every = 16) {
  const db = new DatabaseSync(':memory:')
  onTestFinished(() => db.close())
  const reads = { events: 0 }
  // Every query failing this test aborts, as a crash or a full disk would.
  const fault = { on: (_query: string) => false }
  const sql: FranchiseSql = {
    exec(query, ...args) {
      if (fault.on(query)) throw Error('Crash')
      const rows = db.prepare(query).all(...args) as Record<string, unknown>[]
      reads.events += rows.filter((row) => 'event' in row).length
      return rows
    },
  }
  const journal = sqliteJournal(sql, { every })
  const { snapshots: _, ...plain } = journal
  const clock = { now: Date.UTC(2026, 0, 5) }
  const receipts = new Map<string, Receipt>()
  const host: FranchiseHost = deskHost(() => clock.now, {
    lookup: async ({ key }: Instruction) => receipts.get(key) ?? 'absent',
    perform: async (instruction: Instruction) => {
      const receipt: Receipt = fulfill(instruction, clock.now)
      receipts.set(instruction.key, receipt)
      return receipt
    },
  })
  const open = (from: FranchiseJournal = journal) => openOrganization(from, scope, host)
  /** Count the events that reach the caller while opening. */
  function cost(from: FranchiseJournal = journal) {
    reads.events = 0
    open(from)
    return reads.events
  }
  async function start(orders: number, from: FranchiseJournal = journal) {
    const org = open(from)
    org.deploy(deployment(1))
    org.remember(knowledge(1))
    for (let i = 0; i < orders; i++) {
      org.accept(acceptance('o' + i))
      await org.run('o' + i)
    }
    return org
  }
  const stored = () =>
    db
      .prepare('SELECT revision, part, text FROM franchise_snapshots ORDER BY revision, part')
      .all() as { revision: number; part: number; text: string }[]
  const revisions = () => [...new Set(stored().map((row) => row.revision))]
  return {
    db,
    sql,
    fault,
    journal,
    plain,
    clock,
    receipts,
    host,
    open,
    cost,
    start,
    stored,
    revisions,
  }
}

/** Repeatable choices, so a failing history can be rerun from its seed. */
function choices(seed: number) {
  let n = seed
  return (limit: number) => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0
    return Math.floor((n / 2 ** 32) * limit)
  }
}

/** Rewrite a snapshot's body, optionally with a checksum that matches the new text. */
function rewrite(text: string, change: (body: any) => void, seal = true) {
  const body = JSON.parse(text.slice(64))
  change(body)
  const next = JSON.stringify(body)
  return (seal ? sha256(next) : text.slice(0, 64)) + next
}

describe('franchise snapshots', () => {
  it.each(Array.from({ length: 24 }, (_, i) => i + 1))(
    'matches full replay throughout generated history %i',
    async (seed) => {
      const pick = choices(seed)
      const every = 1 + pick(12)
      const { open, plain, clock, receipts, journal, revisions } = desk(every)
      let org = open()
      let version = 1
      let staff = 1
      let count = 0
      let month = 0
      const unfinished: string[] = []
      const kinds = new Set<string>()
      org.deploy(deployment(1))
      org.remember(knowledge(1))
      for (let turn = 0; turn < 60; turn++) {
        clock.now += pick(1000)
        // Always start one run of each command, then choose freely.
        switch (turn < 7 ? turn : pick(12)) {
          case 0:
            staff++
            org.appoint(appointments(1, staff))
            break
          case 1:
            org.remember({ ...knowledge(1), value: 'Orders ship in ' + pick(9) + ' days 😀.' })
            break
          case 2:
            version++
            staff = version
            org.deploy(deployment(1, version))
            break
          case 3: {
            // Settle everything in the month, then close it against the provider's own records.
            for (const id of unfinished.splice(0)) expect(await org.run(id)).toBe('complete')
            const from = Date.UTC(2026, month, 1)
            const until = Date.UTC(2026, month + 1, 1)
            clock.now = Math.max(clock.now, until)
            org.close({
              id: 'statement-' + month,
              scope,
              period: new Date(from).toISOString().slice(0, 7),
              transactions: [...receipts.values()]
                .filter((r) => r.paid && r.occurredAt >= from && r.occurredAt < until)
                .map((r) => ({ id: r.id, cause: r.key, ...r.paid! })),
            })
            month++
            break
          }
          case 4:
          case 5: {
            const id = 'order-' + count++
            org.accept(acceptance(id, version))
            unfinished.push(id)
            break
          }
          default: {
            const at = pick(unfinished.length)
            const id = unfinished[at]
            if (id && (await org.step(id)) === 'complete') unfinished.splice(at, 1)
          }
        }
        // Continue half the time from a restored handle. The next commands depend on it.
        if (pick(2)) org = open()
        const expected = open(plain).inspect()
        expect(org.inspect()).toEqual(expected)
        expect(open().inspect()).toEqual(expected)
      }
      for (const line of journal.read(key)) kinds.add(JSON.parse(line).event.kind)
      expect([...kinds].sort()).toEqual(
        ['accept', 'appoint', 'close', 'confirm', 'deploy', 'prepare', 'remember'].sort()
      )
      expect(revisions().length).toBe(2)
      expect(verifyOrganization(journal, scope)).toMatchObject({
        snapshots: revisions(),
        unreadable: 0,
      })
    }
  )

  it('reads a bounded number of events however long the history is', async () => {
    const { open, start, plain, cost, db } = desk(16)
    const org = await start(5)
    const measured: [number, number, number][] = []
    for (const orders of [5, 20, 80]) {
      for (let i = orders === 5 ? 5 : orders / 4; i < orders; i++) {
        org.accept(acceptance('o' + i))
        await org.run('o' + i)
      }
      const { revision } = org.inspect()
      measured.push([revision, cost(plain), cost()])
    }
    // [history, full replay, with snapshots]. The last column includes the bound event.
    expect(measured).toEqual([
      [57, 57, 10],
      [222, 222, 15],
      [882, 882, 3],
    ])
    // Check the worst case at every position within an interval.
    for (let i = 0; i < 40; i++) {
      open().remember(knowledge(1))
      expect(cost()).toBeLessThanOrEqual(16)
    }
    // The index seeks to the suffix. Rows outside it are not scanned and discarded.
    const plan = db
      .prepare(
        `EXPLAIN QUERY PLAN SELECT revision, event FROM franchise_events
           WHERE stream = ? AND revision >= ? ORDER BY revision`
      )
      .all(key, 1) as { detail: string }[]
    expect(plan).toHaveLength(1)
    expect(plan[0]!.detail).toMatch(/^SEARCH .*stream=\? AND revision>\?/)
  })

  it('opens an old journal, then bounds the next open without a new event', async () => {
    const { start, sql, plain, cost, db, open } = desk(16)
    await start(8, plain)
    db.exec('DROP TABLE franchise_snapshots')
    const upgraded = sqliteJournal(sql, { every: 16 })
    const expected = open(plain).inspect()
    expect(cost(upgraded)).toBe(90)
    expect(cost(upgraded)).toBe(1)
    expect(open(upgraded).inspect()).toEqual(expected)
  })

  it('leaves a short history and an empty stream without a snapshot', async () => {
    const { start, open, stored, cost } = desk(256)
    expect(open().inspect).toThrow(/Missing deployment/)
    await start(1)
    expect(stored()).toEqual([])
    expect(cost()).toBe(13)
  })

  it.each<[string, (text: string) => string]>([
    ['truncated', (text) => text.slice(0, -10)],
    ['empty', () => ''],
    ['altered balance', (text) => text.replace('"250"', '"999"')],
    ['altered with its old checksum', (text) => rewrite(text, (b) => (b.revision = 1), false)],
    ['another version', (text) => rewrite(text, (b) => (b.version = 0))],
    ['another stream', (text) => rewrite(text, (b) => (b.stream = 'other'))],
    ['a dangling pointer', (text) => rewrite(text, (b) => b.nodes.push([[b.nodes.length]]))],
  ])('ignores an unreadable snapshot (%s) and heals it', async (_name, damage) => {
    const { start, open, plain, db, stored, revisions, cost, journal } = desk(16)
    await start(8)
    const expected = open(plain).inspect()
    const [older, newest] = revisions()
    const text = (revision: number) => stored().find((row) => row.revision === revision)!.text
    const put = db.prepare('UPDATE franchise_snapshots SET text = ? WHERE revision = ?')
    // The predecessor still limits replay when only the newest copy is damaged.
    put.run(damage(text(newest!)), newest!)
    expect(verifyOrganization(journal, scope)).toMatchObject({ snapshots: [older], unreadable: 1 })
    expect(cost()).toBe(90 - older! + 1)
    expect(open().inspect()).toEqual(expected)
    // Without any readable copy the original events still rebuild the same state.
    for (const revision of revisions()) put.run(damage(text(revision)), revision)
    expect(cost()).toBe(90)
    expect(open().inspect()).toEqual(expected)
    expect(cost()).toBe(1)
  })

  it('refuses a history that is shorter than or different from an intact snapshot', async () => {
    const cases: [string, RegExp][] = [
      ['DELETE FROM franchise_events', /contradicts/],
      ['DELETE FROM franchise_events WHERE revision >= 80', /contradicts/],
      ["UPDATE franchise_events SET event = event || ' ' WHERE revision = 80", /contradicts/],
      ['DELETE FROM franchise_events WHERE revision = 85', /Broken/],
    ]
    for (const [change, reason] of cases) {
      const { start, db, open, revisions } = desk(16)
      await start(8)
      expect(revisions()).toEqual([64, 80])
      db.exec(change)
      expect(() => open()).toThrow(reason)
    }
  })

  it('refuses a resealed snapshot whose position or digest does not match its event', async () => {
    for (const change of [
      (b: any) => (b.revision -= 1),
      (b: any) => (b.revision += 1),
      (b: any) => (b.before = '0'.repeat(64)),
      (b: any) => (b.digest = 'f'.repeat(64)),
    ]) {
      const { start, db, open, stored, journal } = desk(16)
      await start(8)
      const { text, revision } = stored().at(-1)!
      db.prepare('UPDATE franchise_snapshots SET text = ? WHERE revision = ?').run(
        rewrite(text, change),
        revision
      )
      expect(() => open()).toThrow(/contradicts/)
      expect(() => verifyOrganization(journal, scope)).toThrow(/contradicts/)
    }
  })

  it('verifies old events and derived state that a bounded open does not read', async () => {
    const { start, db, stored, journal, plain } = desk(16)
    await start(8)
    const intact = verifyOrganization(journal, scope)
    expect(intact).toMatchObject({ revision: 90, snapshots: [64, 80], unreadable: 0 })
    expect(verifyOrganization(plain, scope)).toMatchObject({
      revision: 90,
      digest: intact.digest,
      snapshots: [],
    })
    const { text, revision } = stored().at(-1)!
    const put = db.prepare('UPDATE franchise_snapshots SET text = ? WHERE revision = ?')
    const forged = rewrite(text, (b) => {
      b.nodes = JSON.parse(JSON.stringify(b.nodes).replaceAll('buyer-o1', 'buyer-xx'))
    })
    put.run(forged, revision)
    expect(() => verifyOrganization(journal, scope)).toThrow(/contradicts/)
    put.run(text, revision)
    // Legal but different JSON text in an early event still changes the history's digest.
    db.exec("UPDATE franchise_events SET event = event || ' ' WHERE revision = 2")
    expect(() => verifyOrganization(journal, scope)).toThrow(/contradicts/)
    expect(verifyOrganization(plain, scope).digest).not.toBe(intact.digest)
  })

  it('keeps committed work after a crash at each point of a snapshot write', async () => {
    for (const every of [1, 7]) {
      for (const statement of ['DELETE', 'INSERT', 'last DELETE']) {
        const { start, open, plain, fault, journal } = desk(every)
        const org = await start(2)
        fault.on = (query) => {
          if (!query.includes('franchise_snapshots') || query.includes('SELECT DISTINCT'))
            return false
          if (statement === 'last DELETE') return query.includes('MAX(revision)')
          return query.startsWith(statement)
        }
        org.accept(acceptance('next'))
        expect(await org.run('next')).toBe('complete')
        fault.on = () => false
        const expected = open(plain).inspect()
        expect(org.inspect()).toEqual(expected)
        expect(open().inspect()).toEqual(expected)
        expect(verifyOrganization(journal, scope).revision).toBe(expected.revision)
      }
    }
  })

  it('splits a large snapshot into safe rows and survives a missing part', async () => {
    const { open, plain, db, stored, cost } = desk(4)
    const org = open()
    org.deploy(deployment(1))
    for (let i = 0; i < 3; i++)
      // An odd prefix puts a surrogate pair across some of the boundaries.
      org.remember({ ...knowledge(1), name: 'f' + i, value: 'x'.repeat(i) + '😀'.repeat(300_000) })
    const rows = stored()
    expect(rows.length).toBeGreaterThan(3)
    for (const { text } of rows) expect(Buffer.byteLength(text)).toBeLessThan(2_000_000)
    expect(cost()).toBe(1)
    const expected = open(plain).inspect()
    expect(open().inspect()).toEqual(expected)
    db.exec('DELETE FROM franchise_snapshots WHERE part = 1')
    expect(cost()).toBe(4)
    expect(open().inspect()).toEqual(expected)
  })

  it('shares repeated records instead of copying them into every job', async () => {
    const { start, stored, open } = desk(16)
    await start(20)
    const newest = stored().at(-1)!
    const plain = JSON.stringify(open().inspect()).length
    expect(newest.text.length).toBeLessThan(plain / 2)
  })

  it('names the state shape covered by the current snapshot version', async () => {
    // If this list changes, raise VERSION in snapshot.ts and then update it. Changing the
    // meaning of a transition also requires a new version, even when no field changes.
    const { start } = desk()
    const org = await start(1)
    org.accept(acceptance('open'))
    await org.step('open')
    const { revision: _, ...state } = org.inspect()
    const fields = (value: object) => Object.keys(value).sort().join(' ')
    const [order] = state.orders
    expect({
      state: fields(state),
      seat: fields(state.staff[0]!),
      books: fields(state.books),
      order: fields(order!),
      done: fields(order!.done[0]!),
      instruction: fields(order!.done[0]!.instruction),
      job: fields(order!.done[0]!.instruction.job),
    }).toMatchInlineSnapshot(`
      {
        "books": "balances closedThrough events scope",
        "done": "agent at instruction receipt",
        "instruction": "author charge job key preparedAt proposal",
        "job": "due inputs knowledge order owner step",
        "order": "accepted collection done due facts missed pending start steps",
        "seat": "agent epoch from grants role scope seat until",
        "state": "at books facts orders owner plan releases scope staff",
      }
    `)
  })

  it('rejects an invalid interval', () => {
    for (const every of [0, -1, 1.5, Number.NaN]) expect(() => desk(every)).toThrow(/interval/)
  })
})
