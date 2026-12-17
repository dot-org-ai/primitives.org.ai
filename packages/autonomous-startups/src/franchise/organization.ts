import { replaceAgent, type Appointment } from 'business-as-code/franchise'
import { replayBooks, type BookScope, type BookStatement } from 'business-as-code/finance'
import type { Acceptance, Deployment, FranchiseHost, Job, Knowledge } from './contracts.js'
import type { FranchiseJournal } from './journal.js'
import { scoreOperations } from './score.js'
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

/** Host capability. Scope comes from authenticated routing. Never expose this handle to agents. */
export function openOrganization(journal: FranchiseJournal, scope: BookScope, host: FranchiseHost) {
  const owner = replayBooks(scope, []).scope
  const stream = streamKey(owner)
  const history = journal.read(stream)
  let revision = history.length
  let state: State | undefined
  for (const [index, line] of history.entries()) {
    const row = JSON.parse(line)
    check(
      row.version === 1 && row.stream === stream && row.revision === index + 1,
      'Wrong organization history'
    )
    state = transition(owner, state, row.at, row.event)
  }
  freeze(state)

  function current() {
    check(state, 'Missing deployment')
    return state
  }

  // A handle is a snapshot. Fence both reentrant callbacks and concurrent owners.
  function fence(expected: State) {
    check(
      current() === expected &&
        (journal.head?.(stream) ?? journal.read(stream).length) === revision,
      'Stale franchise revision'
    )
    const at = stamp(host.now())
    check(at >= expected.at, 'Clock moved backwards')
    return at
  }

  function commit(event: Change, validate?: (next: State) => void) {
    const before = state
    const row = snapshot({ version: 1, stream, revision: revision + 1, at: host.now(), event })
    const next = freeze(transition(owner, before, row.at, row.event))
    validate?.(next)
    check(before === state, 'Stale franchise revision')
    journal.append(stream, revision, JSON.stringify(row))
    state = next
    revision++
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
      return { revision, ...current() }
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
