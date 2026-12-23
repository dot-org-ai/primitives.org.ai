import { env } from 'cloudflare:test'
import { describe, expect } from 'vitest'
import type { Head, Route, Version } from '../src/durable-contract.js'
import { canonical, sealVersion, ZERO } from '../src/durable-contract.js'
import {
  auditEffects,
  carryEffects,
  createEffectRunner,
  EffectRejected,
  type EffectAudit,
  type EffectGrant,
  type EffectProvider,
  type EffectReceipt,
  type EffectRequest,
  type EffectRunnerOptions,
} from '../src/durable-effects.js'
import type { EffectWriter, Payment, Provider } from './owner.fixture.js'
import { testsWithOwn } from './own-scope.js'

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    EFFECTS: DurableObjectNamespace<EffectWriter>
    PROVIDERS: DurableObjectNamespace<Provider>
  }
}

type Fault = { at: number; side: 'before' | 'after'; mode: 'crash' | 'lost' }

/**
 * One process with at most one fault, at a numbered boundary. `before` means that the call was
 * never made. `after` means that it took effect and the reply was lost. A crashed process makes
 * no further calls, so its own error handling cannot help. A live one keeps running.
 */
class Process {
  readonly boundaries: string[] = []
  #dead = false
  constructor(readonly fault?: Fault) {}
  async call<T>(name: string, make: () => Promise<T>): Promise<T> {
    own()
    if (this.#dead) throw Error('process_gone')
    const hit = this.boundaries.length === this.fault?.at
    this.boundaries.push(name)
    const stop = () => {
      this.#dead = this.fault!.mode === 'crash'
      throw Error('connection_lost')
    }
    if (hit && this.fault!.side === 'before') stop()
    const result = await make()
    if (hit) stop()
    return result
  }
}

const providers = {
  dedupes: { dedupes: true, lookup: false },
  'dedupes and finds': { dedupes: true, lookup: true },
  repeats: { dedupes: false, lookup: false },
  'repeats and finds': { dedupes: false, lookup: true },
} as const
type Kind = keyof typeof providers
const kinds = Object.keys(providers) as Kind[]

const CLOCK = 1_700_000_000_000
const request: EffectRequest = {
  key: 'A7',
  operation: 'Card.issue',
  version: 'v1',
  input: { name: 'Ada', limit: 5 },
  reserve: { budget: 'cards/2026-12', currency: 'USD', amount: '60' },
}

// This test pool slows down with every object it constructs, so erase and reuse them.
const idle: string[] = []
async function erase(used: Set<string>) {
  for (const id of used) {
    await env.EFFECTS.get(env.EFFECTS.idFromString(id)).erase()
    used.delete(id)
    idle.push(id)
  }
}
/** Each test has the objects that it uses. */
const { it: test, own } = testsWithOwn(() => new Set<string>(), erase)
const recycle = () => erase(own())

async function newOwner(changes: Partial<Route> = {}) {
  const used = own()
  const id = env.EFFECTS.idFromString(idle.pop() ?? env.EFFECTS.newUniqueId().toString())
  used.add(id.toString())
  const owner = env.EFFECTS.get(id)
  const route: Route = {
    tenant: 'shop',
    env: 'test',
    ns: 'cards',
    branch: 'main',
    variant: 'control',
    owner: 'one',
    gen: 1,
    epoch: 1,
    obj: id.toString(),
    ...changes,
  }
  await owner.grant(route)
  return { owner, route }
}
type Owner = Awaited<ReturnType<typeof newOwner>>

/** Replace the running object. Whatever it had not committed to SQLite is gone. */
async function restart(at: Owner) {
  await expect(at.owner.restart()).rejects.toThrow('restarted')
  at.owner = env.EFFECTS.get(env.EFFECTS.idFromString(at.route.obj))
}

async function world(kind: Kind, limit = '100') {
  const account = crypto.randomUUID()
  const bank = env.PROVIDERS.getByName('bank')
  const provider = {
    pay: async (key: string, body: string, amount: string, dedupes: boolean): Promise<Payment> =>
      await bank.pay(account, key, body, amount, dedupes),
    find: async (key: string): Promise<Payment | null> => await bank.find(account, key),
    payments: async (): Promise<Payment[]> => await bank.payments(account),
    calls: async (): Promise<number> => await bank.calls(account),
  }
  const first = await newOwner()
  const versions: string[] = []
  const { dedupes, lookup } = providers[kind]

  function runner(options: Partial<EffectRunnerOptions> = {}, process = new Process(), at = first) {
    const adapter = (version: string): EffectProvider => ({
      idempotentForMs: dedupes ? 86_400_000 : 0,
      perform: ({ key, input, reserve }) =>
        process.call('provider.perform', () => {
          versions.push(version)
          return provider
            .pay(key, canonical(input), reserve?.amount ?? '0', dedupes)
            .then(({ id, amount }): EffectReceipt => (reserve ? { id, amount } : { id }))
        }),
      ...(lookup && {
        lookup: ({ key }) =>
          process.call('provider.lookup', async () => {
            const found = await provider.find(key)
            return found && { id: found.id, amount: found.amount }
          }),
      }),
    })
    return createEffectRunner({
      owner: {
        getMany: (route, keys) =>
          process.call('owner.getMany', async () => await at.owner.getMany(route, keys)),
        mutateBatch: (route, commands, gen) =>
          process.call(`owner.${commands[0]!.event}`, async () => {
            await at.owner.mutateBatch(route, commands, gen)
          }),
      },
      route: at.route,
      actor: 'buyer',
      session: crypto.randomUUID(),
      replaces: null,
      authorize: () => process.call('authorize', async (): Promise<EffectGrant> => 'granted'),
      provider: (_operation, version) => adapter(version),
      now: () => CLOCK,
      ...options,
    })
  }
  await runner().setLimit('cards/2026-12', { currency: 'USD', amount: limit })
  return Object.assign(first, { provider, runner, versions })
}
type World = Awaited<ReturnType<typeof world>>

async function journal({ owner, route }: Owner): Promise<{ pin: Head; rows: Version[] }> {
  const pin = await owner.head(route)
  return { pin, rows: await owner.history(route, '0', 1000) }
}

/** The independent reader: the journal and the provider's own records, and nothing else. */
async function audit(w: World, at: Owner = w, prior?: EffectAudit) {
  const { pin, rows } = await journal(at)
  const statement = (await w.provider.payments()).map(({ id, amount }) => ({ id, amount }))
  return { rows, ...auditEffects(pin, rows, statement, prior) }
}

/** Recover as a caller would. Only the last step may use evidence from outside. */
async function recover(w: World, start = () => w.runner(), sent = request) {
  let state = await start().run(sent)
  for (let i = 0; i < 3 && state.status === 'active' && !state.reason; i++)
    state = await start().run(sent)
  if (state.status !== 'active') return state
  expect(state.reason).toBe('awaiting-evidence')
  const calls = await w.provider.calls()
  expect(await start().run(sent)).toEqual(state)
  expect(await start().resume(sent.key)).toEqual(state)
  expect(await w.provider.calls()).toBe(calls)
  const found = await w.provider.find(state.providerKey)
  return start().reconcile(
    sent.key,
    found
      ? {
          outcome: 'occurred',
          receipt: { id: found.id, amount: found.amount },
          source: 'statement:12',
        }
      : { outcome: 'absent', source: 'statement:12' }
  )
}

const counted = (rows: Version[], ...events: string[]) =>
  rows.filter((row) => row.type === 'Effect' && events.includes(row.event)).length

async function expectOneOutcome(w: World, state: { status: string }) {
  const payments = await w.provider.payments()
  const { rows, effects, budgets, unmatched } = await audit(w)
  expect(payments.length).toBe(state.status === 'completed' ? 1 : 0)
  expect(['completed', 'failed']).toContain(state.status)
  expect(effects.size).toBe(1)
  expect(effects.get('A7')).toEqual(state)
  expect(counted(rows, 'accept')).toBe(1)
  expect(counted(rows, 'complete', 'fail', 'refuse')).toBe(1)
  // The budget moves twice: once to reserve, and once to settle or release.
  expect(rows.filter((r) => r.type === 'EffectBudget' && r.event !== 'limit')).toHaveLength(2)
  expect(budgets.get('cards/2026-12')).toMatchObject({
    held: '0',
    spent: state.status === 'completed' ? '60' : '0',
  })
  expect(unmatched).toEqual([])
}

const FAULTS = (['crash', 'lost'] as const).flatMap((mode) =>
  (['before', 'after'] as const).map((side) => ({ mode, side }))
)
const PATH = [
  'owner.getMany',
  'owner.accept',
  'owner.getMany',
  'authorize',
  'owner.start',
  'provider.perform',
  'owner.getMany',
  'owner.complete',
]

describe.each(kinds)('a provider that %s', (kind) => {
  test('crosses these boundaries, and a retry changes nothing', async () => {
    const w = await world(kind)
    const process = new Process()
    const state = await w.runner({}, process).run(request)
    expect(process.boundaries).toEqual(PATH)
    expect(state).toMatchObject({ status: 'completed', receipt: { id: 'pay_1', amount: '60' } })
    expect(await w.runner().run(request)).toEqual(state)
    expect(await w.provider.calls()).toBe(1)
    await expectOneOutcome(w, state)
  })

  test.each(FAULTS)('one fault at every boundary: $mode $side', async ({ mode, side }) => {
    for (const at of PATH.keys()) {
      await recycle()
      const w = await world(kind)
      const attempt = w.runner({}, new Process({ at, side, mode })).run(request)
      // Only a live process that cannot deduplicate absorbs the fault, by asking for evidence.
      const absorbed = mode === 'lost' && at === 5 && !providers[kind].dedupes
      if (absorbed) expect((await attempt).reason).toBe('awaiting-evidence')
      else await expect(attempt).rejects.toThrow(/connection_lost|process_gone/)

      if (mode === 'crash' && side === 'after') await restart(w)
      const state = await recover(w)
      await expectOneOutcome(w, state)
      // Without deduplication an unanswered call that never arrived is not repeated.
      const undelivered = (at === 5 && side === 'before') || (at === 4 && side === 'after')
      expect(state.status, PATH[at]).toBe(
        undelivered && !providers[kind].dedupes ? 'failed' : 'completed'
      )
      if (!providers[kind].dedupes) expect(await w.provider.calls()).toBeLessThanOrEqual(1)
    }
  })

  test('a second crash at every boundary of the recovery', async () => {
    let checked = 0
    for (const first of PATH.keys()) {
      for (let second = 0; ; second++) {
        let reached = false
        for (const side of ['before', 'after'] as const) {
          await recycle()
          const w = await world(kind)
          const crash = { side, mode: 'crash' as const }
          await w
            .runner({}, new Process({ ...crash, at: first }))
            .run(request)
            .catch(() => {})
          const process = new Process({ ...crash, at: second })
          await w
            .runner({}, process)
            .run(request)
            .catch(() => {})
          reached ||= process.boundaries.length > second
          await expectOneOutcome(w, await recover(w))
          checked++
        }
        if (!reached) break
      }
    }
    expect(checked).toBeGreaterThan(60)
  })

  test('a grant revoked before the resume stops every further call', async () => {
    for (const { mode, side } of FAULTS) {
      for (const at of PATH.keys()) {
        await recycle()
        const w = await world(kind)
        await w
          .runner({}, new Process({ at, side, mode }))
          .run(request)
          .catch(() => {})
        const calls = await w.provider.calls()
        const revoked = () => w.runner({ authorize: () => 'denied' })
        let state = await revoked().run(request)
        expect(await w.provider.calls()).toBe(calls)
        if (calls === 0 && state.status !== 'active') {
          expect(state).toMatchObject({ status: 'refused', reason: 'not-granted' })
        } else if (state.status === 'active') {
          // The provider may have acted, so this must not be reported as refused.
          state = await recover(w, revoked)
        }
        expect(await w.provider.calls()).toBe(calls)
        const { budgets, unmatched } = await audit(w)
        expect(budgets.get('cards/2026-12')).toMatchObject({
          held: '0',
          spent: calls ? '60' : '0',
        })
        expect(unmatched).toEqual([])
      }
    }
  })

  test('the same key on a new owner, after every crash, under a new release', async () => {
    for (const at of PATH.keys()) {
      await recycle()
      const w = await world(kind)
      await w
        .runner({}, new Process({ at, side: 'after', mode: 'crash' }))
        .run(request)
        .catch(() => {})
      await w.owner.ack(w.route, await w.owner.head(w.route))
      const before = await audit(w)
      const next = await newOwner({ ns: 'cards-eu', gen: 2, epoch: 2 })
      const release = () => w.runner({ replaces: w.route }, undefined, next)
      await expect(release().run(request)).rejects.toThrow('effects_not_carried')
      await carryEffects(w, { ...next, actor: 'operator', session: 'move' })
      await expect(w.runner().run(request)).rejects.toThrow('fenced')

      const state = await recover(w, release, { ...request, version: 'v2' })
      const accepted = before.effects.get('A7')
      if (accepted) {
        expect(state.version).toBe('v1')
        expect(state.providerKey).toBe(accepted.providerKey)
        expect(w.versions.every((version) => version === 'v1')).toBe(true)
      } else expect(state.version).toBe('v2')
      expect(await w.provider.payments()).toHaveLength(state.status === 'completed' ? 1 : 0)
      const after = await audit(w, next, before)
      expect(after.effects.get('A7')).toEqual(state)
      expect(after.budgets.get('cards/2026-12')).toMatchObject({
        held: '0',
        spent: state.status === 'completed' ? '60' : '0',
      })
      expect(after.unmatched).toEqual([])
    }
  })

  test('concurrent callers of one key produce one effect', async () => {
    const w = await world(kind)
    // Equal clocks and sessions make the competing starts as alike as they can be.
    const callers = Array.from({ length: 8 }, () => w.runner({ session: 'same' }).run(request))
    await Promise.all(callers)
    const state = await recover(w)
    expect(state.status).toBe('completed')
    await expectOneOutcome(w, state)
    if (!providers[kind].dedupes) expect(await w.provider.calls()).toBe(1)
  })
})

test('a lost reply retried in another batch, beside new work with equal arguments', async () => {
  const w = await world('dedupes', '1000')
  await expect(
    w.runner({}, new Process({ at: 5, side: 'after', mode: 'crash' })).run(request)
  ).rejects.toThrow('connection_lost')
  const next = w.runner()
  const [retry, fresh] = await Promise.all([next.run(request), next.run({ ...request, key: 'A8' })])
  expect(retry.receipt!.id).toBe('pay_1')
  expect(fresh.receipt!.id).toBe('pay_2')
  expect(await w.provider.payments()).toHaveLength(2)
  const { effects, budgets } = await audit(w)
  expect([...effects.keys()].sort()).toEqual(['A7', 'A8'])
  expect(budgets.get('cards/2026-12')).toMatchObject({ held: '0', spent: '120' })
})

test('the same key with any other argument is refused, before and after it ends', async () => {
  for (const at of [2, 5, undefined]) {
    await recycle()
    const w = await world('dedupes')
    const fault = at === undefined ? undefined : ({ at, side: 'after', mode: 'crash' } as const)
    await w
      .runner({}, new Process(fault))
      .run(request)
      .catch(() => {})
    const { pin } = await journal(w)
    const calls = await w.provider.calls()
    for (const change of [
      { input: { name: 'Ada', limit: 6 } },
      { operation: 'Card.close' },
      { reserve: { ...request.reserve!, amount: '61' } },
      { reserve: { ...request.reserve!, budget: 'other' } },
    ])
      await expect(w.runner().run({ ...request, ...change })).rejects.toThrow(
        'idempotency_conflict'
      )
    await expect(w.runner({ actor: 'other' }).run(request)).rejects.toThrow('idempotency_conflict')
    expect((await journal(w)).pin).toEqual(pin)
    expect(await w.provider.calls()).toBe(calls)
    // Key order and a new release are not other arguments.
    const same = { ...request, input: { limit: 5, name: 'Ada' }, version: 'v9' }
    expect(await w.runner().run(same)).toMatchObject({ status: 'completed', version: 'v1' })
  }
})

test('concurrent reservations never exceed the limit, and each ends once', async () => {
  const w = await world('dedupes', '300')
  const keys = Array.from({ length: 12 }, (_, i) => 'card-' + i)
  const states = await Promise.all(keys.map((key) => w.runner().run({ ...request, key })))
  expect(states.filter((s) => s.status === 'completed')).toHaveLength(5)
  const refused = states.filter((s) => s.status === 'refused')
  expect(refused).toHaveLength(7)
  expect(refused.every((s) => s.reason === 'over-budget')).toBe(true)
  // The reader recomputes held plus spent at every reservation.
  const { budgets } = await audit(w)
  expect(budgets.get('cards/2026-12')).toMatchObject({ held: '0', spent: '300' })
  // More money later does not change what an earlier key was told.
  await w.runner().setLimit('cards/2026-12', { currency: 'USD', amount: '900' })
  const { key } = refused[0]!
  expect((await w.runner().run({ ...request, key })).status).toBe('refused')
  expect((await w.runner().run({ ...request, key: 'card-new' })).status).toBe('completed')
  expect(await w.provider.payments()).toHaveLength(6)
})

test('a pending effect keeps its reservation, and a rejection releases it', async () => {
  const w = await world('dedupes')
  const waiting = () => w.runner({ authorize: () => 'waiting' })
  expect((await waiting().run(request)).status).toBe('pending')
  expect((await w.runner().run({ ...request, key: 'B' })).reason).toBe('over-budget')
  const declined: EffectProvider = {
    idempotentForMs: 1,
    perform: () => Promise.reject(new EffectRejected('card_declined')),
  }
  const rejecting = () => w.runner({ provider: () => declined })
  const failed = await rejecting().run(request)
  expect(failed).toMatchObject({ status: 'failed', reason: 'card_declined', receipt: null })
  expect(await rejecting().run(request)).toEqual(failed)
  expect((await w.runner().run({ ...request, key: 'C' })).status).toBe('completed')
  const { budgets } = await audit(w)
  expect(budgets.get('cards/2026-12')).toMatchObject({ held: '0', spent: '60' })
})

test('a pending review is not permission, and nothing but a receipt is completion', async () => {
  const w = await world('repeats')
  const review = { decision: 'waiting' as EffectGrant }
  const run = () => w.runner({ authorize: () => review.decision }).run(request)
  for (let i = 0; i < 3; i++)
    expect(await run()).toMatchObject({
      status: 'pending',
      reason: 'awaiting-input',
      receipt: null,
      evidence: null,
    })
  // An answer the host did not define is not a grant either.
  review.decision = 'approved' as EffectGrant
  expect((await run()).status).toBe('pending')
  expect(await w.provider.calls()).toBe(0)
  await expect(
    w.runner().reconcile('A7', {
      outcome: 'occurred',
      receipt: { id: 'proposal:1', amount: '60' },
      source: 'review:1',
    })
  ).rejects.toThrow('not_awaiting_evidence')
  review.decision = 'granted'
  expect((await run()).status).toBe('completed')

  // A provider reply without a usable receipt does not complete the effect.
  for (const [i, reply] of [
    undefined,
    {},
    { id: '' },
    { id: 'x' },
    { id: 'x', amount: '-1' },
    { id: 'x', amount: '61' },
    { id: 'x', amount: '60', output: () => {} },
  ].entries()) {
    const other = await world('repeats')
    const provider = { idempotentForMs: 1e9, perform: async () => reply as EffectReceipt }
    const state = await other.runner({ provider: () => provider }).run(request)
    expect(state, String(i)).toMatchObject({ status: 'active', reason: 'awaiting-evidence' })
  }
})

test('a denial that races a start never reports a started effect as refused', async () => {
  const w = await world('repeats')
  await w.runner({ authorize: () => 'waiting' }).run(request)
  // The other caller starts and is cut off while this one is still being denied.
  const late = w.runner({
    async authorize(): Promise<EffectGrant> {
      await w
        .runner({}, new Process({ at: 3, side: 'after', mode: 'crash' }))
        .run(request)
        .catch(() => {})
      return 'denied'
    },
  })
  expect(await late.run(request)).toMatchObject({ status: 'active', reason: null })
  expect(await w.provider.calls()).toBe(1)
  await expectOneOutcome(w, await recover(w))
})

test.each(['is cut off', 'completes it'])(
  'a denial that races a start leaves the effect to the caller that %s',
  async (ending) => {
    const w = await world('dedupes')
    await w.runner({ authorize: () => 'waiting' }).run(request)
    // Cut off after the call, and before it records the receipt
    const cut = new Process({ at: 3, side: 'after', mode: 'crash' })
    const late = w.runner({
      async authorize(): Promise<EffectGrant> {
        const other = w.runner({}, ending === 'is cut off' ? cut : undefined).run(request)
        await other.catch(() => {})
        expect(await w.provider.calls()).toBe(1)
        return 'denied'
      },
    })
    const status = ending === 'is cut off' ? 'active' : 'completed'
    expect(await late.run(request)).toMatchObject({ status, reason: null })
    // It can still repeat the call, without evidence from outside
    expect(await w.runner().run(request)).toMatchObject({ status: 'completed' })
    expect(await w.provider.payments()).toHaveLength(1)
  }
)

test('a denied effect is refused even if its provider is gone', async () => {
  const w = await world('dedupes')
  await w.runner({ authorize: () => 'waiting' }).run(request)
  const denied = w.runner({ authorize: () => 'denied', provider: () => undefined })
  expect((await denied.run(request)).status).toBe('refused')
  expect((await audit(w)).budgets.get('cards/2026-12')).toMatchObject({ held: '0', spent: '0' })
})

test.each(['dedupes and finds', 'repeats and finds'] as const)(
  'a provider that %s is asked before it is called again',
  async (kind) => {
    const w = await world(kind)
    // Cut off after the call, and before it records the receipt
    await w
      .runner({}, new Process({ at: 5, side: 'after', mode: 'crash' }))
      .run(request)
      .catch(() => {})
    expect(await w.provider.calls()).toBe(1)
    expect(await w.runner().run(request)).toMatchObject({ status: 'completed' })
    // A second call would be harmless for the first of them, but it is not needed
    expect(await w.provider.calls()).toBe(1)
    await expectOneOutcome(w, await recover(w))
  }
)

test('an expired deduplication window ends blind retries', async () => {
  const w = await world('dedupes')
  await w
    .runner({}, new Process({ at: 5, side: 'after', mode: 'crash' }))
    .run(request)
    .catch(() => {})
  const late = w.runner({ now: () => CLOCK + 86_400_000 })
  expect((await late.run(request)).reason).toBe('awaiting-evidence')
  expect(await w.provider.calls()).toBe(1)
  await expectOneOutcome(w, await recover(w))
})

test('a deduplication window that ends during the check of the grant ends them too', async () => {
  const w = await world('dedupes')
  await w
    .runner({}, new Process({ at: 5, side: 'after', mode: 'crash' }))
    .run(request)
    .catch(() => {})
  let time = CLOCK + 86_399_999
  const slow = w.runner({
    now: () => time,
    async authorize(): Promise<EffectGrant> {
      time++
      return 'granted'
    },
  })
  expect((await slow.run(request)).reason).toBe('awaiting-evidence')
  expect(await w.provider.calls()).toBe(1)
  await expectOneOutcome(w, await recover(w))
})

test('reconciliation needs a named source, happens once and keeps contrary proof', async () => {
  const w = await world('repeats')
  // The first process is still alive. Its call arrives after a person decides that it did not.
  let release = () => {}
  let called = () => {}
  const arrived = new Promise<void>((resolve) => (called = resolve))
  const blocked = new Promise<void>((resolve) => (release = resolve))
  const slow: EffectProvider = {
    idempotentForMs: 0,
    async perform({ key, input, reserve }) {
      called()
      await blocked
      return w.provider.pay(key, canonical(input), reserve!.amount, false)
    },
  }
  const running = w.runner({ provider: () => slow }).run(request)
  const outcome = expect(running).rejects.toThrow('outcome_conflict')
  await arrived
  const absent = { outcome: 'absent', source: 'statement:12' } as const
  await expect(w.runner().reconcile('A7', absent)).rejects.toThrow('not_awaiting_evidence')
  expect((await w.runner().run(request)).reason).toBe('awaiting-evidence')
  for (const evidence of [
    { ...absent, source: '' },
    { outcome: 'probably', source: 'x' },
    { outcome: 'occurred', source: 'x' },
    { outcome: 'occurred', source: 'x', receipt: { id: 'pay_1' } },
  ])
    await expect(w.runner().reconcile('A7', evidence as never)).rejects.toThrow('invalid_evidence')
  const operator = w.runner({ actor: 'operator' })
  const failed = await operator.reconcile('A7', absent)
  expect(failed).toMatchObject({
    status: 'failed',
    actor: 'buyer',
    evidence: { source: 'statement:12', by: 'operator' },
  })
  expect(await operator.reconcile('A7', absent)).toEqual(failed)
  release()
  await outcome
  const { effects, budgets, unmatched } = await audit(w)
  expect(effects.get('A7')).toEqual({ ...failed, conflict: { id: 'pay_1', amount: '60' } })
  expect(budgets.get('cards/2026-12')).toMatchObject({ held: '0', spent: '0' })
  expect(unmatched).toEqual([{ id: 'pay_1', amount: '60' }])
})

test('a provider sees one key for an Action, whichever object or generation asks', async () => {
  const seen = await Promise.all(
    [{}, { gen: 2 }, { epoch: 7 }, { ns: 'other' }, { owner: 'two' }, { tenant: 'b' }].map(
      async (change) => {
        const w = await world('dedupes')
        const at = await newOwner(change)
        const { reserve: _reserve, ...free } = request
        return (await w.runner({}, undefined, at).run(free)).providerKey
      }
    )
  )
  expect(new Set(seen.slice(0, 3)).size).toBe(1)
  expect(new Set(seen).size).toBe(4)
})

test('an accepted Action never runs under another version', async () => {
  const w = await world('dedupes')
  await w.runner({ authorize: () => 'waiting' }).run(request)
  const { pin } = await journal(w)
  const onlyV2 = w.runner({
    provider: (_operation, version) =>
      version === 'v2' ? { idempotentForMs: 1, perform: () => Promise.reject(Error()) } : undefined,
  })
  await expect(onlyV2.run({ ...request, version: 'v2' })).rejects.toThrow('provider_unavailable')
  expect((await journal(w)).pin).toEqual(pin)
  expect((await w.runner().run({ ...request, version: 'v2' })).version).toBe('v1')

  // Once an effect awaits evidence, it can be read and ended without its provider.
  const other = await world('repeats')
  const retired = other.runner({ provider: () => undefined })
  await other
    .runner({}, new Process({ at: 5, side: 'after', mode: 'crash' }))
    .run(request)
    .catch(() => {})
  await expect(retired.run(request)).rejects.toThrow('provider_unavailable')
  const held = await other.runner().run(request)
  expect(await retired.run(request)).toEqual(held)
})

test('a move between owners survives a crash at every boundary', async () => {
  const path: string[] = []
  for (let at = 0; ; at++) {
    let reached = false
    for (const { side, mode } of FAULTS) {
      await recycle()
      const w = await world('dedupes')
      await w
        .runner({}, new Process({ at: 5, side: 'after', mode: 'crash' }))
        .run(request)
        .catch(() => {})
      await w.owner.ack(w.route, await w.owner.head(w.route))
      const before = await audit(w)
      const next = await newOwner({ gen: 2 })
      const move = (process: Process) =>
        carryEffects(
          {
            route: w.route,
            owner: {
              head: (r) => process.call('from.head', async () => await w.owner.head(r)),
              history: (r, after, limit) =>
                process.call('from.history', async () => await w.owner.history(r, after, limit)),
              fence: (r, pin) =>
                process.call('from.fence', async () => await w.owner.fence(r, pin)),
            },
          },
          {
            route: next.route,
            actor: 'operator',
            session: 'move',
            owner: {
              getMany: (r, keys) =>
                process.call('to.getMany', async () => await next.owner.getMany(r, keys)),
              mutateBatch: (r, commands, gen) =>
                process.call('to.write', async () => {
                  await next.owner.mutateBatch(r, commands, gen)
                }),
            },
          }
        )
      const process = new Process({ at, side, mode })
      await move(process).catch(() => {})
      if (process.boundaries.length > at) reached = true
      // Never both. Until the old owner is retired, the new one refuses to act.
      const release = () => w.runner({ replaces: w.route }, undefined, next)
      const accepts = async (run: Promise<unknown>) =>
        run.then(
          () => true,
          () => false
        )
      const open = [await accepts(w.owner.head(w.route)), await accepts(release().resume('A7'))]
      expect(open).not.toEqual([true, true])
      if (!open[1]) await move(new Process())
      expect(await move(new Process())).toEqual(before.pin)
      const state = await release().run(request)
      expect(state).toMatchObject({ status: 'completed', receipt: { id: 'pay_1' } })
      expect((await audit(w, next, before)).unmatched).toEqual([])
      if (side === 'before' && mode === 'crash' && reached) path.push(process.boundaries[at]!)
    }
    if (!reached) break
  }
  expect(path).toContain('from.fence')
  expect(path.length).toBeGreaterThan(10)
})

test('a move copies again if the old owner accepted more work, and never crosses tenants', async () => {
  const w = await world('dedupes', '1000')
  await w.runner().run(request)
  const next = await newOwner({ gen: 2 })
  const target = { ...next, actor: 'operator', session: 'move' }
  // The journal is not published yet, so the old owner cannot retire.
  await expect(carryEffects(w, target)).rejects.toThrow('invalid_head')
  await w.runner().run({ ...request, key: 'A8' })
  await w.owner.ack(w.route, await w.owner.head(w.route))
  const before = await audit(w)
  expect(await carryEffects(w, target)).toEqual(before.pin)
  const { effects, budgets } = await audit(w, next, before)
  expect([...effects.keys()].sort()).toEqual(['A7', 'A8'])
  expect(budgets).toEqual(before.budgets)
  for (const change of [{ tenant: 'other' }, { env: 'live' }]) {
    const foreign = await newOwner(change)
    await expect(carryEffects(w, { ...target, ...foreign })).rejects.toThrow('invalid_carry')
  }
})

describe('an independent reader', () => {
  /** Reseal a forged journal, as someone who can write the journal could. */
  function forge(rows: Version[], change: (data: any, row: Version) => any) {
    let prev = ZERO
    let seq = 0n
    const forged: Version[] = []
    for (const row of rows) {
      const { digest: _digest, h: _h, schema: _schema, ...fields } = row
      const data = change(JSON.parse(row.data), row)
      if (data === null) continue
      const next = sealVersion({ ...fields, seq: String(++seq), prev, data: canonical(data) })
      prev = next.digest
      forged.push(next)
    }
    return { pin: forged.at(-1) as Head, rows: forged }
  }
  const lines = [{ id: 'pay_1', amount: '60' }]

  test('rejects a completion without outcome evidence', async () => {
    const w = await world('dedupes')
    await w.runner().run(request)
    const { rows } = await journal(w)
    const only = (event: string, change: object) => (data: any, row: Version) =>
      row.type === 'Effect' && row.event === event ? { ...data, ...change } : data
    const check = (change: (data: any, row: Version) => any, statement = lines) => {
      const forged = forge(rows, change)
      return () => auditEffects(forged.pin, forged.rows, statement)
    }
    expect(check((data) => data)().effects.get('A7')!.status).toBe('completed')
    expect(check(only('complete', { receipt: null }))).toThrow('missing_evidence')
    expect(check(only('complete', { evidence: null }))).toThrow('missing_evidence')
    expect(check(only('complete', { receipt: { id: 'pay_1' } }))).toThrow('missing_evidence')
    expect(check((data) => data, [])).toThrow('unconfirmed_completion')
    expect(check((data) => data, [{ id: 'pay_2', amount: '60' }])).toThrow('unconfirmed_completion')
    expect(check((data) => data, [{ id: 'pay_1', amount: '6' }])).toThrow('unconfirmed_completion')
    // A proposal marked complete, without ever calling the provider.
    expect(check((data, row) => (row.event === 'start' ? null : data))).toThrow(
      'illegal_transition'
    )
    expect(check(only('accept', { status: 'completed' }))).toThrow('illegal_transition')
    expect(check(only('complete', { version: 'v2' }))).toThrow('changed_effect')
    // A settlement that is missing, or that changes the total.
    expect(
      check((data, row) => (row.type === 'EffectBudget' && row.event === 'complete' ? null : data))
    ).toThrow('unbalanced_reservation')
    expect(
      check((data, row) =>
        row.type === 'EffectBudget' && row.event === 'complete' ? { ...data, spent: '6' } : data
      )
    ).toThrow('unbalanced_reservation')
    expect(check((data, row) => (row.event === 'limit' ? { ...data, limit: '59' } : data))).toThrow(
      /unbalanced_reservation|budget_exceeded/
    )
  })

  test('reports the gap between an effect and its receipt, and an incomplete journal', async () => {
    const w = await world('dedupes')
    await w
      .runner({}, new Process({ at: 5, side: 'after', mode: 'crash' }))
      .run(request)
      .catch(() => {})
    expect((await audit(w)).unmatched).toEqual(lines)
    const { pin, rows } = await journal(w)
    expect(() => auditEffects(pin, rows.slice(0, -1), lines)).toThrow('incomplete_journal')
    expect(() => auditEffects(pin, rows.slice(1), lines)).toThrow('broken_chain')
  })

  test('counts one provider line for one effect', async () => {
    const w = await world('dedupes', '1000')
    const copied = { idempotentForMs: 1, perform: async () => ({ id: 'pay_1', amount: '60' }) }
    await w.runner().run(request)
    await w.runner({ provider: () => copied }).run({ ...request, key: 'A8' })
    await expect(audit(w)).rejects.toThrow('unconfirmed_completion: A8')
  })
})

test('effects without a cost need no budget, and stay out of every total', async () => {
  const w = await world('dedupes')
  const { reserve: _reserve, ...email } = { ...request, key: 'email-1' }
  expect(await w.runner().run(email)).toMatchObject({ status: 'completed', reserve: null })
  await expect(
    w.runner().run({ ...request, reserve: { ...request.reserve!, budget: 'none' } })
  ).rejects.toThrow('unknown_budget')
  await expect(
    w.runner().run({ ...request, reserve: { ...request.reserve!, currency: 'EUR' } })
  ).rejects.toThrow('currency_mismatch')
  await expect(w.runner().resume('nothing')).rejects.toThrow('unknown_effect')
  for (const change of [
    { key: '' },
    { input: undefined },
    { reserve: { ...request.reserve!, amount: '0' } },
    { reserve: { ...request.reserve!, amount: '1.5' } },
  ])
    await expect(w.runner().run({ ...request, ...change })).rejects.toThrow('invalid_effect')
  expect((await journal(w)).rows.filter((row) => row.type === 'EffectBudget')).toHaveLength(1)
})
