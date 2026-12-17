import type {
  FranchiseDefinition,
  FranchiseObjective,
  OperationStatus,
} from 'business-as-code/franchise'

export interface Participation {
  /** External means a required outside act. Outsourced operating work counts as human. */
  readonly mode: 'agent' | 'human' | 'external' | 'unknown'
  readonly minutes: number
}

export interface OrderResult {
  readonly id: string
  readonly due: number
  readonly completed: number | null
  /** A missed intermediate commitment remains a miss even after delivery. */
  readonly missed: boolean
  readonly work: readonly Participation[]
}

export interface Cohort {
  readonly due: number
  readonly onTime: number
  /** Includes open orders. */
  readonly missed: number
  readonly open: number
  readonly humanInterventions: number
  readonly humanMinutes: number
  readonly externalActs: number
  /** Orders with incomplete provenance or no documented operator. */
  readonly unknown: number
  readonly autonomy: OperationStatus
  readonly agentOnly: OperationStatus
}

export interface ObjectiveScore extends FranchiseObjective {
  readonly cohort: Cohort
  readonly value: number | null
  readonly status: OperationStatus
}

export interface OperationsScore {
  readonly at: number
  readonly total: Cohort
  readonly objectives: Readonly<Record<string, ObjectiveScore>>
}

function timestamp(time: number): void {
  if (!Number.isSafeInteger(time) || time < 0) throw Error('Invalid observation time')
}

function cohort(orders: readonly OrderResult[], at: number): Cohort {
  let onTime = 0
  let open = 0
  let humanInterventions = 0
  let humanMinutes = 0
  let externalActs = 0
  let unknown = 0
  for (const order of orders) {
    if (order.completed === null || order.completed > at) open++
    else if (order.completed <= order.due && !order.missed) onTime++

    let operator = false
    let uncertain = false
    for (const { mode, minutes } of order.work) {
      if (!Number.isFinite(minutes) || minutes < 0) throw Error('Invalid participation minutes')
      switch (mode) {
        case 'agent':
          operator = true
          break
        case 'human':
          operator = true
          humanInterventions++
          humanMinutes += minutes
          if (humanMinutes > Number.MAX_SAFE_INTEGER) throw Error('Human minutes overflow')
          break
        case 'external':
          externalActs++
          break
        case 'unknown':
          uncertain = true
          break
        default:
          throw Error('Invalid participation mode')
      }
    }
    if (!operator || uncertain) unknown++
  }
  const due = orders.length
  const missed = due - onTime
  const autonomy = missed || humanInterventions ? 'fail' : !due || unknown ? 'inconclusive' : 'pass'
  return Object.freeze({
    due,
    onTime,
    missed,
    open,
    humanInterventions,
    humanMinutes,
    externalActs,
    unknown,
    autonomy,
    agentOnly: externalActs ? 'fail' : autonomy,
  })
}

/** Supply a validated definition and the complete order history for one release as of `at`.
 * Objectives use due dates in (at - windowMs, at]. Delivery and autonomy are separate claims. */
export function scoreOperations(
  definition: FranchiseDefinition,
  orders: readonly OrderResult[],
  at: number
): OperationsScore {
  timestamp(at)
  if (!Array.isArray(orders)) throw Error('Expected order history')
  const ids = new Set<string>()
  const due: OrderResult[] = []
  for (const order of orders) {
    if (typeof order.id !== 'string' || !order.id || order.id.trim() !== order.id)
      throw Error('Invalid order ID')
    if (ids.has(order.id)) throw Error(`Duplicate order ${order.id}`)
    ids.add(order.id)
    timestamp(order.due)
    if (order.completed !== null) timestamp(order.completed)
    if (typeof order.missed !== 'boolean' || !Array.isArray(order.work))
      throw Error('Invalid order result')
    if (order.due <= at) due.push(order)
  }
  const total = cohort(due, at)
  const objectives = Object.entries(definition.objectives).map(([name, target]) => {
    const sample = cohort(
      due.filter((order) => order.due > at - target.windowMs),
      at
    )
    const value = target.metric === 'onTime' && sample.due ? sample.onTime / sample.due : null
    const status =
      value === null || sample.due < target.minSamples
        ? 'inconclusive'
        : value >= target.atLeast
        ? 'pass'
        : 'fail'
    return [name, Object.freeze({ ...target, cohort: sample, value, status })] as const
  })
  return Object.freeze({ at, total, objectives: Object.freeze(Object.fromEntries(objectives)) })
}
