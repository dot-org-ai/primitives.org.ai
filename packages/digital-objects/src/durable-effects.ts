/**
 * External effects with a journal entry on each side of the call.
 *
 * An owner commits its own records exactly once. A payment or an email happens elsewhere, so a
 * lost reply leaves two possible worlds. The runner records the intent and its budget reservation
 * before the call, and one outcome after it. In between, only the provider or outside evidence can
 * say what happened.
 *
 * Statuses come from ./action-status and nothing is added to them:
 *
 * | Status | Here |
 * |---|---|
 * | `pending` | Accepted and reserved. The provider was never called |
 * | `active` | The provider may have been called. No outcome is recorded |
 * | `active`, reason `awaiting-evidence` | Never called again. Only evidence can end it |
 * | `completed` | A provider receipt is recorded |
 * | `failed` | Evidence says the effect did not happen |
 * | `refused` | Never called, because the budget or the grant said no |
 */
import { isTerminalActionStatus, type ActionStatusType } from './action-status.js'
import {
  canonical,
  routeKey,
  scopeKey,
  sha256,
  validateHead,
  validateRoute,
  verifyVersion,
  ZERO,
  type Command,
  type Head,
  type Route,
  type Version,
} from './durable-contract.js'
import { headAt, validLabel, validText } from './durable-values.js'

/** Record types in the owner's journal. No other command may write them. */
export const EFFECT = 'Effect'
export const EFFECT_BUDGET = 'EffectBudget'
export const EFFECT_CARRY = 'EffectCarry'

/** The reason on an active effect that must not be called again. */
export const AWAITING_EVIDENCE = 'awaiting-evidence'

/** Whole minor units as a decimal string, held against one budget. */
export interface EffectReservation {
  budget: string
  currency: string
  amount: string
}

export interface EffectRequest {
  /** The Action key. The same key is the same Action. Use a new key to act again. */
  key: string
  operation: string
  /** The version to accept a new Action under. An accepted Action keeps its original version. */
  version: string
  input: unknown
  reserve?: EffectReservation
}

export interface EffectReceipt {
  /** The provider's own reference for the effect, never one we made up. */
  id: string
  /** What it cost, in the reservation's currency. Required with a reservation. */
  amount?: string
  output?: unknown
}

export interface EffectRecord {
  v: 1
  key: string
  operation: string
  version: string
  actor: string
  input: unknown
  reserve: EffectReservation | null
  /** Sent to the provider. It survives restarts, new versions and new routes. */
  providerKey: string
  intentHash: string
  status: ActionStatusType
  reason: string | null
  startedAt: number | null
  /** Unique to the caller that won the start. Equal starts would otherwise look like one retry. */
  claim: string | null
  receipt: EffectReceipt | null
  /** Where the outcome came from, and who recorded it. */
  evidence: { source: string; by: string } | null
  /** A receipt that arrived after a different outcome was recorded. A person must resolve it. */
  conflict: EffectReceipt | null
}

export interface EffectBudget {
  v: 1
  currency: string
  limit: string
  held: string
  spent: string
}

export interface EffectCall {
  key: string
  operation: string
  version: string
  input: unknown
  reserve: EffectReservation | null
}

export interface EffectProvider {
  /**
   * How long the provider answers a repeated key with the original receipt, and never acts twice.
   * Use 0 if it does not deduplicate. An unanswered call is then never repeated.
   */
  idempotentForMs: number
  /** Throw EffectRejected only if the effect did not happen and never will under this key. */
  perform(call: EffectCall): Promise<EffectReceipt>
  /** Find an earlier effect. Return null when there is none yet. That is not proof of absence. */
  lookup?(call: EffectCall): Promise<EffectReceipt | null>
}

/** The provider states that this key has no effect and never will. Any other error is ambiguous. */
export class EffectRejected extends Error {
  override name = 'EffectRejected'
}

export type EffectGrant = 'granted' | 'denied' | 'waiting'

export type EffectEvidence =
  | { outcome: 'occurred'; receipt: EffectReceipt; source: string }
  | { outcome: 'absent'; source: string }

/** The part of a DurableOwner that the runner uses. `maxBatchSize` must be at least 2. */
export interface EffectOwner {
  getMany(
    route: Route,
    keys: { type: string; id: string }[]
  ): Promise<{ committed: Head; rows: (Version | null)[] }>
  mutateBatch(route: Route, commands: Command[], generation: number): Promise<unknown>
}

export interface EffectRunnerOptions {
  owner: EffectOwner
  route: Route
  actor: string
  session: string
  /** The route this owner took over from, or null for a first owner. See carryEffects. */
  replaces: Route | null
  /** Asked again before every call to the provider, including after a restart. */
  authorize(effect: EffectRecord): EffectGrant | Promise<EffectGrant>
  /** Keep the provider for each version until its Actions have ended. */
  provider(operation: string, version: string): EffectProvider | undefined
  now?: () => number
}

export interface EffectRunner {
  /** Start an Action, or recover it. Safe to repeat with the same request. */
  run(request: EffectRequest): Promise<EffectRecord>
  /** Recover an accepted Action from its stored request. */
  resume(key: string): Promise<EffectRecord>
  /** End an effect that is awaiting evidence. The host authenticates the evidence. */
  reconcile(key: string, evidence: EffectEvidence): Promise<EffectRecord>
  /** Set a budget's total. One budget covers one period, so name the period in its ID. */
  setLimit(budget: string, limit: { currency: string; amount: string }): Promise<EffectBudget>
}

// A lost race means another caller committed, so a loop always makes progress somewhere.
const TURNS = 100
const MAX_JSON = 128 << 10

function fail(reason: string): never {
  throw Error(reason)
}

function units(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 40 && /^(0|[1-9]\d*)$/.test(value)
}

function smallJson(value: unknown): boolean {
  try {
    return new TextEncoder().encode(canonical(value)).byteLength <= MAX_JSON
  } catch {
    return false
  }
}

function validReceipt(receipt: unknown, reserve: EffectReservation | null): boolean {
  if (!receipt || typeof receipt !== 'object') return false
  const { id, amount, output } = receipt as EffectReceipt
  return (
    validLabel(id) &&
    (reserve ? units(amount) : amount === undefined) &&
    (output === undefined || smallJson(output))
  )
}

function receiptOf({ id, amount, output }: EffectReceipt): EffectReceipt {
  return {
    id,
    ...(amount !== undefined && { amount }),
    ...(output !== undefined && { output }),
  }
}

function sameReceipt(a: EffectReceipt | null, b: EffectReceipt): boolean {
  return a?.id === b.id && a.amount === b.amount
}

function read<T extends { v: 1 }>(row: Version | null | undefined): T | null {
  if (!row) return null
  if (row.deleted) fail('invalid_effect_record')
  const data = JSON.parse(row.data) as T
  if (data.v !== 1) fail('invalid_effect_record')
  return data
}

function validateRequest(request: EffectRequest): void {
  const { key, operation, version, input, reserve } = request
  if (
    !validLabel(key) ||
    key.length > 1024 ||
    !validLabel(operation) ||
    !validLabel(version) ||
    !smallJson(input)
  )
    fail('invalid_effect')
  if (
    reserve !== undefined &&
    (!reserve ||
      !validLabel(reserve.budget) ||
      !validLabel(reserve.currency) ||
      !units(reserve.amount) ||
      reserve.amount === '0')
  )
    fail('invalid_effect')
}

// The version is left out. A retry sent by a newer release is still the same Action.
function hashIntent(actor: string, { key, operation, input, reserve }: EffectRequest): string {
  return sha256(canonical({ actor, key, operation, input, reserve: reserve ?? null }))
}

interface Loaded {
  effect: EffectRecord | null
  budget: EffectBudget | null
  effectSeq: string
  budgetSeq: string
}

export function createEffectRunner(options: EffectRunnerOptions): EffectRunner {
  const { owner, route, actor, session, replaces } = options
  const now = options.now ?? Date.now
  validateRoute(route)
  if (replaces === undefined) fail('invalid_route')
  let carried = replaces === null

  async function ready(): Promise<void> {
    if (carried) return
    const { rows } = await owner.getMany(route, [{ type: EFFECT_CARRY, id: 'effects' }])
    const marker = read<Carry>(rows[0])
    if (!marker?.complete || routeKey(marker.from) !== routeKey(replaces!))
      fail('effects_not_carried')
    carried = true
  }

  async function load(key: string, budgetId?: string): Promise<Loaded> {
    const keys = [{ type: EFFECT, id: key }]
    if (budgetId !== undefined) keys.push({ type: EFFECT_BUDGET, id: budgetId })
    // One read, so both records are from the same commit.
    const { rows } = await owner.getMany(route, keys)
    const effect = read<EffectRecord>(rows[0])
    if (effect?.reserve && effect.reserve.budget !== budgetId)
      return load(key, effect.reserve.budget)
    return {
      effect,
      budget: read<EffectBudget>(rows[1]),
      effectSeq: rows[0]?.seq ?? '0',
      budgetSeq: rows[1]?.seq ?? '0',
    }
  }

  /** False means that another caller committed first. Read again and decide again. */
  async function commit(commands: Command[]): Promise<boolean> {
    try {
      await owner.mutateBatch(route, commands, route.gen)
      return true
    } catch (error) {
      // The owner may be behind RPC, so only the message is reliable.
      const message = error instanceof Error ? error.message : ''
      if (/version_conflict|idempotency_conflict/.test(message)) return false
      throw error
    }
  }

  /** Each `phase` of a key can commit once, whatever the caller believes the state to be. */
  function save(
    at: Loaded,
    phase: 'accept' | 'start' | 'hold' | 'end' | 'conflict',
    event: string,
    effect: EffectRecord,
    budget?: EffectBudget
  ): Promise<boolean> {
    const act = `effect/${effect.key}/${phase}`
    const base = { actor, session, act, key: act, event }
    const commands: Command[] = [
      {
        ...base,
        step: 0,
        type: EFFECT,
        id: effect.key,
        expected: at.effectSeq,
        data: canonical(effect),
      },
    ]
    if (budget)
      commands.push({
        ...base,
        step: 1,
        type: EFFECT_BUDGET,
        id: effect.reserve!.budget,
        expected: at.budgetSeq,
        data: canonical(budget),
      })
    return commit(commands)
  }

  function accept(at: Loaded, request: EffectRequest, intentHash: string): Promise<boolean> {
    const { key, operation, version, input } = request
    const reserve = request.reserve
      ? {
          budget: request.reserve.budget,
          currency: request.reserve.currency,
          amount: request.reserve.amount,
        }
      : null
    const effect: EffectRecord = {
      v: 1,
      key,
      operation,
      version,
      actor,
      input,
      reserve,
      // The logical scope only. A new physical owner must not look like a new customer.
      providerKey: sha256(canonical([scopeKey(route), route.owner, key])),
      intentHash,
      status: 'pending',
      reason: 'queued',
      startedAt: null,
      claim: null,
      receipt: null,
      evidence: null,
      conflict: null,
    }
    if (!reserve) return save(at, 'accept', 'accept', effect)
    const budget = at.budget ?? fail('unknown_budget')
    if (budget.currency !== reserve.currency) fail('currency_mismatch')
    const held = BigInt(budget.held) + BigInt(reserve.amount)
    if (held + BigInt(budget.spent) > BigInt(budget.limit))
      return save(at, 'accept', 'refuse', { ...effect, status: 'refused', reason: 'over-budget' })
    return save(at, 'accept', 'accept', effect, { ...budget, held: held.toString() })
  }

  type End = Pick<EffectRecord, 'status' | 'reason' | 'receipt' | 'evidence'>

  /** Record the one outcome, and release or settle the reservation in the same commit. */
  async function end(known: EffectRecord, event: string, change: End): Promise<EffectRecord> {
    for (let turn = 0; turn < TURNS; turn++) {
      const at = await load(known.key, known.reserve?.budget)
      const effect = at.effect ?? fail('unknown_effect')
      // Another caller started it while this one was denied. It is too late to refuse, and what
      // happens next is up to that caller. The next retry checks the grant again.
      if (change.status === 'refused' && effect.status !== 'pending') return effect
      if (isTerminalActionStatus(effect.status)) {
        const { receipt } = change
        if (receipt ? sameReceipt(effect.receipt, receipt) : effect.status === change.status)
          return effect
        // Never drop proof of an effect. Money already released is not taken back here.
        if (receipt && !effect.conflict) {
          if (!(await save(at, 'conflict', 'conflict', { ...effect, conflict: receipt }))) continue
        }
        fail('outcome_conflict')
      }
      const { reserve } = effect
      let budget: EffectBudget | undefined
      if (reserve) {
        const prior = at.budget ?? fail('unknown_budget')
        budget = {
          ...prior,
          held: (BigInt(prior.held) - BigInt(reserve.amount)).toString(),
          spent: (BigInt(prior.spent) + BigInt(change.receipt?.amount ?? 0)).toString(),
        }
      }
      const ended = { ...effect, ...change }
      if (await save(at, 'end', event, ended, budget)) return ended
    }
    return fail('effect_contention')
  }

  /** Stop calling the provider. An outcome that arrives in the meantime still wins. */
  async function hold(key: string): Promise<EffectRecord> {
    for (let turn = 0; turn < TURNS; turn++) {
      const at = await load(key)
      const effect = at.effect ?? fail('unknown_effect')
      if (effect.status !== 'active' || effect.reason) return effect
      const held = { ...effect, reason: AWAITING_EVIDENCE }
      if (await save(at, 'hold', 'hold', held)) return held
    }
    return fail('effect_contention')
  }

  function callOf(effect: EffectRecord): EffectCall {
    const { providerKey, operation, version, input, reserve } = effect
    return { key: providerKey, operation, version, input, reserve }
  }

  /** A receipt that costs more than was reserved needs a person to accept it. */
  function settle(effect: EffectRecord, receipt: EffectReceipt): Promise<EffectRecord> {
    const { key, reserve } = effect
    if (
      !validReceipt(receipt, reserve) ||
      (reserve && BigInt(receipt.amount!) > BigInt(reserve.amount))
    )
      return hold(key)
    return end(effect, 'complete', {
      status: 'completed',
      reason: null,
      receipt: receiptOf(receipt),
      evidence: { source: 'provider', by: actor },
    })
  }

  async function perform(effect: EffectRecord, provider: EffectProvider): Promise<EffectRecord> {
    let receipt: EffectReceipt
    try {
      receipt = await provider.perform(callOf(effect))
    } catch (error) {
      if (error instanceof EffectRejected)
        return end(effect, 'fail', {
          status: 'failed',
          reason: validText(error.message) ? error.message.slice(0, 500) : 'rejected',
          receipt: null,
          evidence: { source: 'provider', by: actor },
        })
      if (!(provider.idempotentForMs > 0)) return hold(effect.key)
      // Still active, and safe to repeat. Let the caller or its workflow retry.
      throw error
    }
    return settle(effect, receipt)
  }

  /** The provider may have been called, by a process that is gone or is still running. */
  async function recover(effect: EffectRecord, provider: EffectProvider): Promise<EffectRecord> {
    // Reading an outcome causes nothing, so it does not need the grant.
    const found = await provider.lookup?.(callOf(effect))
    if (found) return settle(effect, found)
    if (effect.reason) return effect
    const expired = () => !(now() < effect.startedAt! + provider.idempotentForMs)
    if (expired()) return hold(effect.key)
    const grant = await options.authorize(effect)
    // The check can take long, for example when a person answers it
    if (grant === 'denied' || expired()) return hold(effect.key)
    return grant === 'granted' ? perform(effect, provider) : effect
  }

  async function drive(key: string, request?: EffectRequest): Promise<EffectRecord> {
    await ready()
    const intentHash = request && hashIntent(actor, request)
    for (let turn = 0; turn < TURNS; turn++) {
      const at = await load(key, request?.reserve?.budget)
      const { effect } = at
      if (!effect) {
        if (!request) fail('unknown_effect')
        await accept(at, request, intentHash!)
        continue
      }
      if (request && effect.intentHash !== intentHash) fail('idempotency_conflict')
      if (isTerminalActionStatus(effect.status)) return effect
      // The accepted version decides how to act, even if this caller only knows a newer one.
      const adapter = options.provider(effect.operation, effect.version)
      if (effect.status === 'active') {
        if (adapter) return recover(effect, adapter)
        // Evidence can still end a held effect after its provider is retired.
        return effect.reason ? effect : fail('provider_unavailable')
      }
      const grant = await options.authorize(effect)
      if (grant === 'denied')
        return end(effect, 'refuse', {
          status: 'refused',
          reason: 'not-granted',
          receipt: null,
          evidence: null,
        })
      // A review in progress is not permission, and not an outcome.
      if (grant !== 'granted') return { ...effect, reason: 'awaiting-input' }
      if (!adapter) fail('provider_unavailable')
      const active: EffectRecord = {
        ...effect,
        status: 'active',
        reason: null,
        startedAt: now(),
        claim: crypto.randomUUID(),
      }
      // Only the caller that commits the start makes the first call.
      if (await save(at, 'start', 'start', active)) return perform(active, adapter)
    }
    return fail('effect_contention')
  }

  return {
    async run(request) {
      validateRequest(request)
      return drive(request.key, request)
    },
    resume: (key) => drive(key),
    async reconcile(key, evidence) {
      await ready()
      const { source, outcome } = evidence
      const { effect } = await load(key)
      if (!effect) fail('unknown_effect')
      const occurred = outcome === 'occurred'
      if (
        !validLabel(source) ||
        (occurred ? !validReceipt(evidence.receipt, effect.reserve) : outcome !== 'absent')
      )
        fail('invalid_evidence')
      // Until it is held, a call may still be on its way, and nothing can prove absence.
      if (!isTerminalActionStatus(effect.status) && effect.reason !== AWAITING_EVIDENCE)
        fail('not_awaiting_evidence')
      return end(effect, occurred ? 'complete' : 'fail', {
        status: occurred ? 'completed' : 'failed',
        reason: occurred ? null : 'did-not-occur',
        receipt: occurred ? receiptOf(evidence.receipt) : null,
        evidence: { source, by: actor },
      })
    },
    async setLimit(id, { currency, amount }) {
      if (!validLabel(id) || !validLabel(currency) || !units(amount)) fail('invalid_budget')
      await ready()
      for (let turn = 0; turn < TURNS; turn++) {
        const { rows } = await owner.getMany(route, [{ type: EFFECT_BUDGET, id }])
        const prior = read<EffectBudget>(rows[0])
        if (prior && prior.currency !== currency) fail('currency_mismatch')
        if (prior?.limit === amount) return prior
        const budget = { v: 1 as const, currency, held: '0', spent: '0', ...prior, limit: amount }
        const expected = rows[0]?.seq ?? '0'
        const act = `effect-budget/${id}/${expected}`
        const command: Command = {
          actor,
          session,
          act,
          key: act,
          step: 0,
          type: EFFECT_BUDGET,
          id,
          event: 'limit',
          expected,
          data: canonical(budget),
        }
        if (await commit([command])) return budget
      }
      return fail('effect_contention')
    },
  }
}

interface Carry {
  v: 1
  from: Head
  complete: boolean
}

export interface EffectSource {
  head(route: Route): Promise<Head>
  history(route: Route, after?: string, limit?: number): Promise<Version[]>
  fence(route: Route, expected: Head): Promise<Head>
}

/**
 * Move every Action key and budget to the owner that replaces this one, then retire the old owner.
 * Without this, a retry on the new route would look like a new Action. Copy all other records
 * first, because the old owner is fenced permanently. Its journal must be fully audited and
 * published. Repeat the call after any failure.
 */
export async function carryEffects(
  from: { owner: EffectSource; route: Route },
  to: { owner: EffectOwner; route: Route; actor: string; session: string }
): Promise<Head> {
  validateRoute(from.route)
  validateRoute(to.route)
  if (
    from.route.tenant !== to.route.tenant ||
    from.route.env !== to.route.env ||
    from.route.obj === to.route.obj
  )
    fail('invalid_carry')

  async function put(type: string, id: string, data: string, digest: string): Promise<void> {
    const { rows } = await to.owner.getMany(to.route, [{ type, id }])
    const row = rows[0]
    if (row?.data === data && !row.deleted) return
    if (row && row.event !== 'carry') fail('carry_conflict')
    const act = `effect-carry/${type}/${id}/${digest}/${row?.seq ?? '0'}`
    const { actor, session } = to
    const command: Command = {
      actor,
      session,
      act,
      key: act,
      step: 0,
      type,
      id,
      event: 'carry',
      expected: row?.seq ?? '0',
      data,
    }
    await to.owner.mutateBatch(to.route, [command], to.route.gen)
  }
  const mark = (pin: Head, complete: boolean) =>
    put(EFFECT_CARRY, 'effects', canonical({ v: 1, from: pin, complete }), pin.digest)

  async function retire(pin: Head): Promise<Head> {
    await from.owner.fence(from.route, pin)
    // No call can start on the old route from here, so the new one may begin.
    await mark(pin, true)
    return pin
  }

  const { rows } = await to.owner.getMany(to.route, [{ type: EFFECT_CARRY, id: 'effects' }])
  const marker = read<Carry>(rows[0])
  if (marker) {
    if (routeKey(marker.from) !== routeKey(from.route)) fail('carry_conflict')
    if (marker.complete) return marker.from
    try {
      return await retire(marker.from)
    } catch (error) {
      // The old owner accepted more work after the copy, so copy again.
      if (!(error instanceof Error) || !error.message.includes('invalid_head')) throw error
    }
  }

  const { seq, digest } = await from.owner.head(from.route)
  const pin = headAt(from.route, seq, digest)
  const latest = new Map<string, Version>()
  let after = '0'
  while (after !== seq) {
    const page = await from.owner.history(from.route, after, 1000)
    if (!page.length) fail('journal_history_gap')
    for (const row of page) {
      if (BigInt(row.seq) > BigInt(seq)) break
      after = row.seq
      if (row.type === EFFECT || row.type === EFFECT_BUDGET)
        latest.set(canonical([row.type, row.id]), row)
    }
  }
  for (const row of latest.values()) {
    if (row.deleted) fail('invalid_effect_record')
    await put(row.type, row.id, row.data, digest)
  }
  await mark(pin, false)
  return retire(pin)
}

/** One line of the provider's own records, obtained without going through the runner. */
export interface EffectStatementLine {
  id: string
  amount?: string
}

export interface EffectAudit {
  pin: Head
  effects: ReadonlyMap<string, EffectRecord>
  budgets: ReadonlyMap<string, EffectBudget>
  /** Provider lines without a completed effect. The gap between an effect and its receipt. */
  unmatched: readonly EffectStatementLine[]
}

/**
 * Replay a complete journal and compare it with the provider's own statement. This shares no
 * decision with the runner, so a completion that the runner should not have written is rejected.
 * After carryEffects, pass the audit of the old owner's journal as `prior`.
 */
export function auditEffects(
  pin: Head,
  rows: readonly Version[],
  statement: readonly EffectStatementLine[],
  prior?: EffectAudit
): EffectAudit {
  validateHead(pin)
  const effects = new Map<string, EffectRecord>()
  const budgets = new Map<string, EffectBudget>()
  // Undefined until a copy starts. The copy must finish before any other effect record.
  let copied: boolean | undefined
  let head = headAt(pin, '0', ZERO)
  // The budget row that the previous effect row must be committed with.
  let due: { act: string; id: string; budget: EffectBudget } | null = null

  const ensure = (ok: unknown, reason: string, key: string): void => {
    if (!ok) throw Error(`${reason}: ${key}`)
  }

  function effectRow(row: Version, next: EffectRecord): void {
    const { key, reserve } = next
    const before = effects.get(key)
    ensure(next.key === row.id, 'invalid_effect_record', row.id)
    const { status, reason, startedAt, claim, receipt, evidence, conflict } = next
    if (before) {
      const intent = ({
        v,
        key,
        operation,
        version,
        actor,
        input,
        reserve,
        ...rest
      }: EffectRecord) =>
        canonical([
          v,
          key,
          operation,
          version,
          actor,
          input,
          reserve,
          rest.providerKey,
          rest.intentHash,
        ])
      ensure(intent(before) === intent(next), 'changed_effect', key)
    }
    const from = before?.status
    const outcome = receipt !== null || evidence !== null
    ensure(conflict === null || row.event === 'conflict', 'illegal_transition', key)

    let held = 0n
    let spent = 0n
    if (row.event === 'accept' || (row.event === 'refuse' && !before)) {
      ensure(!before && startedAt === null && claim === null && !outcome, 'illegal_transition', key)
      ensure(status === (row.event === 'accept' ? 'pending' : 'refused'), 'illegal_transition', key)
      if (status === 'refused') return
      held = BigInt(reserve?.amount ?? 0)
    } else if (row.event === 'start') {
      ensure(from === 'pending' && status === 'active', 'illegal_transition', key)
      ensure(
        typeof startedAt === 'number' && claim && !outcome && !reason,
        'illegal_transition',
        key
      )
      return
    } else if (row.event === 'conflict') {
      ensure(conflict && !before?.conflict, 'illegal_transition', key)
      ensure(
        canonical({ ...next, conflict: null }) === canonical(before),
        'illegal_transition',
        key
      )
      return
    } else {
      ensure(startedAt === before?.startedAt && claim === before.claim, 'illegal_transition', key)
      if (row.event === 'hold') {
        ensure(
          from === 'active' && !before?.reason && status === 'active' && !outcome,
          'illegal_transition',
          key
        )
        ensure(reason === AWAITING_EVIDENCE, 'illegal_transition', key)
        return
      }
      if (row.event === 'refuse') {
        ensure(from === 'pending' && status === 'refused' && !outcome, 'illegal_transition', key)
      } else {
        ensure(from === 'active', 'illegal_transition', key)
        ensure(validLabel(evidence?.source) && validLabel(evidence?.by), 'missing_evidence', key)
        if (row.event === 'complete') {
          ensure(status === 'completed', 'illegal_transition', key)
          ensure(validReceipt(receipt, reserve), 'missing_evidence', key)
          spent = BigInt(receipt?.amount ?? 0)
        } else {
          ensure(row.event === 'fail' && status === 'failed' && !receipt, 'illegal_transition', key)
        }
      }
      held = -BigInt(reserve?.amount ?? 0)
    }
    if (!reserve) return
    const budget = budgets.get(reserve.budget)
    ensure(budget?.currency === reserve.currency, 'unknown_budget', key)
    const after = {
      ...budget!,
      held: (BigInt(budget!.held) + held).toString(),
      spent: (BigInt(budget!.spent) + spent).toString(),
    }
    if (held > 0n)
      ensure(
        BigInt(after.held) + BigInt(after.spent) <= BigInt(after.limit),
        'budget_exceeded',
        reserve.budget
      )
    due = { act: row.act, id: reserve.budget, budget: after }
  }

  for (const row of rows) {
    verifyVersion(row)
    ensure(
      routeKey(row) === routeKey(pin) &&
        row.prev === head.digest &&
        BigInt(row.seq) === BigInt(head.seq) + 1n,
      'broken_chain',
      row.seq
    )
    head = headAt(pin, row.seq, row.digest)
    const expected = due as { act: string; id: string; budget: EffectBudget } | null
    if (expected) {
      ensure(
        row.type === EFFECT_BUDGET &&
          row.id === expected.id &&
          row.act === expected.act &&
          !row.deleted &&
          canonical(JSON.parse(row.data)) === canonical(expected.budget),
        'unbalanced_reservation',
        expected.id
      )
      budgets.set(row.id, expected.budget)
      due = null
      continue
    }
    if (![EFFECT, EFFECT_BUDGET, EFFECT_CARRY].includes(row.type)) continue
    ensure(!row.deleted, 'invalid_effect_record', row.id)
    const data = JSON.parse(row.data)
    ensure(data.v === 1, 'invalid_effect_record', row.id)
    if (row.event === 'carry') {
      ensure(
        prior && copied !== true && (copied === false || !effects.size),
        'invalid_carry',
        row.id
      )
      copied = false
      if (row.type === EFFECT) effects.set(row.id, data)
      else if (row.type === EFFECT_BUDGET) budgets.set(row.id, data)
      else if (data.complete) {
        ensure(
          canonical(data.from) === canonical(prior!.pin) &&
            sameEntries(effects, prior!.effects) &&
            sameEntries(budgets, prior!.budgets),
          'invalid_carry',
          row.id
        )
        copied = true
      }
      continue
    }
    ensure(copied !== false && row.type !== EFFECT_CARRY, 'invalid_carry', row.id)
    if (row.type === EFFECT) {
      effectRow(row, data)
      effects.set(row.id, data)
    } else {
      const { held, spent, currency } = budgets.get(row.id) ?? {
        held: '0',
        spent: '0',
        currency: data.currency,
      }
      ensure(
        row.event === 'limit' &&
          units(data.limit) &&
          canonical(data) === canonical({ v: 1, currency, held, spent, limit: data.limit }),
        'unbalanced_reservation',
        row.id
      )
      budgets.set(row.id, data)
    }
  }
  ensure(head.seq === pin.seq && head.digest === pin.digest, 'incomplete_journal', head.seq)
  ensure(!due, 'unbalanced_reservation', pin.seq)
  ensure(copied !== false && (!prior || copied), 'invalid_carry', pin.seq)

  const lines = new Map<string, EffectStatementLine>()
  for (const line of statement) {
    ensure(!lines.has(line.id), 'duplicate_statement_line', line.id)
    lines.set(line.id, line)
  }
  for (const { key, status, receipt } of effects.values()) {
    if (status !== 'completed') continue
    const line = lines.get(receipt!.id)
    // Each line proves one effect, so a copied receipt cannot complete a second one.
    ensure(line && line.amount === receipt!.amount, 'unconfirmed_completion', key)
    lines.delete(receipt!.id)
  }
  return { pin: headAt(pin, pin.seq, pin.digest), effects, budgets, unmatched: [...lines.values()] }
}

function sameEntries<T>(a: ReadonlyMap<string, T>, b: ReadonlyMap<string, T>): boolean {
  return (
    a.size === b.size &&
    [...a].every(([id, value]) => canonical(value) === canonical(b.get(id) ?? null))
  )
}
