import type { AnyTask, TaskDependency, TaskPriority, TaskStatus } from './types.js'

export const priorityOrder: Record<TaskPriority, number> = {
  critical: 5,
  urgent: 4,
  high: 3,
  normal: 2,
  low: 1,
}

export function isBlocking(dependency: TaskDependency): boolean {
  return dependency.type === 'blocked_by' && !dependency.satisfied
}

export function isDue(task: Pick<AnyTask, 'scheduledFor'>, now: Date): boolean {
  return task.scheduledFor === undefined || task.scheduledFor <= now
}

export function validScheduledTime(time: Date): boolean {
  return time instanceof Date && Number.isFinite(time.getTime())
}

export function isTerminal(status: TaskStatus | 'scheduled'): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled'
}

export function validProgress(percent: number): boolean {
  return Number.isFinite(percent) && percent >= 0 && percent <= 100
}

export function blockers(ids: string[]) {
  return ids.map((taskId) => ({ type: 'blocked_by' as const, taskId, satisfied: false }))
}

// Preserve unrelated links and return the original array when no state changed.
export function reconcile<D extends TaskDependency>(
  links: D[],
  satisfied: (link: D) => boolean
): D[] {
  let updated: D[] | undefined
  for (const [index, link] of links.entries()) {
    if (link.type !== 'blocked_by') continue
    const next = satisfied(link)
    if (next === !!link.satisfied) continue
    updated ??= links.slice()
    updated[index] = { ...link, satisfied: next }
  }
  return updated ?? links
}
