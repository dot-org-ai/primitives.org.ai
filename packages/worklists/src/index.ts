const rank = { low: 1, normal: 2, high: 3, urgent: 4, critical: 5 } as const

/** A reference in the caller's scope. An embodied agent uses its agent identity. */
export interface WorkerRef {
  readonly type: string
  readonly id: string
}

/** Structural subset of a digital-tasks Task. Callers retain their own payload types. */
export interface WorklistTask {
  readonly id: string
  readonly tenant?: string
  readonly createdAt: Date
  readonly priority: keyof typeof rank
  readonly status:
    | 'pending'
    | 'queued'
    | 'scheduled'
    | 'assigned'
    | 'in_progress'
    | 'blocked'
    | 'review'
    | 'completed'
    | 'failed'
    | 'cancelled'
  readonly assignment?: { readonly worker: WorkerRef }
  readonly scheduledFor?: Date
  readonly allowedWorkers?: readonly string[]
  readonly dependencies?: readonly { readonly type: string; readonly satisfied?: boolean }[]
}

/** Supply trusted context and an already authorized snapshot. */
export interface WorklistOptions {
  readonly worker: WorkerRef
  /** Omission selects only tasks without a tenant field. */
  readonly tenant?: string
  /** Time for evaluating schedules. Defaults to the start of this query. */
  readonly now?: Date
}

export interface Worklist<T extends WorklistTask = WorklistTask> {
  /** Outstanding assignments, including blocked work. */
  readonly mine: readonly T[]
  /** Eligible candidates. The task owner must recheck eligibility when claiming. */
  readonly pool: readonly T[]
}

function order(a: WorklistTask, b: WorklistTask): number {
  return (
    rank[b.priority] - rank[a.priority] ||
    a.createdAt.getTime() - b.createdAt.getTime() ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  )
}

function available(task: WorklistTask, worker: WorkerRef, now: Date): boolean {
  const allowed = task.allowedWorkers
  return (
    (task.status === 'pending' || task.status === 'queued') &&
    (allowed === undefined || allowed.includes('any') || allowed.includes(worker.type)) &&
    (task.scheduledFor === undefined || task.scheduledFor <= now) &&
    !task.dependencies?.some((link) => link.type === 'blocked_by' && !link.satisfied)
  )
}

/** Project one current record per task without claiming, dispatching or changing any task. */
export function worklist<T extends WorklistTask>(
  tasks: Iterable<T>,
  { worker, tenant, now = new Date() }: WorklistOptions
): Worklist<T> {
  if (!worker.id || !worker.type || worker.type === 'any') {
    throw new TypeError('Expected a specific worker type and ID')
  }
  if (!Number.isFinite(now.getTime())) throw new RangeError('Invalid worklist time (now)')

  const seen = new Set<string>()
  const mine: T[] = []
  const pool: T[] = []
  for (const task of tasks) {
    if (task.tenant !== tenant) continue
    if (seen.has(task.id)) throw new Error('Duplicate task ID in worklist snapshot')
    seen.add(task.id)
    if (task.status === 'completed' || task.status === 'cancelled' || task.status === 'failed') {
      continue
    }
    if (task.assignment) {
      const owner = task.assignment.worker
      if (owner.type === worker.type && owner.id === worker.id) mine.push(task)
    } else if (available(task, worker, now)) {
      pool.push(task)
    }
  }
  return { mine: mine.sort(order), pool: pool.sort(order) }
}
