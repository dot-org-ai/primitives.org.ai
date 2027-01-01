import { replaceAgent, type Appointment } from 'business-as-code/franchise'
import { replayBooks, type BookScope, type BookStatement } from 'business-as-code/finance'
import type { Acceptance, Deployment, FranchiseHost, Job, Knowledge } from './contracts.js'
import type { FranchiseJournal } from './journal.js'
import { scoreOperations } from './score.js'
import { EMPTY, link, pack, readSnapshot, sealSnapshot } from './snapshot.js'
import {
  check,
  authorizeTrial,
  dispatch,
  findOrder,
  sameTerms,
  stamp,
  streamKey,
  transition,
  validateAcceptance,
  type State,
  type Change,
} from './state.js'

function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child)
    Object.freeze(value)
  }
  return value
}

function snapshot<T>(value: T): T {
  return freeze(
    JSON.parse(
      JSON.stringify(value, (_key, v) => {
        if (
          v === undefined ||
          typeof v === 'function' ||
          typeof v === 'symbol' ||
          (typeof v === 'number' && !Number.isFinite(v))
        )
          throw Error('Expected JSON data')
        return v
      })
    )
  )
}

interface Position {
  readonly revision: number
  /** Digest of the events before the last one. */
  readonly before: string
  readonly digest: string
  readonly state: State | undefined
}

const START: Position = { revision: 0, before: EMPTY, digest: EMPTY, state: undefined }

/** The only way to advance through stored events, from the start or from a snapshot. */
function advance(owner: BookScope, stream: string, from: Position, line: string): Position {
  const row = JSON.parse(line)
  const revision = from.revision + 1
  check(
    row.version === 1 && row.stream === stream && row.revision === revision,
    'Wrong organization history'
  )
  return {
    revision,
    before: from.digest,
    digest: link(from.digest, line),
    state: transition(owner, from.state, row.at, row.event),
  }
}

/**
 * Ignore unreadable snapshots. An intact snapshot of events that are missing or different
 * proves the history was truncated or replaced, so refuse to continue from either one.
 */
function restore(journal: FranchiseJournal, stream: string) {
  for (const text of journal.snapshots?.read(stream) ?? []) {
    const saved = readSnapshot(stream, text)
    if (!saved) continue
    const [last, ...recent] = journal.snapshots!.tail(stream, saved.revision)
    check(
      last !== undefined && link(saved.before, last) === saved.digest,
      'Franchise history contradicts its snapshot'
    )
    return { saved, recent }
  }
  return { saved: START, recent: journal.read(stream) }
}

/**
 * Replay every event and compare each readable snapshot with the state at its revision.
 * Retain the digest outside the journal to detect a later rewrite of the same events.
 */
export function verifyOrganization(journal: FranchiseJournal, scope: BookScope) {
  const owner = replayBooks(scope, []).scope
  const stream = streamKey(owner)
  let unreadable = 0
  const saved = Array.from(journal.snapshots?.read(stream) ?? []).flatMap((text) => {
    const found = readSnapshot(stream, text)
    if (!found) unreadable++
    return found ?? []
  })
  let position = START
  const verified: number[] = []
  for (const line of journal.read(stream)) {
    position = advance(owner, stream, position, line)
    for (const copy of saved) {
      if (copy.revision !== position.revision) continue
      check(
        copy.before === position.before &&
          copy.digest === position.digest &&
          pack(copy.state) === pack(position.state!),
        'Franchise history contradicts its snapshot'
      )
      verified.push(copy.revision)
    }
  }
  check(verified.length === saved.length, 'Franchise history contradicts its snapshot')
  const { revision, digest } = position
  return { revision, digest, snapshots: verified, unreadable }
}

/** Host capability. Scope comes from authenticated routing. Never expose this handle to agents. */
export function openOrganization(journal: FranchiseJournal, scope: BookScope, host: FranchiseHost) {
  const owner = replayBooks(scope, []).scope
  const stream = streamKey(owner)
  const { snapshots } = journal
  const { saved, recent } = restore(journal, stream)
  let position: Position = saved
  let floor = saved.revision
  for (const line of recent) position = advance(owner, stream, position, line)
  freeze(position.state)
  save()

  // The events are already committed. A failed snapshot costs a longer replay, never an order.
  function save() {
    const { state, revision } = position
    if (!snapshots || !state || revision - floor < snapshots.every) return
    // Wait a full interval before another attempt, whether or not this one succeeds.
    floor = revision
    try {
      snapshots.write(stream, revision, sealSnapshot(stream, { ...position, state }))
    } catch {
      // verifyOrganization reports which snapshots exist.
    }
  }

  function current() {
    check(position.state, 'Missing deployment')
    return position.state
  }

  // A handle is a snapshot. Fence both reentrant callbacks and concurrent owners.
  function fence(expected: State) {
    check(
      current() === expected &&
        (journal.head?.(stream) ?? journal.read(stream).length) === position.revision,
      'Stale franchise revision'
    )
    const at = stamp(host.now())
    check(at >= expected.at, 'Clock moved backwards')
    return at
  }

  function commit(event: Change, validate?: (next: State) => void) {
    const before = position
    const revision = before.revision + 1
    const row = snapshot({ version: 1, stream, revision, at: host.now(), event })
    const next = freeze(transition(owner, before.state, row.at, row.event))
    validate?.(next)
    check(before === position, 'Stale franchise revision')
    const line = JSON.stringify(row)
    const digest = link(before.digest, line)
    journal.append(stream, before.revision, line)
    position = { revision, before: before.digest, digest, state: next }
    save()
    return next
  }

  async function step(id: string) {
    let base = current()
    const order = findOrder(base, id)
    if (order.done.length === order.steps.length) return 'complete' as const
    const { seat, actor, job } = dispatch(base, order, fence(base))
    if (!order.pending) {
      const proposal = await host.propose(seat.agent, freeze(job))
      fence(base)
      base = commit({ kind: 'prepare', id, author: actor, proposal }, (next) => {
        check(host.approve(findOrder(next, id).pending!) === true, 'Unapproved proposal')
      })
    }
    const instruction = findOrder(base, id).pending!
    function authorized() {
      const next = dispatch(base, findOrder(base, id), fence(base))
      check(next.seat === seat, 'Assignment changed')
    }
    authorized()
    let receipt = await host.lookup(instruction)
    if (receipt === 'unknown') return 'waiting' as const
    if (receipt === 'absent') {
      check(host.approve(instruction) === true, 'Instruction no longer approved')
      authorized()
      receipt = await host.perform(instruction)
    }
    const evidence = snapshot(receipt)
    check(host.verify(instruction, evidence) === true, 'Unverified provider receipt')
    authorized()
    const result = commit({ kind: 'confirm', id, agent: actor, receipt: evidence })
    const saved = findOrder(result, id)
    return saved.done.length === saved.steps.length ? ('complete' as const) : ('advanced' as const)
  }

  return {
    deploy(plan: Deployment) {
      commit({ kind: 'deploy', plan })
    },
    appoint(appointments: readonly Appointment[]) {
      commit({ kind: 'appoint', appointments })
    },
    remember(fact: Knowledge) {
      commit({ kind: 'remember', fact })
    },
    accept(input: Acceptance) {
      const order = snapshot(input)
      validateAcceptance(order)
      const base = current()
      fence(base)
      const previous = base.orders.find((o) => o.accepted.id === order.id)
      if (previous) {
        check(sameTerms(previous.accepted, order), 'Changed commitment')
        return previous.due
      }
      const checks = host.readiness(
        base.scope,
        order,
        base.facts,
        Object.freeze({ ...base.plan, staff: base.staff })
      )
      fence(base)
      return findOrder(commit({ kind: 'accept', order, checks }), order.id).due
    },
    step,
    async run(id: string) {
      for (;;) {
        const status = await step(id)
        if (status !== 'advanced') return status
      }
    },
    /** Compare proposals in isolation. The trusted evaluator controls promotion. */
    async improve(
      id: string,
      candidate: Appointment,
      prefer: (job: Job, baseline: string, trial: string) => boolean
    ) {
      const base = current()
      const order = findOrder(base, id)
      check(!order.pending, 'Pending provider effect')
      const { seat, job } = dispatch(base, order, fence(base))
      const trial = snapshot(candidate)
      const replacement = replaceAgent(seat, trial)
      check(
        replacement.grants.every((g) => seat.grants.includes(g)),
        'Trial escalates grants'
      )
      const at = fence(base)
      authorizeTrial(order, replacement, at)
      check(replacement.until <= seat.until, 'Trial extends lease')
      const change: Change = { kind: 'appoint', appointments: [trial] }
      // Disallow a trial that would compromise any outstanding separation of duties.
      transition(owner, base, at, change)
      const [a, b] = await Promise.all([
        host.propose(seat.agent, freeze(job)),
        host.propose(replacement.agent, job),
      ])
      if (prefer(job, a, b) !== true) return false
      authorizeTrial(order, replacement, fence(base))
      commit(change)
      return true
    },
    close(statement: BookStatement) {
      commit({ kind: 'close', statement })
    },
    inspect() {
      return { revision: position.revision, ...current() }
    },
    score(release: string) {
      const base = current()
      const at = fence(base)
      const plan = base.releases.find((p) => p.release === release)
      check(plan, 'Unknown release')
      return scoreOperations(
        plan.definition,
        base.orders
          .filter((o) => o.accepted.release === release)
          .map((o) => ({
            id: o.accepted.id,
            due: o.due,
            completed: o.done.length === o.steps.length ? o.done.at(-1)!.receipt.occurredAt : null,
            missed: o.missed,
            work: o.done.flatMap((d) => [{ mode: 'agent' as const, minutes: 0 }, d.receipt.work]),
          })),
        at
      )
    },
  }
}
