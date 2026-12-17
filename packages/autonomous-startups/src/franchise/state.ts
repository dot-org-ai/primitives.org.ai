import {
  actingAgent,
  assignAgent,
  authorizeAgent,
  defineFranchise,
  evaluateOperations,
  replaceAgent,
  type ActingAgent,
  type Appointment,
  type Assignment,
  type AssignmentScope,
  type FranchiseStep,
  type OperationCheckResult,
} from 'business-as-code/franchise'
import {
  replayBooks,
  type Books,
  type BookScope,
  type BookEvent,
  type BookStatement,
} from 'business-as-code/finance'
import type { Acceptance, Deployment, Instruction, Job, Knowledge, Receipt } from './contracts.js'

export type Change =
  | { kind: 'deploy'; plan: Deployment }
  | { kind: 'appoint'; appointments: readonly Appointment[] }
  | { kind: 'remember'; fact: Knowledge }
  | { kind: 'accept'; order: Acceptance; checks: readonly OperationCheckResult[] }
  | { kind: 'prepare'; id: string; author: ActingAgent; proposal: string }
  | { kind: 'confirm'; id: string; agent: ActingAgent; receipt: Receipt }
  | { kind: 'close'; statement: BookStatement }

interface Completion {
  instruction: Instruction
  agent: ActingAgent
  receipt: Receipt
  at: number
}

export interface Order {
  accepted: Acceptance
  start: number
  due: number
  steps: readonly FranchiseStep[]
  facts: readonly Knowledge[]
  collection: string | null
  done: readonly Completion[]
  pending: Instruction | null
  missed: boolean
}

export interface State {
  owner: BookScope
  at: number
  plan: Deployment
  scope: AssignmentScope
  releases: readonly Deployment[]
  staff: readonly Assignment[]
  facts: readonly Knowledge[]
  orders: readonly Order[]
  books: Books
}

export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message)
}

export function ref(value: string) {
  check(typeof value === 'string' && !!value.trim(), 'Missing reference')
  return value
}

export function stamp(at: number) {
  check(Number.isSafeInteger(at) && at >= 0 && at <= 253402300799999, 'Invalid timestamp')
  return at
}

function month(at: number) {
  return new Date(at).toISOString().slice(0, 7)
}

export function streamKey(owner: BookScope) {
  return JSON.stringify([owner.tenant, owner.company, owner.startup, owner.environment])
}

// Validate the entire JSON body before any host callback sees customer input.
export function validateAcceptance(order: Acceptance) {
  function exact(record: object, fields: string[]) {
    check(
      record &&
        typeof record === 'object' &&
        !Array.isArray(record) &&
        Object.keys(record).length === fields.length &&
        fields.every((key) => Object.hasOwn(record, key)),
      'Invalid acceptance fields'
    )
  }
  exact(order, ['id', 'customer', 'request', 'release', 'terms', 'offer'])
  exact(order.terms, ['price', 'promise', 'workflow', 'deadlineMs'])
  exact(order.terms.price, ['currency', 'amount'])
  for (const value of [
    order.id,
    order.customer,
    order.request,
    order.release,
    order.offer,
    order.terms.promise,
    order.terms.workflow,
    order.terms.price.currency,
    order.terms.price.amount,
  ])
    ref(value)
  check(
    order.id === order.id.trim() && Number.isSafeInteger(order.terms.deadlineMs),
    'Invalid acceptance'
  )
}

export function sameTerms(a: Acceptance, b: Acceptance) {
  const x = a.terms,
    y = b.terms
  return (
    a.id === b.id &&
    a.customer === b.customer &&
    a.request === b.request &&
    a.offer === b.offer &&
    a.release === b.release &&
    x.price.amount === y.price.amount &&
    x.price.currency === y.price.currency &&
    x.workflow === y.workflow &&
    x.deadlineMs === y.deadlineMs &&
    x.promise === y.promise
  )
}

export function findOrder(state: State, id: string) {
  const order = state.orders.find((o) => o.accepted.id === id)
  check(order, 'Unknown order')
  return order
}

function participants(done: readonly Completion[]) {
  return new Map(
    done.map(({ instruction, agent }) => [
      instruction.job.step.id,
      [instruction.author.identity, agent.identity],
    ])
  )
}

/** Look ahead so a multi-role agent cannot take the only independent reviewer's work. */
function route(
  staff: readonly Assignment[],
  steps: readonly FranchiseStep[],
  done: readonly Completion[],
  at: number,
  pending: Instruction | null
) {
  const people = participants(done)
  function choose(i: number): Assignment | undefined {
    const step = steps[i]!
    const distinct = step.independentOf?.flatMap((id) => people.get(id)!) ?? []
    for (const seat of staff) {
      if (
        seat.role.id !== step.role ||
        seat.from > at ||
        at >= seat.until ||
        !seat.grants.includes(step.operation) ||
        distinct.includes(seat.agent.identity)
      )
        continue
      const authors = [seat.agent.identity]
      if (i === done.length && pending) authors.push(pending.author.identity)
      people.set(step.id, authors)
      if (i === steps.length - 1 || choose(i + 1)) return seat
    }
    return undefined
  }
  const seat = choose(done.length)
  check(seat, 'Missing eligible independent staff')
  return seat
}

function staffed(state: State) {
  check(new Set(state.staff.map((a) => a.seat)).size === state.staff.length, 'Repeated seat')
  for (const role of state.plan.definition.roles) {
    check(
      state.staff.some((a) => a.role.id === role.id && a.from <= state.at && a.until > state.at),
      'Unstaffed role'
    )
  }
  for (const steps of Object.values(state.plan.definition.workflows))
    route(state.staff, steps, [], state.at, null)
  for (const order of state.orders) {
    if (order.done.length < order.steps.length)
      route(state.staff, order.steps, order.done, state.at, order.pending)
  }
  return state
}

function install(
  owner: BookScope,
  previous: State | undefined,
  plan: Deployment,
  at: number
): State {
  const definition = defineFranchise(plan.profile, plan.definition)
  const scope = { ...owner, release: plan.release }
  ref(plan.release)
  check(!previous?.releases.some((p) => p.release === plan.release), 'Reused release')
  // New terms apply to future buyers only. Keep the authority required for outstanding work.
  const audiences = new Set(previous?.facts.flatMap((f) => f.roles))
  for (const id of audiences) {
    const before = previous!.plan.definition.roles.find((r) => r.id === id)!
    const next = definition.roles.find((r) => r.id === id)
    check(
      next &&
        next.team === before.team &&
        before.skills.every((skill) => next.skills.includes(skill)),
      'Lost knowledge audience'
    )
  }
  for (const order of previous?.orders ?? []) {
    if (order.done.length === order.steps.length) continue
    for (const step of order.steps.slice(order.done.length)) {
      const before = previous!.plan.definition.roles.find((r) => r.id === step.role)!
      const next = definition.roles.find((r) => r.id === step.role)
      check(
        next &&
          next.team === before.team &&
          before.skills.every((skill) => next.skills.includes(skill)) &&
          next.actions.includes(step.operation),
        'Lost outstanding role obligation'
      )
    }
  }
  for (const [name, offer] of Object.entries(definition.offers)) {
    const charged = Object.hasOwn(plan.collection, name)
    check(
      offer.price.amount === '0'
        ? !charged
        : charged &&
            definition.workflows[offer.workflow]!.some((step) => step.id === plan.collection[name]),
      'Invalid collection step'
    )
  }
  for (const key of Object.keys(plan.collection))
    check(Object.hasOwn(definition.offers, key), 'Unknown paid offer')
  const staff = plan.staff.map(({ role, appointment }) => {
    const contract = definition.roles.find((r) => r.id === role)
    check(contract, 'Unknown role')
    return assignAgent(scope, contract, appointment)
  })
  return staffed({
    owner,
    scope,
    at,
    staff,
    plan: { ...plan, definition },
    releases: [...(previous?.releases ?? []), plan],
    facts: previous?.facts ?? [],
    orders: previous?.orders ?? [],
    books: previous?.books ?? replayBooks(owner, []),
  })
}

export function dispatch(state: State, order: Order, at: number) {
  const step = order.steps[order.done.length]
  check(step, 'Order complete')
  const seat = route(state.staff, order.steps, order.done, at, order.pending)
  const inputs = Object.fromEntries(
    (step.after ?? []).map((id) => [
      id,
      order.done.find((d) => d.instruction.job.step.id === id)!.receipt.output,
    ])
  )
  const due = (order.done.at(-1)?.receipt.occurredAt ?? order.start) + step.withinMs
  const job: Job = {
    owner: state.owner,
    order: order.accepted,
    step,
    due: Math.min(due, order.due),
    inputs,
    knowledge: order.facts.filter((f) => f.roles.includes(step.role)),
  }
  return { seat, job, actor: actingAgent(seat) }
}

export function authorizeTrial(order: Order, seat: Assignment, at: number) {
  const prior = participants(order.done)
  const step = order.steps[order.done.length]!
  authorizeAgent(
    seat.scope,
    seat,
    actingAgent(seat),
    step.operation,
    at,
    step.independentOf?.flatMap((id) => prior.get(id)!)
  )
}

function authorize(state: State, order: Order, agent: ActingAgent) {
  const { seat, job } = dispatch(state, order, state.at)
  const prior = participants(order.done)
  authorizeAgent(
    state.scope,
    seat,
    agent,
    job.step.operation,
    state.at,
    job.step.independentOf?.flatMap((id) => prior.get(id)!)
  )
  return job
}

function changed(state: State, order: Order, updates: Partial<Order>) {
  return { ...state, orders: state.orders.map((o) => (o === order ? { ...o, ...updates } : o)) }
}

function book(books: Books, event: BookEvent) {
  return replayBooks(books.scope, [...books.events, event])
}

function confirm(state: State, event: Extract<Change, { kind: 'confirm' }>) {
  const { agent, receipt: r } = event
  const order = findOrder(state, event.id)
  const instruction = order.pending
  check(instruction, 'No prepared instruction')
  authorize(state, order, agent)
  const { key, job, charge } = instruction
  check(
    r.key === key && r.evidence === job.step.evidence && ref(r.id) && ref(r.output),
    'Wrong provider evidence'
  )
  check(
    stamp(r.occurredAt) >= instruction.preparedAt && r.occurredAt <= state.at,
    'Invalid effect time'
  )
  check(!state.orders.some((o) => o.done.some((d) => d.receipt.id === r.id)), 'Duplicate receipt')
  check(
    ['agent', 'human', 'external', 'unknown'].includes(r.work.mode) &&
      Number.isFinite(r.work.minutes) &&
      r.work.minutes >= 0,
    'Invalid participation'
  )
  check(
    charge
      ? r.paid?.amount === charge.amount && r.paid.currency === charge.currency
      : r.paid === null,
    'Incorrect settlement'
  )
  const done = [...order.done, { instruction, agent, receipt: r, at: state.at }]
  const next = changed(state, order, {
    done,
    pending: null,
    missed: order.missed || r.occurredAt > job.due,
  })
  // Until fulfillment the business still owes the buyer the service.
  const post = (cause: string, debit: string, credit: string) => {
    const { currency, amount } = order.accepted.terms.price
    next.books = book(next.books, {
      scope: state.owner,
      period: month(r.occurredAt),
      cause,
      kind: 'post',
      lines: [
        { currency, amount, account: debit, direction: 'debit' },
        { currency, amount, account: credit, direction: 'credit' },
      ],
    })
  }
  if (charge) post(key, 'cash', 'deferred')
  if (done.length === order.steps.length && order.collection)
    post('earned-' + key, 'deferred', 'revenue')
  return next
}

/** Identical transitions for replay and live commands. No provider calls during replay. */
export function transition(
  owner: BookScope,
  prev: State | undefined,
  at: number,
  event: Change
): State {
  check(stamp(at) >= (prev?.at ?? 0), 'Clock moved backwards')
  if (event.kind === 'deploy') return install(owner, prev, event.plan, at)
  check(prev, 'Missing deployment')
  const state = { ...prev, at }
  switch (event.kind) {
    case 'appoint': {
      const seats = new Map(event.appointments.map((a) => [a.seat, a]))
      check(seats.size > 0 && seats.size === event.appointments.length, 'Invalid appointments')
      state.staff = state.staff.map((current) => {
        const appointment = seats.get(current.seat)
        if (!appointment) return current
        seats.delete(current.seat)
        return replaceAgent(current, appointment)
      })
      check(!seats.size, 'Unknown seat')
      return staffed(state)
    }
    case 'remember': {
      const fact = event.fact
      ref(fact.name)
      ref(fact.value)
      ref(fact.source)
      check(
        Array.isArray(fact.roles) &&
          fact.roles.length &&
          fact.roles.every((id) => state.plan.definition.roles.some((r) => r.id === id)),
        'Invalid knowledge audience'
      )
      return { ...state, facts: [...state.facts.filter((f) => f.name !== fact.name), fact] }
    }
    case 'accept': {
      const order = event.order
      validateAcceptance(order)
      const def = state.plan.definition
      check(!state.orders.some((o) => o.accepted.id === order.id), 'Repeated commitment')
      check(
        Object.hasOwn(def.offers, order.offer) &&
          sameTerms(order, {
            ...order,
            release: state.scope.release,
            terms: def.offers[order.offer]!,
          }),
        'Unapproved terms'
      )
      const report = evaluateOperations(def.model, event.checks)
      check(report.status === 'pass', 'Offer prerequisites not verified')
      const steps = def.workflows[order.terms.workflow]!
      route(state.staff, steps, [], at, null)
      const collection =
        order.terms.price.amount === '0' ? null : state.plan.collection[order.offer]!
      return {
        ...state,
        orders: [
          ...state.orders,
          {
            accepted: order,
            start: at,
            due: stamp(at + order.terms.deadlineMs),
            steps,
            facts: state.facts,
            collection,
            done: [],
            pending: null,
            missed: false,
          },
        ],
      }
    }
    case 'prepare': {
      const order = findOrder(state, event.id)
      check(!order.pending, 'Already prepared')
      const job = authorize(state, order, event.author)
      const key = encodeURIComponent(JSON.stringify([streamKey(owner), event.id, job.step.id]))
      const pending = {
        key,
        preparedAt: at,
        job,
        author: event.author,
        proposal: ref(event.proposal),
        charge: job.step.id === order.collection ? order.accepted.terms.price : null,
      }
      return changed(state, order, { pending })
    }
    case 'confirm':
      return confirm(state, event)
    case 'close': {
      const { statement } = event
      check(statement.period < month(at), 'Period not over')
      check(
        !state.orders.some(
          (o) =>
            o.pending &&
            month(o.pending.preparedAt) <= statement.period &&
            (o.pending.charge || (o.collection && o.done.length + 1 === o.steps.length))
        ),
        'Unresolved financial effect'
      )
      return {
        ...state,
        books: book(state.books, {
          scope: owner,
          period: statement.period,
          kind: 'close',
          cause: 'close-' + statement.period,
          statement,
        }),
      }
    }
    default:
      throw Error('Unknown franchise event')
  }
}
