/**
 * One serializable source observation inside a durable step. Identifiers point
 * into a private, versioned source namespace. They are never capabilities.
 */
export type SourceWork =
  | { kind: 'read'; id: string }
  | { kind: 'submit'; id: string }
  | { kind: 'poll'; id: string; job: string }

export type SourceObservation =
  | {
      kind: 'page'
      id: string
      /** Null means the connector verified exhaustion of this branch. */
      next: string | null
      children: readonly string[]
      /** Null is valid for an empty page, including a page of links. */
      part: string | null
    }
  | { kind: 'pending'; id: string; job: string; wakeAt: number }
  | { kind: 'ready'; id: string; job: string; first: string }
  | { kind: 'uncertain'; id: string }

export type SourceTurn =
  | { kind: 'advance'; reads: readonly string[]; part: string | null }
  | { kind: 'wait'; poll: Extract<SourceWork, { kind: 'poll' }>; wakeAt: number }
  | { kind: 'hold'; reason: 'reconcile' | 'cycle' }

/** Use stable, scoped references even when a cursor or URL is long or private. */
function checkRef(value: string): void {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(value))
    throw new Error('Invalid source reference')
}

/**
 * Reduce one result without I/O. known() covers queued and completed reads in
 * this acquisition, including earlier turns in the same uncommitted batch.
 * No global seen set or dataset bytes travel through workflow step returns.
 * Commit this delta with the input fence and staged part before acknowledging.
 */
export function sourceTurn(
  work: SourceWork,
  result: SourceObservation,
  known: (id: string) => boolean
): SourceTurn {
  checkRef(work.id)
  if (work.id !== result.id) throw new Error('Mismatched source observation')
  if (work.kind === 'read') {
    if (result.kind !== 'page' || !Array.isArray(result.children))
      throw new Error('Expected an explicit page result')
    if (result.part !== null) checkRef(result.part)
    const reads = new Set<string>()
    if (result.next !== null) {
      checkRef(result.next)
      // Repeated mandatory continuations can hide incomplete results.
      if (result.next === work.id || known(result.next)) return { kind: 'hold', reason: 'cycle' }
      reads.add(result.next)
    }
    for (const child of result.children) {
      checkRef(child)
      // Links and shared subgraphs are discoveries. Revisiting is normal.
      if (child !== work.id && !known(child)) reads.add(child)
    }
    return { kind: 'advance', part: result.part, reads: [...reads] }
  }
  if (work.kind !== 'submit' && work.kind !== 'poll') throw new Error('Invalid source work')
  if (result.kind === 'uncertain') return { kind: 'hold', reason: 'reconcile' }
  if (result.kind !== 'ready' && result.kind !== 'pending')
    throw new Error('Expected a job observation')
  checkRef(result.job)
  if (work.kind === 'poll' && work.job !== result.job) throw new Error('Mismatched source job')
  if (result.kind === 'pending') {
    if (!Number.isSafeInteger(result.wakeAt) || result.wakeAt <= 0)
      throw new Error('Invalid source wake')
    return {
      kind: 'wait',
      poll: { kind: 'poll', id: work.id, job: result.job },
      wakeAt: result.wakeAt,
    }
  }
  checkRef(result.first)
  if (known(result.first)) return { kind: 'hold', reason: 'cycle' }
  return { kind: 'advance', reads: [result.first], part: null }
}
