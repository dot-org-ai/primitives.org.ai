import { createRequire } from 'node:module'
import type * as SQLite from 'node:sqlite'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  openOrganization,
  sqliteJournal,
  type FranchiseHost,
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
const january = Date.UTC(2026, 0, 31, 23, 59, 58)
const february = Date.UTC(2026, 1, 1)

function desk() {
  const db = new DatabaseSync(':memory:')
  onTestFinished(() => db.close())
  const journal = sqliteJournal({ exec: (sql, ...args) => db.prepare(sql).all(...args) })
  const clock = { now: january }
  const receipts = new Map<string, Receipt>()
  const perform = vi.fn(async (instruction: Instruction) => {
    const receipt: Receipt = fulfill(instruction, clock.now)
    receipts.set(instruction.key, receipt)
    return receipt
  })
  const host: FranchiseHost = deskHost(() => clock.now, {
    lookup: async ({ key }: Instruction) => receipts.get(key) ?? 'absent',
    perform,
  })
  const open = (n = 1) => openOrganization(journal, owner(n), host)
  const start = (n = 1) => {
    const org = open(n)
    org.deploy(deployment(n))
    org.remember(knowledge(n))
    return org
  }
  return { host, perform, clock, receipts, open, start, journal }
}

describe('franchise runtime', () => {
  it('reads the journal once per open and fences callbacks against its indexed head', async () => {
    const { start, journal, open } = desk()
    const history = vi.spyOn(journal, 'read')
    const org = start()
    for (const id of ['a', 'b', 'c']) {
      org.accept(acceptance(id))
      await org.run(id)
    }
    expect(history).toHaveBeenCalledTimes(1)
    expect(open().inspect().orders).toHaveLength(3)
    expect(history).toHaveBeenCalledTimes(2)
  })

  it('checks the actual occupants after replacement and reopening', () => {
    const { start, open, host } = desk()
    const org = start()
    org.appoint(appointments(1, 2))
    const readiness = vi.spyOn(host, 'readiness')
    open().accept(acceptance('order'))
    expect(readiness.mock.calls[0]![3].staff.map((s) => s.agent.model)).toEqual(
      Array(5).fill('writer-v2')
    )
  })

  it('rejects a trial that would prevent independent review before sharing the job', async () => {
    const { start, host } = desk()
    const org = start()
    org.accept(acceptance('order'))
    const candidate = appointments(1, 2)[0]
    candidate.agent.identity = appointments(1)[1].agent.identity
    const propose = vi.spyOn(host, 'propose')
    await expect(org.improve('order', candidate, () => true)).rejects.toThrow(/independent/)
    expect(propose).not.toHaveBeenCalled()
  })

  it('accepts agent time on a payment without recording human work', async () => {
    const { start, open, host, perform, clock } = desk()
    const org = start()
    const due = org.accept(acceptance('order'))
    host.perform = async (instruction) => ({
      ...(await perform(instruction)),
      work: { mode: 'agent', minutes: 1 },
    })
    expect(await org.run('order')).toBe('complete')
    clock.now = due
    const restored = open()
    expect(restored.inspect().books.events).toHaveLength(2)
    expect(restored.score('v1').total).toMatchObject({ humanMinutes: 0, agentOnly: 'pass' })
  })

  it('rejects undeclared buyer fields before they can change an effect or poison a posting', async () => {
    const { start, open, perform, host } = desk()
    const org = start()
    const readiness = vi.spyOn(host, 'readiness')
    for (const field of ['order', 'terms', 'price']) {
      const buyer = acceptance('a')
      const value = field === 'price' ? buyer.terms.price : field === 'terms' ? buyer.terms : buyer
      value.label = 'USD 2.50'
      expect(() => org.accept(buyer)).toThrow(/acceptance/)
    }
    expect(readiness).not.toHaveBeenCalled()
    expect(perform).not.toHaveBeenCalled()
    org.accept(acceptance('a'))
    await open().run('a')
    expect(open().inspect().books.events).toHaveLength(2)
  })

  it('admits a buyer only with the right manual, eligible audience and readiness evidence', () => {
    const { open, host, perform } = desk()
    const org = open()
    org.deploy(deployment(1))
    const accept = () => org.accept(acceptance('a'))
    expect(accept).toThrow(/prerequisites/)
    org.remember(knowledge(2))
    expect(accept).toThrow(/prerequisites/)
    org.remember({ ...knowledge(1), roles: ['intake'] })
    expect(accept).toThrow(/prerequisites/)
    org.remember(knowledge(1))
    vi.spyOn(host, 'readiness').mockReturnValueOnce([])
    expect(accept).toThrow(/prerequisites/)
    expect(open().inspect().orders).toHaveLength(0)
    expect(perform).not.toHaveBeenCalled()
    expect(accept()).toBe(january + acceptance('a').terms.deadlineMs)
  })

  it('never exposes buyer data or knowledge to an unauthorized trial', async () => {
    const { start, host } = desk()
    const org = start()
    org.accept(acceptance('a'))
    await org.step('a')
    const propose = vi.spyOn(host, 'propose')
    const candidate = appointments(1, 2)[1]
    const original = appointments(1)[0].agent.identity
    for (const invalid of [
      { ...candidate, grants: [] },
      { ...candidate, until: january },
      { ...candidate, from: february },
      { ...candidate, agent: { ...candidate.agent, identity: original } },
    ]) {
      await expect(org.improve('a', invalid, () => true)).rejects.toThrow()
      expect(propose).not.toHaveBeenCalled()
    }
    expect(await org.improve('a', candidate, () => true)).toBe(true)
    expect(propose).toHaveBeenCalledTimes(2)
    await org.step('a')
    expect(org.inspect().orders[0]!.done[1]!.agent.identity).toBe(candidate.agent.identity)
  })

  it.each(['self-review', 'charge at intake', 'missing handoff'])(
    'blocks a structurally valid deployment with the wrong customer route (%s)',
    (change) => {
      const { open, perform } = desk()
      const plan = deployment(1)
      if (change === 'self-review') {
        plan.definition.workflows.answer[1].independentOf = []
        plan.staff[1].appointment.agent.identity = plan.staff[0].appointment.agent.identity
      }
      if (change === 'charge at intake') plan.collection.help = 'acquire'
      if (change === 'missing handoff') plan.definition.workflows.answer[3].after = ['collect']
      const org = open()
      org.deploy(plan)
      org.remember(knowledge(1))
      expect(() => org.accept(acceptance('a'))).toThrow(/prerequisites/)
      expect(open().inspect().orders).toHaveLength(0)
      expect(perform).not.toHaveBeenCalled()
    }
  )

  it('fences a replaced actor after async work and recovers one payment under the new roster', async () => {
    const { start, open, host, perform } = desk()
    const org = start()
    org.accept(acceptance('a'))
    host.perform = async (instruction) => {
      const result = await perform(instruction)
      if (instruction.charge) open().appoint(appointments(1, 2))
      return result
    }
    await expect(org.run('a')).rejects.toThrow(/Stale/)
    const replacement = open()
    const pending = replacement.inspect().orders[0]!.pending!
    expect(pending.charge).toEqual(acceptance('a').terms.price)
    expect(replacement.inspect().books.events).toHaveLength(0)
    expect(await replacement.run('a')).toBe('complete')
    const recovered = open().inspect()
    const payment = recovered.orders[0]!.done[2]!
    expect(payment.instruction).toEqual(pending)
    expect(payment.instruction.author.identity).toBe(appointments(1)[2].agent.identity)
    expect(payment.agent.identity).toBe(appointments(1, 2)[2].agent.identity)
    expect(perform.mock.calls.filter(([instruction]) => instruction.charge)).toHaveLength(1)
    expect(recovered.books.events).toHaveLength(2)
  })

  it('retains terms, prior inputs and policy for accepted orders across release and agent changes', async () => {
    const { start, open } = desk()
    const org = start()
    const first = acceptance('a')
    const due = org.accept(first)
    await org.step('a')
    await org.step('a')
    const updated = { ...knowledge(1), value: 'Orders ship in five business days.' }
    org.remember(updated)
    const next = deployment(1, 2)
    next.definition.offers.help.deadlineMs *= 2
    org.deploy(next)
    const second = { ...acceptance('b', 2), terms: next.definition.offers.help }
    expect(org.accept(second)).toBeGreaterThan(due)
    expect(org.accept(first)).toBe(due)
    expect(() => org.accept({ ...second, id: 'a' })).toThrow(/Changed commitment/)
    const restarted = open()
    expect(await restarted.run('a')).toBe('complete')
    expect(await restarted.run('b')).toBe('complete')
    const [oldOrder, newOrder] = open().inspect().orders
    expect(oldOrder!.accepted).toEqual(first)
    expect(oldOrder!.done[3]!.instruction.job.inputs['review']).toEqual(
      oldOrder!.done[1]!.receipt.output
    )
    expect(oldOrder!.done.at(-1)!.receipt.output).toContain(knowledge(1).value)
    expect(newOrder!.done.at(-1)!.receipt.output).toContain(updated.value)
  })

  it('preserves the approved knowledge audience even without open orders', () => {
    const { start, open } = desk()
    const org = start()
    const next = deployment(1, 2)
    next.definition.roles[0].skills = []
    expect(() => org.deploy(next)).toThrow(/knowledge audience/)
    expect(open().inspect().plan.release).toBe('v1')
  })

  it.each(['collect', 'support'])(
    'keeps the effect month open when the %s reply is lost',
    async (step) => {
      const { start, open, host, perform, clock, receipts } = desk()
      const org = start()
      org.accept(acceptance('a'))
      host.perform = async (instruction) => {
        const result = await perform(instruction)
        if (instruction.job.step.id === step) throw Error('Lost reply')
        return result
      }
      await expect(org.run('a')).rejects.toThrow(/Lost reply/)
      const payment = [...receipts.values()].find((receipt) => receipt.paid)!
      const statement = {
        id: 'january',
        scope: owner(1),
        period: '2026-01',
        transactions: [{ id: payment.id, cause: payment.key, ...payment.paid! }],
      }
      clock.now = february
      const recovered = open()
      expect(() => recovered.close(statement)).toThrow(/Unresolved financial effect/)
      expect(await recovered.run('a')).toBe('complete')
      recovered.close(statement)
      const { books } = open().inspect()
      expect(books.closedThrough).toBe('2026-01')
      expect(
        books.events.filter((event) => event.kind === 'post').map((event) => event.period)
      ).toEqual(['2026-01', step === 'collect' ? '2026-02' : '2026-01'])
      expect(perform).toHaveBeenCalledTimes(5)
    }
  )

  it('waits on uncertain effects and lets an earlier unrelated month close', async () => {
    const { start, open, host, perform, clock } = desk()
    const org = start()
    clock.now = february
    org.accept(acceptance('a'))
    await org.step('a')
    await org.step('a')
    vi.spyOn(host, 'lookup').mockResolvedValueOnce('unknown')
    expect(await org.step('a')).toBe('waiting')
    expect(perform).toHaveBeenCalledTimes(2)
    org.close({ id: 'january', scope: owner(1), period: '2026-01', transactions: [] })
    expect(await open().run('a')).toBe('complete')
  })

  it('scores an on-time delivery by the verified effect time after late recovery', async () => {
    const { start, open, host, perform, clock } = desk()
    const org = start()
    const due = org.accept(acceptance('a'))
    host.perform = async (instruction) => {
      const receipt = await perform(instruction)
      if (instruction.job.step.id === 'support') throw Error('Lost final reply')
      return receipt
    }
    await expect(org.run('a')).rejects.toThrow(/Lost final reply/)
    clock.now = due + 1
    const recovered = open()
    expect(recovered.score('v1').total.open).toBe(1)
    expect(await recovered.run('a')).toBe('complete')
    const score = open().score('v1')
    expect(score.total).toMatchObject({ due: 1, onTime: 1, missed: 0, open: 0 })
    expect(score.objectives['onTime']!.status).toBe('pass')
    expect(perform).toHaveBeenCalledTimes(5)
  })

  it('clamps long step budgets to the customer deadline', async () => {
    const { open } = desk()
    const plan = deployment(1)
    plan.definition.workflows.answer[0].withinMs = Number.MAX_SAFE_INTEGER
    const org = open()
    org.deploy(plan)
    org.remember(knowledge(1))
    const due = org.accept(acceptance('a'))
    await org.step('a')
    expect(org.inspect().orders[0]!.done[0]!.instruction.job.due).toBe(due)
  })

  it('isolates identical customer IDs, knowledge and receipts in two businesses sharing a company', async () => {
    const { start, open, receipts } = desk()
    const first = start(1)
    const second = start(2)
    first.accept(acceptance('same'))
    second.accept(acceptance('same'))
    await Promise.all([first.run('same'), second.run('same')])
    expect(receipts.size).toBe(10)
    for (const n of [1, 2]) {
      const { orders, books } = open(n).inspect()
      expect(orders).toHaveLength(1)
      expect(orders[0]!.done[3]!.receipt.output).toContain(knowledge(n).source)
      expect(books.scope).toEqual(owner(n))
      expect(books.events).toHaveLength(2)
    }
  })
})
