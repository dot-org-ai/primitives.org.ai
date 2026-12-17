/** A portable operating model declares required evidence. The host supplies observations. */
const kinds = [
  'system',
  'process',
  'workflow',
  'team',
  'role',
  'function',
  'service',
  'api',
  'capability',
  'offer',
] as const
const statuses = ['pass', 'fail', 'inconclusive'] as const

export type OperatingPartKind = (typeof kinds)[number]
export type OperationStatus = (typeof statuses)[number]

export interface OperatingPart {
  readonly kind: OperatingPartKind
  readonly checks: readonly string[]
  readonly requires?: readonly string[]
}

export interface OperatingModel {
  readonly id: string
  readonly version: string
  readonly parts: Readonly<Record<string, OperatingPart>>
}

export interface OperationCheckResult {
  readonly id: string
  readonly status: OperationStatus
}

export interface OperatingPartResult {
  /** Direct checks only. */
  readonly own: OperationStatus
  /** Includes every transitive prerequisite. */
  readonly status: OperationStatus
  readonly failed: readonly string[]
  readonly missing: readonly string[]
  readonly inconclusive: readonly string[]
  /** Immediate prerequisites whose effective status is not pass. */
  readonly blockedBy: readonly string[]
}

export interface OperationsReport {
  readonly status: OperationStatus
  readonly parts: Readonly<Record<string, OperatingPartResult>>
}

function record(value: unknown, path: string, allowed?: string[]): void {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  ) {
    throw Error(`Expected a record at ${path}`)
  }
  for (const key of Reflect.ownKeys(value)) {
    const field = Object.getOwnPropertyDescriptor(value, key)!
    if (
      typeof key !== 'string' ||
      !field.enumerable ||
      !('value' in field) ||
      (allowed && !allowed.includes(key))
    )
      throw Error(`Invalid field ${path}.${String(key)}`)
  }
}

function checkId(id: unknown, path: string): void {
  if (typeof id !== 'string' || !/^[a-zA-Z][\w.-]*$/.test(id)) throw Error(`Invalid ID at ${path}`)
}

function ids(values: readonly string[], path: string, seen = new Set<string>()): readonly string[] {
  if (!Array.isArray(values)) throw Error(`Expected an array at ${path}`)
  const snapshot = [...values]
  for (const id of snapshot) {
    checkId(id, path)
    if (seen.has(id)) throw Error(`Duplicate ID ${id} at ${path}`)
    seen.add(id)
  }
  return Object.freeze(snapshot)
}

// Both entry points accept deserialized models, so validate and order them the same way.
function prepare(model: OperatingModel) {
  record(model, 'model', ['id', 'version', 'parts'])
  for (const key of ['id', 'version'] as const) {
    if (typeof model[key] !== 'string' || !model[key].trim()) throw Error(`Missing model ${key}`)
  }
  record(model.parts, 'parts')
  const parts = new Map<string, OperatingPart>()
  const checks = new Set<string>()
  for (const [id, part] of Object.entries(model.parts)) {
    checkId(id, 'parts')
    record(part, id, ['kind', 'checks', 'requires'])
    if (!kinds.includes(part.kind)) throw Error(`Unknown kind for ${id}`)
    const own = ids(part.checks, `${id}.checks`, checks)
    if (!own.length) throw Error(`Missing checks for ${id}`)
    const requires = 'requires' in part ? ids(part.requires, `${id}.requires`) : undefined
    parts.set(id, Object.freeze({ kind: part.kind, checks: own, ...(requires && { requires }) }))
  }
  if (!parts.size) throw Error('Expected at least one operating part')

  const visiting = new Set<string>()
  const ordered = new Map<string, OperatingPart>()
  function visit(id: string): void {
    if (ordered.has(id)) return
    if (visiting.has(id)) throw Error(`Operating dependency cycle at ${id}`)
    const part = parts.get(id)
    if (!part) throw Error(`Unknown prerequisite ${id}`)
    visiting.add(id)
    part.requires?.forEach(visit)
    if (
      part.kind === 'offer' &&
      !part.requires?.some((ref) => parts.get(ref)?.kind === 'capability')
    )
      throw Error(`Offer ${id} requires a direct capability`)
    visiting.delete(id)
    ordered.set(id, part)
  }
  for (const id of parts.keys()) visit(id)
  return { parts, checks, ordered }
}

/** Snapshot the declaration without retaining or freezing any caller-owned objects. */
export function defineOperations(model: OperatingModel): OperatingModel {
  const { parts } = prepare(model)
  return Object.freeze({
    id: model.id,
    version: model.version,
    parts: Object.freeze(Object.fromEntries(parts)),
  })
}

function verdict(values: OperationStatus[]): OperationStatus {
  if (values.includes('fail')) return 'fail'
  return values.includes('inconclusive') ? 'inconclusive' : 'pass'
}

export function evaluateOperations(
  model: OperatingModel,
  results: readonly OperationCheckResult[]
): OperationsReport {
  const { ordered, checks } = prepare(model)
  if (!Array.isArray(results)) throw Error('Expected an array of check results')
  const readings = new Map<string, OperationStatus>()
  for (const result of results) {
    record(result, 'result', ['id', 'status'])
    if (!checks.has(result.id)) throw Error(`Unknown check ${result.id}`)
    if (readings.has(result.id)) throw Error(`Duplicate result for ${result.id}`)
    if (!statuses.includes(result.status)) throw Error(`Invalid status for ${result.id}`)
    readings.set(result.id, result.status)
  }

  const parts = new Map<string, OperatingPartResult>()
  for (const [id, part] of ordered) {
    const own = verdict(part.checks.map((check) => readings.get(check) ?? 'inconclusive'))
    const blockedBy = (part.requires ?? []).filter((ref) => parts.get(ref)!.status !== 'pass')
    const status = verdict([own, ...blockedBy.map((ref) => parts.get(ref)!.status)])
    parts.set(id, {
      own,
      status,
      blockedBy,
      failed: part.checks.filter((check) => readings.get(check) === 'fail'),
      missing: part.checks.filter((check) => !readings.has(check)),
      inconclusive: part.checks.filter((check) => readings.get(check) === 'inconclusive'),
    })
  }
  return {
    status: verdict([...parts.values()].map((part) => part.status)),
    parts: Object.fromEntries(parts),
  }
}
