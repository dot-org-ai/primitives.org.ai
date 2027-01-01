/**
 * The one list of Action statuses, and the only reader of the words used before it.
 *
 * This module has no imports. Other packages, and the type sources in /types, derive from it.
 * The mapping and its reasons are in docs/adr/0016.
 */

/** ActionStatus constants. Use these instead of string literals. */
export const ActionStatus = {
  /** Accepted, and nothing is executing. Waiting for a slot, an approval, a person or a time. */
  PENDING: 'pending',
  /** Executing now. */
  ACTIVE: 'active',
  /** Ended with a result. */
  COMPLETED: 'completed',
  /** Ran and ended with an error. */
  FAILED: 'failed',
  /** Stopped before it finished. */
  CANCELLED: 'cancelled',
  /** Never ran, because a rule, a limit or an approver said no. */
  REFUSED: 'refused',
} as const

export type ActionStatusType = (typeof ActionStatus)[keyof typeof ActionStatus]

/** Every Action status, in lifecycle order. */
export const ACTION_STATUSES: readonly ActionStatusType[] = Object.values(ActionStatus)

/** Why a pending Action is not executing. */
export const PENDING_REASONS = [
  'queued',
  'retrying',
  'awaiting-worker',
  'awaiting-input',
  'awaiting-source',
  'awaiting-action',
  'awaiting-time',
] as const

export type PendingReason = (typeof PENDING_REASONS)[number]

/** An Action's status, with what its status word alone cannot say. */
export interface ActionState {
  status: ActionStatusType
  /** A {@link PendingReason} while pending. Free text on any other status. */
  reason?: string
  /** Someone allowed the Action. It says nothing about whether the Action has started. */
  approval?: 'approved'
}

/**
 * Every status word this repository or api.sb has used, and what it means now.
 * Keys are exact, so case matters.
 */
export const ACTION_STATUS_WORDS = {
  pending: { status: 'pending' },
  active: { status: 'active' },
  completed: { status: 'completed' },
  failed: { status: 'failed' },
  cancelled: { status: 'cancelled' },
  refused: { status: 'refused' },
  // types/core
  running: { status: 'active' },
  // ai-database/worker
  in_progress: { status: 'active' },
  // content/action.mdx. Approval is permission, not progress.
  approved: { status: 'pending', approval: 'approved' },
  executing: { status: 'active' },
  // api.sb before 2026-09-25
  queued: { status: 'pending', reason: 'queued' },
  retrying: { status: 'pending', reason: 'retrying' },
  canceled: { status: 'cancelled' },
  done: { status: 'completed' },
  // api.sb
  Pending: { status: 'pending' },
  Done: { status: 'completed' },
  Failed: { status: 'failed' },
  Canceled: { status: 'cancelled' },
  Refused: { status: 'refused' },
} as const satisfies Record<string, ActionState>

const words: ReadonlyMap<unknown, ActionState> = new Map(Object.entries(ACTION_STATUS_WORDS))

/** Whether a value is a canonical Action status. */
export function isActionStatus(value: unknown): value is ActionStatusType {
  return (ACTION_STATUSES as readonly unknown[]).includes(value)
}

/** Whether an Action with this status has ended. */
export function isTerminalActionStatus(status: string): boolean {
  return isActionStatus(status) && status !== 'pending' && status !== 'active'
}

/**
 * Read a status written under any earlier list, or by api.sb.
 *
 * `reason` is the reason stored beside it, if there was one. api.sb calls an executing Action
 * Pending with the reason Running, which reads here as `active`.
 *
 * @throws RangeError for an unknown status or pending reason. Guessing would change its meaning.
 *
 * @example
 * ```ts
 * normalizeActionStatus('approved') // { status: 'pending', approval: 'approved' }
 * normalizeActionStatus('executing') // { status: 'active' }
 * normalizeActionStatus('Pending', 'AwaitingWorker')
 * // { status: 'pending', reason: 'awaiting-worker' }
 * ```
 */
export function normalizeActionStatus(value: unknown, reason?: string): ActionState {
  const state = words.get(value)
  if (!state) throw new RangeError(`Unknown Action status: ${JSON.stringify(value)}`)
  if (!reason) return { ...state }
  if (state.status !== 'pending') return { ...state, reason }

  // AwaitingWorker and awaiting-worker are the same reason.
  const word = reason.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()
  if (state.reason && state.reason !== word) {
    throw new RangeError(`Action status ${String(value)} has two reasons: ${reason}`)
  }
  if (word === 'running') return { ...state, status: 'active' }
  if (!(PENDING_REASONS as readonly string[]).includes(word)) {
    throw new RangeError(`Unknown reason for a pending Action: ${JSON.stringify(reason)}`)
  }
  return { ...state, reason: word }
}

/**
 * The status a word names, for a caller that can only take a status, such as a filter.
 *
 * @throws RangeError for a word narrower than a status. `approved` would become every pending Action.
 */
export function actionStatusOf(value: unknown): ActionStatusType {
  const { status, reason, approval } = normalizeActionStatus(value)
  if (reason || approval) {
    throw new RangeError(`Action status ${String(value)} is narrower than ${status}`)
  }
  return status
}

/**
 * Every stored word that reads as this status, so that a query over stored rows also finds the
 * ones written under an earlier list.
 */
export function storedActionStatuses(status: ActionStatusType): string[] {
  return [...words].flatMap(([word, state]) => (state.status === status ? [String(word)] : []))
}
