import { readObjectives } from './parse.js'

/** Parse a controlled English OKR block and check its graph before use. */
export function parseObjectives(source: string): ObjectiveGraph {
  const graph = readObjectives(source)
  validateObjectives(graph)
  return graph
}

/** Portable policy. Snapshot collection and authentication belong to the caller. */
export interface ObjectiveGraph {
  $type: 'ObjectiveGraph'
  period: string
  objectives: readonly Objective[]
}

const levels = ['studio', 'portfolio', 'startup', 'team', 'role', 'service'] as const

export interface Objective {
  id: string
  level: (typeof levels)[number]
  owner: string
  actor?: 'human' | 'agent'
  objective: string
  keyResults: readonly ObjectiveKeyResult[]
  /** Alignment with other objectives. Each has its own measurements. */
  contributesTo?: readonly string[]
  /** Every result of each named objective must be met. */
  dependsOn?: readonly string[]
}

export type ObjectiveKeyResult = {
  id: string
  metric: string
  /** Presentation only. Percentage values and bounds are always stored as fractions. */
  unit?: 'percent'
  minObservations?: number
} & ({ atLeast: number; atMost?: never } | { atMost: number; atLeast?: never })

export interface MetricSnapshot {
  owner: string
  metric: string
  period: string
  value: number
  observations: number
  source: string
}

export type MeasurementStatus = 'met' | 'missed' | 'pending' | 'insufficient'

export interface ObjectiveResult {
  id: string
  objectiveId: string
  owner: string
  period: string
  metric: string
  value?: number
  evidence?: MetricSnapshot
  measurement: MeasurementStatus
  status: MeasurementStatus | 'blocked'
  blockedBy: string[]
}

function named(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

// A typo in an optional restriction must not silently weaken the contract.
function checkFields(record: object, fields: readonly string[]): void {
  for (const field of Object.keys(record)) {
    if (!field.startsWith('$') && !fields.includes(field))
      throw new Error(`Unknown objective field: ${field}`)
  }
}

function orderedObjectives(graph: ObjectiveGraph): Objective[] {
  if (graph?.$type !== 'ObjectiveGraph' || !named(graph.period))
    throw new Error('Expected an ObjectiveGraph with a period')
  checkFields(graph, ['period', 'objectives'])
  if (!Array.isArray(graph.objectives) || !graph.objectives.length)
    throw new Error('Expected at least one objective')

  const nodes = new Map<string, Objective>()
  const results = new Set<string>()
  const actors = new Map<string, Objective['actor']>()
  for (const node of graph.objectives) {
    if (!named(node?.id) || !named(node.owner) || !named(node.objective))
      throw new Error('Each objective needs an id, owner and objective')
    checkFields(node, [
      'id',
      'level',
      'owner',
      'actor',
      'objective',
      'keyResults',
      'contributesTo',
      'dependsOn',
    ])
    if (nodes.has(node.id)) throw new Error(`Duplicate objective: ${node.id}`)
    nodes.set(node.id, node)
    if (!levels.includes(node.level)) throw new Error(`Invalid level for ${node.id}`)
    if (
      node.actor !== undefined &&
      (node.level !== 'role' || !['human', 'agent'].includes(node.actor))
    )
      throw new Error(`Invalid role actor for ${node.id}`)
    // Evidence is keyed by owner name, so one reading would satisfy both actors.
    if (node.actor && (actors.get(node.owner) ?? node.actor) !== node.actor)
      throw new Error(`Owner ${node.owner} is both human and agent`)
    if (node.actor) actors.set(node.owner, node.actor)
    for (const refs of [node.contributesTo, node.dependsOn]) {
      if (refs === undefined) continue
      if (!Array.isArray(refs) || !refs.every(named) || new Set(refs).size !== refs.length)
        throw new Error(`Invalid objective links for ${node.id}`)
    }
    if (!Array.isArray(node.keyResults) || !node.keyResults.length)
      throw new Error(`Missing key results for ${node.id}`)
    for (const kr of node.keyResults) {
      if (!named(kr?.id) || !named(kr.metric))
        throw new Error('Each key result needs an id and metric')
      checkFields(kr, ['id', 'metric', 'unit', 'atLeast', 'atMost', 'minObservations'])
      if (kr.unit !== undefined && kr.unit !== 'percent')
        throw new Error(`Unknown unit for ${kr.id}`)
      if (results.has(kr.id)) throw new Error(`Duplicate key result: ${kr.id}`)
      results.add(kr.id)
      if (
        (kr.atLeast !== undefined) === (kr.atMost !== undefined) ||
        !Number.isFinite(kr.atLeast ?? kr.atMost)
      )
        throw new Error(`Expected one finite bound for ${kr.id}`)
      if (
        kr.minObservations !== undefined &&
        (!Number.isSafeInteger(kr.minObservations) || kr.minObservations < 1)
      )
        throw new Error(`Invalid minObservations for ${kr.id}`)
    }
  }

  // Alignment may run in the opposite direction to a hard dependency.
  orderBy(nodes, 'contributesTo')
  return orderBy(nodes, 'dependsOn')
}

function orderBy(
  nodes: Map<string, Objective>,
  relation: 'contributesTo' | 'dependsOn'
): Objective[] {
  const ordered: Objective[] = []
  const visiting = new Set<string>()
  const done = new Set<string>()
  function visit(id: string): void {
    if (done.has(id)) return
    const node = nodes.get(id)
    if (!node) throw new Error(`Unknown objective: ${id}`)
    if (visiting.has(id)) throw new Error(`Objective cycle at ${id} via ${relation}`)
    visiting.add(id)
    node[relation]?.forEach(visit)
    visiting.delete(id)
    done.add(id)
    ordered.push(node)
  }
  for (const id of nodes.keys()) visit(id)
  return ordered
}

/** Validate a graph read from a structured document before using it as policy. */
export function validateObjectives(graph: unknown): asserts graph is ObjectiveGraph {
  orderedObjectives(graph as ObjectiveGraph)
}

function key(owner: string, metric: string, period: string): string {
  return JSON.stringify([owner, metric, period])
}

function measure(kr: ObjectiveKeyResult, evidence?: MetricSnapshot): MeasurementStatus {
  if (!evidence) return 'pending'
  if (evidence.observations < (kr.minObservations ?? 1)) return 'insufficient'
  const met = kr.atLeast !== undefined ? evidence.value >= kr.atLeast : evidence.value <= kr.atMost
  return met ? 'met' : 'missed'
}

/** Evaluate in dependency order and return one row per key result in document order. */
export function evaluateObjectives(
  graph: ObjectiveGraph,
  snapshots: readonly MetricSnapshot[]
): ObjectiveResult[] {
  const ordered = orderedObjectives(graph)
  const readings = new Map<string, MetricSnapshot>()
  for (const sample of snapshots) {
    if (
      !named(sample?.owner) ||
      !named(sample.metric) ||
      !named(sample.period) ||
      !named(sample.source)
    )
      throw new Error('Each snapshot needs an owner, metric, period and source')
    if (
      !Number.isFinite(sample.value) ||
      !Number.isSafeInteger(sample.observations) ||
      sample.observations < 0
    )
      throw new Error(`Invalid snapshot for ${sample.metric}`)
    const id = key(sample.owner, sample.metric, sample.period)
    if (readings.has(id)) throw new Error(`Duplicate snapshot: ${id}`)
    readings.set(id, sample)
  }

  const rows = new Map<string, ObjectiveResult[]>()
  const { period } = graph
  for (const node of ordered) {
    const blockedBy = (node.dependsOn ?? []).filter(
      (id) => !rows.get(id)?.every((row) => row.status === 'met')
    )
    rows.set(
      node.id,
      node.keyResults.map((kr) => {
        const evidence = readings.get(key(node.owner, kr.metric, period))
        const measurement = measure(kr, evidence)
        return {
          id: kr.id,
          objectiveId: node.id,
          owner: node.owner,
          period,
          metric: kr.metric,
          ...(evidence && { value: evidence.value, evidence: { ...evidence } }),
          measurement,
          status: measurement === 'met' && blockedBy.length ? 'blocked' : measurement,
          blockedBy: [...blockedBy],
        }
      })
    )
  }
  return graph.objectives.flatMap((node) => rows.get(node.id)!)
}
